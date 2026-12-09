/**
 * Teams and the delegations inside them (ADR-016).
 *
 * A conversation is answered by its agent: the agent profile of its main
 * notebook, or the default assistant, on the model it chose, with the notebooks
 * it chose. A team is independent of all three: it names the models that
 * agent may delegate parts of a task to, and the limits the chat enforces on
 * the conversation and its delegations, within what the subscription allows
 * (RN-AGT-001, RN-AGT-002): the MemorySmith tools it may call, a budget per
 * conversation, and the depth, concurrency and budget of the delegations. A
 * delegation works as the conversation's agent, on another model.
 */

import type { Subscription } from './subscription.js';

export interface DelegationLimits {
  /** How deep the delegations of a conversation may go, counted from its agent. */
  readonly maxDepth: number;
  /** How many delegations one turn of a model may start at once. */
  readonly maxConcurrent: number;
  /** What all the delegations of one run may spend together, in US$. */
  readonly budgetUsd: number;
}

export interface Team {
  readonly id: string;
  readonly name: string;
  /** The models a task may be delegated to, by their catalog ids, each once. */
  readonly models: readonly string[];
  /** The MemorySmith tools the conversation may call, by name; null for every tool the server serves. */
  readonly tools: readonly string[] | null;
  /** What one conversation under it may spend, in US$; null for no budget beyond the quota. */
  readonly budgetUsd: number | null;
  readonly delegation: DelegationLimits;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type TeamInput = Omit<Team, 'id' | 'createdAt' | 'updatedAt'>;

const NAME = /^[\p{L}\p{N} ._()-]{1,64}$/u;
const TOOL = /^[A-Za-z0-9_-]{1,64}$/;
/** The most models a team delegates to. */
export const MAX_MODELS = 8;

const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const recordOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});

/**
 * Reads a team from what the person sent, and checks it against the
 * subscription: a team can narrow the subscription, never widen it (RN-AGT-002).
 */
export function teamInputOf(raw: unknown, subscription: Subscription): { ok: true; input: TeamInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const body = recordOf(raw);

  const name = typeof body['name'] === 'string' ? body['name'].trim() : '';
  if (!NAME.test(name)) errors.push('The name has 1 to 64 letters, digits, spaces or . _ ( ) -.');

  const rawModels = Array.isArray(body['models']) ? body['models'] : [];
  const models: string[] = [];
  if (rawModels.length === 0) errors.push('A team delegates to at least one model.');
  if (rawModels.length > MAX_MODELS) errors.push(`A team delegates to at most ${MAX_MODELS} models.`);
  for (const model of rawModels.slice(0, MAX_MODELS)) {
    if (typeof model !== 'string' || !subscription.models.includes(model)) {
      errors.push(`Your subscription does not allow the model ${typeof model === 'string' && model ? model : 'none'}.`);
    } else if (models.includes(model)) {
      errors.push(`The model ${model} is in the team once.`);
    } else {
      models.push(model);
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
  return { ok: true, input: { name, models, tools, budgetUsd, delegation } };
}

/** Whether a tool of MemorySmith is one the team may call (RN-AGT-003). */
export function toolAllowed(team: Team | null, tool: string): boolean {
  return team?.tools == null || team.tools.includes(tool);
}

export interface DelegationRequest {
  readonly team: Team | null;
  /** The depth of the level delegating: 0 for the conversation's agent. */
  readonly depth: number;
  readonly targetModel: string;
  readonly subscription: Subscription;
  /** What the delegations of this run spent so far. */
  readonly spent: number;
  /** Which delegation of this turn it is, counted from 1. */
  readonly ordinal: number;
}

export type DelegationDecision = { readonly ok: true; readonly model: string } | { readonly ok: false; readonly reason: string };

/** Whether a delegation may run, and on which model (RN-DEL-001 to RN-DEL-004). */
export function delegationOf(request: DelegationRequest): DelegationDecision {
  const { team, depth, subscription } = request;
  if (!team) return { ok: false, reason: 'This conversation has no team to delegate to.' };
  const limits = team.delegation;
  if (depth + 1 > Math.min(limits.maxDepth, subscription.subagents.maxDepth)) {
    return { ok: false, reason: `Delegation may go ${limits.maxDepth} level(s) deep, and this one would go deeper.` };
  }
  if (!team.models.includes(request.targetModel)) {
    return { ok: false, reason: `The team does not delegate to "${request.targetModel}". Allowed: ${team.models.join(', ')}.` };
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
