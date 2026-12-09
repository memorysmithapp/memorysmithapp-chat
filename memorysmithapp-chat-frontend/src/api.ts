/**
 * The page's one way to the API, under `/api` on its own host.
 *
 * Every request that sends a body carries the SHA-256 of it in
 * `x-amz-content-sha256`: the distribution signs the request to the function
 * URL with its Origin Access Control, and Lambda checks the body against it.
 * Every request that changes something carries `x-memorysmith-chat: 1`, which
 * a page of another site cannot send. The session is an HttpOnly cookie the
 * page never reads.
 */

export const REQUEST_HEADER = 'x-memorysmith-chat';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function requestOf(path: string, method: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const text = body === undefined ? '' : JSON.stringify(body);
  if (method !== 'GET') {
    headers[REQUEST_HEADER] = '1';
    headers['x-amz-content-sha256'] = await sha256Hex(text);
    if (body !== undefined) headers['content-type'] = 'application/json';
  }
  return fetch(path, { method, headers, credentials: 'same-origin', ...(body !== undefined ? { body: text } : {}), ...(signal ? { signal } : {}) });
}

async function failureOf(response: Response): Promise<ApiError> {
  let code = 'error';
  let message = `The API answered ${response.status}.`;
  try {
    const body = (await response.json()) as { error?: string; message?: string };
    code = body.error ?? code;
    message = body.message ?? message;
  } catch {
    // An answer that is not JSON keeps the status as its message.
  }
  return new ApiError(response.status, code, message);
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await requestOf(path, method, body);
  if (!response.ok) throw await failureOf(response);
  return (await response.json()) as T;
}

export interface StreamEvent {
  readonly event: string;
  readonly data: Record<string, unknown>;
}

/** Posts, and reads the answer as server-sent events, one at a time, as they arrive. */
export async function* stream(path: string, body: unknown, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  const response = await requestOf(path, 'POST', body, signal);
  if (!response.ok || !response.body) throw await failureOf(response);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: ?(.*)$/m.exec(chunk)?.[1];
      const data = /^data: ?(.*)$/m.exec(chunk)?.[1];
      if (event && data) yield { event, data: JSON.parse(data) as Record<string, unknown> };
    }
  }
}

// ---- What the API answers ----------------------------------------------------

export interface CatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  /** US$ per million tokens. */
  readonly price?: { readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number };
  readonly documents?: boolean;
  readonly images?: boolean;
}

export interface SubscriptionSummary {
  readonly status: string;
  readonly models: CatalogEntry[];
  readonly storage: { readonly usedBytes: number; readonly quotaBytes: number };
  readonly usage: { readonly month: string; readonly costUsd: number; readonly quotaUsd: number; readonly renewsOn: string };
  readonly subagents: { readonly maxDepth: number; readonly maxConcurrent: number };
}

/** The face and the name MemorySmith shows for the person (RN-AUTH-004). */
export interface Profile {
  readonly name: string;
  readonly avatar: 'gravatar' | 'initials' | 'upload';
  /** Their picture, uploaded or their identity provider's, as a data URL. */
  readonly picture: string | null;
}

export interface Me {
  readonly email: string;
  /** Null when MemorySmith did not answer: the face is then their Gravatar. */
  readonly profile: Profile | null;
  readonly environment: string;
  readonly memorysmith: string;
  readonly subscription: SubscriptionSummary | null;
  readonly refusal: { readonly code: string; readonly message: string } | null;
}

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
}

export interface Conversation {
  readonly id: string;
  readonly title: string;
  readonly projectId: string | null;
  readonly teamId?: string | null;
  readonly notebook: string | null;
  readonly readNotebooks?: readonly string[];
  readonly inference?: Inference | null;
  readonly profile: string | null;
  readonly model: string;
  readonly costUsd: number;
  readonly messageCount: number;
  readonly createdAt?: string;
  readonly updatedAt: string;
}

export interface Inference {
  readonly temperature: number | null;
  readonly topP: number | null;
  readonly maxTokens: number | null;
  readonly stopSequences: readonly string[];
}

/** What a conversation's settings change: who answers it (one agent or a team), its model, notebooks and Bedrock settings. */
export interface ConversationSettings {
  readonly teamId: string | null;
  readonly model: string;
  readonly notebook: string | null;
  readonly profile: string | null;
  readonly readNotebooks: readonly string[];
  readonly inference: Inference | null;
}

