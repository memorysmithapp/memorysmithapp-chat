import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, type Agent, type Conversation, type Me, type Project } from '../api';
import { groupsOf } from '../conversations';
import type { RuntimeConfig } from '../runtime-config';
import { AccountMenu } from './AccountMenu';
import { Agents } from './Agents';
import { ConversationView } from './ConversationView';
import { BrandSymbol } from './BrandSymbol';
import { Usage } from './Usage';

export type View = { kind: 'new' } | { kind: 'conversation'; id: string; send?: string } | { kind: 'agents' } | { kind: 'usage' };

export interface WorkspaceData {
  readonly me: Me;
  readonly config: RuntimeConfig;
  readonly projects: Project[];
  readonly conversations: Conversation[];
  readonly agents: Agent[];
  readonly refresh: () => Promise<void>;
  readonly open: (view: View) => void;
}

/** The page once the person is admitted: the header, the conversations on the left, and the one open in the middle. */
export function Workspace({ me, config, onSignOut, onChanged }: { me: Me; config: RuntimeConfig; onSignOut: () => void; onChanged: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const [projects, setProjects] = useState<Project[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [view, setView] = useState<View>({ kind: 'new' });
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([refresh(), onChanged()]);
  }, [refresh, onChanged]);

  const data: WorkspaceData = { me, config, projects, conversations, agents, refresh: refreshAll, open: setView };
  const time = (at: string) => new Date(at).toLocaleTimeString(i18n.language.replace('_', '-'), { hour: '2-digit', minute: '2-digit' });
  const day = (at: string) => new Date(at).toLocaleDateString(i18n.language.replace('_', '-'), { day: 'numeric', month: 'short' });
  const groups = groupsOf(conversations, query, new Date());

  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" onClick={() => setView({ kind: 'new' })} aria-label={t('title')}>
          <BrandSymbol />
          <span>
            MemorySmith<span className="app">.app</span>
          </span>
          <span className="tag">{t('chatTag')}</span>
        </button>
        <div className="search">
          <input ref={search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search.placeholder')} aria-label={t('search.label')} />
          {!query && <kbd>Ctrl K</kbd>}
        </div>
        <AccountMenu data={data} onSignOut={onSignOut} />
      </header>
      <aside className="sidebar">
        <button className="primary" onClick={() => setView({ kind: 'new' })}>
          + {t('conversation.new')}
        </button>
        <nav aria-label={t('conversation.plural')}>
          {groups.length === 0 && <p className="muted small">{query ? t('search.none') : t('conversation.none')}</p>}
          {groups.map(({ group, items }) => (
            <section key={group}>
              <h2>{t(`groups.${group}`)}</h2>
              <ul>
                {items.map((conversation) => (
                  <li key={conversation.id}>
                    <button
                      className="conv"
                      aria-current={view.kind === 'conversation' && view.id === conversation.id}
                      onClick={() => setView({ kind: 'conversation', id: conversation.id })}
                      title={conversation.title}
                    >
                      <span className="title">{conversation.title}</span>
                      <span className="meta">{group === 'today' || group === 'yesterday' ? time(conversation.updatedAt) : day(conversation.updatedAt)}</span>
                      <span className="meta" style={{ gridColumn: 2 }}>
                        {dollars(conversation.costUsd)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      </aside>
      <main className="main">
        {view.kind === 'new' && <ConversationView key="new" id={null} data={data} />}
        {view.kind === 'conversation' && <ConversationView key={view.id} id={view.id} data={data} send={view.send} />}
        {view.kind === 'agents' && <Agents data={data} />}
        {view.kind === 'usage' && <Usage data={data} />}
      </main>
    </div>
  );
}
