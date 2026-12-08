import { describe, expect, it } from 'vitest';
import { decide } from '../guard/handler.js';
import { memorysmithProblems, type Fetch } from '../guard/memorysmith-ready.js';

type Route = { status: number; body?: unknown; headers?: Record<string, string> };

/** A MemorySmith as it answers today (observed on 2026-12-08), with any surface overridden. */
function memorysmith(environment: string, zone: string, overrides: Record<string, Route | Error> = {}): Fetch {
  const routes: Record<string, Route | Error> = {
    [`GET https://${zone}/config.json`]: {
      status: 200,
      body: { environment, apiOrigin: `https://api.${zone}`, connectorOrigin: `https://mcp.${zone}` },
    },
    [`GET https://api.${zone}/health`]: { status: 200, body: { status: 'ok', environment, version: '0.26.1' } },
    [`POST https://mcp.${zone}/mcp`]: {
      status: 401,
      headers: {
        'www-authenticate': `Bearer resource_metadata="https://mcp.${zone}/.well-known/oauth-protected-resource"`,
        'x-memorysmith-environment': environment,
      },
    },
    ...overrides,
  };
  return async (url, init) => {
    const route = routes[`${init?.method ?? 'GET'} ${url}`];
    if (!route) return new Response('', { status: 404 });
    if (route instanceof Error) throw route;
    return new Response(route.body === undefined ? '' : JSON.stringify(route.body), {
      status: route.status,
      headers: route.headers ?? {},
    });
  };
}

describe('whether MemorySmith is serving an environment', () => {
  it('passes when its page, its API and its connector answer for that environment', async () => {
    expect(await memorysmithProblems('staging', 'https://stg.memorysmith.app', memorysmith('staging', 'stg.memorysmith.app'))).toEqual([]);
    expect(await memorysmithProblems('production', 'https://memorysmith.app', memorysmith('production', 'memorysmith.app'))).toEqual([]);
  });

  it('fails when nothing answers', async () => {
    const down = memorysmith('staging', 'stg.memorysmith.app', {
      'GET https://stg.memorysmith.app/config.json': new Error('getaddrinfo ENOTFOUND'),
    });
    expect(await memorysmithProblems('staging', 'https://stg.memorysmith.app', down)).toEqual([
      'MemorySmith staging is not serving: https://stg.memorysmith.app/config.json could not be reached (getaddrinfo ENOTFOUND).',
    ]);
  });

  it('fails when the page names another environment', async () => {
    const other = memorysmith('production', 'stg.memorysmith.app');
    expect(await memorysmithProblems('staging', 'https://stg.memorysmith.app', other)).toEqual([
      'https://stg.memorysmith.app/config.json names the environment "production", not staging.',
    ]);
  });

  it('fails when the API is down', async () => {
    const fetchImpl = memorysmith('staging', 'stg.memorysmith.app', { 'GET https://api.stg.memorysmith.app/health': { status: 503 } });
    expect(await memorysmithProblems('staging', 'https://stg.memorysmith.app', fetchImpl)).toEqual([
      'https://api.stg.memorysmith.app/health answered 503.',
    ]);
  });

  it('fails when the connector does not ask for a token', async () => {
    const fetchImpl = memorysmith('staging', 'stg.memorysmith.app', { 'POST https://mcp.stg.memorysmith.app/mcp': { status: 502 } });
    expect(await memorysmithProblems('staging', 'https://stg.memorysmith.app', fetchImpl)).toEqual([
      'https://mcp.stg.memorysmith.app/mcp answered 502 without the OAuth challenge.',
    ]);
  });

  it('refuses an API or a connector outside the zone of the origin', async () => {
    const fetchImpl = memorysmith('staging', 'stg.memorysmith.app', {
      'GET https://stg.memorysmith.app/config.json': {
        status: 200,
        body: { environment: 'staging', apiOrigin: 'https://api.memorysmith.app', connectorOrigin: 'https://mcp.stg.memorysmith.app' },
      },
    });
    expect(await memorysmithProblems('staging', 'https://stg.memorysmith.app', fetchImpl)).toEqual([
      'https://stg.memorysmith.app/config.json names no API under stg.memorysmith.app.',
    ]);
  });
});

describe('the custom resource that guards a deploy', () => {
  const event = (RequestType: 'Create' | 'Update' | 'Delete') => ({
    RequestType,
    ResponseURL: 'https://cloudformation.example/response',
    StackId: 'stack',
    RequestId: 'request',
    LogicalResourceId: 'MemorySmithReady',
    ResourceProperties: { Environment: 'staging', MemorySmith: 'https://stg.memorysmith.app' },
  });

  it.each(['Create', 'Update'] as const)('fails the deploy on %s when MemorySmith is not serving', async (type) => {
    const decision = await decide(event(type), async () => ['https://api.stg.memorysmith.app/health answered 503.']);
    expect(decision).toEqual({
      status: 'FAILED',
      reason: 'The chat is not deployed where MemorySmith is not: https://api.stg.memorysmith.app/health answered 503.',
    });
  });

  it('lets the deploy go on when MemorySmith is serving', async () => {
    expect((await decide(event('Update'), async () => [])).status).toBe('SUCCESS');
  });

  it('never holds a delete', async () => {
    expect((await decide(event('Delete'), async () => ['down'])).status).toBe('SUCCESS');
  });

  it('fails when the check itself breaks', async () => {
    const decision = await decide(event('Create'), async () => {
      throw new Error('boom');
    });
    expect(decision).toEqual({ status: 'FAILED', reason: 'The check of MemorySmith failed: boom' });
  });
});
