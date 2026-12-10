/**
 * What the page shows of a conversation, as a list of items: built from the
 * messages the API keeps, and from the events of a run as they stream. A tool
 * call holds its result, and a delegation holds the items of its subagent.
 */

import type { SentAttachment, StoredMessage, StreamEvent } from './api';

export interface Delegation {
  readonly agent: string;
  readonly model: string;
  readonly task: string;
  readonly items: Item[];
  readonly costUsd?: number;
}

export type Item =
  | { kind: 'user'; text: string; attachments?: readonly SentAttachment[] }
  | { kind: 'assistant'; text: string; model?: string }
  | { kind: 'tool'; id: string; name: string; input: unknown; result?: { text: string; isError: boolean }; delegation?: Delegation }
  | { kind: 'guardrail'; text: string }
  | { kind: 'error'; code: string; message: string };

/**
 * What an answer shows: the text without the reasoning a model writes between
 * `<thinking>` and `</thinking>`, kept as it was for the next calls; while it
 * streams, a reasoning not yet closed, or its tag not yet whole, shows nothing.
 */
export function shownTextOf(text: string): string {
  const shown = text.replace(/<thinking>[\s\S]*?(<\/thinking>|$)/g, '');
  const partial = /<[a-z]*$/.exec(shown);
  const whole = partial && '<thinking>'.startsWith(partial[0]) ? shown.slice(0, partial.index) : shown;
  return whole.trim();
}

export function itemsOf(messages: readonly StoredMessage[]): Item[] {
  const items: Item[] = [];
  const tools = new Map<string, Extract<Item, { kind: 'tool' }>>();
  for (const message of messages) {
    for (const block of message.content) {
      if ('text' in block) {
        // A failure of a run, kept after the person's message so it stays in the conversation (RN-CHAT-004).
        if (typeof message.meta?.['error'] === 'string') items.push({ kind: 'error', code: message.meta['error'], message: block.text });
        else if (message.meta?.['guardrail']) items.push({ kind: 'guardrail', text: block.text });
        else if (message.role === 'user') {
          const attachments = message.meta?.['attachments'] as SentAttachment[] | undefined;
          items.push({ kind: 'user', text: block.text, ...(attachments?.length ? { attachments } : {}) });
        }
        else items.push({ kind: 'assistant', text: block.text, ...(typeof message.meta?.['model'] === 'string' ? { model: message.meta['model'] } : {}) });
      } else if ('toolUse' in block) {
        const item: Extract<Item, { kind: 'tool' }> = { kind: 'tool', id: block.toolUse.toolUseId, name: block.toolUse.name, input: block.toolUse.input };
        tools.set(item.id, item);
        items.push(item);
      } else if ('toolResult' in block) {
        const tool = tools.get(block.toolResult.toolUseId);
        if (!tool) continue;
        tool.result = { text: block.toolResult.content.map((c) => c.text).join('\n'), isError: block.toolResult.status === 'error' };
        const meta = message.meta?.[block.toolResult.toolUseId] as Record<string, unknown> | undefined;
        if (meta && typeof meta['agent'] === 'string') {
          tool.delegation = { agent: meta['agent'], model: String(meta['model'] ?? ''), task: '', items: [], costUsd: Number(meta['costUsd'] ?? 0) };
        }
      }
    }
  }
  return items;
}

/** The list a run's event goes to: the conversation's own, or that of the delegation it belongs to. */
function listOf(items: Item[], delegation: string | null): Item[] | undefined {
  if (!delegation) return items;
  for (const item of items) {
    if (item.kind !== 'tool' || !item.delegation) continue;
    if (item.id === delegation) return item.delegation.items;
    const inner = listOf(item.delegation.items, delegation);
    if (inner) return inner;
  }
  return undefined;
}

function findTool(items: Item[], id: string): Extract<Item, { kind: 'tool' }> | undefined {
  for (const item of items) {
    if (item.kind !== 'tool') continue;
    if (item.id === id) return item;
    const inner = item.delegation ? findTool(item.delegation.items, id) : undefined;
    if (inner) return inner;
  }
  return undefined;
}

/** Applies one event of a run to the items, in place, and answers them. */
export function apply(items: Item[], { event, data }: StreamEvent): Item[] {
  const list = listOf(items, (data['delegation'] as string | null | undefined) ?? null) ?? items;
  if (event === 'text') {
    const last = list.at(-1);
    if (last?.kind === 'assistant') last.text += String(data['text']);
    else list.push({ kind: 'assistant', text: String(data['text']) });
  } else if (event === 'tool_call') {
    list.push({ kind: 'tool', id: String(data['id']), name: String(data['name']), input: data['input'] });
  } else if (event === 'tool_result') {
    const tool = findTool(items, String(data['id']));
    if (tool) tool.result = { text: String(data['text']), isError: data['isError'] === true };
  } else if (event === 'delegation') {
    const tool = findTool(items, String(data['id']));
    if (tool) tool.delegation = { agent: String(data['agent']), model: String(data['model']), task: String(data['task']), items: [] };
  } else if (event === 'guardrail') {
    list.push({ kind: 'guardrail', text: String(data['message']) });
  } else if (event === 'error') {
    list.push({ kind: 'error', code: String(data['code']), message: String(data['message']) });
  } else if (event === 'usage' && data['delegation']) {
    const tool = findTool(items, String(data['delegation']));
    if (tool?.delegation) tool.delegation = { ...tool.delegation, costUsd: (tool.delegation.costUsd ?? 0) + Number(data['costUsd'] ?? 0) };
  }
  return items;
}
