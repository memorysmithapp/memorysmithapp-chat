import { describe, expect, it } from 'vitest';
import { ModelError } from './bedrock/model.js';
import { NOT_KEPT_TEXT } from './run/context.js';
import { DELEGATE_TOOL, normalize } from './run/loop.js';
import { answer, eventsOf, FakeMcp, ScriptedModel, subscriptionOf, toolUse, usage, world } from './test-support.js';

type Body = Record<string, Record<string, unknown>>;

async function conversationIn(w: Awaited<ReturnType<typeof world>>, json: Record<string, unknown> = {}) {
  const body = (await (await w.as('/api/conversations', { method: 'POST', json })).json()) as Body;
  return body['conversation']!['id'] as string;
}

async function send(w: Awaited<ReturnType<typeof world>>, id: string, text: string, model?: string) {
  const response = await w.as(`/api/conversations/${id}/messages`, { method: 'POST', json: { text, ...(model ? { model } : {}) } });
  return { response, events: await eventsOf(response) };
}

describe('a conversation with a model (RN-CHAT-001 to RN-CHAT-004)', () => {
  it('streams the answer as it is written, and keeps the history', async () => {
    const model = new ScriptedModel([
      [{ type: 'text', text: 'Hel' }, { type: 'text', text: 'lo' }, { type: 'stop', reason: 'end_turn' }, usage()],
      answer('Again'),
    ]);
    const w = await world({ model });
    const id = await conversationIn(w);
    const { response, events } = await send(w, id, 'Hi');
    expect(response.headers.get('content-type')).toMatch(/text\/event-stream/);
    expect(events.filter((e) => e.event === 'text').map((e) => e.data['text'])).toEqual(['Hel', 'lo']);
    expect(events.at(-1)!.event).toBe('done');
    await send(w, id, 'Once more');
    // The second call carries the first exchange.
    expect(model.calls[1]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const { messages, conversation } = (await (await w.as(`/api/conversations/${id}`)).json()) as { messages: unknown[]; conversation: Record<string, unknown> };
    expect(messages).toHaveLength(4);
    expect(conversation['title']).toBe('Hi');
  });

  it('calls the profile of the environment for the model chosen', async () => {
    const model = new ScriptedModel([answer('ok')]);
    const w = await world({ model });
    await send(w, await conversationIn(w), 'Hi', 'amazon.nova-micro');
    expect(model.calls[0]!.modelId).toBe('arn:aws:bedrock:us-east-1:111111111111:application-inference-profile/micro');
  });

  it('records the model, the tokens and the cost of every call (RN-USE-001)', async () => {
    const w = await world({ model: new ScriptedModel([answer('ok', [1_000_000, 100_000])]) });
    const id = await conversationIn(w);
    const { events } = await send(w, id, 'Hi');
    // Nova Lite: 1M input at US$ 0.06, 100k output at US$ 0.24 per million, and one guardrail unit.
    const expected = 0.06 + 0.024 + 0.00015;
    expect(events.find((e) => e.event === 'usage')!.data['costUsd']).toBeCloseTo(expected, 8);
    const usageReport = (await (await w.as('/api/usage')).json()) as Body;
    expect(usageReport['total']!['costUsd']).toBeCloseTo(expected, 8);
    expect(usageReport['total']!['inputTokens']).toBe(1_000_000);
    expect(usageReport['byModel']!['amazon.nova-lite']).toMatchObject({ calls: 1, outputTokens: 100_000 });
    expect((usageReport['byConversation']![id] as Record<string, number>)['costUsd']).toBeCloseTo(expected, 8);
  });

  it.each([
    ['throttled', { name: 'ThrottlingException', message: 'Too many requests' }],
    ['model_unavailable', { name: 'AccessDeniedException', message: 'is not available for this account' }],
    ['context_too_long', { name: 'ValidationException', message: 'Input is too long for requested model.' }],
  ])('says in words what failed: %s', async (code, failure) => {
    const error = Object.assign(new Error(failure.message), { name: failure.name });
    const w = await world({ model: new ScriptedModel([error]) });
    const { events } = await send(w, await conversationIn(w), 'Hi');
    const shown = events.find((e) => e.event === 'error')!.data;
    expect(shown['code']).toBe(code);
    expect(String(shown['message'])).not.toMatch(/Exception/);
  });

  it('refuses a model the subscription does not allow', async () => {
    const model = new ScriptedModel([]);
    const w = await world({ model });
    const { events } = await send(w, await conversationIn(w), 'Hi', 'amazon.nova-pro');
    expect(events.find((e) => e.event === 'error')!.data['code']).toBe('model_not_allowed');
    expect(model.calls).toHaveLength(0);
    // Refused before the run: nothing is kept, and the page gives the message back (RN-CHAT-004).
    const { messages } = (await (await w.as(`/api/conversations/${(events[0]!.data['conversation'] as Body[string])['id']}`)).json()) as { messages: unknown[] };
    expect(messages).toHaveLength(0);
  });

  it('keeps the failure of a run after the person message, and gives it to no model (RN-CHAT-004)', async () => {
    const error = Object.assign(new Error('is not available for this account'), { name: 'AccessDeniedException' });
    const model = new ScriptedModel([error, answer('ok')]);
    const w = await world({ model });
    const id = await conversationIn(w);
    const { events } = await send(w, id, 'Hi');
    const shown = events.find((e) => e.event === 'error')!.data;
    const { messages } = (await (await w.as(`/api/conversations/${id}`)).json()) as { messages: { role: string; content: { text: string }[]; meta?: Record<string, unknown> }[] };
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(messages[1]).toMatchObject({ content: [{ text: shown['message'] }], meta: { error: 'model_unavailable' } });
    await send(w, id, 'Again');
    // The next call receives both messages of the person, and not the failure.
    expect(model.calls[1]!.messages.map((m) => m.role)).toEqual(['user']);
    expect(JSON.stringify(model.calls[1]!.messages)).not.toContain(String(shown['message']));
  });
});

describe('the usage quota (RN-USE-002)', () => {
  it('refuses a call that would pass the quota before it reaches Bedrock, saying when it renews', async () => {
    const model = new ScriptedModel([answer('expensive', [10_000_000, 1_000_000])]);
    const w = await world({ model, subscriptions: [subscriptionOf({ usageQuotaUsd: 0.5 })] });
    const id = await conversationIn(w);
    await send(w, id, 'Hi');
    const { events } = await send(w, id, 'Again');
    const refusal = events.find((e) => e.event === 'error')!.data;
    expect(refusal['code']).toBe('usage_quota');
    expect(String(refusal['message'])).toMatch(/US\$ 0\.50.*renews on \d{4}-\d{2}-01/);
    expect(model.calls).toHaveLength(1);
  });

  it('caps the output of a call to what is left', async () => {
    const model = new ScriptedModel([answer('ok')]);
    const w = await world({ model, subscriptions: [subscriptionOf({ usageQuotaUsd: 0.001 })] });
    await send(w, await conversationIn(w), 'Hi');
    // US$ 0.001 at US$ 0.24 per million output tokens buys about 4,100 tokens, less what the input costs.
    expect(model.calls[0]!.maxTokens).toBeLessThan(4200);
    expect(model.calls[0]!.maxTokens).toBeGreaterThan(256);
  });
});

describe('the guardrail (RN-GRD-001, RN-GRD-002)', () => {
  it('guards the person message of the run as the input it assesses', async () => {
    const model = new ScriptedModel([answer('ok')]);
    const w = await world({ model });
    await send(w, await conversationIn(w), 'Is this safe?');
    const last = model.calls[0]!.messages.at(-1)!;
    expect(last.content).toContainEqual({ guardContent: { text: { text: 'Is this safe?' } } });
  });

  it('shows an intervention as the guardrail, not as an error of the model', async () => {
    const w = await world({
      model: new ScriptedModel([[{ type: 'text', text: 'Sorry, blocked.' }, { type: 'stop', reason: 'guardrail_intervened' }, usage()]]),
    });
    const { events } = await send(w, await conversationIn(w), 'Something unsafe');
    expect(events.find((e) => e.event === 'guardrail')!.data['message']).toBe('Sorry, blocked.');
    expect(events.find((e) => e.event === 'error')).toBeUndefined();
    expect(events.at(-1)!.data['stopReason']).toBe('guardrail');
  });

  it('calls no model without a guardrail', async () => {
    const { bedrockModelOf } = await import('./bedrock/model.js');
    let sent = 0;
    const client = { send: async () => { sent += 1; return {}; } } as never;
    const model = bedrockModelOf({ id: '', version: '' }, client);
    await expect(async () => {
      for await (const _ of model.stream({ modelId: 'm', system: [], messages: [], tools: [], maxTokens: 10 })) void _;
    }).rejects.toThrow(ModelError);
    expect(sent).toBe(0);
  });
});

describe('the MemorySmith tools (RN-MCP-001 to RN-MCP-004)', () => {
  it('offers the tools the server lists, and runs a call with the person token', async () => {
    const mcp = new FakeMcp();
    const model = new ScriptedModel([toolUse('create_note', { title: 'A' }), answer('Done')]);
    const w = await world({ model, mcp });
    const { events } = await send(w, await conversationIn(w), 'Write a note');
    expect(model.calls[0]!.tools.map((t) => t.toolSpec?.name)).toEqual(mcp.tools.map((t) => t.name));
    expect(mcp.calls.find((c) => c.name === 'create_note')!.args).toEqual({ title: 'A' });
    expect(events.find((e) => e.event === 'tool_call')!.data).toMatchObject({ name: 'create_note', input: { title: 'A' } });
    expect(events.find((e) => e.event === 'tool_result')!.data).toMatchObject({ text: 'create_note ok', isError: false });
    expect(model.calls[1]!.messages.at(-1)!.content![0]).toMatchObject({ toolResult: { toolUseId: 'tu-create_note', status: 'success' } });
  });

  it('gives a tool error to the model as a result, and the conversation goes on', async () => {
    const mcp = new FakeMcp(undefined, { create_note: () => ({ text: 'Folder not found', isError: true }) });
    const model = new ScriptedModel([toolUse('create_note', {}), answer('I could not write it.')]);
    const w = await world({ model, mcp });
    const { events } = await send(w, await conversationIn(w), 'Write');
    expect(model.calls[1]!.messages.at(-1)!.content![0]).toMatchObject({ toolResult: { status: 'error', content: [{ text: 'Folder not found' }] } });
    expect(events.at(-1)!.data['stopReason']).toBe('end_turn');
  });

  it('stops a run between tool calls when the person asks', async () => {
    let w: Awaited<ReturnType<typeof world>> | undefined;
    // The person presses stop while the first tool runs: the run's own record is the one to mark.
    const mcp = new FakeMcp(undefined, {
      create_note: async () => {
        const run = [...w!.tables.data.items.values()].find((item) => item.sk.startsWith('RUN#'))!;
        await w!.as(`/api/runs/${run.sk.slice('RUN#'.length)}/stop`, { method: 'POST' });
        return { text: 'ok', isError: false };
      },
    });
    const model = new ScriptedModel([toolUse('create_note', {}), toolUse('create_note', {}), answer('never')]);
    w = await world({ model, mcp });
    const { events } = await send(w, await conversationIn(w), 'Go');
    expect(events.at(-1)!.data['stopReason']).toBe('stopped');
    expect(model.calls).toHaveLength(1);
  });

  it('keeps no guidance, profile or skill it read', async () => {
    const model = new ScriptedModel([toolUse('get_skill', { name: 'write-notes' }), answer('ok')]);
    const w = await world({ model });
    const id = await conversationIn(w);
    await send(w, id, 'Read the skill');
    const { messages } = (await (await w.as(`/api/conversations/${id}`)).json()) as { messages: { content: Record<string, Record<string, unknown>>[] }[] };
    const kept = messages.flatMap((m) => m.content).find((b) => b['toolResult']);
    expect(JSON.stringify(kept)).toContain(NOT_KEPT_TEXT);
    // During the run, the model read it whole.
    expect(JSON.stringify(model.calls[1]!.messages)).toContain('get_skill ok');
  });
});

describe('a conversation opened inside MemorySmith (RN-CTX-001 to RN-CTX-004)', () => {
  it('puts the server instructions, whoami, the notebook, the profile and the project in order', async () => {
    const model = new ScriptedModel([answer('ok')]);
    const w = await world({ model });
    const { project } = (await (await w.as('/api/projects', { method: 'POST', json: { name: 'P', instructions: 'PROJECT RULES' } })).json()) as Body;
    const id = await conversationIn(w, { projectId: project!['id'], notebook: 'nb1', profile: 'Editor' });
    const { events } = await send(w, id, 'Hi');
    const system = String(model.calls[0]!.system[0] && 'text' in model.calls[0]!.system[0] ? model.calls[0]!.system[0].text : '');
    const order = ['MemorySmith Chat', 'MemorySmith hosts notebooks.', 'You act as ana@example.com', 'GUIDANCE', 'ROLE: an editor.', 'PROJECT RULES'];
    const positions = order.map((part) => system.indexOf(part));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(events.find((e) => e.event === 'context')!.data['sections']).toHaveLength(7);
    expect(system).not.toContain('get_skill ok');
  });

  it('names the profile in every begin_work of the conversation', async () => {
    const mcp = new FakeMcp();
    const w = await world({ model: new ScriptedModel([toolUse('begin_work', { kind: 'write-notes', description: 'x' }), answer('ok')]), mcp });
    await send(w, await conversationIn(w, { notebook: 'nb1', profile: 'Editor' }), 'Write');
    expect(mcp.calls.find((c) => c.name === 'begin_work')!.args).toMatchObject({ profile: 'Editor' });
  });

  it('reads MemorySmith again at every run, and stores none of it', async () => {
    const mcp = new FakeMcp();
    const w = await world({ model: new ScriptedModel([answer('a'), answer('b')]), mcp });
    const id = await conversationIn(w, { notebook: 'nb1' });
    await send(w, id, 'One');
    await send(w, id, 'Two');
    expect(mcp.calls.filter((c) => c.name === 'get_notebook_context')).toHaveLength(2);
    expect(JSON.stringify([...w.tables.data.items.values()])).not.toContain('GUIDANCE');
  });
});

describe('agent definitions (RN-AGT-001 to RN-AGT-004)', () => {
  const agentOf = async (w: Awaited<ReturnType<typeof world>>, json: Record<string, unknown>) =>
    ((await (await w.as('/api/agents', { method: 'POST', json })).json()) as Body)['agent'] as Record<string, unknown>;

  it('refuses a policy wider than the subscription', async () => {
    const w = await world();
    const response = await w.as('/api/agents', { method: 'POST', json: { name: 'Wide', models: ['amazon.nova-pro'] } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/does not allow the model amazon.nova-pro/) });
  });

  it('offers only the tools its policy allows, and refuses any other call', async () => {
    const mcp = new FakeMcp();
    const model = new ScriptedModel([toolUse('create_note', {}), answer('ok')]);
    const w = await world({ model, mcp });
    const agent = await agentOf(w, { name: 'Reader', models: ['amazon.nova-lite'], tools: ['whoami', 'get_notebook_context'] });
    const { events } = await send(w, await conversationIn(w, { agentId: agent['id'] }), 'Write');
    expect(model.calls[0]!.tools.map((t) => t.toolSpec?.name)).toEqual(['whoami', 'get_notebook_context']);
    expect(mcp.calls.find((c) => c.name === 'create_note')).toBeUndefined();
    expect(events.find((e) => e.event === 'tool_result')!.data).toMatchObject({ isError: true, text: expect.stringMatching(/does not allow the tool create_note/) });
    expect(events.find((e) => e.event === 'context')!.data['sections']).toContainEqual(expect.objectContaining({ source: 'policy' }));
  });

  it('refuses a model its policy excludes', async () => {
    const w = await world();
    const agent = await agentOf(w, { name: 'Lite', models: ['amazon.nova-lite'] });
    const refused = await w.as('/api/conversations', { method: 'POST', json: { agentId: agent['id'], model: 'amazon.nova-micro' } });
    expect(refused.status).toBe(403);
  });

  it('stops the conversation at its budget, saying so', async () => {
    const model = new ScriptedModel([answer('ok', [1_000_000, 0]), answer('more')]);
    const w = await world({ model });
    const agent = await agentOf(w, { name: 'Thrifty', models: ['amazon.nova-lite'], budgetUsd: 0.05 });
    const id = await conversationIn(w, { agentId: agent['id'] });
    await send(w, id, 'One');
    const { events } = await send(w, id, 'Two');
    expect(events.find((e) => e.event === 'error')!.data).toMatchObject({ code: 'agent_budget', message: expect.stringMatching(/budget of the agent "Thrifty"/) });
    expect(model.calls).toHaveLength(1);
  });
});

