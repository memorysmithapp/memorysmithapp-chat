/**
 * One run: the person's message answered by a model, which may call the
 * MemorySmith tools and delegate to the models of its team, under the
 * guardrail (INV-10), within the usage quota and the team's limits, until it
 * ends its turn, is stopped, or is refused.
 *
 * Every call of a model is metered before the next one is made (RN-USE-001),
 * and what the run adds to the conversation is stored after every step, so a
 * run that fails keeps what it already did.
 */

import { delegationOf, toolAllowed, type Team } from '../domain/teams.js';
import { costOf, modelOf, type CatalogModel } from '../domain/catalog.js';
import { mayUse, type Subscription } from '../domain/subscription.js';
import { outOfScope, scopeOf } from '../domain/notebooks.js';
import { allowanceOf, dollars, monthOf, renewalOf } from '../domain/usage.js';
import type { ContentBlock, Message, Model, SystemContentBlock, Tool } from '../bedrock/model.js';
import { MODEL_ERROR_MESSAGES, modelErrorOf } from '../bedrock/model.js';
import type { McpSession, McpTool } from '../mcp/client.js';
import type { Attachment, CallRecord, Conversation, StoredBlock, StoredMessage, SubscriptionData } from '../store/data.js';
import { contextOf, delegatedPreambleOf, executorLineOf, NOT_KEPT, NOT_KEPT_TEXT, systemTextOf, teamProfilesOf, type ContextSection, type TeamProfile } from './context.js';

export type RunEvent =
  | { type: 'context'; sections: ContextSection[]; depth: number; delegation: string | null }
  | { type: 'text'; text: string; depth: number; delegation: string | null }
  | { type: 'tool_call'; id: string; name: string; input: unknown; depth: number; delegation: string | null }
  | { type: 'tool_result'; id: string; text: string; isError: boolean; depth: number; delegation: string | null }
  | { type: 'delegation'; id: string; agent: string; model: string; task: string; depth: number }
  | { type: 'usage'; model: string; inputTokens: number; outputTokens: number; costUsd: number; depth: number; delegation: string | null }
  | { type: 'call'; call: CallRecord; depth: number; delegation: string | null }
  | { type: 'guardrail'; message: string; depth: number; delegation: string | null }
  | { type: 'error'; code: string; message: string; depth: number; delegation: string | null };

export interface AttachmentReader {
  read(attachment: Attachment): Promise<Uint8Array>;
}

export interface RunInput {
  readonly runId: string;
  readonly environment: string;
  readonly email: string;
  readonly subscription: Subscription;
  readonly conversation: Conversation;
  readonly projectInstructions: string | null;
  readonly attachments: readonly Attachment[];
  /** The team the conversation delegates to; null for none. */
  readonly team: Team | null;
  readonly model: string;
  readonly text: string;
  readonly modelProfiles: Readonly<Record<string, string>>;
  /** The guardrail every call carries (INV-10), named in what a call records. */
  readonly guardrail: { readonly id: string; readonly version: string };
}

export interface RunDeps {
  readonly model: Model;
  readonly session: McpSession;
  readonly data: SubscriptionData;
  readonly reader: AttachmentReader;
  readonly emit: (event: RunEvent) => void;
  readonly signal: AbortSignal;
  readonly now?: () => Date;
}

export interface RunOutcome {
  readonly stopReason: 'end_turn' | 'stopped' | 'guardrail' | 'refused' | 'error' | 'max_steps';
  readonly conversation: Conversation;
  readonly costUsd: number;
}

export const DELEGATE_TOOL = 'delegate_to_model';
export const MAX_STEPS = 25;
const SUBAGENT_MAX_STEPS = 15;

const STOPPED_TEXT = 'The person stopped the run before this tool was called.';

