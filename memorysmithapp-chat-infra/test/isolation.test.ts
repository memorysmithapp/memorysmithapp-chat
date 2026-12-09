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
    for (const template of [staging.hosting, production.hosting, staging.api, production.api, staging.data, production.data, delivery, budgets]) {
      template.resourceCountIs('AWS::Route53::HostedZone', 0);
      template.resourceCountIs('AWS::IAM::OIDCProvider', 0);
      template.resourceCountIs('AWS::Cognito::UserPool', 0);
    }
  });

  it('accepts in each environment only the tokens of the MemorySmith of the same name (INV-06)', () => {
    const variables = (template: typeof staging.api) =>
      (Object.values(template.findResources('AWS::Lambda::Function')).find((f) => JSON.stringify(f).includes('CHAT_ENVIRONMENT')) as {
        Properties: { Environment: { Variables: Record<string, unknown> } };
      });
    const stagingVars = variables(staging.api).Properties.Environment.Variables;
    const productionVars = variables(production.api).Properties.Environment.Variables;
    expect(stagingVars['MEMORYSMITH_MCP_ORIGIN']).toBe('https://mcp.stg.memorysmith.app');
    expect(productionVars['MEMORYSMITH_MCP_ORIGIN']).toBe('https://mcp.memorysmith.app');
    expect(stagingVars['MEMORYSMITH_API_ORIGIN']).toBe('https://api.stg.memorysmith.app');
    expect(productionVars['MEMORYSMITH_API_ORIGIN']).toBe('https://api.memorysmith.app');
    expect(stagingVars['MEMORYSMITH_TOKEN_ISSUER']).not.toBe(productionVars['MEMORYSMITH_TOKEN_ISSUER']);
    expect(stagingVars['MEMORYSMITH_TOKEN_CLIENT_ID']).not.toBe(productionVars['MEMORYSMITH_TOKEN_CLIENT_ID']);
  });
});