export const settingsOf = (c: Conversation): ConversationSettings => ({
  teamId: c.teamId ?? null,
  model: c.model,
  notebook: c.notebook,
  profile: c.profile,
  readNotebooks: c.readNotebooks ?? [],
  inference: c.inference ?? null,
});

export interface NotebookEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly noteCount: number;
  readonly ownership: 'own' | 'shared';
  readonly owner: string | null;
  readonly access: 'own' | 'reader' | 'content-editor' | 'notebook-editor';
  readonly writable: boolean;
  readonly tags: readonly string[];
  readonly personalTags: readonly string[];
}

export interface ContextSection {
  readonly source: 'chat' | 'memorysmith' | 'project' | 'policy';
  readonly title: string;
  readonly text: string;
  readonly notebook?: string;
  readonly part?: 'context' | 'templates' | 'profile' | 'profiles';
}

export interface CallRecord {
  readonly id: string;
  readonly at: string;
  readonly model: string;
  readonly agent: string | null;
  readonly depth: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly guardrailUnits: number;
  readonly costUsd: number;
  readonly detail?: {
    readonly stopReason: string;
    readonly latencyMs: number;
    readonly systemCharacters: number;
    readonly sections: readonly string[];
    readonly messages: number;
    readonly tools: number;
    readonly maxTokens: number;
    readonly inference: Inference | null;
    readonly guardrail: { readonly id: string; readonly version: string };
  };
}

export type Block =
  | { readonly text: string }
  | { readonly toolUse: { readonly toolUseId: string; readonly name: string; readonly input: unknown } }
  | { readonly toolResult: { readonly toolUseId: string; readonly content: readonly { readonly text: string }[]; readonly status: string } };

export interface StoredMessage {
  readonly role: 'user' | 'assistant';
  readonly content: readonly Block[];
  readonly at: string;
  readonly meta?: Record<string, unknown>;
}

export interface Attachment {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly kind: string;
  readonly state: 'pending' | 'ready';
}

/** A MemorySmith agent profile: the notebook it lives in and its name. */
export interface ProfileRef {
  readonly notebook: string;
  readonly name: string;
}

export interface Member {
  readonly profile: ProfileRef;
  readonly model: string;
}

/** A team: a profile that leads and profiles that take tasks, each on its model, and the limits the chat enforces. */
export interface Team {
  readonly id: string;
  readonly name: string;
  readonly lead: { readonly profile: ProfileRef | null; readonly model: string };
  readonly members: readonly Member[];
  readonly tools: readonly string[] | null;
  readonly budgetUsd: number | null;
  readonly delegation: { readonly maxDepth: number; readonly maxConcurrent: number; readonly budgetUsd: number } | null;
}

/** An agent profile of a notebook, with what MemorySmith says it is for. */
export interface ProfileEntry {
  readonly name: string;
  readonly description: string;
}

export interface Totals {
  readonly costUsd: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly calls: number;
}

export interface UsageReport {
  readonly month: string;
  readonly quotaUsd: number;
  readonly renewsOn: string;
  readonly total: Totals;
  readonly byModel: Record<string, Totals>;
  readonly byConversation: Record<string, { costUsd: number; calls: number }>;
}

/** Sends a file straight to S3 with the presigned POST the API signed, then tells the API it arrived. */
export async function upload(file: File, owner: { projectId?: string; conversationId?: string }): Promise<Attachment> {
  const { attachment, upload: target } = await api<{ attachment: Attachment; upload: { url: string; fields: Record<string, string> } }>(
    '/api/attachments',
    'POST',
    { name: file.name, size: file.size, ...owner },
  );
  const form = new FormData();
  for (const [key, value] of Object.entries(target.fields)) form.append(key, value);
  form.append('file', file);
  const sent = await fetch(target.url, { method: 'POST', body: form });
  if (!sent.ok) throw new ApiError(sent.status, 'upload_failed', 'The file could not be sent.');
  return (await api<{ attachment: Attachment }>(`/api/attachments/${attachment.id}/complete`, 'POST')).attachment;
}

export const dollars = (value: number) => `US$ ${value < 0.01 && value > 0 ? value.toFixed(4) : value.toFixed(2)}`;

export function size(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${units[unit]}`;
}
