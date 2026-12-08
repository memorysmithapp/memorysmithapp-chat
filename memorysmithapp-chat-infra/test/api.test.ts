import { Match } from 'aws-cdk-lib/assertions';
import { describe, it } from 'vitest';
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
});
