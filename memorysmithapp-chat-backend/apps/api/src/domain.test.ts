import { describe, expect, it } from 'vitest';
import { guardrailUnitsOf, modelErrorOf } from './bedrock/model.js';
import { CATALOG, costOf, modelOf } from './domain/catalog.js';
import { bytesOf, sizeOf } from './domain/subscription.js';
import { allowanceOf, monthOf, renewalOf } from './domain/usage.js';
import { mcpOf } from './mcp/client.js';

describe('the catalog', () => {
  it('names each model once, with a price', () => {
    expect(new Set(CATALOG.map((m) => m.id)).size).toBe(CATALOG.length);
    for (const model of CATALOG) expect(model.price.output).toBeGreaterThan(0);
  });

  it('costs a call by its tokens and guardrail units', () => {
    const micro = modelOf('amazon.nova-micro')!;
    expect(costOf(micro, { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 0 }, 1000)).toBeCloseTo(
      0.035 + 0.14 + 0.00875 + 0.15,
      8,
    );
  });
});

describe('the quota', () => {
  const lite = modelOf('amazon.nova-lite')!;

  it('renews on the first day of the next month, UTC', () => {
    expect(monthOf(new Date('2026-12-31T23:59:00Z'))).toBe('2026-12');
    expect(renewalOf(new Date('2026-12-31T23:59:00Z'))).toBe('2027-01-01');
  });

  it('allows the output what is left can buy, up to the model', () => {
    expect(allowanceOf(lite, 100, 4000)).toEqual({ ok: true, maxTokens: lite.maxOutputTokens });
    const capped = allowanceOf(lite, 0.001, 0);
    expect(capped.ok && capped.maxTokens).toBe(4166);
  });

  it('refuses when nothing, or too little, is left', () => {
    expect(allowanceOf(lite, 0, 10).ok).toBe(false);
    expect(allowanceOf(lite, 0.00001, 0).ok).toBe(false);
  });
});

describe('sizes', () => {
  it('reads and writes sizes', () => {
    expect(bytesOf('1GB')).toBe(1024 ** 3);
    expect(bytesOf('500 mb')).toBe(500 * 1024 ** 2);
    expect(() => bytesOf('a lot')).toThrow();
    expect(sizeOf(1536)).toBe('1.5KB');
  });
});

describe('what Bedrock answers', () => {
  it('counts the priced units of the guardrail in a trace', () => {
    const trace = {
      guardrail: {
        inputAssessment: { g: { invocationMetrics: { usage: { contentPolicyUnits: 2, topicPolicyUnits: 0, wordPolicyUnits: 5 } } } },
        outputAssessments: { g: [{ invocationMetrics: { usage: { contentPolicyUnits: 3 } } }] },
      },
    };
    expect(guardrailUnitsOf(trace)).toBe(5);
    expect(guardrailUnitsOf(undefined)).toBe(0);
  });

  it('words the failures of a model', () => {
    expect(modelErrorOf(Object.assign(new Error('Model use case details have not been submitted'), { name: 'ResourceNotFoundException' })).code).toBe('model_unavailable');
    expect(modelErrorOf(Object.assign(new Error('boom'), { name: 'ServiceUnavailableException' })).code).toBe('unavailable');
    expect(modelErrorOf(new Error('odd')).code).toBe('model_error');
  });
});

describe('the MCP client', () => {
  const server = (pages: Record<string, unknown>[], status = 200) => {
    const requests: Record<string, unknown>[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      requests.push({ ...request, authorization: (init.headers as Record<string, string>)['authorization'] });
      const result =
        request['method'] === 'initialize'
          ? { instructions: 'Read first.' }
          : request['method'] === 'tools/list'
            ? pages.shift()
            : { content: [{ type: 'text', text: 'called' }] };
      const body = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: request['id'], result })}\n\n`;
      return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch;
    return { fetchImpl, requests };
  };

  it('reads the instructions and every page of tools, with the person token', async () => {
    const { fetchImpl, requests } = server([
      { tools: [{ name: 'a', description: 'A', inputSchema: { type: 'object' } }], nextCursor: 'p2' },
      { tools: [{ name: 'b', description: 'B', inputSchema: { type: 'object' } }] },
    ]);
    const session = await mcpOf('https://mcp.example', fetchImpl).open('token-1');
    expect(session.instructions).toBe('Read first.');
    expect(session.tools.map((t) => t.name)).toEqual(['a', 'b']);
    expect(await session.call('a', {})).toEqual({ text: 'called', isError: false });
    expect(requests.every((r) => r['authorization'] === 'Bearer token-1')).toBe(true);
  });

  it('says to sign in again when MemorySmith refuses the token', async () => {
    const { fetchImpl } = server([], 401);
    await expect(mcpOf('https://mcp.example', fetchImpl).open('expired')).rejects.toThrow(/sign in again/);
  });
});
