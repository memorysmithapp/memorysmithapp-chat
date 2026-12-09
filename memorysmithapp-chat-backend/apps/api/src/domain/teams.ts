/**
 * Teams and the delegations inside them (ADR-012, ADR-013).
 *
 * A conversation is answered by one agent, a MemorySmith agent profile on a
 * model, or by a team. A team names no agent of its own: who does what comes
 * from MemorySmith's agent profiles, read live and never copied (RN-CTX-003).
 * The team says only who leads and who takes tasks, each on one model, and the
 * limits the chat enforces on them, within what the subscription allows
 * (RN-AGT-001, RN-AGT-002): the MemorySmith tools they may call, a budget per
 * conversation, and the depth, concurrency and budget of the delegations.
 */

import type { Subscription } from './subscription.js';

/** A MemorySmith agent profile: the notebook it lives in and its name. */
export interface ProfileRef {
  readonly notebook: string;
  readonly name: string;
}

/** A profile of the team on the model it runs on. */
export interface Member {
  readonly profile: ProfileRef;
  readonly model: string;
}

export interface DelegationLimits {
  /** How deep the delegations of a conversation may go, counted from the lead. */
  readonly maxDepth: number;
  /** How many members one turn of a model may start at once. */
  readonly maxConcurrent: number;
  /** What all the delegations of one run may spend together, in US$. */
  readonly budgetUsd: number;
}

export interface Team {
  readonly id: string;
  readonly name: string;
  /** Who answers the person: a profile, or the default assistant, on one model. */
  readonly lead: { readonly profile: ProfileRef | null; readonly model: string };
  /** Who takes the tasks the lead delegates, each on its own model. */
  readonly members: readonly Member[];
  /** The MemorySmith tools the team may call, by name; null for every tool the server serves. */
  readonly tools: readonly string[] | null;
  /** What one conversation under it may spend, in US$; null for no budget beyond the quota. */
  readonly budgetUsd: number | null;
  /** The limits of its delegations; null when it has no members. */
  readonly delegation: DelegationLimits | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type TeamInput = Omit<Team, 'id' | 'createdAt' | 'updatedAt'>;

const NAME = /^[\p{L}\p{N} ._()-]{1,64}$/u;
const TOOL = /^[A-Za-z0-9_-]{1,64}$/;
/** The most members a team has. */
export const MAX_MEMBERS = 8;

const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const recordOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});

function profileOf(raw: unknown): ProfileRef | null {
  const p = recordOf(raw);
  const notebook = typeof p['notebook'] === 'string' ? p['notebook'].trim() : '';
  const name = typeof p['name'] === 'string' ? p['name'].trim() : '';
  return notebook && name && notebook.length <= 64 && name.length <= 120 ? { notebook, name } : null;
}

/**
 * Reads a team from what the person sent, and checks it against the
 * subscription: a team can narrow the subscription, never widen it (RN-AGT-002).
 */
