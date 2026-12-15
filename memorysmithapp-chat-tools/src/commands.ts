/**
 * What the commands of the owner decide, apart from where they read and write:
 * reading the arguments, building or changing a subscription, and writing the
 * reports. `main.ts` connects them to an environment.
 */

import { CATALOG, modelOf } from '../../memorysmithapp-chat-backend/apps/api/src/domain/catalog.js';
import { newId } from '../../memorysmithapp-chat-backend/apps/api/src/domain/keys.js';
import { bytesOf, sizeOf, STATUSES, type Status, type Subscription } from '../../memorysmithapp-chat-backend/apps/api/src/domain/subscription.js';
import type { UsageTotals } from '../../memorysmithapp-chat-backend/apps/api/src/store/data.js';

export const ENVIRONMENTS = ['staging', 'production'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export interface Arguments {
  readonly words: string[];
  readonly options: Record<string, string>;
}

/** `onboard --email a@b --models x,y` → words and options. */
export function argumentsOf(argv: readonly string[]): Arguments {
  const words: string[] = [];
  const options: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--') continue;
    if (arg.startsWith('--')) {
      const [key, inline] = arg.slice(2).split('=', 2) as [string, string | undefined];
      const next = argv[i + 1];
      if (inline !== undefined) options[key] = inline;
      else if (next !== undefined && !next.startsWith('--')) {
        options[key] = next;
        i += 1;
      } else options[key] = 'true';
    } else words.push(arg);
  }
  return { words, options };
}

/**
 * Whose credentials read the user pool of MemorySmith: those of `--memorysmith-profile`
 * when MemorySmith's environment lives in another account than the chat's, as
 * staging does (ADR-021), or the credentials the command runs with otherwise.
 */
export function poolCredentialsOf(options: Record<string, string>): { profile?: string } {
  const profile = options['memorysmith-profile'];
  if (profile === undefined) return {};
  if (profile === 'true' || profile.trim() === '') throw new Error('Name the AWS profile of MemorySmith with --memorysmith-profile <name>.');
  return { profile };
}

export function environmentOf(options: Record<string, string>): Environment {
  const environment = options['environment'];
  if (!ENVIRONMENTS.includes(environment as Environment)) throw new Error('Name the environment: --environment staging or --environment production.');
  return environment as Environment;
}

/** What a command may change in a subscription, each checked before anything is written. */
export interface Changes {
  readonly status?: Status;
  readonly models?: string[];
  readonly storageQuotaBytes?: number;
  readonly usageQuotaUsd?: number;
  readonly maxDepth?: number;
  readonly maxConcurrent?: number;
}

export function changesOf(options: Record<string, string>): Changes {
  const changes: { -readonly [K in keyof Changes]: Changes[K] } = {};
  if (options['status'] !== undefined) {
    if (!STATUSES.includes(options['status'] as Status)) throw new Error(`The status is one of ${STATUSES.join(', ')}.`);
    changes.status = options['status'] as Status;
  }
  if (options['models'] !== undefined) {
    const models = options['models'].split(',').map((m) => m.trim()).filter(Boolean);
    const unknown = models.filter((m) => !modelOf(m));
    if (unknown.length > 0) throw new Error(`Not in the catalog: ${unknown.join(', ')}. Run pnpm tools models to see it.`);
    changes.models = models;
  }
  if (options['storage'] !== undefined) changes.storageQuotaBytes = bytesOf(options['storage']);
  if (options['usage'] !== undefined) {
    const usage = Number(options['usage']);
    if (!Number.isFinite(usage) || usage < 0) throw new Error('The usage quota is a number of US dollars a month: --usage 10.');
    changes.usageQuotaUsd = usage;
  }
  const whole = (key: string, max: number): number | undefined => {
    if (options[key] === undefined) return undefined;
    const value = Number(options[key]);
    if (!Number.isInteger(value) || value < 0 || value > max) throw new Error(`--${key} is a whole number from 0 to ${max}.`);
    return value;
  };
  const depth = whole('subagent-depth', 5);
  const concurrent = whole('subagent-concurrency', 10);
  if (depth !== undefined) changes.maxDepth = depth;
  if (concurrent !== undefined) changes.maxConcurrent = concurrent;
  return changes;
}

