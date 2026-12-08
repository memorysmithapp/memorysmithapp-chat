import { describe, expect, it } from 'vitest';
import { synth } from './stacks.js';

const project = { Tags: { Key: 'app:project', Values: ['memorysmith-chat'], MatchOptions: ['EQUALS'] } };

describe('the budgets of the chat', () => {
  const { budgets } = synth();

  it('holds the whole chat at US$ 20 a month', () => {
    budgets.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: {
        BudgetName: 'memorysmith-chat-monthly',
        BudgetType: 'COST',
        TimeUnit: 'MONTHLY',
        BudgetLimit: { Amount: 20, Unit: 'USD' },
        FilterExpression: project,
      },
    });
  });

  it('holds the staging of the chat alone at US$ 5 a month', () => {
    budgets.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: {
        BudgetName: 'memorysmith-chat-staging-monthly',
        BudgetLimit: { Amount: 5, Unit: 'USD' },
        FilterExpression: {
          And: [project, { Tags: { Key: 'app:environment', Values: ['staging'], MatchOptions: ['EQUALS'] } }],
        },
      },
    });
  });

  it('notifies the address given when deployed, which the repository never holds', () => {
    budgets.hasParameter('AlarmEmail', { Type: 'String' });
    for (const budget of Object.values(budgets.findResources('AWS::Budgets::Budget'))) {
      for (const notification of budget['Properties']['NotificationsWithSubscribers']) {
        expect(notification.Subscribers).toEqual([{ SubscriptionType: 'EMAIL', Address: { Ref: 'AlarmEmail' } }]);
      }
    }
  });
});
