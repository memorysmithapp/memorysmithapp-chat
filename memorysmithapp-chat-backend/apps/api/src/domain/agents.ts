/**
 * Agent definitions and the policy of their subagents (ADR-012, ADR-013).
 *
 * An agent definition is what the chat runs an agent under: optionally a
 * MemorySmith agent profile, read live and never copied (RN-CTX-003), and a
 * policy the chat enforces on it, which the person writes within what their
 * subscription allows (RN-AGT-001): the models it may use, the MemorySmith
 * tools it may call, its budget per conversation and the subagents it may
 * delegate to.
 */

import type { Subscription } from './subscription.js';

export interface SubagentPolicy {
  /** The agent definitions this one may delegate to. */
  readonly agents: readonly string[];
  /** How deep the delegations of a conversation may go, counted from it. */
  readonly maxDepth: number;
  /** How many subagents one turn of a model may start at once. */
  readonly maxConcurrent: number;
  /** What all the delegations of one run may spend together, in US$. */
  readonly budgetUsd: number;
}

export interface AgentDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** A MemorySmith agent profile: its notebook and its name, read at the start of every run. */
  readonly profile: { readonly notebook: string; readonly name: string } | null;
  /** The models it may run on, the first the default; all within the entitlement. */
  readonly models: readonly string[];
  /** The MemorySmith tools it may call, by name; null for every tool the server serves. */
  readonly tools: readonly string[] | null;
  /** What one conversation under it may spend, in US$; null for no budget beyond the quota. */
  readonly budgetUsd: number | null;
  readonly subagents: SubagentPolicy | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type AgentInput = Omit<AgentDefinition, 'id' | 'createdAt' | 'updatedAt'>;

const NAME = /^[\p{L}\p{N} ._()-]{1,64}$/u;
const TOOL = /^[A-Za-z0-9_-]{1,64}$/;

const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/**
 * Reads an agent definition from what the person sent, and checks it against
 * the subscription: a policy can narrow the subscription, never widen it
 * (RN-AGT-002).
 */
export function agentInputOf(
  raw: unknown,
  subscription: Subscription,
  knownAgents: readonly string[],
): { ok: true; input: AgentInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const name = typeof body['name'] === 'string' ? body['name'].trim() : '';
  if (!NAME.test(name)) errors.push('The name has 1 to 64 letters, digits, spaces or . _ ( ) -.');
  const description = typeof body['description'] === 'string' ? body['description'].trim().slice(0, 500) : '';

  let profile: AgentInput['profile'] = null;
  if (body['profile'] !== null && body['profile'] !== undefined) {
    const p = body['profile'] as Record<string, unknown>;
    if (typeof p['notebook'] === 'string' && p['notebook'] && typeof p['name'] === 'string' && p['name']) {
      profile = { notebook: p['notebook'], name: p['name'] };
    } else {
      errors.push('A profile names its notebook and its name.');
    }
  }

  const models = Array.isArray(body['models']) ? body['models'].filter((m): m is string => typeof m === 'string') : [];
  if (models.length === 0) errors.push('An agent runs on at least one model.');
  for (const model of models) {
    if (!subscription.models.includes(model)) errors.push(`Your subscription does not allow the model ${model}.`);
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

  let subagents: SubagentPolicy | null = null;
  if (body['subagents'] !== null && body['subagents'] !== undefined) {
    const s = body['subagents'] as Record<string, unknown>;
    const agents = Array.isArray(s['agents']) ? s['agents'].filter((a): a is string => typeof a === 'string') : [];
    const caps = subscription.subagents;
    if (agents.length === 0) errors.push('A subagent policy names at least one agent definition.');
    for (const agent of agents) {
      if (!knownAgents.includes(agent)) errors.push(`There is no agent definition ${agent}.`);
    }
    if (!isNumber(s['maxDepth'], 1, caps.maxDepth) || !Number.isInteger(s['maxDepth'])) {
      errors.push(
        caps.maxDepth === 0
          ? 'Your subscription allows no subagents.'
          : `The depth of delegation is a whole number from 1 to ${caps.maxDepth}, what your subscription allows.`,
      );
    }
    if (!isNumber(s['maxConcurrent'], 1, caps.maxConcurrent) || !Number.isInteger(s['maxConcurrent'])) {
      errors.push(`Subagents at once are a whole number from 1 to ${caps.maxConcurrent}, what your subscription allows.`);
    }
    if (!isNumber(s['budgetUsd'], 0.01, subscription.usageQuotaUsd)) {
      errors.push('The budget of the subagents of a run is at least US$ 0.01 and at most your quota.');
    }
    if (errors.length === 0) {
      subagents = {
        agents,
        maxDepth: s['maxDepth'] as number,
        maxConcurrent: s['maxConcurrent'] as number,
        budgetUsd: s['budgetUsd'] as number,
      };
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, input: { name, description, profile, models, tools, budgetUsd, subagents } };
}

/** Whether a tool of MemorySmith is one the agent may call (RN-AGT-003). */
export function toolAllowed(agent: AgentDefinition | null, tool: string): boolean {
  return agent?.tools == null || agent.tools.includes(tool);
}

export interface DelegationRequest {
  /** The policy of the conversation's own agent, which bounds the whole tree of delegations. */
  readonly root: SubagentPolicy | null;
  /** The agent delegating now, whose own list names whom it may delegate to. */
  readonly delegator: AgentDefinition | null;
  /** The depth of the delegator: 0 for the conversation itself. */
  readonly depth: number;
  readonly target: AgentDefinition | undefined;
  readonly targetName: string;
  /** The model asked for, if any. */
  readonly model: string | undefined;
  readonly subscription: Subscription;
  /** What the delegations of this run spent so far. */
  readonly spent: number;
  /** Which delegation of this turn it is, counted from 1. */
  readonly ordinal: number;
}

export type DelegationDecision = { readonly ok: true; readonly model: string } | { readonly ok: false; readonly reason: string };

/** Whether a delegation may run, and on which model (RN-DEL-001 to RN-DEL-004). */
export function delegationOf(request: DelegationRequest): DelegationDecision {
  const { root, delegator, depth, target, subscription } = request;
  const own = delegator?.subagents ?? null;
  if (!root || !own) return { ok: false, reason: 'This agent may not delegate: its policy names no subagents.' };
  if (depth + 1 > Math.min(root.maxDepth, subscription.subagents.maxDepth)) {
    return { ok: false, reason: `Delegation may go ${root.maxDepth} level(s) deep, and this one would go deeper.` };
  }
  if (!target || !own.agents.includes(target.id)) {
    return { ok: false, reason: `The policy does not allow delegating to "${request.targetName}". Allowed: ${own.agents.join(', ') || 'none'}.` };
  }
  if (request.ordinal > Math.min(root.maxConcurrent, subscription.subagents.maxConcurrent)) {
    return { ok: false, reason: `At most ${root.maxConcurrent} subagent(s) may start in one turn.` };
  }
  if (request.spent >= root.budgetUsd) {
    return { ok: false, reason: `The subagents of this run spent their budget, US$ ${root.budgetUsd}.` };
  }
  const model = request.model ?? target.models.find((m) => subscription.models.includes(m));
  if (!model || !target.models.includes(model) || !subscription.models.includes(model)) {
    return { ok: false, reason: `The agent "${target.name}" may run on ${target.models.join(', ')}, not on ${request.model ?? 'no model'}.` };
  }
  return { ok: true, model };
}
