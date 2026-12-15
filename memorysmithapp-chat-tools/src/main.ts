/**
 * `pnpm tools`: the commands the owner runs against an environment of the
 * chat, with the credentials of the environment's account (ADR-021). They find
 * the environment's tables in the outputs of its data stack, and the person in
 * the user pool of the MemorySmith of the same environment (INV-06), read with
 * the profile `--memorysmith-profile` names when that pool lives in another
 * account.
 */

import { CloudFormationClient, DescribeStacksCommand } from '@aws-sdk/client-cloudformation';
import { CognitoIdentityProviderClient, ListUsersCommand } from '@aws-sdk/client-cognito-identity-provider';
import { SubscriptionData } from '../../memorysmithapp-chat-backend/apps/api/src/store/data.js';
import { DynamoTable } from '../../memorysmithapp-chat-backend/apps/api/src/store/dynamo.js';
import { Subscriptions } from '../../memorysmithapp-chat-backend/apps/api/src/store/subscriptions.js';
import { monthOf } from '../../memorysmithapp-chat-backend/apps/api/src/domain/usage.js';
import {
  argumentsOf,
  catalogReport,
  changed,
  changesOf,
  environmentOf,
  newSubscription,
  poolCredentialsOf,
  subscriptionsReport,
  usageReport,
  USAGE,
  type Environment,
} from './commands.js';

async function resourcesOf(environment: Environment) {
  const stackName = `MemorysmithChat${environment[0]!.toUpperCase()}${environment.slice(1)}Data`;
  const { Stacks } = await new CloudFormationClient({}).send(new DescribeStacksCommand({ StackName: stackName }));
  const outputs = Object.fromEntries((Stacks?.[0]?.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue]));
  const need = (key: string) => {
    if (!outputs[key]) throw new Error(`${stackName} has no output ${key}: is the environment deployed?`);
    return outputs[key]!;
  };
  return {
    subscriptions: new Subscriptions(new DynamoTable(need('SubscriptionsTable'))),
    dataTable: new DynamoTable(need('DataTable')),
    userPoolId: need('MemorySmithUserPoolId'),
  };
}

async function personOf(userPoolId: string, email: string, credentials: { profile?: string }): Promise<string> {
  if (!/^[^@\s"]+@[^@\s"]+$/.test(email)) throw new Error('Name the person with --email.');
  const { Users } = await new CognitoIdentityProviderClient(credentials).send(
    new ListUsersCommand({ UserPoolId: userPoolId, Filter: `email = "${email}"`, Limit: 2 }),
  );
  const sub = Users?.[0]?.Attributes?.find((a) => a.Name === 'sub')?.Value;
  if (!sub) throw new Error(`No MemorySmith account has the email ${email} in this environment: the person signs up to MemorySmith first.`);
  if ((Users?.length ?? 0) > 1) throw new Error(`More than one MemorySmith account has the email ${email}.`);
  return sub;
}

async function main(argv: string[]): Promise<string> {
  const { words, options } = argumentsOf(argv);
  const command = words.join(' ');
  if (command === 'models') return catalogReport();
  if (!['onboard', 'subscription set', 'report subscriptions', 'report usage'].includes(command)) return USAGE;

  const environment = environmentOf(options);
  const pool = poolCredentialsOf(options);
  const { subscriptions, dataTable, userPoolId } = await resourcesOf(environment);
  const month = options['month'] ?? monthOf(new Date());
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('The month is YYYY-MM.');

  if (command === 'onboard') {
    const email = options['email'] ?? '';
    const personId = await personOf(userPoolId, email, pool);
    if (await subscriptions.ofPerson(personId)) throw new Error(`${email} already has a chat subscription in ${environment}: change it with pnpm tools subscription set.`);
    const subscription = newSubscription(personId, email, changesOf(options));
    await subscriptions.put(subscription);
    return `Onboarded ${email} in ${environment}: ${subscription.status}, ${subscription.models.join(', ')}, subscription ${subscription.id}.`;
  }
  if (command === 'subscription set') {
    const email = options['email'] ?? '';
    const current = await subscriptions.ofPerson(await personOf(userPoolId, email, pool));
    if (!current) throw new Error(`${email} has no chat subscription in ${environment}: onboard them first.`);
    const next = changed(current, changesOf(options));
    await subscriptions.put(next);
    return `Changed the subscription of ${email} in ${environment}: ${next.status}, ${next.models.join(', ')}, $${next.usageQuotaUsd}/month.`;
  }
  const all = (await subscriptions.all()).sort((a, b) => a.email.localeCompare(b.email));
  if (command === 'report subscriptions') {
    const lines = [];
    for (const subscription of all) {
      const data = new SubscriptionData(dataTable, subscription.id);
      lines.push({ subscription, storageUsed: await data.storageUsed(), usage: await data.usage(month) });
    }
    return subscriptionsReport(lines, month);
  }
  const lines = [];
  for (const subscription of all) {
    const data = new SubscriptionData(dataTable, subscription.id);
    lines.push({ subscription, total: await data.usage(month), byModel: await data.usageByModel(month) });
  }
  return usageReport(lines, month);
}

main(process.argv.slice(2)).then(
  (output) => console.log(output),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
