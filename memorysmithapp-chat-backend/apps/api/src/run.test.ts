import { describe, expect, it } from 'vitest';
import { ModelError } from './bedrock/model.js';
import { NOT_KEPT_TEXT } from './run/context.js';
import { DELEGATE_TOOL, normalize } from './run/loop.js';
import { answer, eventsOf, FakeMcp, ScriptedModel, subscriptionOf, toolUse, usage, world } from './test-support.js';

type Body = Record<string, Record<string, unknown>>;

const LIMITS = { maxDepth: 1, maxConcurrent: 2, budgetUsd: 1 };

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

  it('gives Bedrock a tool use with only its id, name and input, in the run and from a kept history', async () => {
    const model = new ScriptedModel([toolUse('create_note', { title: 'A' }), answer('Done'), answer('Again')]);
    const w = await world({ model, mcp: new FakeMcp() });
    const id = await conversationIn(w);
    await send(w, id, 'Write a note');
    const uses = () => model.calls.at(-1)!.messages.flatMap((m) => (m.content ?? []).flatMap((b) => ('toolUse' in b && b.toolUse ? [b.toolUse] : [])));
    expect(uses().map((u) => Object.keys(u).sort())).toEqual([['input', 'name', 'toolUseId']]);
    // A history kept before the fix holds the stream's field; the next run reads it without it.
    const items = [...w.tables.data.items.values()] as { pk: string; sk: string; content?: Record<string, unknown>[] }[];
    const kept = items.find((item) => item.pk.endsWith(`#CONV#${id}`) && item.content?.some((b) => 'toolUse' in b))!;
    await w.tables.data.put({ ...kept, content: kept.content!.map((b) => ('toolUse' in b ? { toolUse: { ...(b['toolUse'] as object), type: 'toolUse' } } : b)) });
    await send(w, id, 'Once more');
    expect(uses().map((u) => Object.keys(u).sort())).toEqual([['input', 'name', 'toolUseId']]);
  });

  it('lists the calls of a conversation and of a month', async () => {
    const model = new ScriptedModel([toolUse('create_note', { title: 'A' }), answer('Done')]);
    const w = await world({ model, mcp: new FakeMcp() });
    const id = await conversationIn(w);
    await send(w, id, 'Write a note');
    const response = await w.as(`/api/conversations/${id}/calls`);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { calls: unknown[] }).calls).toHaveLength(2);
    expect((await w.as('/api/usage')).status).toBe(200);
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
    // The preamble, the server instructions, whoami, the notebook, its profile, working as it, the notebooks of the conversation, the project.
    expect(events.find((e) => e.event === 'context')!.data['sections']).toHaveLength(8);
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

