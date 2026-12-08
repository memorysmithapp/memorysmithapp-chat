/**
 * What a delivery says about itself: the version and the commit.
 *
 * The version is the `version` of the root `package.json`, its one home
 * (INV-01), unless a delivery passes `-c version=…`; the commit arrives as
 * `-c commit=…` from whatever runs the delivery. Neither is a constant of the
 * build: the page reads them from `/config.json`, the API from its variables,
 * and every stack a delivery deploys carries them as tags.
 */

import { Tags, type Stack } from 'aws-cdk-lib';
import type { ContextReader } from '../config/environment.js';
import root from '../../package.json' with { type: 'json' };

export interface Deployment {
  readonly version: string;
  readonly commit: string;
}

export function deploymentOf(node: ContextReader, rootVersion: string = root.version): Deployment {
  const context = (key: string): string | undefined => {
    const value: unknown = node.tryGetContext(key);
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };
  return { version: context('version') ?? rootVersion, commit: context('commit') ?? 'unknown' };
}

/**
 * The value of `app:project` on every stack of the chat, which keeps its cost
 * apart from the application's (`memorysmith`) and the website's
 * (`memorysmith-site`) on the bill and in the budgets (ADR-002).
 */
export const PROJECT = 'memorysmith-chat';

/**
 * Tags every stack with what the bill is grouped by, `app:project` and
 * `app:environment`, the cost allocation tags the account has active. A stack
 * of the account, which no environment owns, says `account`.
 */
export function tagProject(stacks: readonly Stack[], environment: string): void {
  for (const stack of stacks) {
    Tags.of(stack).add('app:project', PROJECT);
    Tags.of(stack).add('app:environment', environment);
  }
}

/**
 * Tags the stacks a delivery deploys with the version and the commit they
 * serve. Only those: the delivery roles and the budgets serve every version, so
 * a version written on them would be false by construction.
 */
export function tagDelivery(stacks: readonly Stack[], deployment: Deployment): void {
  for (const stack of stacks) {
    Tags.of(stack).add('app:version', deployment.version);
    Tags.of(stack).add('deploy:sha', deployment.commit);
  }
}
