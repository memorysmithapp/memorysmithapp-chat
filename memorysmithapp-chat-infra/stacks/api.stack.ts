/**
 * The API of an environment: one Lambda function, reached only through the
 * distribution of the hosting stack under `/api` (ADR-004), with what it calls
 * the models through.
 *
 * - Its URL takes AWS_IAM, so only the distribution, signing with its Origin
 *   Access Control, can invoke it, and RESPONSE_STREAM, so a model's answer
 *   is streamed as it is written; it may run fifteen minutes, a run of tools
 *   and subagents included.
 * - The guardrail every model call goes through (ADR-010, INV-10), a version
 *   of it per policy, so a change of policy is a new version the function is
 *   given.
 * - An application inference profile per model of the catalog, tagged like
 *   every resource of the chat, which is what lets the bill and the budgets
 *   tell its Bedrock spend apart (ADR-011).
 *
 * Nothing of it is created or changed before the guard found the MemorySmith
 * of the environment deployed and serving (ADR-006); the hosting and the
 * release depend on this stack, so they wait on the guard too.
 */

import { createHash } from 'node:crypto';
import { Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnApplicationInferenceProfile, CfnGuardrail, CfnGuardrailVersion } from 'aws-cdk-lib/aws-bedrock';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import {
  Architecture,
  FunctionUrlAuthType,
  InvokeMode,
  Runtime,
  type FunctionUrl,
} from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import type { Construct } from 'constructs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG } from '../../memorysmithapp-chat-backend/apps/api/src/domain/catalog.js';
import type { ChatEnvironment } from '../config/environment.js';
import type { Deployment } from '../constructs/deployment.js';
import { chatLogGroup } from '../constructs/log-groups.js';
import { MemorySmithReady } from '../constructs/memorysmith-ready.js';
import type { DataStack } from './data.stack.js';

const here = dirname(fileURLToPath(import.meta.url));
/** The entry point of the function, in the backend: the infrastructure references it, never the reverse. */
export const API_ENTRY = join(here, '..', '..', 'memorysmithapp-chat-backend', 'apps', 'api', 'src', 'handler.ts');

/** The content filters of the guardrail: the same protection whatever the model (RN-GRD-001). */
export const GUARDRAIL_FILTERS = [
  { type: 'HATE', inputStrength: 'MEDIUM', outputStrength: 'MEDIUM' },
  { type: 'INSULTS', inputStrength: 'MEDIUM', outputStrength: 'MEDIUM' },
  { type: 'SEXUAL', inputStrength: 'MEDIUM', outputStrength: 'MEDIUM' },
  { type: 'VIOLENCE', inputStrength: 'MEDIUM', outputStrength: 'MEDIUM' },
  { type: 'MISCONDUCT', inputStrength: 'MEDIUM', outputStrength: 'MEDIUM' },
  // An attack on the instructions comes from the person's message, never from the model's answer.
  { type: 'PROMPT_ATTACK', inputStrength: 'HIGH', outputStrength: 'NONE' },
] as const;

export const GUARDRAIL_MESSAGES = {
  blockedInputMessaging: 'The guardrail of MemorySmith Chat blocked this message.',
  blockedOutputsMessaging: 'The guardrail of MemorySmith Chat blocked this answer.',
} as const;

export interface ApiStackProps extends StackProps {
  readonly environment: ChatEnvironment;
  readonly deployment: Deployment;
  readonly data: DataStack;
}

export class ApiStack extends Stack {
  readonly functionUrl: FunctionUrl;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { environment, deployment, data } = props;
    const { region, account } = environment;

    const ready = new MemorySmithReady(this, 'MemorySmithReady', { environment, deployment });

    const guardrail = new CfnGuardrail(this, 'Guardrail', {
      name: `memorysmith-chat-${environment.name}`,
      description: `Every model call of MemorySmith Chat, ${environment.name}.`,
      ...GUARDRAIL_MESSAGES,
      contentPolicyConfig: { filtersConfig: GUARDRAIL_FILTERS.map((filter) => ({ ...filter })) },
    });
    const policy = createHash('sha256').update(JSON.stringify({ GUARDRAIL_FILTERS, GUARDRAIL_MESSAGES })).digest('hex').slice(0, 8);
    const guardrailVersion = new CfnGuardrailVersion(this, `GuardrailVersion${policy}`, {
      guardrailIdentifier: guardrail.attrGuardrailId,
      description: `Policy ${policy}.`,
    });

