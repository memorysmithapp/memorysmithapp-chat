/**
 * The team of a conversation, and the delegations inside it (ADR-018).
 *
 * A conversation is answered by one agent, a model that chooses a profile of
 * its notebooks for each task, or by a team: a lead, the conversation's model with no
 * profile, and executors, each a model of the subscription. The lead is told
 * what each executor does well and what it costs, and the profiles of the
 * conversation's notebooks; it delegates a task to an executor, as one of those
 * profiles when it chooses one. The team carries the limits the chat enforces,
 * within what the subscription allows (RN-AGT-001, RN-AGT-002): the MemorySmith
 * tools, a budget per conversation, and the depth, concurrency and budget of
 * the delegations.
 */

import type { Subscription } from './subscription.js';

export interface DelegationLimits {
  /** How deep the delegations of a conversation may go, counted from the lead. */
  readonly maxDepth: number;
  /** How many delegations one turn of a model may start at once. */
  readonly maxConcurrent: number;
  /** What all the delegations of one run may spend together, in US$. */
  readonly budgetUsd: number;
}

export interface Team {
  /** The models a task may be delegated to, by their catalog ids, each once. */
  readonly executors: readonly string[];
  /** The MemorySmith tools the conversation may call, by name; null for every tool the server serves. */
  readonly tools: readonly string[] | null;
  /** What one conversation may spend, in US$; null for no budget beyond the quota. */
  readonly budgetUsd: number | null;
  readonly delegation: DelegationLimits;
}

const TOOL = /^[A-Za-z0-9_-]{1,64}$/;
/** The most executors a team has. */
export const MAX_EXECUTORS = 8;

const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const recordOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});

/**
 * Reads a team from what the person sent, and checks it against the
 * subscription: a team can narrow the subscription, never widen it (RN-AGT-002).
 */
export function teamOf(raw: unknown, subscription: Subscription): { ok: true; team: Team } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const body = recordOf(raw);

  const rawExecutors = Array.isArray(body['executors']) ? body['executors'] : [];
  const executors: string[] = [];
  if (rawExecutors.length === 0) errors.push('A team has at least one executor.');
  if (rawExecutors.length > MAX_EXECUTORS) errors.push(`A team has at most ${MAX_EXECUTORS} executors.`);
  for (const model of rawExecutors.slice(0, MAX_EXECUTORS)) {
    if (typeof model !== 'string' || !subscription.models.includes(model)) {
      errors.push(`Your subscription does not allow the model ${typeof model === 'string' && model ? model : 'none'}.`);
    } else if (executors.includes(model)) {
      errors.push(`The model ${model} is an executor once.`);
    } else {
      executors.push(model);
    }
  }

  let tools: string[] | null = null;
  if (body['tools'] !== null && body['tools'] !== undefined) {
    if (!Array.isArray(body['tools']) || body['tools'].some((t) => typeof t !== 'string' || !TOOL.test(t))) {
      errors.push('The tools are a list of MemorySmith tool names.');
    } else {
      tools = body['tools'] as string[];
    }
  }

  let budgetUsd: number | null = null;
  if (body['budgetUsd'] !== null && body['budgetUsd'] !== undefined) {
    if (!isNumber(body['budgetUsd'], 0.01, subscription.usageQuotaUsd)) {
      errors.push(`The budget of a conversation is between US$ 0.01 and your quota, US$ ${subscription.usageQuotaUsd}.`);
    } else {
      budgetUsd = body['budgetUsd'];
    }
  }

  const d = recordOf(body['delegation']);
  const caps = subscription.subagents;
  if (caps.maxDepth === 0) {
    errors.push('Your subscription allows no delegation, so no team.');
  } else {
    if (!isNumber(d['maxDepth'], 1, caps.maxDepth) || !Number.isInteger(d['maxDepth'])) {
      errors.push(`The depth of delegation is a whole number from 1 to ${caps.maxDepth}, what your subscription allows.`);
    }
    if (!isNumber(d['maxConcurrent'], 1, caps.maxConcurrent) || !Number.isInteger(d['maxConcurrent'])) {
      errors.push(`Delegations at once are a whole number from 1 to ${caps.maxConcurrent}, what your subscription allows.`);
    }
    if (!isNumber(d['budgetUsd'], 0.01, subscription.usageQuotaUsd)) {
      errors.push('The budget of the delegations of a run is at least US$ 0.01 and at most your quota.');
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  const delegation = { maxDepth: d['maxDepth'] as number, maxConcurrent: d['maxConcurrent'] as number, budgetUsd: d['budgetUsd'] as number };
  return { ok: true, team: { executors, tools, budgetUsd, delegation } };
}

/** Whether a tool of MemorySmith is one the team allows (RN-AGT-003). */
export function toolAllowed(team: Team | null, tool: string): boolean {
  return team?.tools == null || team.tools.includes(tool);
}

export interface DelegationRequest {
  readonly team: Team | null;
  /** The depth of the level delegating: 0 for the lead. */
  readonly depth: number;
  readonly targetModel: string;
  readonly subscription: Subscription;
  /** What the delegations of this run spent so far. */
  readonly spent: number;
  /** Which delegation of this turn it is, counted from 1. */
  readonly ordinal: number;
}

export type DelegationDecision = { readonly ok: true; readonly model: string } | { readonly ok: false; readonly reason: string };

/** Whether a delegation may run, and on which executor (RN-DEL-001 to RN-DEL-004). */
export function delegationOf(request: DelegationRequest): DelegationDecision {
  const { team, depth, subscription } = request;
  if (!team) return { ok: false, reason: 'This conversation has no team to delegate to.' };
  const limits = team.delegation;
  if (depth + 1 > Math.min(limits.maxDepth, subscription.subagents.maxDepth)) {
    return { ok: false, reason: `Delegation may go ${limits.maxDepth} level(s) deep, and this one would go deeper.` };
  }
  if (!team.executors.includes(request.targetModel)) {
    return { ok: false, reason: `"${request.targetModel}" is not an executor of the team. Executors: ${team.executors.join(', ')}.` };
  }
  if (request.ordinal > Math.min(limits.maxConcurrent, subscription.subagents.maxConcurrent)) {
    return { ok: false, reason: `At most ${limits.maxConcurrent} delegation(s) may start in one turn.` };
  }
  if (request.spent >= limits.budgetUsd) {
    return { ok: false, reason: `The delegations of this run spent their budget, US$ ${limits.budgetUsd}.` };
  }
  if (!subscription.models.includes(request.targetModel)) {
    return { ok: false, reason: `Your subscription no longer allows ${request.targetModel}.` };
  }
  return { ok: true, model: request.targetModel };
}
