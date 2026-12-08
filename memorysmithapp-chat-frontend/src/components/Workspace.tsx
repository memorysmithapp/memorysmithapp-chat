import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, size, type Agent, type Conversation, type Me, type Project } from '../api';
import type { RuntimeConfig } from '../runtime-config';
import { Agents } from './Agents';
import { ConversationView } from './ConversationView';
import { NewConversation } from './NewConversation';
import { ProjectView } from './ProjectView';
import { Usage } from './Usage';

export type View =
  | { kind: 'new'; projectId?: string }
  | { kind: 'conversation'; id: string; send?: string }
  | { kind: 'project'; id: string }
  | { kind: 'agents' }
  | { kind: 'usage' };

export interface WorkspaceData {
  readonly me: Me;
  readonly projects: Project[];
  readonly conversations: Conversation[];
  readonly agents: Agent[];
  readonly refresh: () => Promise<void>;
  readonly open: (view: View) => void;
}

export function Workspace({ me, config, onSignOut, onChanged }: { me: Me; config: RuntimeConfig; onSignOut: () => void; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const [projects, setProjects] = useState<Project[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [view, setView] = useState<View>({ kind: 'new' });

  const refresh = useCallback(async () => {
    const [p, c, a] = await Promise.all([
      api<{ projects: Project[] }>('/api/projects'),
      api<{ conversations: Conversation[] }>('/api/conversations'),
      api<{ agents: Agent[] }>('/api/agents'),
    ]);
    setProjects(p.projects);
    setConversations(c.conversations);
    setAgents(a.agents);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const refreshAll = useCallback(async () => {
    await Promise.all([refresh(), onChanged()]);
  }, [refresh, onChanged]);

  const data: WorkspaceData = { me, projects, conversations, agents, refresh: refreshAll, open: setView };
  const subscription = me.subscription!;
  const loose = conversations.filter((c) => !c.projectId);

  const newProject = async () => {
    const name = prompt(t('project.namePrompt'));
    if (!name) return;
    const { project } = await api<{ project: Project }>('/api/projects', 'POST', { name });
    await refresh();
    setView({ kind: 'project', id: project.id });
  };

  const link = (conversation: Conversation) => (
    <li key={conversation.id}>
      <button className={`link ${view.kind === 'conversation' && view.id === conversation.id ? 'current' : ''}`} onClick={() => setView({ kind: 'conversation', id: conversation.id })}>
        {conversation.title}
      </button>
    </li>
  );

  return (
    <div className="workspace">
      <nav className="sidebar">
        <h1 className="brand">{t('title')}</h1>
        <button className="primary" onClick={() => setView({ kind: 'new' })}>
          {t('conversation.new')}
        </button>
        <h2>
          {t('project.plural')}{' '}
          <button className="link small" onClick={() => void newProject()}>
            + {t('project.new')}
          </button>
        </h2>
        <ul>
          {projects.map((project) => (
            <li key={project.id}>
              <button className={`link strong ${view.kind === 'project' && view.id === project.id ? 'current' : ''}`} onClick={() => setView({ kind: 'project', id: project.id })}>
                {project.name}
              </button>
              <ul>{conversations.filter((c) => c.projectId === project.id).map(link)}</ul>
            </li>
          ))}
        </ul>
        <h2>{t('conversation.plural')}</h2>
        <ul>{loose.map(link)}</ul>
        <hr />
        <button className="link" onClick={() => setView({ kind: 'agents' })}>
          {t('agent.plural')}
        </button>
        <button className="link" onClick={() => setView({ kind: 'usage' })}>
          {t('usage.title')}
        </button>
        <footer>
          <Meter label={t('usage.month')} value={subscription.usage.costUsd} max={subscription.usage.quotaUsd} text={`${dollars(subscription.usage.costUsd)} / ${dollars(subscription.usage.quotaUsd)}`} />
          <Meter label={t('storage')} value={subscription.storage.usedBytes} max={subscription.storage.quotaBytes} text={`${size(subscription.storage.usedBytes)} / ${size(subscription.storage.quotaBytes)}`} />
          <p className="small muted">
            {me.email} · {config.environment} {config.version}
          </p>
          <button className="link small" onClick={onSignOut}>
            {t('signOut')}
          </button>
        </footer>
      </nav>
      <section className="main">
        {view.kind === 'new' && <NewConversation key={`new-${view.projectId ?? ''}`} data={data} projectId={view.projectId} />}
        {view.kind === 'conversation' && <ConversationView key={view.id} id={view.id} data={data} send={view.send} />}
        {view.kind === 'project' && <ProjectView key={view.id} id={view.id} data={data} />}
        {view.kind === 'agents' && <Agents data={data} />}
        {view.kind === 'usage' && <Usage data={data} />}
      </section>
    </div>
  );
}

function Meter({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  return (
    <div className="meter">
      <span className="small">{label}</span>
      <progress value={Math.min(value, max)} max={max || 1} />
      <span className="small muted">{text}</span>
    </div>
  );
}