/** A new subscription: everything it grants is named, none taken by default but the subagent caps. */
export function newSubscription(personId: string, email: string, changes: Changes, at = new Date()): Subscription {
  const missing = (['status', 'models', 'storageQuotaBytes', 'usageQuotaUsd'] as const).filter((key) => changes[key] === undefined);
  if (missing.length > 0) {
    const flags = { status: '--status', models: '--models', storageQuotaBytes: '--storage', usageQuotaUsd: '--usage' };
    throw new Error(`Onboarding names what the subscription grants: ${missing.map((key) => flags[key]).join(', ')}.`);
  }
  return {
    id: newId(),
    personId,
    email,
    status: changes.status!,
    models: changes.models!,
    storageQuotaBytes: changes.storageQuotaBytes!,
    usageQuotaUsd: changes.usageQuotaUsd!,
    subagents: { maxDepth: changes.maxDepth ?? 1, maxConcurrent: changes.maxConcurrent ?? 2 },
    createdAt: at.toISOString(),
    updatedAt: at.toISOString(),
  };
}

export function changed(subscription: Subscription, changes: Changes, at = new Date()): Subscription {
  return {
    ...subscription,
    ...(changes.status ? { status: changes.status } : {}),
    ...(changes.models ? { models: changes.models } : {}),
    ...(changes.storageQuotaBytes !== undefined ? { storageQuotaBytes: changes.storageQuotaBytes } : {}),
    ...(changes.usageQuotaUsd !== undefined ? { usageQuotaUsd: changes.usageQuotaUsd } : {}),
    subagents: {
      maxDepth: changes.maxDepth ?? subscription.subagents.maxDepth,
      maxConcurrent: changes.maxConcurrent ?? subscription.subagents.maxConcurrent,
    },
    updatedAt: at.toISOString(),
  };
}

/** A table of text, its columns as wide as their widest cell. */
export function table(rows: readonly (readonly string[])[]): string {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join('  ').trimEnd()).join('\n');
}

const usd = (value: number) => `$${value.toFixed(4)}`;

export interface SubscriptionLine {
  readonly subscription: Subscription;
  readonly storageUsed: number;
  readonly usage: UsageTotals;
}

/** Keys and counters of every subscription, never a conversation (RN-SUB-004). */
export function subscriptionsReport(lines: readonly SubscriptionLine[], month: string): string {
  if (lines.length === 0) return 'No chat subscription in this environment.';
  return table([
    ['email', 'status', 'models', 'storage', `usage ${month}`, 'subagents', 'id'],
    ...lines.map(({ subscription: s, storageUsed, usage }) => [
      s.email,
      s.status,
      s.models.join(','),
      `${sizeOf(storageUsed)}/${sizeOf(s.storageQuotaBytes)}`,
      `${usd(usage.costUsd)}/$${s.usageQuotaUsd}`,
      `depth ${s.subagents.maxDepth}, ${s.subagents.maxConcurrent} at once`,
      s.id,
    ]),
  ]);
}

export interface UsageLine {
  readonly subscription: Subscription;
  readonly total: UsageTotals;
  readonly byModel: Record<string, UsageTotals>;
}

/** Tokens and estimated cost per subscription and per model (RN-USE-003). */
export function usageReport(lines: readonly UsageLine[], month: string): string {
  const rows: string[][] = [['email', 'model', 'calls', 'input', 'output', 'cache read', 'cache write', 'cost (est.)']];
  let total = 0;
  for (const { subscription, total: t, byModel } of lines) {
    if (t.calls === 0) continue;
    total += t.costUsd;
    for (const [model, m] of Object.entries(byModel).sort()) {
      rows.push([subscription.email, model, String(m.calls), String(m.inputTokens), String(m.outputTokens), String(m.cacheReadTokens), String(m.cacheWriteTokens), usd(m.costUsd)]);
    }
    rows.push([subscription.email, '(all)', String(t.calls), String(t.inputTokens), String(t.outputTokens), String(t.cacheReadTokens), String(t.cacheWriteTokens), usd(t.costUsd)]);
  }
  if (rows.length === 1) return `No model call in ${month}.`;
  return `${table(rows)}\n\nEstimated cost of ${month}: ${usd(total)}, from the prices of the catalog; AWS bills the real one.`;
}

export function catalogReport(): string {
  return table([
    ['id', 'name', 'input $/M', 'output $/M', 'documents', 'images'],
    ...CATALOG.map((m) => [m.id, m.name, String(m.price.input), String(m.price.output), m.documents ? 'yes' : 'no', m.images ? 'yes' : 'no']),
  ]);
}

export const USAGE = `pnpm tools <command> --environment <staging|production> [--memorysmith-profile <name>] …

  onboard --email <e> --status <trial|active> --models <id,…> --storage <1GB> --usage <US$/month>
          [--subagent-depth <n>] [--subagent-concurrency <n>]
  subscription set --email <e> [--status …] [--models …] [--storage …] [--usage …] [--subagent-depth …] [--subagent-concurrency …]
  report subscriptions
  report usage [--month YYYY-MM]
  models                                   (needs no environment)

  --memorysmith-profile names the AWS profile that reads MemorySmith's user pool,
  when it lives in another account than the chat's environment.`;