describe("a conversation's notebooks (RN-NBK-001 to RN-NBK-003)", () => {
  const notebooks = JSON.stringify([
    { notebookId: 'nb1', name: 'Main', ownership: 'own', noteCount: 3, tags: ['work'], personalTags: [] },
    { notebookId: 'nb2', name: 'Reference', ownership: 'own', noteCount: 1, tags: [], personalTags: ['mine'] },
    { notebookId: 'nb3', name: 'Shared', ownership: 'shared', access: 'reader', noteCount: 9, tags: [], personalTags: [] },
  ]);
  const contextOf = (args: unknown) => {
    const id = (args as { notebook: string }).notebook;
    return {
      text: `GUIDANCE of ${id}\n\n1. **Decisions** \`FOLDER${id}0000000000\`: What was decided. (1 note, has TEMPLATE.md, notes ordered by name)\n2. **Loose** \`LOOSE${id}00000000000\`: Anything. (0 notes)`,
      isError: false,
    };
  };
  const mcpOf = () =>
    new FakeMcp(
      [
        ...new FakeMcp().tools,
        { name: 'read_note', description: 'Read', inputSchema: { type: 'object' }, readOnly: true },
        { name: 'create_notebook', description: 'New', inputSchema: { type: 'object' }, readOnly: false },
      ],
      {
        list_notebooks: () => ({ text: notebooks, isError: false }),
        get_notebook_context: contextOf,
        get_template: (args) => ({ text: `TEMPLATE of ${(args as { folder: string }).folder}`, isError: false }),
        list_agent_profiles: (args) => ({ text: JSON.stringify([{ name: `Profile of ${(args as { notebook: string }).notebook}` }]), isError: false }),
        get_agent_profile: (args) => ({ text: `ROLE ${(args as { name: string }).name}`, isError: false }),
      },
    );

  it('lists the notebooks as cards: description, count, tags, and whether each may be the main one', async () => {
    const w = await world({ mcp: mcpOf() });
    const { notebooks: list } = (await (await w.as('/api/memorysmith/notebooks')).json()) as { notebooks: Record<string, unknown>[] };
    expect(list.map((n) => [n['id'], n['access'], n['writable']])).toEqual([
      ['nb1', 'own', true],
      ['nb2', 'own', true],
      ['nb3', 'reader', false],
    ]);
    expect(list[0]).toMatchObject({ name: 'Main', noteCount: 3, tags: ['work'] });
    expect(list[1]).toMatchObject({ personalTags: ['mine'] });
  });

  it('chooses one main notebook and auxiliary ones in the settings, refusing a read-only main one', async () => {
    const w = await world({ mcp: mcpOf() });
    const id = await conversationIn(w);
    const put = (json: Record<string, unknown>) => w.as(`/api/conversations/${id}`, { method: 'PUT', json });
    expect((await put({ notebook: 'nb3' })).status).toBe(400);
    expect((await put({ notebook: 'nb9' })).status).toBe(400);
    const ok = await put({ notebook: 'nb1', readNotebooks: ['nb2', 'nb3', 'nb1'] });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Body)['conversation']).toMatchObject({ notebook: 'nb1', readNotebooks: ['nb2', 'nb3'] });
  });

  it('reads the context, the templates and the profiles of every notebook, the main one first', async () => {
    const mcp = mcpOf();
    const model = new ScriptedModel([answer('ok')]);
    const w = await world({ model, mcp });
    const id = await conversationIn(w, { notebook: 'nb1', profile: 'Editor', readNotebooks: ['nb2'] });
    await send(w, id, 'Hi');
    const system = String(model.calls[0]!.system[0] && 'text' in model.calls[0]!.system[0] ? model.calls[0]!.system[0].text : '');
    const order = ['GUIDANCE of nb1', 'TEMPLATE of FOLDERnb10000000000', 'ROLE Editor', 'GUIDANCE of nb2', 'TEMPLATE of FOLDERnb20000000000', 'ROLE Profile of nb2'];
    const positions = order.map((part) => system.indexOf(part));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    // Only the folders that have a template are read.
    expect(mcp.calls.filter((c) => c.name === 'get_template')).toHaveLength(2);
    expect(system).toContain('You also read the auxiliary notebooks nb2, which you never write in.');
    // The gear shows the same context without a run, and stores none of it.
    const { sections } = (await (await w.as(`/api/conversations/${id}/context`)).json()) as { sections: { notebook?: string; part?: string }[] };
    expect(sections.filter((s) => s.notebook).map((s) => `${s.notebook}:${s.part}`)).toEqual(['nb1:context', 'nb1:templates', 'nb1:profile', 'nb2:context', 'nb2:templates', 'nb2:profiles']);
    expect(JSON.stringify([...w.tables.data.items.values()])).not.toContain('GUIDANCE');
  });

  it('writes only in the main notebook, and reads only the notebooks of the conversation', async () => {
    const mcp = mcpOf();
    const model = new ScriptedModel([
      toolUse('create_note', { notebook: 'nb2', title: 'A' }, 'w-aux'),
      toolUse('read_note', { notebook: 'nb9' }, 'r-out'),
      toolUse('create_notebook', { name: 'X' }, 'w-new'),
      toolUse('begin_work', { kind: 'write-notes', description: 'x', notebooks: ['nb1'] }, 'w-main'),
      toolUse('read_note', { notebook: 'nb2' }, 'r-aux'),
      answer('done'),
    ]);
    const w = await world({ model, mcp });
    const { events } = await send(w, await conversationIn(w, { notebook: 'nb1', readNotebooks: ['nb2'] }), 'Write');
    const results = Object.fromEntries(events.filter((e) => e.event === 'tool_result').map((e) => [e.data['id'], e.data]));
    expect(results['w-aux']).toMatchObject({ isError: true });
    expect(String(results['w-aux']!['text'])).toContain('an auxiliary notebook, which it only reads');
    expect(results['r-out']).toMatchObject({ isError: true });
    expect(results['w-new']).toMatchObject({ isError: true });
    expect(results['w-main']).toMatchObject({ isError: false });
    expect(results['r-aux']).toMatchObject({ isError: false });
    expect(mcp.calls.filter((c) => ['create_note', 'create_notebook'].includes(c.name))).toHaveLength(0);
  });

  it('holds no conversation without notebooks to any', async () => {
    const mcp = mcpOf();
    const w = await world({ model: new ScriptedModel([toolUse('create_note', { notebook: 'nb2' }), answer('ok')]), mcp });
    await send(w, await conversationIn(w), 'Write');
    expect(mcp.calls.filter((c) => c.name === 'create_note')).toHaveLength(1);
  });
});