export function teamInputOf(raw: unknown, subscription: Subscription): { ok: true; input: TeamInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const body = recordOf(raw);
  const allowed = (model: string, who: string) => {
    if (!subscription.models.includes(model)) errors.push(`Your subscription does not allow the model ${model || 'none'}, of ${who}.`);
  };

  const name = typeof body['name'] === 'string' ? body['name'].trim() : '';
  if (!NAME.test(name)) errors.push('The name has 1 to 64 letters, digits, spaces or . _ ( ) -.');

  const rawLead = recordOf(body['lead']);
  let leadProfile: ProfileRef | null = null;
  if (rawLead['profile'] !== null && rawLead['profile'] !== undefined) {
    leadProfile = profileOf(rawLead['profile']);
    if (!leadProfile) errors.push('The profile that leads names its notebook and its name.');
  }
  const leadModel = typeof rawLead['model'] === 'string' ? rawLead['model'] : '';
  allowed(leadModel, 'the lead');

  const members: Member[] = [];
  const rawMembers = Array.isArray(body['members']) ? body['members'] : [];
  if (rawMembers.length > MAX_MEMBERS) errors.push(`A team has at most ${MAX_MEMBERS} members.`);
  for (const raw of rawMembers.slice(0, MAX_MEMBERS)) {
    const member = recordOf(raw);
    const profile = profileOf(member['profile']);
    const model = typeof member['model'] === 'string' ? member['model'] : '';
    if (!profile) {
      errors.push('Each member is a profile: its notebook and its name.');
      continue;
    }
    allowed(model, profile.name);
    if (members.some((m) => m.profile.name.toLowerCase() === profile.name.toLowerCase()) || leadProfile?.name.toLowerCase() === profile.name.toLowerCase()) {
      errors.push(`The profile ${profile.name} is in the team once: a delegation reaches a member by its name.`);
    }
    members.push({ profile, model });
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

  let delegation: DelegationLimits | null = null;
  if (members.length > 0) {
    const d = recordOf(body['delegation']);
    const caps = subscription.subagents;
    const before = errors.length;
    if (caps.maxDepth === 0) {
      errors.push('Your subscription allows no delegation: a team has no members.');
    } else {
      if (!isNumber(d['maxDepth'], 1, caps.maxDepth) || !Number.isInteger(d['maxDepth'])) {
        errors.push(`The depth of delegation is a whole number from 1 to ${caps.maxDepth}, what your subscription allows.`);
      }
      if (!isNumber(d['maxConcurrent'], 1, caps.maxConcurrent) || !Number.isInteger(d['maxConcurrent'])) {
        errors.push(`Members at once are a whole number from 1 to ${caps.maxConcurrent}, what your subscription allows.`);
      }
      if (!isNumber(d['budgetUsd'], 0.01, subscription.usageQuotaUsd)) {
        errors.push('The budget of the delegations of a run is at least US$ 0.01 and at most your quota.');
      }
    }
    if (errors.length === before) {
      delegation = { maxDepth: d['maxDepth'] as number, maxConcurrent: d['maxConcurrent'] as number, budgetUsd: d['budgetUsd'] as number };
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, input: { name, lead: { profile: leadProfile, model: leadModel }, members, tools, budgetUsd, delegation } };
}

/** Whether a tool of MemorySmith is one the team may call (RN-AGT-003). */
export function toolAllowed(team: Team | null, tool: string): boolean {
  return team?.tools == null || team.tools.includes(tool);
}

/** The notebooks of a team's members, which its run reads beside the conversation's (RN-NBK-003). */
export function memberNotebooksOf(team: Team | null): string[] {
  return [...new Set((team?.members ?? []).map((member) => member.profile.notebook))];
}

export interface DelegationRequest {
  readonly team: Team | null;
  /** The member delegating now, or null for the lead. */
  readonly delegator: Member | null;
  /** The depth of the delegator: 0 for the lead. */
  readonly depth: number;
  readonly targetName: string;
  readonly subscription: Subscription;
  /** What the delegations of this run spent so far. */
  readonly spent: number;
  /** Which delegation of this turn it is, counted from 1. */
  readonly ordinal: number;
}

export type DelegationDecision = { readonly ok: true; readonly member: Member } | { readonly ok: false; readonly reason: string };

/** Whether a delegation may run, and to which member (RN-DEL-001 to RN-DEL-004). */
export function delegationOf(request: DelegationRequest): DelegationDecision {
  const { team, delegator, depth, subscription } = request;
  const limits = team?.delegation ?? null;
  if (!team || !limits || team.members.length === 0) return { ok: false, reason: 'This conversation has no team to delegate to.' };
  if (depth + 1 > Math.min(limits.maxDepth, subscription.subagents.maxDepth)) {
    return { ok: false, reason: `Delegation may go ${limits.maxDepth} level(s) deep, and this one would go deeper.` };
  }
  const reachable = team.members.filter((m) => m !== delegator);
  const member = reachable.find((m) => m.profile.name === request.targetName);
  if (!member) {
    return { ok: false, reason: `The team does not allow delegating to "${request.targetName}". Allowed: ${reachable.map((m) => m.profile.name).join(', ') || 'none'}.` };
  }
  if (request.ordinal > Math.min(limits.maxConcurrent, subscription.subagents.maxConcurrent)) {
    return { ok: false, reason: `At most ${limits.maxConcurrent} member(s) may start in one turn.` };
  }
  if (request.spent >= limits.budgetUsd) {
    return { ok: false, reason: `The delegations of this run spent their budget, US$ ${limits.budgetUsd}.` };
  }
  if (!subscription.models.includes(member.model)) {
    return { ok: false, reason: `Your subscription no longer allows ${member.model}, the model of "${member.profile.name}".` };
  }
  return { ok: true, member };
}
