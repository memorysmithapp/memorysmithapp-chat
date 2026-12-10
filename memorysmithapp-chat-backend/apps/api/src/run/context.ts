/**
 * The start of the system prompt, built from MemorySmith at the start of every
 * run and kept nowhere (RN-CTX-001 to RN-CTX-004). Its order is fixed:
 *
 * 1. the chat's own preamble: who the assistant works for, on which model;
 * 2. the MCP server's instructions, as every client of it receives them;
 * 3. `whoami`: who the connector acts as, and the reading path;
 * 4. for every notebook of the conversation, the main one first: its context
 *    (guidance, folders, tables, style), the templates of its folders that have
 *    one, and, for one agent, its agent profiles;
 * 5. for one agent with profiles, to choose for each task the profile that
 *    fits it and work as it (RN-CTX-003);
 * 6. which notebook it writes in and which it only reads (RN-NBK-002);
 * 7. the project's instructions;
 * 8. under a team, its executors, the profiles they may work as, and the
 *    limits the chat enforces on it.
 *
 * The person's messages follow it. Skills stay out: the model reads one with
 * `get_skill` when a task needs it, as the server instructs.
 */

import type { Team } from '../domain/teams.js';
import { modelOf, type CatalogModel } from '../domain/catalog.js';
import type { McpSession } from '../mcp/client.js';
import { STOP_AND_ASK, templateFoldersOf } from '../domain/notebooks.js';

export interface ContextSection {
  readonly source: 'chat' | 'memorysmith' | 'project' | 'policy';
  readonly title: string;
  readonly text: string;
  /** The notebook a section of MemorySmith was read from, and what of it. */
  readonly notebook?: string;
  readonly part?: 'context' | 'templates' | 'profile' | 'profiles';
}

/** The most templates read from one notebook, and the most profiles read in full from one. */
export const MAX_TEMPLATES = 12;
export const MAX_REFERENCE_PROFILES = 4;

export interface ContextInput {
  readonly session: McpSession;
  readonly environment: string;
  readonly email: string;
  readonly model: CatalogModel;
  /** The main notebook. */
  readonly notebook: string | null;
  /** The auxiliary notebooks, read only. */
  readonly readNotebooks?: readonly string[];
  readonly projectInstructions: string | null;
  readonly team: Team | null;
  /** The profiles of the conversation's notebooks, read once a run under a team; read here when absent. */
  readonly teamProfiles?: readonly TeamProfile[];
  readonly today: string;
  readonly attachmentNote: string | null;
}

/** How one agent uses the profiles of its notebooks: specializations it chooses by the task (RN-CTX-003). */
export const CHOOSE_PROFILE = [
  "The agent profiles above are specializations of the conversation's notebooks. For each task, choose the one whose description and role fit it best, and work as it: its role, knowledge context, behavioral constraints and limits, beside the notebook's guidance.",
  'Say which profile you work as. When a task writes in the main notebook as one of its profiles, name it as the profile of that begin_work. When none fits, work without one.',
].join('\n');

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

/** How a write waits on its reads: the server counts only those made with the Work session. */
export const WORK_SESSION =
  'Every write to MemorySmith runs in a Work session: open it with begin_work before reading for the write, then make with its session every read its answer lists (the skill, the context of each notebook, the template of the folder you write in), and only then write. A read made before the session, or without it, does not count, and the write is refused.';

export function preambleOf(input: ContextInput): string {
  const lines = [
    `You are the assistant of MemorySmith Chat (${input.environment}), working for ${input.email || 'the person signed in'} on ${input.model.name}, through Amazon Bedrock.`,
    'MemorySmith is the source of notebooks, notes, guidance, agent profiles and skills: reach them only through the tools of its MCP server, and never invent them.',
    WORK_SESSION,
    `Today is ${input.today}. Answer in the language the person writes in.`,
  ];
  if (input.attachmentNote) lines.push(input.attachmentNote);
  return lines.join('\n');
}

/** A profile of one of the conversation's notebooks, which the lead may give an executor to work as. */
export interface TeamProfile {
  readonly notebook: string;
  readonly name: string;
  readonly description: string;
  /** How the lead names it: its name, or its name and notebook when two notebooks have one of that name. */
  readonly label: string;
}