describe("a conversation's settings for Bedrock and its calls (RN-CHAT-005)", () => {
  it('sends the temperature, the stop sequences and the output ceiling it keeps', async () => {
    const model = new ScriptedModel([answer('ok')]);
    const w = await world({ model });
    const id = await conversationIn(w);
    const put = (inference: unknown) => w.as(`/api/conversations/${id}`, { method: 'PUT', json: { inference } });
    expect((await put({ temperature: 2 })).status).toBe(400);
    expect((await put({ temperature: 0.5, topP: 0.9 })).status).toBe(400);
    expect((await put({ stopSequences: ['a', 'b', 'c', 'd', 'e'] })).status).toBe(400);
    expect((await put({ temperature: 0.2, maxTokens: 300, stopSequences: ['END'] })).status).toBe(200);
    await send(w, id, 'Hi');
    expect(model.calls[0]).toMatchObject({ temperature: 0.2, maxTokens: 300, stopSequences: ['END'] });
    expect(model.calls[0]!.topP).toBeUndefined();
  });

  it('changes the model and the team, each on its own, within the subscription', async () => {
    const w = await world();
    const id = await conversationIn(w, { notebook: 'nb1', profile: 'Editor' });
    const put = (json: unknown) => w.as(`/api/conversations/${id}`, { method: 'PUT', json });
    expect((await put({ model: 'anthropic.claude-opus-5-5' })).status).toBe(403);
    const changed = (await (await put({ model: 'amazon.nova-micro' })).json()) as Body;
    expect(changed['conversation']!['model']).toBe('amazon.nova-micro');
    const { team } = (await (await w.as('/api/teams', { method: 'POST', json: { name: 'Lite', models: ['amazon.nova-lite'], delegation: LIMITS } })).json()) as Body;
    const under = (await (await put({ teamId: team!['id'] })).json()) as Body;
    // A team changes none of the conversation's own settings.
    expect(under['conversation']).toMatchObject({ teamId: team!['id'], model: 'amazon.nova-micro', notebook: 'nb1', profile: 'Editor' });
    const back = (await (await put({ teamId: null })).json()) as Body;
    expect(back['conversation']).toMatchObject({ teamId: null, model: 'amazon.nova-micro' });
  });

  it('lists each call of the conversation with what was sent and what came back, without its text', async () => {
    const model = new ScriptedModel([toolUse('create_note', {}), answer('Secret answer')]);
    const w = await world({ model });
    const id = await conversationIn(w);
    const { events } = await send(w, id, 'Secret question');
    expect(events.filter((e) => e.event === 'call')).toHaveLength(2);
    const { calls } = (await (await w.as(`/api/conversations/${id}/calls`)).json()) as { calls: Record<string, Record<string, unknown>>[] };
    expect(calls).toHaveLength(2);
    // Two calls of a test may share a millisecond, so they are found by what they were, not by their order.
    const first = calls.find((c) => c['detail']!['stopReason'] === 'tool_use')!;
    const second = calls.find((c) => c['detail']!['stopReason'] === 'end_turn')!;
    expect(first['detail']).toMatchObject({ messages: 1, tools: 8, guardrail: { id: 'guardrail-1', version: '1' } });
    expect(second['detail']).toMatchObject({ messages: 3 });
    expect(first['detail']!['sections']).toContain('MemorySmith: whoami');
    expect(JSON.stringify(calls)).not.toMatch(/Secret/);
  });
});