describe('subagents (RN-DEL-001 to RN-DEL-004)', () => {
  async function team(model: ScriptedModel, subagents: Record<string, unknown> = {}) {
    const w = await world({ model });
    const post = async (json: Record<string, unknown>) =>
      ((await (await w.as('/api/agents', { method: 'POST', json })).json()) as Body)['agent'] as Record<string, unknown>;
    const reader = await post({ name: 'Reader', description: 'Reads cheaply', models: ['amazon.nova-micro'] });
    const lead = await post({
      name: 'Lead',
      models: ['amazon.nova-lite'],
      subagents: { agents: [reader['id']], maxDepth: 1, maxConcurrent: 2, budgetUsd: 1, ...subagents },
    });
    return { w, reader, lead };
  }

  it('runs a delegation on a model the policy allows, and counts it', async () => {
    const model = new ScriptedModel([
      toolUse(DELEGATE_TOOL, { agent: 'Reader', task: 'Summarize the notebook' }),
      answer('The summary is X'),
      answer('Done: X'),
    ]);
    const { w, lead } = await team(model);
    const { events } = await send(w, await conversationIn(w, { agentId: lead['id'] }), 'Summarize');
    expect(model.calls[0]!.tools.map((t) => t.toolSpec?.name)).toContain(DELEGATE_TOOL);
    expect(model.calls[1]!.modelId).toMatch(/micro$/);
    expect(model.calls[1]!.messages[0]!.content).toEqual([{ text: 'Summarize the notebook' }]);
    expect(events.find((e) => e.event === 'delegation')!.data).toMatchObject({ agent: 'Reader', model: 'amazon.nova-micro', depth: 1 });
    expect(events.find((e) => e.event === 'tool_result' && e.data['depth'] === 0)!.data).toMatchObject({ text: 'The summary is X', isError: false });
    const report = (await (await w.as('/api/usage')).json()) as Body;
    expect(report['byModel']!['amazon.nova-micro']).toMatchObject({ calls: 1 });
  });

  it('gives a refused delegation to the model as a tool error', async () => {
    const model = new ScriptedModel([toolUse(DELEGATE_TOOL, { agent: 'Stranger', task: 'x' }), answer('ok')]);
    const { w, lead } = await team(model);
    const { events } = await send(w, await conversationIn(w, { agentId: lead['id'] }), 'Go');
    expect(events.find((e) => e.event === 'tool_result')!.data).toMatchObject({ isError: true, text: expect.stringMatching(/does not allow delegating to "Stranger"/) });
    expect(model.calls).toHaveLength(2);
  });

  it('refuses more delegations at once than the policy allows', async () => {
    const model = new ScriptedModel([
      [
        { type: 'toolUse', toolUseId: 'a', name: DELEGATE_TOOL, input: { agent: 'Reader', task: '1' } },
        { type: 'toolUse', toolUseId: 'b', name: DELEGATE_TOOL, input: { agent: 'Reader', task: '2' } },
        { type: 'stop', reason: 'tool_use' },
        usage(),
      ],
      answer('one'),
      answer('done'),
    ]);
    const { w, lead } = await team(model, { maxConcurrent: 1 });
    const { events } = await send(w, await conversationIn(w, { agentId: lead['id'] }), 'Go');
    const results = events.filter((e) => e.event === 'tool_result' && e.data['depth'] === 0).map((e) => e.data['isError']);
    expect(results.sort()).toEqual([false, true]);
  });

  it('offers no delegation beyond the depth of the policy', async () => {
    const model = new ScriptedModel([toolUse(DELEGATE_TOOL, { agent: 'Reader', task: 'x' }), answer('sub'), answer('done')]);
    const { w, lead } = await team(model);
    await send(w, await conversationIn(w, { agentId: lead['id'] }), 'Go');
    expect(model.calls[1]!.tools.map((t) => t.toolSpec?.name)).not.toContain(DELEGATE_TOOL);
  });
});

describe('the history Converse receives', () => {
  it('answers a tool use left without a result, and merges two messages of one role', () => {
    const messages = normalize([
      { role: 'user', content: [{ text: 'a' }] },
      { role: 'assistant', content: [{ toolUse: { toolUseId: 't1', name: 'x', input: {} } }] },
      { role: 'user', content: [{ text: 'b' }] },
      { role: 'user', content: [{ text: 'c' }] },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[2]!.content![0]).toMatchObject({ toolResult: { toolUseId: 't1', status: 'error' } });
    expect(messages[2]!.content).toHaveLength(3);
  });
});
