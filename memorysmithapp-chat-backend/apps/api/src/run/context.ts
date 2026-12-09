/**
 * The start of the system prompt, built from MemorySmith at the start of every
 * run and kept nowhere (RN-CTX-001 to RN-CTX-004). Its order is fixed:
 *
 * 1. the chat's own preamble: who the assistant works for, on which model;
 * 2. the MCP server's instructions, as every client of it receives them;
 * 3. `whoami`: who the connector acts as, and the reading path;
 * 4. for every notebook of the conversation, the main one first: its context
 *    (guidance, folders, tables, style), the templates of its folders that have
 *    one, and its agent profiles: the one the main notebook works as, and
 *    those an auxiliary notebook declares, as reference;
 * 5. which notebook it writes in and which it only reads (RN-NBK-002);
 * 6. the project's instructions;
 * 7. the team that answers it, and the limits the chat enforces on it.
 *
 * The person's messages follow it. Skills stay out: the model reads one with
 * `get_skill` when a task needs it, as the server instructs.
 */

import { memberNotebooksOf, type Team } from '../domain/teams.js';
import type { CatalogModel } from '../domain/catalog.js';
import type { McpSession } from '../mcp/client.js';
import { templateFoldersOf } from '../domain/notebooks.js';

export interface ContextSection {
  readonly source: 'chat' | 'memorysmith' | 'project' | 'policy';
  readonly title: string;
  readonly text: string;
  /** The notebook a section of MemorySmith was read from, and what of it. */
  readonly notebook?: string;
  readonly part?: 'context' | 'templates' | 'profile' | 'profiles';
}

/** The most templates read from one notebook, and the most profiles of an auxiliary notebook. */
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
  /** The agent profile it works as, in the main notebook: the lead's, the member's, or the conversation's. */
  readonly profile: string | null;
  readonly projectInstructions: string | null;
  readonly team: Team | null;
  /** For a member of the team: the profile it works as, who delegated to it, and at which depth. */
  readonly delegation?: { readonly as: string; readonly by: string; readonly depth: number };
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
      ? `You are "${input.delegation.as}", a member of the team "${input.team?.name ?? 'team'}" of MemorySmith Chat (${input.environment}), running on ${input.model.name}. ${input.delegation.by} delegated a task to you at depth ${input.delegation.depth}. Do the task with the tools you have and answer with its result only: your answer is returned to whoever delegated it, not to the person.`
      : `You are the assistant of MemorySmith Chat (${input.environment}), working for ${input.email || 'the person signed in'} on ${input.model.name}, through Amazon Bedrock.`,
    'MemorySmith is the source of notebooks, notes, guidance, agent profiles and skills: reach them only through the tools of its MCP server, and never invent them.',
    'Every write to MemorySmith runs in a Work session opened with begin_work, as the server instructs.',
    `Today is ${input.today}. Answer in the language the person writes in.`,
  ];
  if (input.attachmentNote) lines.push(input.attachmentNote);
  return lines.join('\n');
}

function policyOf(team: Team): string {
  const lead = team.lead.profile ? `the profile "${team.lead.profile.name}"` : 'the default assistant';
  const lines = [`This conversation is answered by the team "${team.name}" of MemorySmith Chat, whose limits the chat enforces:`];
  lines.push(`- It is led by ${lead}, on ${team.lead.model}.`);
  for (const member of team.members) lines.push(`- "${member.profile.name}", of the notebook ${member.profile.notebook}, takes tasks on ${member.model}.`);
  lines.push(team.tools ? `- MemorySmith tools the team may call: ${team.tools.join(', ')}.` : '- The team may call every MemorySmith tool.');
  if (team.budgetUsd !== null) lines.push(`- A conversation under it stops at US$ ${team.budgetUsd}.`);
  if (team.delegation) {
    lines.push(
      `- Tasks are delegated with delegate_to_agent, by the member's name, at most ${team.delegation.maxConcurrent} at once, ${team.delegation.maxDepth} level(s) deep, within US$ ${team.delegation.budgetUsd} per run.`,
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
  const read = async (tool: string, args: Record<string, unknown>) => {
    const outcome = await input.session.call(tool, args);
    return { ok: !outcome.isError, text: outcome.isError ? `[MemorySmith could not answer ${tool}: ${outcome.text}]` : outcome.text };
  };
  if (!input.delegation) sections.push({ source: 'memorysmith', title: 'MemorySmith: whoami', text: (await read('whoami', {})).text });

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

    if (notebook.main && input.profile) {
      const profile = await read('get_agent_profile', { notebook: notebook.id, name: input.profile });
      sections.push({ source: 'memorysmith', title: `MemorySmith: the agent profile ${input.profile}`, text: profile.text, notebook: notebook.id, part: 'profile' });
      sections.push({
        source: 'chat',
        title: 'Work as the profile',
        text: `Work as the agent profile "${input.profile}" above: its role, knowledge context, behavioral constraints and limits are how you work in this conversation, beside the notebook's guidance. Every begin_work of this conversation names it as its profile.`,
      });
    } else if (!notebook.main) {
      const list = await read('list_agent_profiles', { notebook: notebook.id });
      const names = list.ok ? profileListOf(list.text).map((p) => p.name).slice(0, MAX_REFERENCE_PROFILES) : [];
      if (names.length > 0) {
        const profiles = await Promise.all(names.map(async (name) => `## ${name}\n\n${(await read('get_agent_profile', { notebook: notebook.id, name })).text}`));
        sections.push({
          source: 'memorysmith',
          title: `MemorySmith: the agent profiles of the notebook ${notebook.id}, as reference`,
          text: profiles.join('\n\n'),
          notebook: notebook.id,
          part: 'profiles',
        });
      }
    }
    return sections;
  }));
  sections.push(...perNotebook.flat());
  if (notebooks.length > 0 && !input.delegation) {
    const members = memberNotebooksOf(input.team).filter((id) => id !== input.notebook && !readNotebooks.includes(id));
    sections.push({ source: 'chat', title: "The conversation's notebooks", text: scopeTextOf(input.notebook, readNotebooks, members) });
  }
  if (input.projectInstructions?.trim()) {
    sections.push({ source: 'project', title: "The project's instructions", text: input.projectInstructions.trim() });
  }
  if (input.team && !input.delegation) sections.push({ source: 'policy', title: `The team ${input.team.name}`, text: policyOf(input.team) });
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

function scopeTextOf(main: string | null, read: readonly string[], members: readonly string[]): string {
  const lines = [
    main
      ? `The main notebook of this conversation is ${main}: it is the one notebook you write in, and every begin_work names it.`
      : 'This conversation has no main notebook: you write in no notebook.',
  ];
  if (read.length > 0) lines.push(`You also read the auxiliary notebooks ${read.join(', ')}, which you never write in.`);
  if (members.length > 0) lines.push(`The members of your team also read the notebooks of their profiles, ${members.join(', ')}, which nobody writes in.`);
  lines.push('MemorySmith Chat refuses a call to a notebook outside these, and a write outside the main notebook.');
  return lines.join('\n');
}

export function systemTextOf(sections: readonly ContextSection[]): string {
  return sections.map((section) => `# ${section.title}\n\n${section.text}`).join('\n\n');
}