describe('teams (RN-AGT-001 to RN-AGT-004)', () => {
  const teamOf = async (w: Awaited<ReturnType<typeof world>>, json: Record<string, unknown>) =>
    ((await (await w.as('/api/teams', { method: 'POST', json: { delegation: LIMITS, ...json } })).json()) as Body)['team'] as Record<string, unknown>;

  it('refuses a team wider than the subscription', async () => {
    const w = await world();
    const wide = await w.as('/api/teams', { method: 'POST', json: { name: 'Wide', models: ['amazon.nova-pro'], delegation: LIMITS } });
    expect(wide.status).toBe(400);
    expect(await wide.json()).toMatchObject({ message: expect.stringMatching(/does not allow the model amazon.nova-pro/) });
    const deep = await w.as('/api/teams', { method: 'POST', json: { name: 'Deep', models: ['amazon.nova-micro'], delegation: { ...LIMITS, maxDepth: 9 } } });
    expect(deep.status).toBe(400);
    const none = await world({ subscriptions: [subscriptionOf({ subagents: { maxDepth: 0, maxConcurrent: 0 } })] });
    expect((await none.as('/api/teams', { method: 'POST', json: { name: 'None', models: ['amazon.nova-micro'], delegation: LIMITS } })).status).toBe(400);
  });

  it('is models and limits only: no notebook, no profile, no description, each model once', async () => {
    const w = await world();
    const twice = await w.as('/api/teams', { method: 'POST', json: { name: 'Twice', models: ['amazon.nova-micro', 'amazon.nova-micro'], delegation: LIMITS } });
    expect(twice.status).toBe(400);
    expect((await w.as('/api/teams', { method: 'POST', json: { name: 'Empty', models: [], delegation: LIMITS } })).status).toBe(400);
    const team = await teamOf(w, { name: 'Plain', description: 'ignored', lead: { profile: { notebook: 'nb1', name: 'X' } }, models: ['amazon.nova-micro'] });
    expect(Object.keys(team).sort()).toEqual(['budgetUsd', 'createdAt', 'delegation', 'id', 'models', 'name', 'tools', 'updatedAt']);
  });

  it('leaves out a team kept before ADR-017, with a lead and members', async () => {
    const w = await world();
    const kept = await teamOf(w, { name: 'Now', models: ['amazon.nova-micro'] });
    const [item] = [...w.tables.data.items.values()].filter((i) => i.sk === `TEAM#${kept['id']}`);
    await w.tables.data.put({ ...item!, sk: 'TEAM#old', id: 'old', models: undefined, delegation: null, lead: { profile: null, model: 'amazon.nova-lite' }, members: [] });
    const { teams } = (await (await w.as('/api/teams')).json()) as { teams: { id: string }[] };
    expect(teams.map((x) => x.id)).toEqual([kept['id']]);
    const id = await conversationIn(w);
    expect((await w.as(`/api/conversations/${id}`, { method: 'PUT', json: { teamId: 'old' } })).status).toBe(404);
  });

  it('offers only the tools it allows, and refuses any other call', async () => {
    const mcp = new FakeMcp();
    const model = new ScriptedModel([toolUse('create_note', {}), answer('ok')]);
    const w = await world({ model, mcp });
    const team = await teamOf(w, { name: 'Reader', models: ['amazon.nova-micro'], tools: ['whoami', 'get_notebook_context'] });
    const { events } = await send(w, await conversationIn(w, { teamId: team['id'] }), 'Write');
    expect(model.calls[0]!.tools.map((t) => t.toolSpec?.name)).toEqual(['whoami', 'get_notebook_context', DELEGATE_TOOL]);
    expect(mcp.calls.find((c) => c.name === 'create_note')).toBeUndefined();
    expect(events.find((e) => e.event === 'tool_result')!.data).toMatchObject({ isError: true, text: expect.stringMatching(/team "Reader" does not allow the tool create_note/) });
    expect(events.find((e) => e.event === 'context')!.data['sections']).toContainEqual(expect.objectContaining({ source: 'policy', title: 'The team Reader' }));
  });

  it('leaves the conversation its own model, notebook and profile', async () => {
    const model = new ScriptedModel([answer('ok')]);
    const mcp = new FakeMcp();
    const w = await world({ model, mcp });
    const team = await teamOf(w, { name: 'Lite', models: ['amazon.nova-lite'] });
    const created = (await (await w.as('/api/conversations', { method: 'POST', json: { teamId: team['id'], model: 'amazon.nova-micro', notebook: 'nb1', profile: 'Editor' } })).json()) as Body;
    expect(created['conversation']).toMatchObject({ model: 'amazon.nova-micro', notebook: 'nb1', profile: 'Editor' });
    await send(w, created['conversation']!['id'] as string, 'Hi');
    expect(model.calls[0]!.modelId).toMatch(/micro$/);
    expect(mcp.calls).toContainEqual({ name: 'get_agent_profile', args: { notebook: 'nb1', name: 'Editor' } });
  });

  it('stops the conversation at its budget, saying so', async () => {
    const model = new ScriptedModel([answer('ok', [1_000_000, 0]), answer('more')]);
    const w = await world({ model });
    const team = await teamOf(w, { name: 'Thrifty', models: ['amazon.nova-micro'], budgetUsd: 0.05 });
    const id = await conversationIn(w, { teamId: team['id'], model: 'amazon.nova-lite' });
    await send(w, id, 'One');
    const { events } = await send(w, id, 'Two');
    expect(events.find((e) => e.event === 'error')!.data).toMatchObject({ code: 'agent_budget', message: expect.stringMatching(/team "Thrifty" gives it/) });
    expect(model.calls).toHaveLength(1);
  });
});