/** The profiles of some notebooks, with their descriptions, read from MemorySmith and kept nowhere (RN-DEL-001). */
export async function teamProfilesOf(session: McpSession, notebooks: readonly string[]): Promise<TeamProfile[]> {
  const lists = await Promise.all(
    [...new Set(notebooks)].map(async (notebook) => {
      const outcome = await session.call('list_agent_profiles', { notebook });
      return outcome.isError ? [] : profileListOf(outcome.text).map((p) => ({ notebook, ...p }));
    }),
  );
  const all = lists.flat();
  return all.map((p) => ({ ...p, label: all.filter((q) => q.name === p.name).length > 1 ? `${p.name} (${p.notebook})` : p.name }));
}

/**
 * The preamble of a delegation, which replaces the lead's: an executor on its
 * own model, with the conversation's notebooks, answering the lead.
 */
export function delegatedPreambleOf(input: { environment: string; model: CatalogModel; depth: number; today: string; profile: string | null }): string {
  return [
    `You are an executor of MemorySmith Chat (${input.environment}), running on ${input.model.name}, with a task the lead of this conversation's team delegated to you at depth ${input.depth}. You see nothing of the conversation but the task, and you work in its notebooks.`,
    ...(input.profile ? [`Work as the agent profile "${input.profile}", which follows.`] : []),
    'Do the task with the tools you have and answer with its result only: your answer is returned to whoever delegated it, not to the person.',
    'MemorySmith is the source of notebooks, notes, guidance, agent profiles and skills: reach them only through the tools of its MCP server, and never invent them.',
    WORK_SESSION,
    `Today is ${input.today}.`,
  ].join('\n');
}

/** What one executor is to the lead: its model, what it does well, and what it costs. */
export function executorLineOf(id: string): string {
  const model = modelOf(id);
  if (!model) return `- ${id}`;
  return `- ${model.id} (${model.name}): ${model.strengths} US$ ${model.price.input} per million input tokens, US$ ${model.price.output} per million output tokens.`;
}

function policyOf(team: Team, profiles: readonly TeamProfile[]): string {
  const lines = [
    'You lead a team of MemorySmith Chat. You talk with the person and coordinate: delegate a part of the task with delegate_to_model to the executor that does it well for its price, give it a profile when one fits, and put the results together.',
    'The executors:',
    ...team.executors.map(executorLineOf),
    profiles.length > 0 ? "The agent profiles of the conversation's notebooks, which an executor may work as:" : "The conversation's notebooks declare no agent profile: an executor works without one.",
    ...profiles.map((p) => `- ${p.label}: ${p.description || 'no description'}`),
    'The limits the chat enforces:',
    `- At most ${team.delegation.maxConcurrent} delegation(s) at once, ${team.delegation.maxDepth} level(s) deep, within US$ ${team.delegation.budgetUsd} per run.`,
    team.tools ? `- MemorySmith tools this conversation may call: ${team.tools.join(', ')}.` : '- This conversation may call every MemorySmith tool.',
  ];
  if (team.budgetUsd !== null) lines.push(`- This conversation stops at US$ ${team.budgetUsd}.`);
  return lines.join('\n');
}

