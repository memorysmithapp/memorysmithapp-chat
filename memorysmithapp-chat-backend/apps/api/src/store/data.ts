/**
 * The data of one subscription: its projects, conversations and messages,
 * attachments, teams, usage and runs. Opened with the subscription
 * the API resolved from the token, it writes no key that does not start with
 * it (INV-09).
 */

import type { Team } from '../domain/teams.js';
import type { InferenceSettings } from '../domain/notebooks.js';
import { Keys, newId } from '../domain/keys.js';
import { monthOf } from '../domain/usage.js';
import type { Item, Table } from './table.js';

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface Conversation {
  readonly id: string;
  readonly title: string;
  readonly projectId: string | null;
  /** The team that answers it; null, or absent on a conversation kept before teams, when one agent does. */
  readonly teamId?: string | null;
  /** The main MemorySmith notebook, which the conversation reads and writes, by its identifier. */
  readonly notebook: string | null;
  /** The auxiliary notebooks, which it only reads; absent on a conversation kept before they existed. */
  readonly readNotebooks?: readonly string[];
  /** What it sends to Bedrock beside the messages; absent means the defaults. */
  readonly inference?: InferenceSettings | null;
  /** The agent profile of that notebook it works as, when no team answers it. */
  readonly profile: string | null;
  readonly model: string;
  readonly messageCount: number;
  readonly bytes: number;
  readonly costUsd: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type StoredBlock =
  | { readonly text: string }
  | { readonly toolUse: { readonly toolUseId: string; readonly name: string; readonly input: unknown } }
  | {
      readonly toolResult: {
        readonly toolUseId: string;
        readonly content: readonly { readonly text: string }[];
        readonly status: 'success' | 'error';
      };
    };

export interface StoredMessage {
  readonly role: 'user' | 'assistant';
  readonly content: readonly StoredBlock[];
  readonly at: string;
  /** What the page shows beside it: the model and cost of an answer, the delegations of a tool result. */
  readonly meta?: Readonly<Record<string, unknown>>;
}

export type AttachmentKind = 'document' | 'image';

export interface Attachment {
  readonly id: string;
  readonly name: string;
  readonly format: string;
  readonly kind: AttachmentKind;
  readonly size: number;
  readonly projectId: string | null;
  readonly conversationId: string | null;
  readonly state: 'pending' | 'ready';
  readonly createdAt: string;
  /** Until when a pending upload holds its room. */
  readonly expiresAt: string | null;
}

export interface CallRecord {
  readonly id: string;
  readonly at: string;
  readonly model: string;
  readonly conversationId: string;
  readonly projectId: string | null;
  readonly agent: string | null;
  readonly depth: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly guardrailUnits: number;
  readonly costUsd: number;
  /** What the call was, for the conversation's settings to show; never the text of the call. */
  readonly detail?: CallDetail;
}

export interface CallDetail {
  readonly stopReason: string;
  readonly latencyMs: number;
  readonly systemCharacters: number;
  readonly sections: readonly string[];
  readonly messages: number;
  readonly tools: number;
  readonly maxTokens: number;
  readonly inference: InferenceSettings | null;
  readonly guardrail: { readonly id: string; readonly version: string };
}

export interface UsageTotals {
  readonly costUsd: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly calls: number;
}

const strip = <T>(item: Item | undefined): T | undefined => {
  if (!item) return undefined;
  const { pk: _pk, sk: _sk, ...rest } = item;
  return rest as T;
};

export const EMPTY_USAGE: UsageTotals = { costUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, calls: 0 };

const totalsOf = (item: Item | undefined): UsageTotals => ({
  costUsd: Number(item?.['costUsd'] ?? 0),
  inputTokens: Number(item?.['inputTokens'] ?? 0),
  outputTokens: Number(item?.['outputTokens'] ?? 0),
  cacheReadTokens: Number(item?.['cacheReadTokens'] ?? 0),
  cacheWriteTokens: Number(item?.['cacheWriteTokens'] ?? 0),
  calls: Number(item?.['calls'] ?? 0),
});

export const bytesOfMessage = (message: StoredMessage): number => Buffer.byteLength(JSON.stringify(message.content), 'utf8');

export class SubscriptionData {
  readonly keys: Keys;

  constructor(private readonly table: Table, subscriptionId: string) {
    this.keys = new Keys(subscriptionId);
  }

  // ---- Storage (RN-STO-001) -------------------------------------------------

  async storageUsed(): Promise<number> {
    const { pk, sk } = this.keys.storage();
    return Number((await this.table.get(pk, sk))?.['bytes'] ?? 0);
  }

  /** Takes room for bytes about to be stored, only if they fit the quota. */
  async reserve(bytes: number, quota: number): Promise<boolean> {
    const { pk, sk } = this.keys.storage();
    return this.table.add(pk, sk, { bytes }, { attribute: 'bytes', max: quota });
  }

  /** Counts bytes already stored, whatever the quota, or gives room back with a negative count. */
  async count(bytes: number): Promise<void> {
    if (bytes === 0) return;
    const { pk, sk } = this.keys.storage();
    await this.table.add(pk, sk, { bytes });
  }

  // ---- Projects --------------------------------------------------------------

  async projects(): Promise<Project[]> {
    return (await this.table.query(this.keys.root, 'PROJECT#')).map((item) => strip<Project>(item)!);
  }
  async project(id: string): Promise<Project | undefined> {
    const { pk, sk } = this.keys.project(id);
    return strip<Project>(await this.table.get(pk, sk));
  }
  async putProject(project: Project): Promise<void> {
    await this.table.put({ ...this.keys.project(project.id), ...project });
  }
  async deleteProject(id: string): Promise<void> {
    const { pk, sk } = this.keys.project(id);
    await this.table.delete(pk, sk);
  }

  // ---- Conversations and messages -------------------------------------------

  async conversations(): Promise<Conversation[]> {
    return (await this.table.query(this.keys.root, 'CONV#')).map((item) => strip<Conversation>(item)!);
  }
  async conversation(id: string): Promise<Conversation | undefined> {
    const { pk, sk } = this.keys.conversation(id);
    return strip<Conversation>(await this.table.get(pk, sk));
  }
  async putConversation(conversation: Conversation): Promise<void> {
    await this.table.put({ ...this.keys.conversation(conversation.id), ...conversation });
  }
  async messages(conversationId: string): Promise<StoredMessage[]> {
    return (await this.table.query(this.keys.messages(conversationId), 'MSG#')).map((item) => strip<StoredMessage>(item)!);
  }

  /** Appends messages to a conversation and counts their bytes in it and in the storage. */
  async appendMessages(conversation: Conversation, messages: readonly StoredMessage[]): Promise<Conversation> {
    let sequence = conversation.messageCount;
    let bytes = 0;
    for (const message of messages) {
      sequence += 1;
      bytes += bytesOfMessage(message);
      await this.table.put({ ...this.keys.message(conversation.id, sequence), ...message });
    }
    const latest = (await this.conversation(conversation.id)) ?? conversation;
    const next: Conversation = {
      ...latest,
      messageCount: sequence,
      bytes: latest.bytes + bytes,
      updatedAt: new Date().toISOString(),
    };
    await this.putConversation(next);
    await this.count(bytes);
    return next;
  }

  /** Destroys a conversation, its messages and its attachments' records, and gives its room back. */
  async deleteConversation(id: string): Promise<{ attachments: Attachment[] }> {
    const conversation = await this.conversation(id);
    if (!conversation) return { attachments: [] };
    const pk = this.keys.messages(id);
    for (const message of await this.table.query(pk, 'MSG#')) await this.table.delete(pk, message.sk);
    const attachments = (await this.attachments()).filter((a) => a.conversationId === id);
    for (const attachment of attachments) await this.deleteAttachment(attachment);
    const { pk: cpk, sk } = this.keys.conversation(id);
    await this.table.delete(cpk, sk);
    await this.count(-conversation.bytes);
    return { attachments };
  }

  // ---- Attachments -----------------------------------------------------------

  async attachments(): Promise<Attachment[]> {
    return (await this.table.query(this.keys.root, 'ATT#')).map((item) => strip<Attachment>(item)!);
  }
  async attachment(id: string): Promise<Attachment | undefined> {
    const { pk, sk } = this.keys.attachment(id);
    return strip<Attachment>(await this.table.get(pk, sk));
  }
  async putAttachment(attachment: Attachment): Promise<void> {
    await this.table.put({ ...this.keys.attachment(attachment.id), ...attachment });
  }
  /** Forgets an attachment and gives its room back; its object is the caller's to delete. */
  async deleteAttachment(attachment: Attachment): Promise<void> {
    const { pk, sk } = this.keys.attachment(attachment.id);
    await this.table.delete(pk, sk);
    await this.count(-attachment.size);
  }
  /** Where its bytes are kept in the bucket: under the subscription too. */
  objectKeyOf(attachmentId: string): string {
    return `${this.keys.subscriptionId}/${attachmentId}`;
  }

  // ---- Teams (RN-AGT-001) ---------------------------------------------------

  /** The teams, without those kept before ADR-017, which had a lead and members instead of models. */
  async teams(): Promise<Team[]> {
    return (await this.table.query(this.keys.root, 'TEAM#')).flatMap((item) => (isTeam(item) ? [strip<Team>(item)!] : []));
  }
  async team(id: string): Promise<Team | undefined> {
    const { pk, sk } = this.keys.team(id);
    const item = await this.table.get(pk, sk);
    return item && isTeam(item) ? strip<Team>(item) : undefined;
  }
  async putTeam(team: Team): Promise<void> {
    await this.table.put({ ...this.keys.team(team.id), ...team });
  }
  async deleteTeam(id: string): Promise<void> {
    const { pk, sk } = this.keys.team(id);
    await this.table.delete(pk, sk);
  }

  // ---- Usage (RN-USE-001) ----------------------------------------------------

  async usage(month: string): Promise<UsageTotals> {
    const { pk, sk } = this.keys.usage(month);
    return totalsOf(await this.table.get(pk, sk));
  }

  async usageByModel(month: string): Promise<Record<string, UsageTotals>> {
    const prefix = `USAGE#${month}#MODEL#`;
    const items = await this.table.query(this.keys.root, prefix);
    return Object.fromEntries(items.map((item) => [item.sk.slice(prefix.length), totalsOf(item)]));
  }

  async calls(month: string): Promise<CallRecord[]> {
    return (await this.table.query(this.keys.calls(month))).map((item) => strip<CallRecord>(item)!);
  }

  /** The calls of a conversation, from the month it started until the month of `until`. */
  async callsOf(conversation: Conversation, until = new Date()): Promise<CallRecord[]> {
    const months: string[] = [];
    const start = new Date(`${monthOf(new Date(conversation.createdAt))}-01T00:00:00Z`);
    for (let at = start; monthOf(at) <= monthOf(until) && months.length < 24; at = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))) {
      months.push(monthOf(at));
    }
    const calls: CallRecord[] = [];
    for (const month of months) calls.push(...(await this.calls(month)).filter((call) => call.conversationId === conversation.id));
    return calls.sort((a, b) => (a.at < b.at ? -1 : 1));
  }

  /** Records one model call: in the month, in its model, in its conversation, and on its own line. */
  async recordCall(call: Omit<CallRecord, 'id' | 'at'>, at = new Date()): Promise<CallRecord> {
    const record: CallRecord = { ...call, id: newId(), at: at.toISOString() };
    const month = monthOf(at);
    const deltas = {
      costUsd: record.costUsd,
      inputTokens: record.inputTokens,
      outputTokens: record.outputTokens,
      cacheReadTokens: record.cacheReadTokens,
      cacheWriteTokens: record.cacheWriteTokens,
      calls: 1,
    };
    const total = this.keys.usage(month);
    const byModel = this.keys.usage(month, record.model);
    await this.table.add(total.pk, total.sk, deltas);
    await this.table.add(byModel.pk, byModel.sk, deltas);
    await this.table.put({ pk: this.keys.calls(month), sk: `${record.at}#${record.id}`, ...record });
    const conversation = this.keys.conversation(record.conversationId);
    if (await this.table.get(conversation.pk, conversation.sk)) {
      await this.table.add(conversation.pk, conversation.sk, { costUsd: record.costUsd });
    }
    return record;
  }

  // ---- Runs, which the person may stop (RN-MCP-004) --------------------------

  async startRun(id: string): Promise<void> {
    await this.table.put({ ...this.keys.run(id), stop: false, expiresAt: Math.floor(Date.now() / 1000) + 3600 });
  }
  async stopRun(id: string): Promise<boolean> {
    const { pk, sk } = this.keys.run(id);
    if (!(await this.table.get(pk, sk))) return false;
    await this.table.put({ pk, sk, stop: true, expiresAt: Math.floor(Date.now() / 1000) + 3600 });
    return true;
  }
  async stopRequested(id: string): Promise<boolean> {
    const { pk, sk } = this.keys.run(id);
    return (await this.table.get(pk, sk))?.['stop'] === true;
  }
}

function isTeam(item: Item): boolean {
  return Array.isArray(item['models']) && typeof item['delegation'] === 'object' && item['delegation'] !== null;
}
