/**
 * No delivery of the chat changes a resource of MemorySmith or of its website:
 * every stack and every name the chat fixes is its own.
 */

import { describe, expect, it } from 'vitest';
import { synth } from './stacks.js';

describe('what the chat owns in the account', () => {
  const { stacks, staging, production, delivery, budgets } = synth();
  const all = [
    ...Object.values(stacks.environments.staging),
    ...Object.values(stacks.environments.production),
    stacks.delivery,
    stacks.budgets,
  ];

  it('is a set of stacks named MemorysmithChat…', () => {
    for (const stack of all) expect(stack.stackName).toMatch(/^MemorysmithChat[A-Z]/);
    expect(new Set(all.map((stack) => stack.stackName)).size).toBe(all.length);
  });

  it('writes only the records of its own hosts', () => {
    const names = [staging.hosting, production.hosting].flatMap((template) =>
      Object.values(template.findResources('AWS::Route53::RecordSet')).map(
        (record) => (record as { Properties: { Name: string } }).Properties.Name,
      ),
    );
    expect(new Set(names)).toEqual(new Set(['chat.stg.memorysmith.app.', 'chat.memorysmith.app.']));
  });

  it('creates no hosted zone, OIDC provider or user pool of its own', () => {
    for (const template of [staging.hosting, production.hosting, staging.api, production.api, delivery, budgets]) {
      template.resourceCountIs('AWS::Route53::HostedZone', 0);
      template.resourceCountIs('AWS::IAM::OIDCProvider', 0);
      template.resourceCountIs('AWS::Cognito::UserPool', 0);
    }
  });
});
