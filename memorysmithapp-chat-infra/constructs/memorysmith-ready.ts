/**
 * The guard of a deploy (ADR-006): a custom resource whose function checks
 * that the MemorySmith of the environment is deployed and serving, and fails
 * the deploy otherwise. Whatever the stack declares depends on it, so nothing
 * of the chat is created or changed before the check passed, whether the deploy
 * came from a workflow or from a workstation.
 *
 * It runs again on every deploy of another commit, the one property that
 * changes between them.
 */

import { CustomResource, Duration, type Stack } from 'aws-cdk-lib';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import { Construct } from 'constructs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChatEnvironment } from '../config/environment.js';
import type { Deployment } from './deployment.js';
import { chatLogGroup } from './log-groups.js';

const here = dirname(fileURLToPath(import.meta.url));

export class MemorySmithReady extends Construct {
  readonly resource: CustomResource;

  constructor(scope: Stack, id: string, props: { environment: ChatEnvironment; deployment: Deployment }) {
    super(scope, id);
    const fn = new NodejsFunction(this, 'Check', {
      description: `Fails a deploy of the chat ${props.environment.name} when MemorySmith ${props.environment.name} is not serving.`,
      entry: join(here, '..', 'guard', 'handler.ts'),
      handler: 'handler',
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(60),
      logGroup: chatLogGroup(scope, `${id}Logs`),
      bundling: { format: OutputFormat.ESM, target: 'node24', minify: true },
    });
    this.resource = new CustomResource(this, 'Resource', {
      serviceToken: fn.functionArn,
      resourceType: 'Custom::MemorySmithReady',
      properties: {
        Environment: props.environment.name,
        MemorySmith: props.environment.memorysmith,
        Commit: props.deployment.commit,
      },
    });
  }
}
