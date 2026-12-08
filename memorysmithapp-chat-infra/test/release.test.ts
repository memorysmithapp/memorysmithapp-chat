import { describe, expect, it } from 'vitest';
import { pageConfigOf } from '../stacks/release.stack.js';
import { fakeDist, synth } from './stacks.js';

describe('the release of an environment', () => {
  it('tells the page its environment, version, commit and MemorySmith', () => {
    const { stacks } = synth();
    const environment = { name: 'staging', memorysmith: 'https://stg.memorysmith.app' } as const;
    expect(pageConfigOf(environment as never, { version: '0.1.0', commit: 'abc1234' })).toEqual({
      environment: 'staging',
      version: '0.1.0',
      commit: 'abc1234',
      memorysmith: 'https://stg.memorysmith.app',
    });
    expect(stacks.environments.staging.release.stackName).toBe('MemorysmithChatStagingRelease');
  });

  it('publishes the configuration alone when nothing was built, and the build beside it otherwise', () => {
    synth({ dist: '/nonexistent' }).staging.release.resourceCountIs('Custom::CDKBucketDeployment', 1);
    synth({ dist: fakeDist() }).staging.release.resourceCountIs('Custom::CDKBucketDeployment', 2);
  });

  it('caches the hashed assets forever and revalidates the entry and the configuration', () => {
    const { release } = synth({ dist: fakeDist() }).staging;
    release.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: { 'cache-control': 'public, max-age=31536000, immutable' },
    });
    release.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: { 'cache-control': 'no-cache, must-revalidate' },
      DistributionPaths: ['/*'],
    });
  });
});
