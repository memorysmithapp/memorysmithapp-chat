/**
 * The chat subscription: what a person holds in the chat, separate from their
 * MemorySmith subscription, granted and changed only by the owner with
 * `pnpm tools` (RN-SUB-001). The API reads it from the person the token
 * names, never from the request (INV-09).
 */

import { modelOf } from './catalog.js';

export const STATUSES = ['trial', 'active', 'suspended', 'canceled'] as const;
export type Status = (typeof STATUSES)[number];

export interface SubagentCaps {
  /** How deep a delegation may go: 0 allows none (RN-DEL-002). */
  readonly maxDepth: number;
  /** How many subagents one turn of a model may start at once. */
  readonly maxConcurrent: number;
}

export interface Subscription {
  readonly id: string;
  /** The `sub` of the person's MemorySmith account, in the pool of the same environment. */
  readonly personId: string;
  readonly email: string;
  readonly status: Status;
  /** The entitlement: models of the catalog this subscription may use. */
  readonly models: readonly string[];
  readonly storageQuotaBytes: number;
  /** The usage quota, in estimated US$ per calendar month (UTC). */
  readonly usageQuotaUsd: number;
  readonly subagents: SubagentCaps;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type Admission =
  | { readonly ok: true; readonly subscription: Subscription }
  | { readonly ok: false; readonly code: 'no_subscription' | 'subscription_suspended' | 'subscription_canceled'; readonly message: string };

/** Whether a person reaches the chat, and if not, why in words (RN-SUB-002). */
export function admissionOf(subscription: Subscription | undefined): Admission {
  if (!subscription) {
    return {
      ok: false,
      code: 'no_subscription',
      message: 'Your MemorySmith account has no chat subscription. Ask the owner of MemorySmith Chat to grant you one.',
    };
  }
  if (subscription.status === 'suspended') {
    return {
      ok: false,
      code: 'subscription_suspended',
      message: 'Your chat subscription is suspended. Ask the owner of MemorySmith Chat to reactivate it.',
    };
  }
  if (subscription.status === 'canceled') {
    return {
      ok: false,
      code: 'subscription_canceled',
      message: 'Your chat subscription was canceled. Ask the owner of MemorySmith Chat for a new one.',
    };
  }
  return { ok: true, subscription };
}

/** Whether the subscription may use a model: it must be in the catalog and in the entitlement (RN-SUB-003). */
export function mayUse(subscription: Subscription, model: string): boolean {
  return modelOf(model) !== undefined && subscription.models.includes(model);
}

/** `1GB`, `500MB`, `1024` → bytes. */
export function bytesOf(text: string): number {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB)?\s*$/i.exec(text);
  if (!match) throw new Error(`"${text}" is not a size: write it as 500MB or 1GB.`);
  const units = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 } as const;
  const unit = (match[2] ?? 'B').toUpperCase() as keyof typeof units;
  return Math.round(Number(match[1]) * units[unit]);
}

export function sizeOf(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${Number.isInteger(value) ? value : value.toFixed(1)}${units[unit]}`;
}
