import { describe, expect, it } from 'vitest';
import { synth } from './stacks.js';

describe('what an environment keeps', () => {
  const { staging, production } = synth();

  it('holds three tables keyed by pk and sk, paid per request', () => {
    staging.data.resourceCountIs('AWS::DynamoDB::Table', 3);
    for (const table of Object.values(staging.data.findResources('AWS::DynamoDB::Table')) as { Properties: Record<string, unknown> }[]) {
      expect(table.Properties['KeySchema']).toEqual([
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ]);
      expect(table.Properties['BillingMode']).toBe('PAY_PER_REQUEST');
    }
  });

  it('keeps what people wrote in production, even when the stack is deleted, and rebuilds staging', () => {
    const policies = (template: typeof staging.data) =>
      (Object.values(template.findResources('AWS::DynamoDB::Table')) as { DeletionPolicy: string; Properties: Record<string, unknown> }[]).map((t) => t.DeletionPolicy);
    expect(policies(production.data).filter((p) => p === 'Retain')).toHaveLength(2);
    expect(policies(staging.data).every((p) => p === 'Delete')).toBe(true);
    production.data.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain' });
    staging.data.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Delete' });
    production.data.hasResourceProperties('AWS::DynamoDB::Table', {
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      DeletionProtectionEnabled: true,
    });
  });

  it('accepts uploads from the chat of its environment only, and nothing public', () => {
    staging.data.hasResourceProperties('AWS::S3::Bucket', {
      CorsConfiguration: { CorsRules: [{ AllowedOrigins: ['https://chat.stg.memorysmith.app'], AllowedMethods: ['POST'], AllowedHeaders: ['*'], MaxAge: 3600 }] },
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
    });
  });

  it('says where its resources are, for the tools of the owner', () => {
    for (const output of ['SessionsTable', 'SubscriptionsTable', 'DataTable', 'AttachmentsBucket', 'MemorySmithUserPoolId']) {
      expect(Object.keys(staging.data.findOutputs(output))).toHaveLength(1);
    }
    staging.data.hasOutput('MemorySmithUserPoolId', { Value: 'us-east-1_vuvmTjTHg' });
  });
});
