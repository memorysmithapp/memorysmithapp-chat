import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { synth } from './stacks.js';

describe('the role that delivers an environment of the chat', () => {
  const environments = synth();
  const cases = [
    ['staging', environments.staging.delivery, '861659142587'],
    ['production', environments.production.delivery, '364362227104'],
  ] as const;

  it.each(cases)('the %s role is assumed only by this repository, in the GitHub environment of that name', (name, delivery) => {
    delivery.resourceCountIs('AWS::IAM::Role', 1);
    delivery.hasResourceProperties('AWS::IAM::Role', {
      RoleName: `memorysmith-chat-github-${name}`,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Principal: { Federated: { Ref: Match.stringLikeRegexp('^GithubProvider') } },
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

  it.each(cases)("the %s stack declares its account's GitHub OIDC provider, natively (#31)", (_name, delivery) => {
    delivery.resourceCountIs('AWS::IAM::OIDCProvider', 1);
    delivery.resourceCountIs('Custom::AWSCDKOpenIdConnectProvider', 0);
    delivery.hasResourceProperties('AWS::IAM::OIDCProvider', {
      Url: 'https://token.actions.githubusercontent.com',
      ClientIdList: ['sts.amazonaws.com'],
    });
  });

  it.each(cases)('the %s role may only assume the roles cdk bootstrap created in its own account', (_name, delivery, account) => {
    const policies = Object.values(delivery.findResources('AWS::IAM::Policy'));
    expect(policies).toHaveLength(1);
    expect(policies[0]!['Properties']?.['PolicyDocument']?.['Statement']).toEqual([
      { Effect: 'Allow', Action: 'sts:AssumeRole', Resource: `arn:aws:iam::${account}:role/cdk-hnb659fds-*` },
    ]);
  });
});
