import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { synth } from './stacks.js';

describe('the roles that deliver the chat', () => {
  const { delivery } = synth();

  it.each(['staging', 'production'])('the %s role is assumed only by this repository, in the GitHub environment of that name', (name) => {
    delivery.hasResourceProperties('AWS::IAM::Role', {
      RoleName: `memorysmith-chat-github-${name}`,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': `repo:memorysmithapp@311768902/memorysmithapp-chat@1488562676:environment:${name}`,
              },
            },
          }),
        ],
      },
    });
  });

  it("trusts the account's existing provider, and creates none", () => {
    delivery.resourceCountIs('AWS::IAM::OIDCProvider', 0);
    delivery.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 0);
  });

  it('may only assume the roles cdk bootstrap created', () => {
    const policies = Object.values(delivery.findResources('AWS::IAM::Policy'));
    expect(policies).toHaveLength(2);
    for (const policy of policies) {
      expect(policy['Properties']?.['PolicyDocument']?.['Statement']).toEqual([
        { Effect: 'Allow', Action: 'sts:AssumeRole', Resource: 'arn:aws:iam::364362227104:role/cdk-hnb659fds-*' },
      ]);
    }
  });
});