/** Reads what MemorySmith says, and assembles the sections in their order. */
export async function contextOf(input: ContextInput): Promise<ContextSection[]> {
  const sections: ContextSection[] = [{ source: 'chat', title: 'MemorySmith Chat', text: preambleOf(input) }];
  if (input.session.instructions) {
    sections.push({ source: 'memorysmith', title: 'MemorySmith: instructions of the MCP server', text: input.session.instructions });
  }
  const read = async (tool: string, args: Record<string, unknown>) => {
    const outcome = await input.session.call(tool, args);
    return { ok: !outcome.isError, text: outcome.isError ? `[MemorySmith could not answer ${tool}: ${outcome.text}]` : outcome.text };
  };
  sections.push({ source: 'memorysmith', title: 'MemorySmith: whoami', text: (await read('whoami', {})).text });

  const readNotebooks = (input.readNotebooks ?? []).filter((id) => id !== input.notebook);
  const notebooks = [...(input.notebook ? [{ id: input.notebook, main: true }] : []), ...readNotebooks.map((id) => ({ id, main: false }))];
  // The notebooks are read at once, and their sections kept in the order of the notebooks.
  const perNotebook = await Promise.all(notebooks.map(async (notebook) => {
    const sections: ContextSection[] = [];
    const role = notebook.main ? 'main notebook, read and written' : 'auxiliary notebook, read only';
    const context = await read('get_notebook_context', { notebook: notebook.id });
    sections.push({ source: 'memorysmith', title: `MemorySmith: the notebook ${notebook.id} (${role})`, text: context.text, notebook: notebook.id, part: 'context' });

    const folders = context.ok ? templateFoldersOf(context.text).slice(0, MAX_TEMPLATES) : [];
    if (folders.length > 0) {
      const templates = await Promise.all(
        folders.map(async (folder) => `## The template of the folder ${folder.name} \`${folder.id}\`\n\n${(await read('get_template', { notebook: notebook.id, folder: folder.id })).text}`),
      );
      sections.push({ source: 'memorysmith', title: `MemorySmith: the note templates of the notebook ${notebook.id}`, text: templates.join('\n\n'), notebook: notebook.id, part: 'templates' });
    }

    // One agent chooses its profile for each task from all of them; a team's lead is given them as a list, in its policy.
    if (!input.team) {
      const list = await read('list_agent_profiles', { notebook: notebook.id });
      const names = list.ok ? profileListOf(list.text).map((p) => p.name).slice(0, MAX_REFERENCE_PROFILES) : [];
      if (names.length > 0) {
        const profiles = await Promise.all(names.map(async (name) => `## ${name}\n\n${(await read('get_agent_profile', { notebook: notebook.id, name })).text}`));
        sections.push({
          source: 'memorysmith',
          title: `MemorySmith: the agent profiles of the notebook ${notebook.id}`,
          text: profiles.join('\n\n'),
          notebook: notebook.id,
          part: 'profiles',
        });
      }
    }
    return sections;
  }));
  sections.push(...perNotebook.flat());
  if (perNotebook.flat().some((section) => section.part === 'profiles')) {
    sections.push({ source: 'chat', title: 'Choose the profile', text: CHOOSE_PROFILE });
  }
  if (notebooks.length > 0) {
    sections.push({ source: 'chat', title: "The conversation's notebooks", text: scopeTextOf(input.notebook, readNotebooks) });
  }
  if (input.projectInstructions?.trim()) {
    sections.push({ source: 'project', title: "The project's instructions", text: input.projectInstructions.trim() });
  }
  if (input.team) {
    const profiles = input.teamProfiles ?? (await teamProfilesOf(input.session, notebooks.map((n) => n.id)));
    sections.push({ source: 'policy', title: 'The team', text: policyOf(input.team, profiles) });
  }
  return sections;
}

/** The profiles `list_agent_profiles` answers, as JSON or as a list, with their names and descriptions. */
export function profileListOf(text: string): { name: string; description: string }[] {
  try {
    const parsed = JSON.parse(text) as unknown;
    const list = Array.isArray(parsed) ? parsed : ((parsed as Record<string, unknown>)?.['profiles'] as unknown[]) ?? [];
    return list
      .map((p) =>
        typeof p === 'string'
          ? { name: p, description: '' }
          : { name: String((p as Record<string, unknown>)?.['name'] ?? ''), description: String((p as Record<string, unknown>)?.['description'] ?? '') },
      )
      .filter((p) => p.name);
  } catch {
    return [];
  }
}

function scopeTextOf(main: string | null, read: readonly string[]): string {
  const lines = [
    main
      ? `The main notebook of this conversation is ${main}: it is the one notebook you write in, and every begin_work names it.`
      : 'This conversation has no main notebook: you write in no notebook.',
  ];
  if (read.length > 0) lines.push(`You also read the auxiliary notebooks ${read.join(', ')}, which you never write in.`);
  lines.push('MemorySmith Chat refuses a call to a notebook outside these, and a write outside the main notebook.');
  lines.push(`When the person asks you to write in a notebook that is not the main one: ${STOP_AND_ASK}`);
  return lines.join('\n');
}

export function systemTextOf(sections: readonly ContextSection[]): string {
  return sections.map((section) => `# ${section.title}\n\n${section.text}`).join('\n\n');
}