    const profiles: Record<string, string> = {};
    const invocable: string[] = [];
    for (const model of CATALOG) {
      const source =
        model.source.kind === 'inference-profile'
          ? `arn:aws:bedrock:${region}:${account}:inference-profile/${model.source.id}`
          : `arn:aws:bedrock:${region}::foundation-model/${model.source.id}`;
      const name = model.id.replace(/[^A-Za-z0-9]/g, '-');
      const profile = new CfnApplicationInferenceProfile(this, `Model${name.replace(/-/g, '')}`, {
        inferenceProfileName: `memorysmith-chat-${environment.name}-${name}`,
        // A description of letters, digits, spaces, dots and hyphens only, as Bedrock requires.
        description: `${model.name} for MemorySmith Chat ${environment.name}`,
        modelSource: { copyFrom: source },
      });
      profiles[model.id] = profile.attrInferenceProfileArn;
      invocable.push(profile.attrInferenceProfileArn, source);
      for (const where of model.regions) invocable.push(`arn:aws:bedrock:${where}::foundation-model/${model.foundationModel}`);
    }

    const fn = new NodejsFunction(this, 'ApiFunction', {
      description: `The API of MemorySmith Chat, ${environment.name}.`,
      entry: API_ENTRY,
      handler: 'handler',
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 1024,
      // A run of a model, its tools and its subagents, streamed, may take this long.
      timeout: Duration.minutes(15),
      logGroup: chatLogGroup(this, 'ApiLogs'),
      environment: {
        CHAT_ENVIRONMENT: environment.name,
        CHAT_VERSION: deployment.version,
        CHAT_COMMIT: deployment.commit,
        MEMORYSMITH_ORIGIN: environment.memorysmith,
        CHAT_ORIGIN: `https://${environment.domainName}`,
        MEMORYSMITH_MCP_ORIGIN: environment.memorysmithMcp,
        MEMORYSMITH_API_ORIGIN: environment.memorysmithApi,
        MEMORYSMITH_TOKEN_ISSUER: `https://cognito-idp.${region}.amazonaws.com/${environment.memorysmithUserPoolId}`,
        MEMORYSMITH_TOKEN_CLIENT_ID: environment.memorysmithTokenClientId,
        SESSIONS_TABLE: data.sessions.tableName,
        SUBSCRIPTIONS_TABLE: data.subscriptions.tableName,
        DATA_TABLE: data.data.tableName,
        ATTACHMENTS_BUCKET: data.attachments.bucketName,
        GUARDRAIL_ID: guardrail.attrGuardrailId,
        GUARDRAIL_VERSION: guardrailVersion.attrVersion,
        MODEL_PROFILES: Stack.of(this).toJsonString(profiles),
        NODE_OPTIONS: '--enable-source-maps',
      },
      bundling: {
        format: OutputFormat.ESM,
        target: 'node24',
        mainFields: ['module', 'main'],
        minify: true,
        sourceMap: true,
        // The SDK travels with the function, at the version its tests ran with.
        externalModules: [],
        banner: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
      },
    });

    fn.node.addDependency(ready.resource);

    data.sessions.grantReadWriteData(fn);
    data.data.grantReadWriteData(fn);
    // The subscriptions are the owner's to write, with `pnpm tools`; the API only reads them (RN-SUB-001).
    data.subscriptions.grantReadData(fn);
    data.attachments.grantReadWrite(fn);
    data.attachments.grantDelete(fn);
    fn.addToRolePolicy(
      new PolicyStatement({
        actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
        resources: [...new Set(invocable)],
      }),
    );
    fn.addToRolePolicy(new PolicyStatement({ actions: ['bedrock:ApplyGuardrail'], resources: [guardrail.attrGuardrailArn] }));

    this.functionUrl = fn.addFunctionUrl({
      authType: FunctionUrlAuthType.AWS_IAM,
      invokeMode: InvokeMode.RESPONSE_STREAM,
    });
  }
}
