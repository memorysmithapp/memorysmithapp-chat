/**
 * What the bill can tell apart: the tags the account groups its cost by, on
 * every stack, and a log group of its own, tagged and expiring, for every
 * function the stacks create.
 */

import type { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { fakeDist, synth } from './stacks.js';

type Resource = { Properties?: Record<string, unknown> };
const resourcesOf = (template: Template, type: string): Resource[] =>
  Object.values(template.findResources(type)) as Resource[];
const tagsOf = (resource: Resource): unknown =>
  resource.Properties?.['Tags'] ??
  (resource.Properties?.['DistributionConfig'] as Record<string, unknown> | undefined)?.['Tags'];

describe('the cost of the chat', () => {
  const { staging, production } = synth({ dist: fakeDist() });

  it.each([
    ['staging', staging],
    ['production', production],
  ] as const)('is counted under memorysmith-chat and %s', (name, env) => {
    const expected = [
      { Key: 'app:project', Value: 'memorysmith-chat' },
      { Key: 'app:environment', Value: name },
      { Key: 'app:version', Value: '0.1.0' },
      { Key: 'deploy:sha', Value: 'abc1234' },
    ];
    for (const [template, type] of [
      [env.api, 'AWS::Lambda::Function'],
      [env.api, 'AWS::Bedrock::ApplicationInferenceProfile'],
      [env.api, 'AWS::Bedrock::Guardrail'],
      [env.data, 'AWS::DynamoDB::Table'],
      [env.data, 'AWS::S3::Bucket'],
      [env.hosting, 'AWS::S3::Bucket'],
      [env.hosting, 'AWS::CloudFront::Distribution'],
      [env.release, 'AWS::Lambda::Function'],
    ] as const) {
      const resources = resourcesOf(template, type);
      expect(resources.length).toBeGreaterThan(0);
      for (const resource of resources) expect(tagsOf(resource)).toEqual(expect.arrayContaining(expected));
    }
  });

  it('keeps every log group a month, tagged: the API and its guard, the emptying of the buckets, the release', () => {
    for (const [template, count] of [[staging.api, 2], [staging.hosting, 1], [staging.release, 1], [staging.data, 1], [production.data, 0]] as const) {
      const groups = resourcesOf(template, 'AWS::Logs::LogGroup');
      expect(groups).toHaveLength(count);
      for (const group of groups) {
        expect(group.Properties?.['RetentionInDays']).toBe(30);
        expect(group.Properties?.['Tags']).toEqual(
          expect.arrayContaining([{ Key: 'app:project', Value: 'memorysmith-chat' }]),
        );
      }
    }
  });
});
