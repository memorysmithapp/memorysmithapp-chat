import { describe, expect, it } from 'vitest';
import { argumentsOf, changed, changesOf, environmentOf, newSubscription, poolCredentialsOf, subscriptionsReport, usageReport } from './commands.js';

const usage = { costUsd: 0.5, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 3 };

describe('the commands of the owner', () => {
  it('read words and options', () => {
    expect(argumentsOf(['report', 'usage', '--environment', 'staging', '--month=2026-12', '--dry'])).toEqual({
      words: ['report', 'usage'],
      options: { environment: 'staging', month: '2026-12', dry: 'true' },
    });
  });

  it('need an environment', () => {
    expect(() => environmentOf({})).toThrow(/--environment staging/);
    expect(environmentOf({ environment: 'production' })).toBe('production');
  });

  it("read MemorySmith's user pool with the profile named, or with the command's own credentials (#31)", () => {
    expect(poolCredentialsOf({ environment: 'staging' })).toEqual({});
    expect(poolCredentialsOf({ 'memorysmith-profile': 'memorysmith-staging' })).toEqual({ profile: 'memorysmith-staging' });
    expect(() => poolCredentialsOf({ 'memorysmith-profile': 'true' })).toThrow(/--memorysmith-profile <name>/);
  });

  it('onboard only with everything a subscription grants named', () => {
    expect(() => newSubscription('p1', 'a@b.c', changesOf({ status: 'active' }))).toThrow(/--models, --storage, --usage/);
    const subscription = newSubscription('p1', 'a@b.c', changesOf({ status: 'trial', models: 'amazon.nova-lite', storage: '1GB', usage: '5' }));
    expect(subscription).toMatchObject({ status: 'trial', models: ['amazon.nova-lite'], storageQuotaBytes: 1024 ** 3, usageQuotaUsd: 5 });
    expect(subscription.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('refuse a model outside the catalog, a status that does not exist, a negative quota', () => {
    expect(() => changesOf({ models: 'gpt-9' })).toThrow(/Not in the catalog: gpt-9/);
    expect(() => changesOf({ status: 'paused' })).toThrow(/trial, active, suspended, canceled/);
    expect(() => changesOf({ usage: '-1' })).toThrow();
  });

  it('change only what is named', () => {
    const before = newSubscription('p1', 'a@b.c', changesOf({ status: 'active', models: 'amazon.nova-lite', storage: '1GB', usage: '5' }));
    const after = changed(before, changesOf({ status: 'suspended', 'subagent-depth': '3' }));
    expect(after).toMatchObject({ status: 'suspended', models: ['amazon.nova-lite'], usageQuotaUsd: 5, subagents: { maxDepth: 3, maxConcurrent: 2 } });
  });

  it('report keys and counters, never a conversation', () => {
    const subscription = newSubscription('p1', 'a@b.c', changesOf({ status: 'active', models: 'amazon.nova-lite', storage: '1GB', usage: '5' }));
    const report = subscriptionsReport([{ subscription, storageUsed: 1536, usage }], '2026-12');
    expect(report).toContain('a@b.c');
    expect(report).toContain('1.5KB/1GB');
    expect(report).toContain('$0.5000/$5');
  });

  it('report tokens and cost per subscription and per model', () => {
    const subscription = newSubscription('p1', 'a@b.c', changesOf({ status: 'active', models: 'amazon.nova-lite', storage: '1GB', usage: '5' }));
    const report = usageReport([{ subscription, total: usage, byModel: { 'amazon.nova-lite': usage } }], '2026-12');
    expect(report).toMatch(/a@b\.c\s+amazon\.nova-lite\s+3\s+1000\s+200/);
    expect(report).toContain('Estimated cost of 2026-12: $0.5000');
    expect(usageReport([], '2026-12')).toBe('No model call in 2026-12.');
  });
});
