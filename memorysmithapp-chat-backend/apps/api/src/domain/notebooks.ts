/**
 * The notebooks of a conversation and the settings it sends to Bedrock.
 *
 * A conversation has at most one main notebook, which it reads and writes,
 * and any number of auxiliary notebooks, which it only reads (RN-NBK-001).
 * The chat holds every MemorySmith tool a model calls to that choice
 * (RN-NBK-003): a tool that names a notebook names one of them, and a tool
 * that writes names the main one. Whether a tool writes is what the MCP server
 * declares of it, `readOnlyHint`.
 */

/** The most auxiliary notebooks a conversation reads. */
export const MAX_READ_NOTEBOOKS = 8;

export interface NotebookScope {
  readonly main: string | null;
  readonly read: readonly string[];
}

/** The scope of a conversation; one that chose no notebook is not held to any. */
export function scopeOf(conversation: { notebook: string | null; readNotebooks?: readonly string[] | undefined }): NotebookScope | null {
  const read = (conversation.readNotebooks ?? []).filter((id) => id !== conversation.notebook);
  if (!conversation.notebook && read.length === 0) return null;
  return { main: conversation.notebook, read };
}

/** The notebooks a call names, in its `notebook` or its `notebooks`. */
export function notebooksNamed(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) return [];
  const args = input as Record<string, unknown>;
  const named: string[] = [];
  if (typeof args['notebook'] === 'string') named.push(args['notebook']);
  if (Array.isArray(args['notebooks'])) named.push(...args['notebooks'].filter((id): id is string => typeof id === 'string'));
  return named;
}

/** What the model does when a write it was asked for falls outside the main notebook (RN-NBK-003). */
export const STOP_AND_ASK =
  'Do not write it anywhere else in its place: stop, tell the person, who changes the notebooks in the conversation\'s settings, and ask before writing in the main notebook instead.';

/** Why a tool call falls outside the conversation's notebooks, or null when it is inside them. */
export function outOfScope(scope: NotebookScope | null, tool: { name: string; readOnly: boolean }, input: unknown): string | null {
  if (!scope) return null;
  const named = notebooksNamed(input);
  if (!tool.readOnly) {
    if (named.length === 0 && tool.name.startsWith('create_notebook')) {
      return `This conversation writes only in its main notebook${scope.main ? ` ${scope.main}` : ''}: it creates no notebook.`;
    }
    const other = named.find((id) => id !== scope.main);
    if (other !== undefined) {
      const why = scope.main
        ? `This conversation writes only in its main notebook ${scope.main}; ${other} is ${scope.read.includes(other) ? 'an auxiliary notebook, which it only reads' : 'not one of its notebooks'}.`
        : `This conversation has no main notebook, so it writes in none; ${other} is ${scope.read.includes(other) ? 'an auxiliary notebook, which it only reads' : 'not one of its notebooks'}.`;
      return `${why} ${STOP_AND_ASK}`;
    }
    return null;
  }
  const allowed = new Set([...(scope.main ? [scope.main] : []), ...scope.read]);
  const other = named.find((id) => !allowed.has(id));
  return other === undefined ? null : `The notebook ${other} is not one of this conversation's notebooks; choose it in the conversation's settings to read it.`;
}

/** The folders of a notebook's context that have a template, as `get_notebook_context` lists them. */
export function templateFoldersOf(context: string): { id: string; name: string }[] {
  const folders: { id: string; name: string }[] = [];
  for (const match of context.matchAll(/\*\*(.+?)\*\* `([0-9A-Za-z_-]{10,64})`[^\n]*\(([^)\n]*)\)\s*$/gm)) {
    if (/has TEMPLATE\.md/.test(match[3]!)) folders.push({ name: match[1]!, id: match[2]! });
  }
  return folders;
}

// ---- What a conversation sends to Bedrock (RN-CHAT-005) ----------------------

export interface InferenceSettings {
  readonly temperature: number | null;
  readonly topP: number | null;
  /** A ceiling under the one the quota and the model set. */
  readonly maxTokens: number | null;
  readonly stopSequences: readonly string[];
}

export const NO_INFERENCE: InferenceSettings = { temperature: null, topP: null, maxTokens: null, stopSequences: [] };

export type InferenceInput = { ok: true; settings: InferenceSettings } | { ok: false; reason: string };

const numberOrNull = (value: unknown): number | null | undefined =>
  value === null || value === undefined || value === '' ? null : typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Validates the inference settings a request sends. */
export function inferenceOf(body: unknown): InferenceInput {
  if (body === null || body === undefined) return { ok: true, settings: NO_INFERENCE };
  if (typeof body !== 'object') return { ok: false, reason: 'The inference settings are an object.' };
  const raw = body as Record<string, unknown>;
  const temperature = numberOrNull(raw['temperature']);
  if (temperature === undefined || (temperature !== null && (temperature < 0 || temperature > 1))) {
    return { ok: false, reason: 'The temperature is a number from 0 to 1.' };
  }
  const topP = numberOrNull(raw['topP']);
  if (topP === undefined || (topP !== null && (topP <= 0 || topP > 1))) return { ok: false, reason: 'Top P is a number above 0, up to 1.' };
  const maxTokens = numberOrNull(raw['maxTokens']);
  if (maxTokens === undefined || (maxTokens !== null && (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 200_000))) {
    return { ok: false, reason: 'The output ceiling is a whole number of tokens from 1 to 200000.' };
  }
  const stops = raw['stopSequences'] ?? [];
  if (!Array.isArray(stops) || stops.length > 4 || stops.some((s) => typeof s !== 'string' || s.length === 0 || s.length > 100)) {
    return { ok: false, reason: 'There are at most 4 stop sequences, of 1 to 100 characters each.' };
  }
  if (temperature !== null && topP !== null) return { ok: false, reason: 'Set the temperature or top P, not both: some models refuse both.' };
  return { ok: true, settings: { temperature, topP, maxTokens, stopSequences: stops as string[] } };
}
