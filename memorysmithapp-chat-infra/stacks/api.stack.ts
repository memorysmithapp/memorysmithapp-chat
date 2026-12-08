/**
 * The API of an environment: one Lambda function, reached only through the
 * distribution of the hosting stack under `/api` (ADR-004).
 *
 * Its URL takes AWS_IAM, so only the distribution, signing with its Origin
 * Access Control, can invoke it, and RESPONSE_STREAM, so a model's answer can
 * be streamed as it is written. The function learns where it runs from its
 * variables: the environment, the version, the commit and the MemorySmith of
 * the same environment (ADR-003).
 *
 * Nothing of it is created or changed before the guard found the MemorySmith
 * of the environment deployed and serving (ADR-006); the hosting and the
 * release depend on this stack, so they wait on the guard too.
 */

import { Duration, Stack, type StackProps } from 'aws-cdk-lib';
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
import type { ChatEnvironment } from '../config/environment.js';
import type { Deployment } from '../constructs/deployment.js';
import { chatLogGroup } from '../constructs/log-groups.js';
import { MemorySmithReady } from '../constructs/memorysmith-ready.js';

const here = dirname(fileURLToPath(import.meta.url));
/** The entry point of the function, in the backend: the infrastructure references it, never the reverse. */
export const API_ENTRY = join(here, '..', '..', 'memorysmithapp-chat-backend', 'apps', 'api', 'src', 'handler.ts');

export interface ApiStackProps extends StackProps {
  readonly environment: ChatEnvironment;
  readonly deployment: Deployment;
}

export class ApiStack extends Stack {
  readonly functionUrl: FunctionUrl;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { environment, deployment } = props;

    const ready = new MemorySmithReady(this, 'MemorySmithReady', { environment, deployment });

    const fn = new NodejsFunction(this, 'ApiFunction', {
      description: `The API of MemorySmith Chat, ${environment.name}.`,
      entry: API_ENTRY,
      handler: 'handler',
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(30),
      logGroup: chatLogGroup(this, 'ApiLogs'),
      environment: {
        CHAT_ENVIRONMENT: environment.name,
        CHAT_VERSION: deployment.version,
        CHAT_COMMIT: deployment.commit,
        MEMORYSMITH_ORIGIN: environment.memorysmith,
        NODE_OPTIONS: '--enable-source-maps',
      },
      bundling: {
        format: OutputFormat.ESM,
        target: 'node24',
        mainFields: ['module', 'main'],
        minify: true,
        sourceMap: true,
      },
    });

    fn.node.addDependency(ready.resource);

    this.functionUrl = fn.addFunctionUrl({
      authType: FunctionUrlAuthType.AWS_IAM,
      invokeMode: InvokeMode.RESPONSE_STREAM,
    });
  }
}