describe('delegation to the models of a team (RN-DEL-001 to RN-DEL-004)', () => {
  async function teamWith(model: ScriptedModel, delegation: Record<string, unknown> = {}, models = ['amazon.nova-micro']) {
    const mcp = new FakeMcp();
    const w = await world({ model, mcp });
    const team = ((await (await w.as('/api/teams', { method: 'POST', json: { name: 'Crew', models, delegation: { ...LIMITS, ...delegation } } })).json()) as Body)[
      'team'
    ] as Record<string, unknown>;
    const id = await conversationIn(w, { teamId: team['id'], model: 'amazon.nova-lite', notebook: 'nb1', profile: 'Editor' });
    return { w, mcp, team, id };
  }

  it('runs a delegation on the model named, as the conversation\'s agent, and counts it', async () => {
    const model = new ScriptedModel([
      toolUse(DELEGATE_TOOL, { model: 'amazon.nova-micro', task: 'Summarize the notebook' }),
      answer('The summary is X'),
      answer('Done: X'),
    ]);
    const { w, mcp, id } = await teamWith(model);
    const { events } = await send(w, id, 'Summarize');
    const delegate = model.calls[0]!.tools.find((t) => t.toolSpec?.name === DELEGATE_TOOL);
    expect(delegate?.toolSpec?.description).toMatch(/- amazon.nova-micro: Amazon Nova Micro/);
    expect(model.calls[1]!.modelId).toMatch(/micro$/);
    expect(model.calls[1]!.messages[0]!.content).toEqual([{ text: 'Summarize the notebook' }]);
    const system = model.calls[1]!.system[0] && 'text' in model.calls[1]!.system[0] ? model.calls[1]!.system[0].text : '';
    expect(system).toMatch(/delegated to you at depth 1/);
    expect(system).toContain('Editor');
    // The delegation reuses the context of the conversation: MemorySmith is read once.
    expect(mcp.calls.filter((c) => c.name === 'get_agent_profile')).toHaveLength(1);
    expect(events.find((e) => e.event === 'delegation')!.data).toMatchObject({ model: 'amazon.nova-micro', depth: 1 });
    expect(events.find((e) => e.event === 'tool_result' && e.data['depth'] === 0)!.data).toMatchObject({ text: 'The summary is X', isError: false });
    const report = (await (await w.as('/api/usage')).json()) as Body;
    expect(report['byModel']!['amazon.nova-micro']).toMatchObject({ calls: 1 });
  });

  it('gives a refused delegation to the model as a tool error', async () => {
    const model = new ScriptedModel([toolUse(DELEGATE_TOOL, { model: 'amazon.nova-pro', task: 'x' }), answer('ok')]);
    const { w, id } = await teamWith(model);
    const { events } = await send(w, id, 'Go');
    expect(events.find((e) => e.event === 'tool_result')!.data).toMatchObject({ isError: true, text: expect.stringMatching(/does not delegate to "amazon.nova-pro"/) });
    expect(model.calls).toHaveLength(2);
  });

  it('refuses more delegations at once than the team allows', async () => {
    const model = new ScriptedModel([
      [
        { type: 'toolUse', toolUseId: 'a', name: DELEGATE_TOOL, input: { model: 'amazon.nova-micro', task: '1' } },
        { type: 'toolUse', toolUseId: 'b', name: DELEGATE_TOOL, input: { model: 'amazon.nova-micro', task: '2' } },
        { type: 'stop', reason: 'tool_use' },
        usage(),
      ],
      answer('one'),
      answer('done'),
    ]);
    const { w, id } = await teamWith(model, { maxConcurrent: 1 });
    const { events } = await send(w, id, 'Go');
    const results = events.filter((e) => e.event === 'tool_result' && e.data['depth'] === 0).map((e) => e.data['isError']);
    expect(results.sort()).toEqual([false, true]);
  });

  it('offers no delegation beyond the depth of the team', async () => {
    const model = new ScriptedModel([toolUse(DELEGATE_TOOL, { model: 'amazon.nova-micro', task: 'x' }), answer('sub'), answer('done')]);
    const one = await teamWith(model);
    await send(one.w, one.id, 'Go');
    expect(model.calls[1]!.tools.map((t) => t.toolSpec?.name)).not.toContain(DELEGATE_TOOL);

    const deeper = new ScriptedModel([toolUse(DELEGATE_TOOL, { model: 'amazon.nova-micro', task: 'x' }), answer('sub'), answer('done')]);
    const two = await teamWith(deeper, { maxDepth: 2 }, ['amazon.nova-micro', 'amazon.nova-lite']);
    await send(two.w, two.id, 'Go');
    const offered = deeper.calls[1]!.tools.find((t) => t.toolSpec?.name === DELEGATE_TOOL);
    expect((offered?.toolSpec?.inputSchema?.json as { properties: { model: { enum: string[] } } }).properties.model.enum).toEqual(['amazon.nova-micro', 'amazon.nova-lite']);
  });

  it('holds a delegation to the notebooks of the conversation', async () => {
    const model = new ScriptedModel([
      toolUse(DELEGATE_TOOL, { model: 'amazon.nova-micro', task: 'Read elsewhere' }),
      toolUse('get_notebook_context', { notebook: 'nb-other' }),
      answer('could not'),
      answer('done'),
    ]);
    const { w, mcp, id } = await teamWith(model);
    const { events } = await send(w, id, 'Go');
    expect(events.find((e) => e.event === 'tool_result' && e.data['depth'] === 1)!.data).toMatchObject({ isError: true });
    expect(mcp.calls.find((c) => c.name === 'get_notebook_context' && (c.args as { notebook: string }).notebook === 'nb-other')).toBeUndefined();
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
