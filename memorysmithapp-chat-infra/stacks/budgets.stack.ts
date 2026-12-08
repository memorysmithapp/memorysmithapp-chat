/**
 * The budgets of the chat (ADR-005), read through its tags, so the chat's cost
 * is told apart from the application's and the website's:
 *
 * - the whole chat, `app:project` = `memorysmith-chat`, at US$ 20 a month;
 * - the staging of the chat alone, that tag AND `app:environment` = `staging`,
 *   at US$ 5, so a runaway staging is told apart from the use of production.
 *
 * Both notify the address of the parameter `AlarmEmail`, given when the stack
 * is deployed and never written in the repository, which is public. The stack
 * is deployed by hand, as the delivery roles are, and CloudFormation keeps the
 * address for the deploys that follow:
 *
 *   pnpm -C memorysmithapp-chat-infra exec cdk deploy MemorysmithChatBudgets \
 *     --parameters AlarmEmail=<address>
 */

import { CfnParameter, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnBudget } from 'aws-cdk-lib/aws-budgets';
import type { Construct } from 'constructs';
import { PROJECT } from '../constructs/deployment.js';

export interface BudgetAlert {
  readonly kind: 'ACTUAL' | 'FORECASTED';
  readonly percent: number;
}

export interface BudgetSpec {
  readonly name: string;
  /** US dollars a month. */
  readonly limit: number;
  /** Only the cost of the chat's resources carrying this `app:environment`, or the whole chat. */
  readonly environment?: string;
  readonly alerts: readonly BudgetAlert[];
}

/** Declared by the owner on 2026-12-08. */
export const BUDGETS: readonly BudgetSpec[] = [
  {
    name: 'memorysmith-chat-monthly',
    limit: 20,
    alerts: [
      { kind: 'ACTUAL', percent: 80 },
      { kind: 'ACTUAL', percent: 100 },
      { kind: 'FORECASTED', percent: 100 },
    ],
  },
  {
    name: 'memorysmith-chat-staging-monthly',
    limit: 5,
    environment: 'staging',
    alerts: [
      { kind: 'ACTUAL', percent: 100 },
      { kind: 'FORECASTED', percent: 100 },
    ],
  },
];

const tag = (key: string, value: string): CfnBudget.ExpressionProperty => ({
  tags: { key, values: [value], matchOptions: ['EQUALS'] },
});

export class BudgetsStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    const address = new CfnParameter(this, 'AlarmEmail', {
      type: 'String',
      description: 'Where the alerts of the budgets of the chat are sent.',
      allowedPattern: '^[^@\\s]+@[^@\\s]+$',
      constraintDescription: 'an e-mail address',
    }).valueAsString;

    for (const spec of BUDGETS) {
      const project = tag('app:project', PROJECT);
      new CfnBudget(this, spec.name, {
        budget: {
          budgetName: spec.name,
          budgetType: 'COST',
          timeUnit: 'MONTHLY',
          budgetLimit: { amount: spec.limit, unit: 'USD' },
          filterExpression: spec.environment
            ? { and: [project, tag('app:environment', spec.environment)] }
            : project,
        },
        notificationsWithSubscribers: spec.alerts.map((alert) => ({
          notification: {
            notificationType: alert.kind,
            comparisonOperator: 'GREATER_THAN',
            threshold: alert.percent,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address }],
        })),
      });
    }
  }
}
