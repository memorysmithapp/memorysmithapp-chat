import { describe, expect, it } from 'vitest';
import { smokeProblems, type SurfaceAnswers } from '../commands/lib/smoke.js';

const expected = {
  environment: 'staging',
  version: '0.1.0',
  commit: 'abc1234',
  memorysmith: 'https://stg.memorysmith.app',
};
const served = (overrides: Partial<SurfaceAnswers> = {}): SurfaceAnswers => ({
  page: { status: 200, body: { ...expected } },
  api: { status: 200, body: { status: 'ok', ...expected }, version: '0.1.0' },
  ...overrides,
});

describe('the smoke of a delivery', () => {
  it('passes when both surfaces serve what was delivered', () => {
    expect(smokeProblems(expected, served())).toEqual([]);
  });

  it('names a surface that does not answer', () => {
    expect(smokeProblems(expected, served({ api: { status: 403, body: null, version: null } }))).toEqual([
      '/api/health answered 403.',
    ]);
  });

  it('names the previous release still served', () => {
    expect(smokeProblems(expected, served({ page: { status: 200, body: { ...expected, commit: 'old0000' } } }))).toEqual([
      '/config.json says commit "old0000", not "abc1234".',
    ]);
  });

  it('names an API paired with another MemorySmith', () => {
    const body = { status: 'ok', ...expected, memorysmith: 'https://memorysmith.app' };
    expect(smokeProblems(expected, served({ api: { status: 200, body, version: '0.1.0' } }))).toEqual([
      '/api/health says memorysmith "https://memorysmith.app", not "https://stg.memorysmith.app".',
    ]);
  });

  it('names a missing version header', () => {
    expect(smokeProblems(expected, served({ api: { status: 200, body: { ...expected }, version: null } }))).toEqual([
      '/api/health carries the version header null.',
    ]);
  });

  it('names a client metadata document that does not name its own URL', () => {
    const withOrigin = { ...expected, chatOrigin: 'https://chat.stg.memorysmith.app' };
    const url = 'https://chat.stg.memorysmith.app/api/oauth/client.json';
    expect(smokeProblems(withOrigin, served({ client: { status: 200, body: { client_id: url } } }))).toEqual([]);
    expect(smokeProblems(withOrigin, served({ client: { status: 200, body: { client_id: 'https://other' } } }))).toEqual([
      '/api/oauth/client.json names the client "https://other", not its own URL.',
    ]);
  });
});
