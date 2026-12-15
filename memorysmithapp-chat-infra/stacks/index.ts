/** Every stack of the app, declared in one place for `bin/app.ts` and the tests. */

import type { App } from 'aws-cdk-lib';
import {
  accountOf,
  accountStackId,
  ENVIRONMENT_NAMES,
  environmentOf,
  repositoryOf,
  stackId,
  type EnvironmentName,
} from '../config/environment.js';
import { deploymentOf, tagDelivery, tagProject } from '../constructs/deployment.js';
import { ApiStack } from './api.stack.js';
import { BudgetsStack } from './budgets.stack.js';
import { DataStack } from './data.stack.js';
import { GithubDeliveryStack } from './github-delivery.stack.js';
import { HostingStack } from './hosting.stack.js';
import { ReleaseStack, pageConfigOf } from './release.stack.js';

export interface EnvironmentStacks {
  readonly data: DataStack;
  readonly api: ApiStack;
  readonly hosting: HostingStack;
  readonly release: ReleaseStack;
  /** The OIDC provider of the environment's account and its delivery role, deployed by hand (ADR-021). */
  readonly delivery: GithubDeliveryStack;
}

export interface Stacks {
  readonly environments: Record<EnvironmentName, EnvironmentStacks>;
  readonly budgets: BudgetsStack;
}

export function declareStacks(app: App, options: { dist?: string } = {}): Stacks {
  const deployment = deploymentOf(app.node);
  const repository = repositoryOf(app.node);

  const environments = {} as Record<EnvironmentName, EnvironmentStacks>;
  for (const name of ENVIRONMENT_NAMES) {
    const environment = environmentOf(app.node, name);
    const env = accountOf(app.node, name);
    const data = new DataStack(app, stackId(name, 'Data'), { env, environment });
    const api = new ApiStack(app, stackId(name, 'Api'), { env, environment, deployment, data });
    const hosting = new HostingStack(app, stackId(name, 'Hosting'), {
      env,
      environment,
      apiUrl: api.functionUrl,
    });
    const release = new ReleaseStack(app, stackId(name, 'Release'), {
      env,
      bucket: hosting.bucket,
      distribution: hosting.distribution,
      config: pageConfigOf(environment, deployment),
      ...(options.dist ? { dist: options.dist } : {}),
    });
    tagProject([data, api, hosting, release], name);
    tagDelivery([data, api, hosting, release], deployment);
    const delivery = new GithubDeliveryStack(app, stackId(name, 'GithubDelivery'), {
      env,
      repository,
      environment: name,
    });
    tagProject([delivery], name);
    environments[name] = { data, api, hosting, release, delivery };
  }

  // The budgets read the tags of the account of production, where they were declared (ADR-005).
  const budgets = new BudgetsStack(app, accountStackId('Budgets'), { env: accountOf(app.node, 'production') });
  tagProject([budgets], 'account');

  return { environments, budgets };
}
