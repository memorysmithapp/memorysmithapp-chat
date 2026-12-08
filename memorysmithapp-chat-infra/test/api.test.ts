import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { synth } from './stacks.js';

describe('the API of an environment', () => {
  const { staging, production } = synth();

  it.each([
    ['staging', staging, 'https://stg.memorysmith.app'],
    ['production', production, 'https://memorysmith.app'],
  ] as const)('runs on Node.js 24 in %s, knowing the MemorySmith it pairs with', (name, env, memorysmith) => {
    env.api.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs24.x',
      Architectures: ['arm64'],
      Environment: {
        Variables: Match.objectLike({
          CHAT_ENVIRONMENT: name,
          CHAT_VERSION: '0.1.0',
          CHAT_COMMIT: 'abc1234',
          MEMORYSMITH_ORIGIN: memorysmith,
        }),
      },
    });
  });

  it('is invoked only with a signature, and streams its answer', () => {
    staging.api.hasResourceProperties('AWS::Lambda::Url', {
      AuthType: 'AWS_IAM',
      InvokeMode: 'RESPONSE_STREAM',
    });
  });

  it.each([
    ['staging', staging, 'https://stg.memorysmith.app'],
    ['production', production, 'https://memorysmith.app'],
  ] as const)('creates nothing in %s before the guard found its MemorySmith serving', (name, env, memorysmith) => {
    env.api.hasResourceProperties('Custom::MemorySmithReady', {
      Environment: name,
      MemorySmith: memorysmith,
      Commit: 'abc1234',
    });
    const [guardId] = Object.keys(env.api.findResources('Custom::MemorySmithReady'));
    const api = Object.values(env.api.findResources('AWS::Lambda::Function', { Properties: { Environment: Match.anyValue() } }));
    expect(api).toHaveLength(1);
    expect(api[0]!['DependsOn']).toContain(guardId);
  });
});

describe('what the API calls models with', () => {
  const { staging, stacks } = synth();
  const variables = () =>
    (Object.values(staging.api.findResources('AWS::Lambda::Function')).find((f) => JSON.stringify(f).includes('CHAT_ENVIRONMENT')) as {
      Properties: { Environment: { Variables: Record<string, unknown> }; Timeout: number; MemorySize: number };
    }).Properties;

  it('runs a run of fifteen minutes at most', () => {
    expect(variables().Timeout).toBe(900);
  });

  it('declares the guardrail, with content filters on both sides and the prompt attack on the input', () => {
    staging.api.hasResourceProperties('AWS::Bedrock::Guardrail', {
      Name: 'memorysmith-chat-staging',
      ContentPolicyConfig: {
        FiltersConfig: Match.arrayWith([
          { Type: 'HATE', InputStrength: 'MEDIUM', OutputStrength: 'MEDIUM' },
          { Type: 'PROMPT_ATTACK', InputStrength: 'HIGH', OutputStrength: 'NONE' },
        ]),
      },
    });
    staging.api.resourceCountIs('AWS::Bedrock::GuardrailVersion', 1);
  });

  it('gives the function the guardrail, as an id and a version, and may apply only it (INV-10)', () => {
    const vars = variables().Environment.Variables;
    expect(JSON.stringify(vars['GUARDRAIL_ID'])).toContain('GuardrailId');
    expect(JSON.stringify(vars['GUARDRAIL_VERSION'])).toContain('GuardrailVersion');
    staging.api.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Action: 'bedrock:ApplyGuardrail' })]) },
    });
  });

  it('may read the subscriptions, which only the owner writes (RN-SUB-001)', () => {
    const statements = Object.values(staging.api.findResources('AWS::IAM::Policy')).flatMap(
      (policy) => (policy as { Properties: { PolicyDocument: { Statement: { Action: string | string[]; Resource: unknown }[] } } }).Properties.PolicyDocument.Statement,
    );
    const onSubscriptions = statements.filter((statement) => JSON.stringify(statement.Resource).includes('Subscriptions'));
    expect(onSubscriptions.length).toBeGreaterThan(0);
    const actions = onSubscriptions.flatMap((statement) => [statement.Action].flat());
    expect(actions).toContain('dynamodb:GetItem');
    expect(actions.filter((action) => /Put|Update|Delete|Write/.test(action))).toEqual([]);
  });

  it('calls every model of the catalog through a profile of its own, and no other model', async () => {
    const { CATALOG } = await import('../../memorysmithapp-chat-backend/apps/api/src/domain/catalog.js');
    staging.api.resourceCountIs('AWS::Bedrock::ApplicationInferenceProfile', CATALOG.length);
    const profiles = JSON.stringify(variables().Environment.Variables['MODEL_PROFILES']);
    for (const model of CATALOG) expect(profiles).toContain(model.id);
    const statement = (Object.values(staging.api.findResources('AWS::IAM::Policy')) as { Properties: { PolicyDocument: { Statement: { Action: unknown; Resource: unknown }[] } } }[])
      .flatMap((p) => p.Properties.PolicyDocument.Statement)
      .find((s) => JSON.stringify(s.Action).includes('InvokeModelWithResponseStream'))!;
    expect(JSON.stringify(statement.Resource)).not.toContain('"*"');
    expect(stacks.environments.staging.api.dependencies.map((s) => s.stackName)).toContain('MemorysmithChatStagingData');
  });
});
