import { describe, expect, it } from 'vitest';
import { accountStackId, environmentOf, stackId } from '../config/environment.js';
import { context } from './stacks.js';

const reader = (overrides: Record<string, Record<string, unknown>> = {}) => ({
  tryGetContext: (key: string): unknown =>
    key === 'environments'
      ? {
          staging: { ...context.environments.staging, ...overrides['staging'] },
          production: { ...context.environments.production, ...overrides['production'] },
        }
      : (context as Record<string, unknown>)[key],
});

describe('the environments of the chat', () => {
  it('pair staging with MemorySmith staging, on chat.stg.memorysmith.app', () => {
    expect(environmentOf(reader(), 'staging')).toMatchObject({
      name: 'staging',
      account: '364362227104',
      region: 'us-east-1',
      domainName: 'chat.stg.memorysmith.app',
      hostedZoneName: 'stg.memorysmith.app',
      memorysmith: 'https://stg.memorysmith.app',
    });
  });

  it('pair production with MemorySmith production, on chat.memorysmith.app', () => {
    expect(environmentOf(reader(), 'production')).toMatchObject({
      name: 'production',
      domainName: 'chat.memorysmith.app',
      hostedZoneName: 'memorysmith.app',
      memorysmith: 'https://memorysmith.app',
    });
  });

  it('refuse a staging that names MemorySmith production', () => {
    expect(() => environmentOf(reader({ staging: { memorysmith: 'https://memorysmith.app' } }), 'staging')).toThrow(
      'The staging of the chat pairs with the staging of MemorySmith, not with memorysmith.app.',
    );
  });

  it('refuse a production that names another MemorySmith', () => {
    expect(() =>
      environmentOf(reader({ production: { memorysmith: 'https://stg.memorysmith.app' } }), 'production'),
    ).toThrow('The production of the chat pairs with MemorySmith production, not with stg.memorysmith.app.');
  });

  it.each(['http://stg.memorysmith.app', 'https://stg.memorysmith.app/mcp', 'stg.memorysmith.app'])(
    'refuse %s as an origin',
    (memorysmith) => {
      expect(() => environmentOf(reader({ staging: { memorysmith } }), 'staging')).toThrow('must be an https origin');
    },
  );

  it('name their stacks apart from those of MemorySmith and its website', () => {
    expect(stackId('staging', 'Api')).toBe('MemorysmithChatStagingApi');
    expect(stackId('production', 'Hosting')).toBe('MemorysmithChatProductionHosting');
    expect(accountStackId('GithubDelivery')).toBe('MemorysmithChatGithubDelivery');
  });

  it('refuse to sign in through another MemorySmith than the environment pairs with', () => {
    expect(() => environmentOf(reader({ staging: { memorysmithMcp: 'https://mcp.memorysmith.app' } }), 'staging')).toThrow(
      'signs in through https://mcp.stg.memorysmith.app',
    );
  });

  it('refuse a user pool of another region', () => {
    expect(() => environmentOf(reader({ staging: { memorysmithUserPoolId: 'eu-west-1_abc' } }), 'staging')).toThrow('is not a user pool of us-east-1');
  });
});
