/**
 * The start of the system prompt, built from MemorySmith at the start of every
 * run and kept nowhere (RN-CTX-001 to RN-CTX-004). Its order is fixed:
 *
 * 1. the chat's own preamble: who the assistant works for, on which model;
 * 2. the MCP server's instructions, as every client of it receives them;
 * 3. `whoami`: who the connector acts as, and the reading path;
 * 4. the notebook's context, when the conversation opens inside one;
 * 5. the agent profile it works as, when it has one;
 * 6. the project's instructions;
 * 7. the policy of its agent definition.
 *
 * The person's messages follow it. Skills stay out: the model reads one with
 * `get_skill` when a task needs it, as the server instructs.
 */

import type { AgentDefinition } from '../domain/agents.js';
import type { CatalogModel } from '../domain/catalog.js';
import type { McpSession } from '../mcp/client.js';

export interface ContextSection {
  readonly source: 'chat' | 'memorysmith' | 'project' | 'policy';
  readonly title: string;
  readonly text: string;
}

export interface ContextInput {
  readonly session: McpSession;
  readonly environment: string;
  readonly email: string;
  readonly model: CatalogModel;
  readonly notebook: string | null;
  /** The agent profile, from the agent definition or from the conversation. */
  readonly profile: string | null;
  readonly projectInstructions: string | null;
  readonly agent: AgentDefinition | null;
  /** For a subagent: what it was delegated, and by whom. */
  readonly delegation?: { readonly by: string; readonly depth: number };
  readonly today: string;
  readonly attachmentNote: string | null;
}

/** The tools whose answer carries guidance, a profile or a skill: read during a run, never kept. */
export const NOT_KEPT = new Set([
  'whoami',
  'get_notebook_context',
  'get_guidance',
  'get_agent_profile',
  'list_agent_profiles',
  'get_skill',
  'get_template',
  'begin_work',
]);

export const NOT_KEPT_TEXT =
  '[Read from MemorySmith during an earlier run. MemorySmith Chat does not keep guidance, profiles or skills: read it again if you need it.]';

export function preambleOf(input: ContextInput): string {
  const lines = [
    input.delegation
      ? `You are the subagent "${input.agent?.name ?? 'agent'}" of MemorySmith Chat (${input.environment}), running on ${input.model.name}. Another agent delegated a task to you at depth ${input.delegation.depth}. Do the task with the tools you have and answer with its result only: your answer is returned to the agent that delegated it, not to the person.`
      : `You are the assistant of MemorySmith Chat (${input.environment}), working for ${input.email || 'the person signed in'} on ${input.model.name}, through Amazon Bedrock.`,
    'MemorySmith is the source of notebooks, notes, guidance, agent profiles and skills: reach them only through the tools of its MCP server, and never invent them.',
    'Every write to MemorySmith runs in a Work session opened with begin_work, as the server instructs.',
    `Today is ${input.today}. Answer in the language the person writes in.`,
  ];
  if (input.attachmentNote) lines.push(input.attachmentNote);
  return lines.join('\n');
}

function policyOf(agent: AgentDefinition): string {
  const lines = [`You work under the agent definition "${agent.name}" of MemorySmith Chat, whose policy the chat enforces:`];
  if (agent.description) lines.push(`- Purpose: ${agent.description}`);
  lines.push(`- Models: ${agent.models.join(', ')}.`);
  lines.push(agent.tools ? `- MemorySmith tools you may call: ${agent.tools.join(', ')}.` : '- You may call every MemorySmith tool.');
  if (agent.budgetUsd !== null) lines.push(`- A conversation under it stops at US$ ${agent.budgetUsd}.`);
  if (agent.subagents) {
    lines.push(
      `- You may delegate with delegate_to_agent, at most ${agent.subagents.maxConcurrent} at once, ${agent.subagents.maxDepth} level(s) deep, within US$ ${agent.subagents.budgetUsd} per run.`,
    );
  }
  return lines.join('\n');
}

/** Reads what MemorySmith says, and assembles the sections in their order. */
export async function contextOf(input: ContextInput): Promise<ContextSection[]> {
  const sections: ContextSection[] = [{ source: 'chat', title: 'MemorySmith Chat', text: preambleOf(input) }];
  if (input.session.instructions) {
    sections.push({ source: 'memorysmith', title: 'MemorySmith: instructions of the MCP server', text: input.session.instructions });
  }
  const read = async (title: string, tool: string, args: Record<string, unknown>) => {
    const outcome = await input.session.call(tool, args);
    sections.push({
      source: 'memorysmith',
      title,
      text: outcome.isError ? `[MemorySmith could not answer ${tool}: ${outcome.text}]` : outcome.text,
    });
  };
  if (!input.delegation) await read('MemorySmith: whoami', 'whoami', {});
  if (input.notebook) {
    await read(`MemorySmith: the notebook ${input.notebook}`, 'get_notebook_context', { notebook: input.notebook });
  }
  if (input.notebook && input.profile) {
    await read(`MemorySmith: the agent profile ${input.profile}`, 'get_agent_profile', { notebook: input.notebook, name: input.profile });
    sections.push({
      source: 'chat',
      title: 'Work as the profile',
      text: `Work as the agent profile "${input.profile}" above: its role, knowledge context, behavioral constraints and limits are how you work in this conversation, beside the notebook's guidance. Every begin_work of this conversation names it as its profile.`,
    });
  }
  if (input.projectInstructions?.trim()) {
    sections.push({ source: 'project', title: "The project's instructions", text: input.projectInstructions.trim() });
  }
  if (input.agent) sections.push({ source: 'policy', title: `The agent definition ${input.agent.name}`, text: policyOf(input.agent) });
  return sections;
}

export function systemTextOf(sections: readonly ContextSection[]): string {
  return sections.map((section) => `# ${section.title}\n\n${section.text}`).join('\n\n');
}
