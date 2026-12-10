import { describe, expect, it } from 'vitest';
import { apply, itemsOf, shownTextOf, type Item } from './transcript';

describe('the transcript of a conversation', () => {
  it('pairs each kept tool call with its result, and keeps a delegation it made', () => {
    const items = itemsOf([
      { role: 'user', content: [{ text: 'Hi' }], at: '' },
      { role: 'assistant', content: [{ text: 'Let me look.' }, { toolUse: { toolUseId: 't1', name: 'delegate_to_agent', input: { agent: 'Reader' } } }], at: '', meta: { model: 'amazon.nova-lite' } },
      { role: 'user', content: [{ toolResult: { toolUseId: 't1', content: [{ text: 'found' }], status: 'success' } }], at: '', meta: { t1: { agent: 'Reader', model: 'amazon.nova-micro', costUsd: 0.01 } } },
    ]);
    expect(items.map((i) => i.kind)).toEqual(['user', 'assistant', 'tool']);
    expect(items[2]).toMatchObject({ result: { text: 'found', isError: false }, delegation: { agent: 'Reader', model: 'amazon.nova-micro' } });
  });

  it('shows a kept failure of a run as an error, after the person message (RN-CHAT-004)', () => {
    const items = itemsOf([
      { role: 'user', content: [{ text: 'Hi' }], at: '' },
      { role: 'assistant', content: [{ text: 'The model is not enabled.' }], at: '', meta: { error: 'model_unavailable' } },
    ]);
    expect(items).toEqual([
      { kind: 'user', text: 'Hi' },
      { kind: 'error', code: 'model_unavailable', message: 'The model is not enabled.' },
    ]);
  });

  it("hides the reasoning a model writes between <thinking> tags, also while it streams (#30)", () => {
    expect(shownTextOf('<thinking> I should read the guidance. </thinking>\n\nHere is the note.')).toBe('Here is the note.');
    expect(shownTextOf('<thinking>a</thinking>One <thinking>b</thinking>two')).toBe('One two');
    expect(shownTextOf('<thinking> still thinking')).toBe('');
    expect(shownTextOf('Done. <think')).toBe('Done.');
    expect(shownTextOf('a < b and <b>bold</b>')).toBe('a < b and <b>bold</b>');
  });

  it('shows the attachments a person message went with on that message', () => {
    const attachments = [{ id: 'a1', name: 'report.pdf', size: 1200 }];
    const items = itemsOf([
      { role: 'user', content: [{ text: 'Summarize it' }], at: '', meta: { attachments } },
      { role: 'assistant', content: [{ text: 'Done.' }], at: '' },
      { role: 'user', content: [{ text: 'And now?' }], at: '' },
    ]);
    expect(items[0]).toEqual({ kind: 'user', text: 'Summarize it', attachments });
    expect(items[2]).toEqual({ kind: 'user', text: 'And now?' });
  });

  it('builds a run as it streams, a subagent inside its delegation', () => {
    const items: Item[] = [];
    const events = [
      { event: 'text', data: { text: 'Wor', depth: 0, delegation: null } },
      { event: 'text', data: { text: 'king', depth: 0, delegation: null } },
      { event: 'tool_call', data: { id: 'd1', name: 'delegate_to_agent', input: {}, depth: 0, delegation: null } },
      { event: 'delegation', data: { id: 'd1', agent: 'Reader', model: 'amazon.nova-micro', task: 'read', depth: 1 } },
      { event: 'tool_call', data: { id: 'x', name: 'read_note', input: {}, depth: 1, delegation: 'd1' } },
      { event: 'tool_result', data: { id: 'x', text: 'note', isError: false, depth: 1, delegation: 'd1' } },
      { event: 'text', data: { text: 'Summary', depth: 1, delegation: 'd1' } },
      { event: 'usage', data: { costUsd: 0.002, depth: 1, delegation: 'd1' } },
      { event: 'tool_result', data: { id: 'd1', text: 'Summary', isError: false, depth: 0, delegation: null } },
      { event: 'guardrail', data: { message: 'Blocked', depth: 0, delegation: null } },
    ];
    for (const event of events) apply(items, event);
    expect(items[0]).toEqual({ kind: 'assistant', text: 'Working' });
    const delegation = items[1]!.kind === 'tool' ? items[1]!.delegation : undefined;
    expect(delegation?.items.map((i) => i.kind)).toEqual(['tool', 'assistant']);
    expect(delegation?.costUsd).toBeCloseTo(0.002);
    expect(items.at(-1)).toEqual({ kind: 'guardrail', text: 'Blocked' });
  });
});
