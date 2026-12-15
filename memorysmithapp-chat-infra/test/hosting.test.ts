import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { synth } from './stacks.js';

describe('the hosting of an environment', () => {
  const { staging, production } = synth();

  it.each([
    ['staging', staging, 'chat.stg.memorysmith.app', 'Z06912272TWHWGY4RS3AP'],
    ['production', production, 'chat.memorysmith.app', 'Z1003210YHFJUFXNHOVX'],
  ] as const)('answers %s on its own host, in the zone cdk.json names for it', (_name, env, host, zone) => {
    env.hosting.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({ Aliases: [host] }),
    });
    env.hosting.hasResourceProperties('AWS::CertificateManager::Certificate', { DomainName: host });
    env.hosting.resourcePropertiesCountIs('AWS::Route53::RecordSet', { Name: `${host}.`, HostedZoneId: zone }, 2);
  });

  it('sends /api/* to the function URL, signed and never cached', () => {
    const [distribution] = Object.values(staging.hosting.findResources('AWS::CloudFront::Distribution')) as Array<{
      Properties: { DistributionConfig: { CacheBehaviors: Array<Record<string, unknown>>; Origins: Array<Record<string, unknown>> } };
    }>;
    const config = distribution!.Properties.DistributionConfig;
    expect(config.CacheBehaviors).toHaveLength(1);
    const api = config.CacheBehaviors[0]!;
    expect(api['PathPattern']).toBe('/api/*');
    expect(api['CachePolicyId']).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad'); // CachingDisabled
    expect(api['OriginRequestPolicyId']).toBe('b689b0a8-53d0-40ab-baf2-68738e2966ac'); // AllViewerExceptHostHeader
    const origin = config.Origins.find((o) => o['Id'] === api['TargetOriginId'])!;
    expect(origin['OriginAccessControlId']).toBeDefined();
    staging.hosting.hasResourceProperties('AWS::CloudFront::OriginAccessControl', {
      OriginAccessControlConfig: Match.objectLike({ OriginAccessControlOriginType: 'lambda', SigningBehavior: 'always' }),
    });
  });

  it('lets only its distribution invoke the function', () => {
    for (const action of ['lambda:InvokeFunctionUrl', 'lambda:InvokeFunction']) {
      staging.hosting.hasResourceProperties('AWS::Lambda::Permission', {
        Action: action,
        Principal: 'cloudfront.amazonaws.com',
        SourceArn: Match.anyValue(),
      });
    }
  });

  it('keeps its bucket private', () => {
    staging.hosting.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });
});