/** Converse wants a user first and roles in turn: two messages of one role become one. */
export function normalize(messages: readonly Message[]): Message[] {
  const out: Message[] = [];
  for (const message of messages) {
    const last = out.at(-1);
    if (last && last.role === message.role) last.content = [...(last.content ?? []), ...(message.content ?? [])];
    else out.push({ role: message.role, content: [...(message.content ?? [])] });
  }
  while (out.length > 0 && out[0]!.role !== 'user') out.shift();
  // A tool use left without its result, by a run that ended before it, gets one: Converse refuses the history otherwise.
  for (let i = 0; i < out.length; i += 1) {
    const message = out[i]!;
    if (message.role !== 'assistant') continue;
    const uses = (message.content ?? []).flatMap((block) => ('toolUse' in block && block.toolUse ? [block.toolUse.toolUseId] : []));
    if (uses.length === 0) continue;
    const next = out[i + 1];
    const answered = new Set(
      (next?.role === 'user' ? (next.content ?? []) : []).flatMap((block) => ('toolResult' in block && block.toolResult ? [block.toolResult.toolUseId] : [])),
    );
    const missing = uses.filter((id) => id && !answered.has(id));
    if (missing.length === 0) continue;
    const results = missing.map((toolUseId) => ({ toolResult: { toolUseId, content: [{ text: 'No result: the run ended before this tool was called.' }], status: 'error' } }) as ContentBlock);
    if (next?.role === 'user') next.content = [...results, ...(next.content ?? [])];
    else out.splice(i + 1, 0, { role: 'user', content: results });
  }
  return out;
}

/** The kept messages a model receives: a failure kept to show the person is not part of the conversation (RN-CHAT-004). */
export function historyOf(stored: readonly StoredMessage[]): Message[] {
  return stored.filter((message) => !message.meta?.['error']).map(messageOf);
}

export function messageOf(stored: StoredMessage): Message {
  return { role: stored.role, content: stored.content.map(blockOf) };
}

/** A kept block as Converse accepts it: a tool use kept with a field of the stream's event is read without it. */
function blockOf(block: StoredBlock): ContentBlock {
  const use = (block as { toolUse?: { toolUseId: string; name: string; input: unknown } }).toolUse;
  if (!use) return block as ContentBlock;
  return { toolUse: { toolUseId: use.toolUseId, name: use.name, input: use.input as never } };
}

/** A document's name, as Converse accepts it: letters, digits, single spaces, hyphens, parentheses and brackets. */
export function documentNameOf(name: string, index: number): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9\-()[\] ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${base || 'attachment'} ${index + 1}`;
}

function toolsOf(tools: readonly McpTool[], team: Team | null): Tool[] {
  return tools
    .filter((tool) => toolAllowed(team, tool.name))
    .map((tool) => ({
      toolSpec: { name: tool.name, description: tool.description.slice(0, 10_000) || tool.name, inputSchema: { json: tool.inputSchema as never } },
    }));
}

/** The delegation tool: the executors of the team, what each does well and costs, and the profiles they may work as (RN-DEL-001). */
function delegateToolOf(executors: readonly string[], profiles: readonly TeamProfile[]): Tool {
  return {
    toolSpec: {
      name: DELEGATE_TOOL,
      description: [
        'Delegates a part of the task to an executor of your team, which runs on its own model, as the agent profile you give it, and answers with its result.',
        'The executors:',
        ...executors.map(executorLineOf),
        ...(profiles.length > 0 ? ['The profiles an executor may work as:', ...profiles.map((p) => `- ${p.label}: ${p.description || 'no description'}`)] : []),
      ].join('\n'),
      inputSchema: {
        json: {
          type: 'object',
          properties: {
            model: { type: 'string', enum: [...executors], description: 'The executor to delegate to, by its model.' },
            ...(profiles.length > 0
              ? { profile: { type: 'string', enum: profiles.map((p) => p.label), description: 'The agent profile it works as; leave it out for none.' } }
              : {}),
            task: { type: 'string', description: 'What it must do, in full: it sees nothing of this conversation but the task.' },
          },
          required: ['model', 'task'],
        } as never,
      },
    },
  };
}

interface Budget {
  /** What the subagents of the run spent so far. */
  delegated: number;
  /** What the whole run spent. */
  spent: number;
}

interface Level {
  readonly depth: number;
  readonly delegation: string | null;
  /** The profile every Work session of this level names: the conversation's, or the executor's in the main notebook. */
  readonly profile: string | null;
  readonly model: CatalogModel;
  readonly system: string;
  /** The titles of the sections the system was assembled from. */
  readonly sections: readonly string[];
  readonly messages: Message[];
  readonly tools: Tool[];
  readonly maxSteps: number;
  /** The text of the person's message, guarded at every step of the run (ADR-010). */
  readonly guarded: string | null;
  /** Called after each step with what it added, to keep it. */
  readonly keep: (messages: StoredMessage[]) => Promise<void>;
}

/** How often a run reads whether the person asked it to stop, while a model writes. */
export const STOP_POLL_MS = 1000;

/**
 * Runs the person's message: a stop the person asks for ends the model's answer
 * as it is written, not only between steps, since the stream the page reads
 * may not tell the function it was closed (RN-MCP-004).
 */
export async function run(input: RunInput, deps: RunDeps): Promise<RunOutcome> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (deps.signal.aborted) abort();
  else deps.signal.addEventListener('abort', abort, { once: true });
  let reading = false;
  const poll = setInterval(() => {
    if (reading || controller.signal.aborted) return;
    reading = true;
    deps.data
      .stopRequested(input.runId)
      .then((stop) => stop && abort(), () => {})
      .finally(() => {
        reading = false;
      });
  }, STOP_POLL_MS);
  try {
    return await runMessage(input, deps, controller.signal);
  } finally {
    clearInterval(poll);
    deps.signal.removeEventListener('abort', abort);
  }
}

async function runMessage(input: RunInput, deps: RunDeps, stop: AbortSignal): Promise<RunOutcome> {
  const now = deps.now ?? (() => new Date());
  const budget: Budget = { delegated: 0, spent: 0 };
  const team = input.team;
  const limits = team?.delegation ?? null;
  let conversation = input.conversation;
  // The notebooks of the conversation hold every level of the run (RN-NBK-003).
  const scope = scopeOf({ notebook: input.conversation.notebook, readNotebooks: input.conversation.readNotebooks ?? [] });
  const inference = input.conversation.inference ?? null;

  /** The failure of the conversation's own level, kept after the person's message (RN-CHAT-004). */
  let failure: { code: string; message: string } | null = null;
  const emitError = (code: string, message: string, depth: number, delegation: string | null) => {
    if (depth === 0) failure = { code, message };
    deps.emit({ type: 'error', code, message, depth, delegation });
  };

  const model = modelOf(input.model);
  if (!model || !mayUse(input.subscription, input.model)) {
    emitError('model_not_allowed', `The model ${input.model} is not allowed here: pick one your subscription allows.`, 0, null);
    return { stopReason: 'refused', conversation, costUsd: 0 };
  }

  /** What a level may still spend: the quota's month, the team's budget per conversation, its delegations' budget. */
  const leftFor = async (depth: number): Promise<{ left: number; why: 'usage_quota' | 'agent_budget' | 'subagent_budget' }> => {
    const used = (await deps.data.usage(monthOf(now()))).costUsd;
    let left = input.subscription.usageQuotaUsd - used;
    let why: 'usage_quota' | 'agent_budget' | 'subagent_budget' = 'usage_quota';
    if (depth === 0 && team?.budgetUsd != null) {
      const current = (await deps.data.conversation(conversation.id))?.costUsd ?? conversation.costUsd;
      const teamLeft = team.budgetUsd - current;
      if (teamLeft < left) [left, why] = [teamLeft, 'agent_budget'];
    }
    if (depth > 0 && limits) {
      const subLeft = limits.budgetUsd - budget.delegated;
      if (subLeft < left) [left, why] = [subLeft, 'subagent_budget'];
    }
    return { left, why };
  };

  const refusalOf = (why: 'usage_quota' | 'agent_budget' | 'subagent_budget'): string => {
    if (why === 'usage_quota') {
      return `Your subscription used its usage quota of ${dollars(input.subscription.usageQuotaUsd)} for this month. It renews on ${renewalOf(now())}.`;
    }
    if (why === 'agent_budget') {
      return `This conversation reached the budget of its team, ${dollars(team?.budgetUsd ?? 0)}. Start a new conversation to go on.`;
    }
    return `The delegations of this run spent their budget, ${dollars(limits?.budgetUsd ?? 0)}.`;
  };

  const stopped = async () => stop.aborted || (await deps.data.stopRequested(input.runId));

  /** Runs one level, the conversation or a subagent, and answers with its last text. */
  const runLevel = async (level: Level): Promise<{ text: string; reason: RunOutcome['stopReason'] }> => {
    const ev = { depth: level.depth, delegation: level.delegation };
    const systemBlocks: SystemContentBlock[] = [{ text: level.system }];
    if (level.model.cache) systemBlocks.push({ cachePoint: { type: 'default' } });
    let lastText = '';

    for (let step = 0; step < level.maxSteps; step += 1) {
      if (await stopped()) return { text: lastText, reason: 'stopped' };

      const messages = normalize(level.messages).map((message, index, all) => {
        // The person's message of this run is the content the guardrail assesses as input (ADR-010).
        if (level.guarded === null || index !== lastUserTextIndex(all)) return message;
        return {
          role: message.role,
          content: (message.content ?? []).map((block) =>
            'text' in block && block.text === level.guarded ? ({ guardContent: { text: { text: block.text } } } as ContentBlock) : block,
          ),
        };
      });
      const characters = level.system.length + JSON.stringify(messages).length + JSON.stringify(level.tools).length;
      const { left, why } = await leftFor(level.depth);
      const allowance = allowanceOf(level.model, left, characters);
      if (!allowance.ok) {
        emitError(why, refusalOf(why), level.depth, level.delegation);
        return { text: lastText, reason: 'refused' };
      }

      let text = '';
      const toolUses: { toolUseId: string; name: string; input: unknown }[] = [];
      let stopReason = 'end_turn';
      const modelId = input.modelProfiles[level.model.id];
      if (!modelId) {
        emitError('model_unavailable', MODEL_ERROR_MESSAGES.model_unavailable, level.depth, level.delegation);
        return { text: lastText, reason: 'error' };
      }
      const maxTokens = Math.min(allowance.maxTokens, inference?.maxTokens ?? Number.POSITIVE_INFINITY);
      const startedAt = Date.now();
      try {
        for await (const event of deps.model.stream(
          {
            modelId,
            system: systemBlocks,
            messages,
            tools: level.tools,
            maxTokens,
            ...(inference?.temperature != null ? { temperature: inference.temperature } : {}),
            ...(inference?.topP != null ? { topP: inference.topP } : {}),
            ...(inference?.stopSequences.length ? { stopSequences: inference.stopSequences } : {}),
          },
          stop,
        )) {
          if (event.type === 'text') {
            text += event.text;
            deps.emit({ type: 'text', text: event.text, ...ev });
          } else if (event.type === 'toolUse') {
            // Only what Converse defines of a tool use: Bedrock refuses a block with any other field.
            toolUses.push({ toolUseId: event.toolUseId, name: event.name, input: event.input });
          } else if (event.type === 'stop') {
            stopReason = event.reason;
          } else if (event.type === 'usage') {
            const costUsd = costOf(level.model, event.usage, event.guardrailUnits);
            const record = await deps.data.recordCall({
              model: level.model.id,
              conversationId: conversation.id,
              projectId: conversation.projectId,
              agent: level.profile,
              depth: level.depth,
              ...event.usage,
              guardrailUnits: event.guardrailUnits,
              costUsd,
              detail: {
                stopReason,
                latencyMs: Date.now() - startedAt,
                systemCharacters: level.system.length,
                sections: level.sections,
                messages: messages.length,
                tools: level.tools.length,
                maxTokens,
                inference,
                guardrail: input.guardrail,
              },
            });
            budget.spent += costUsd;
            if (level.depth > 0) budget.delegated += costUsd;
            deps.emit({ type: 'usage', model: level.model.id, inputTokens: event.usage.inputTokens, outputTokens: event.usage.outputTokens, costUsd, ...ev });
            deps.emit({ type: 'call', call: record, ...ev });
          }
        }
      } catch (error) {
        if (!stop.aborted) {
          const failure = modelErrorOf(error);
          console.error(`The call of ${level.model.id} failed (${failure.code}): ${failure.message}`);
          emitError(failure.code, MODEL_ERROR_MESSAGES[failure.code], level.depth, level.delegation);
          return { text: lastText, reason: 'error' };
        }
      }
      if (stop.aborted) {
        // What the model wrote before the stop stays in the conversation.
        if (text) await level.keep([{ role: 'assistant', content: [{ text }], at: now().toISOString(), meta: { model: level.model.id, stopped: true } }]);
        return { text: text || lastText, reason: 'stopped' };
      }

      if (stopReason === 'guardrail_intervened') {
        const message = text || 'The guardrail of MemorySmith Chat blocked this message.';
        deps.emit({ type: 'guardrail', message, ...ev });
        await level.keep([{ role: 'assistant', content: [{ text: message }], at: now().toISOString(), meta: { model: level.model.id, guardrail: true } }]);
        return { text: message, reason: 'guardrail' };
      }

      const assistant: StoredBlock[] = [];
      if (text) assistant.push({ text });
      for (const use of toolUses) assistant.push({ toolUse: use });
      if (assistant.length === 0) assistant.push({ text: '…' });
      level.messages.push({ role: 'assistant', content: assistant as ContentBlock[] });
      lastText = text || lastText;
      const added: StoredMessage[] = [{ role: 'assistant', content: assistant, at: now().toISOString(), meta: { model: level.model.id } }];

      if (stopReason !== 'tool_use' || toolUses.length === 0) {
        await level.keep(added);
        return { text: lastText, reason: 'end_turn' };
      }

      const results = await runTools(level, toolUses);
      level.messages.push({ role: 'user', content: results.map((r) => ({ toolResult: r.live })) as ContentBlock[] });
      added.push({
        role: 'user',
        content: results.map((r) => ({ toolResult: r.kept })),
        at: now().toISOString(),
        meta: Object.fromEntries(results.filter((r) => r.meta).map((r) => [r.live.toolUseId, r.meta])),
      });
      await level.keep(added);
      if (results.some((r) => r.stopped)) return { text: lastText, reason: 'stopped' };
    }
    return { text: lastText, reason: 'max_steps' };
  };

  type ToolResult = {
    live: { toolUseId: string; content: { text: string }[]; status: 'success' | 'error' };
    kept: { toolUseId: string; content: { text: string }[]; status: 'success' | 'error' };
    meta?: Record<string, unknown>;
    stopped?: boolean;
  };

  const resultOf = (toolUseId: string, text: string, isError: boolean, keep = true, meta?: Record<string, unknown>, stoppedRun = false): ToolResult => {
    const live = { toolUseId, content: [{ text: text || '(empty)' }], status: isError ? ('error' as const) : ('success' as const) };
    return { live, kept: keep ? live : { ...live, content: [{ text: NOT_KEPT_TEXT }] }, ...(meta ? { meta } : {}), ...(stoppedRun ? { stopped: true } : {}) };
  };

  const runTools = async (level: Level, uses: { toolUseId: string; name: string; input: unknown }[]): Promise<ToolResult[]> => {
    const ev = { depth: level.depth, delegation: level.delegation };
    let ordinal = 0;
    const tasks = uses.map(async (use): Promise<ToolResult> => {
      if (await stopped()) return resultOf(use.toolUseId, STOPPED_TEXT, true, true, undefined, true);
      let input = use.input;
      // The profile of the conversation is the profile of its every Work session (RN-CTX-003).
      const profile = level.profile;
      if (use.name === 'begin_work' && profile && typeof input === 'object' && input !== null && !(input as Record<string, unknown>)['profile']) {
        input = { ...(input as Record<string, unknown>), profile };
      }
      deps.emit({ type: 'tool_call', id: use.toolUseId, name: use.name, input, ...ev });

      if (use.name === DELEGATE_TOOL) {
        ordinal += 1;
        const outcome = await delegate(level, use.toolUseId, input as Record<string, unknown>, ordinal);
        deps.emit({ type: 'tool_result', id: use.toolUseId, text: outcome.text, isError: outcome.isError, ...ev });
        return resultOf(use.toolUseId, outcome.text, outcome.isError, true, outcome.meta);
      }
      if (!toolAllowed(team, use.name)) {
        const text = `The team of this conversation does not allow the tool ${use.name}.`;
        deps.emit({ type: 'tool_result', id: use.toolUseId, text, isError: true, ...ev });
        return resultOf(use.toolUseId, text, true);
      }
      const tool = deps.session.tools.find((t) => t.name === use.name);
      const outside = outOfScope(scope, { name: use.name, readOnly: tool?.readOnly ?? false }, input);
      if (outside) {
        deps.emit({ type: 'tool_result', id: use.toolUseId, text: outside, isError: true, ...ev });
        return resultOf(use.toolUseId, outside, true);
      }
      const outcome = await deps.session.call(use.name, input, deps.signal);
      deps.emit({ type: 'tool_result', id: use.toolUseId, text: outcome.text, isError: outcome.isError, ...ev });
      return resultOf(use.toolUseId, outcome.text, outcome.isError, !NOT_KEPT.has(use.name));
    });
    // Delegations of one turn run at once; the tools of MemorySmith keep their order.
    const delegations = uses.some((use) => use.name === DELEGATE_TOOL);
    if (delegations) return Promise.all(tasks);
    const results: ToolResult[] = [];
    for (const task of tasks) results.push(await task);
    return results;
  };

  const delegate = async (
    level: Level,
    id: string,
    args: Record<string, unknown>,
    ordinal: number,
  ): Promise<{ text: string; isError: boolean; meta?: Record<string, unknown> }> => {
    const target = typeof args['model'] === 'string' ? args['model'] : '';
    const task = typeof args['task'] === 'string' ? args['task'].trim() : '';
    const decision = delegationOf({ team, depth: level.depth, targetModel: target, subscription: input.subscription, spent: budget.delegated, ordinal });
    if (!decision.ok) return { text: `Delegation refused: ${decision.reason}`, isError: true };
    if (!task) return { text: 'Delegation refused: the task is empty.', isError: true };
    const targetModel = modelOf(decision.model);
    if (!targetModel) return { text: `Delegation refused: the model ${decision.model} is not in the catalog.`, isError: true };
    const label = typeof args['profile'] === 'string' && args['profile'].trim() ? args['profile'].trim() : null;
    const profile = label ? teamProfiles.find((p) => p.label === label) : undefined;
    if (label && !profile) {
      return { text: `Delegation refused: "${label}" is not a profile of this conversation's notebooks. Profiles: ${teamProfiles.map((p) => p.label).join(', ') || 'none'}.`, isError: true };
    }
    const depth = level.depth + 1;
    deps.emit({ type: 'delegation', id, agent: profile?.name ?? targetModel.name, model: targetModel.id, task, depth });

    // An executor has the conversation's notebooks and context, a preamble of its own, and the profile the lead gave it (RN-DEL-003).
    const profileSection: ContextSection[] = [];
    if (profile) {
      const read = await deps.session.call('get_agent_profile', { notebook: profile.notebook, name: profile.name });
      profileSection.push({
        source: 'memorysmith',
        title: `MemorySmith: the profile ${profile.name} of the notebook ${profile.notebook}`,
        text: read.isError ? `[MemorySmith could not answer get_agent_profile: ${read.text}]` : read.text,
        notebook: profile.notebook,
        part: 'profile',
      });
    }
    const sections: ContextSection[] = [
      {
        source: 'chat',
        title: 'MemorySmith Chat',
        text: delegatedPreambleOf({ environment: input.environment, model: targetModel, depth, today: now().toISOString().slice(0, 10), profile: profile?.name ?? null }),
      },
      ...profileSection,
      ...conversationSections.slice(1).filter((section) => section.source !== 'policy'),
    ];
    deps.emit({ type: 'context', sections, depth, delegation: id });
    const canDelegate = limits !== null && depth < limits.maxDepth;
    const before = budget.delegated;
    const outcome = await runLevel({
      depth,
      delegation: id,
      profile: profile && profile.notebook === conversation.notebook ? profile.name : null,
      model: targetModel,
      system: systemTextOf(sections),
      sections: sections.map((section) => section.title),
      messages: [{ role: 'user', content: [{ text: task }] }],
      tools: [...toolsOf(deps.session.tools, team), ...(canDelegate && team ? [delegateToolOf(team.executors, teamProfiles)] : [])],
      maxSteps: SUBAGENT_MAX_STEPS,
      guarded: null,
      keep: async () => {},
    });
    const meta = { agent: profile?.name ?? null, model: targetModel.id, costUsd: budget.delegated - before, reason: outcome.reason };
    if (outcome.reason !== 'end_turn') {
      return { text: `The delegation to ${targetModel.name} ended without finishing (${outcome.reason}).${outcome.text ? ` Its last text: ${outcome.text}` : ''}`, isError: true, meta };
    }
    return { text: outcome.text || '(It answered nothing.)', isError: false, meta };
  };

  /** The profiles of the conversation's notebooks, which the lead gives its executors (RN-DEL-001). */
  let teamProfiles: TeamProfile[] = [];

  // ---- The conversation's own level ------------------------------------------------


  const readable = input.attachments.filter((a) => a.state === 'ready' && ((a.kind === 'document' && model.documents) || (a.kind === 'image' && model.images)));
  const unreadable = input.attachments.filter((a) => a.state === 'ready' && !readable.includes(a));
  const attachmentNote = unreadable.length
    ? `${model.name} cannot read these attachments of the conversation, which are left out: ${unreadable.map((a) => a.name).join(', ')}.`
    : null;

  let conversationSections: ContextSection[];
  try {
    if (team) {
      teamProfiles = await teamProfilesOf(deps.session, [...(conversation.notebook ? [conversation.notebook] : []), ...(conversation.readNotebooks ?? [])]);
    }
    conversationSections = await contextOf({
      session: deps.session,
      environment: input.environment,
      email: input.email,
      model,
      notebook: conversation.notebook,
      readNotebooks: conversation.readNotebooks ?? [],
      projectInstructions: input.projectInstructions,
      team,
      teamProfiles,
      today: now().toISOString().slice(0, 10),
      attachmentNote,
    });
  } catch (error) {
    emitError('memorysmith', error instanceof Error ? error.message : 'MemorySmith did not answer.', 0, null);
    return { stopReason: 'error', conversation, costUsd: 0 };
  }
  const sections = conversationSections;
  deps.emit({ type: 'context', sections, depth: 0, delegation: null });

  const history = historyOf(await deps.data.messages(conversation.id));
  const blocks: ContentBlock[] = [];
  for (const [index, attachment] of readable.slice(0, 5).entries()) {
    const bytes = await deps.reader.read(attachment);
    blocks.push(
      attachment.kind === 'document'
        ? ({ document: { format: attachment.format, name: documentNameOf(attachment.name, index), source: { bytes } } } as ContentBlock)
        : ({ image: { format: attachment.format, source: { bytes } } } as ContentBlock),
    );
  }
  // The conversation's attachments not yet sent go with this message, and stay with it (RN-STO-004).
  const sent = input.attachments.filter((a) => a.conversationId === conversation.id && !a.messageAt);
  const userMessage: StoredMessage = {
    role: 'user',
    content: [{ text: input.text }],
    at: now().toISOString(),
    ...(sent.length > 0 ? { meta: { attachments: sent.map((a) => ({ id: a.id, name: a.name, size: a.size })) } } : {}),
  };
  conversation = await deps.data.appendMessages(conversation, [userMessage]);
  for (const attachment of sent) await deps.data.putAttachment({ ...attachment, messageAt: userMessage.at });

  const messages = normalize([...history, messageOf(userMessage)]);
  if (blocks.length > 0 && messages[0]) messages[0] = { role: 'user', content: [...blocks, ...(messages[0].content ?? [])] };

  const delegates = team ? [delegateToolOf(team.executors, teamProfiles)] : [];
  const tools = [...toolsOf(deps.session.tools, team), ...delegates];
  const outcome = await runLevel({
    depth: 0,
    delegation: null,
    profile: null,
    model,
    system: systemTextOf(sections),
    sections: sections.map((section) => section.title),
    messages,
    tools,
    maxSteps: MAX_STEPS,
    guarded: input.text,
    keep: async (added) => {
      conversation = await deps.data.appendMessages(conversation, added);
    },
  });
  const shown = failure as { code: string; message: string } | null;
  if (shown && (outcome.reason === 'error' || outcome.reason === 'refused')) {
    await deps.data.appendMessages(conversation, [{ role: 'assistant', content: [{ text: shown.message }], at: now().toISOString(), meta: { error: shown.code } }]);
  }
  conversation = (await deps.data.conversation(conversation.id)) ?? conversation;
  return { stopReason: outcome.reason, conversation, costUsd: budget.spent };
}

function lastUserTextIndex(messages: readonly Message[]): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]!.role === 'user' && (messages[i]!.content ?? []).some((block) => 'text' in block)) return i;
  }
  return -1;
}
