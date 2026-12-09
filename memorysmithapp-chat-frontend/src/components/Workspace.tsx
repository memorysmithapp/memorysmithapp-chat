import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, type Conversation, type Me, type Project, type Team } from '../api';
import { groupsOf } from '../conversations';
import type { RuntimeConfig } from '../runtime-config';
import { AccountMenu } from './AccountMenu';
import { Teams } from './Teams';
import { BrandMark, Button } from './controls';
import { ConversationView } from './ConversationView';
import { AgentProfileIcon, CloseIcon, DashboardIcon, MessageIcon, PlusIcon, SearchIcon } from './icons';
import { Usage } from './Usage';

export type View = { kind: 'new' } | { kind: 'conversation'; id: string; send?: string } | { kind: 'teams'; edit?: string } | { kind: 'usage' };

export interface WorkspaceData {
  readonly me: Me;
  readonly config: RuntimeConfig;
  readonly projects: Project[];
  readonly conversations: Conversation[];
  readonly teams: Team[];
  readonly refresh: () => Promise<void>;
  readonly open: (view: View) => void;
}

/**
 * The page once the person is admitted, in MemorySmith's frame: the header in
 * two rows — the brand, the search and the person's menu; then the menu of the
 * product — and the page under it.
 */
export function Workspace({ me, config, onSignOut, onChanged }: { me: Me; config: RuntimeConfig; onSignOut: () => void; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const [projects, setProjects] = useState<Project[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [view, setView] = useState<View>({ kind: 'new' });
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const [p, c, a] = await Promise.all([
      api<{ projects: Project[] }>('/api/projects'),
      api<{ conversations: Conversation[] }>('/api/conversations'),
      api<{ teams: Team[] }>('/api/teams'),
    ]);
    setProjects(p.projects);
    setConversations(c.conversations);
    setTeams(a.teams);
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

  const data: WorkspaceData = { me, config, projects, conversations, teams, refresh: refreshAll, open: setView };
  const inConversations = view.kind === 'new' || view.kind === 'conversation';
  const groups = groupsOf(conversations, query, new Date());
  const menu = [
    { key: 'conversations', label: t('nav.conversations'), Icon: MessageIcon, active: inConversations, go: () => setView({ kind: 'new' }) },
    { key: 'teams', label: t('nav.teams'), Icon: AgentProfileIcon, active: view.kind === 'teams', go: () => setView({ kind: 'teams' }) },
    { key: 'usage', label: t('nav.usage'), Icon: DashboardIcon, active: view.kind === 'usage', go: () => setView({ kind: 'usage' }) },
  ];

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-start">
          <button className="brand" onClick={() => setView({ kind: 'new' })} aria-label={t('title')}>
            <BrandMark />
          </button>
          <span className="header-divider" aria-hidden="true" />
          <span className="product-name">{t('chatTag')}</span>
        </div>
        <div className="global-search" role="search">
          <div className="search-box">
            <SearchIcon className="search-box-icon" width={16} height={16} />
            <input
              ref={search}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!inConversations) setView({ kind: 'new' });
              }}
              placeholder={t('search.placeholder')}
              aria-label={t('search.label')}
            />
            {query ? (
              <button className="search-box-clear" aria-label={t('search.clear')} onClick={() => setQuery('')}>
                <CloseIcon width={14} height={14} />
              </button>
            ) : (
              <kbd className="search-box-key">Ctrl K</kbd>
            )}
          </div>
        </div>
        <div className="header-controls">
          <AccountMenu data={data} onSignOut={onSignOut} />
        </div>
      </header>
      <div className="app-menu-row">
        <nav className="top-menu" aria-label={t('nav.label')}>
          {menu.map(({ key, label, Icon, active, go }) => (
            <button key={key} className={`top-menu-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} onClick={go}>
              <Icon width={16} height={16} />
              {label}
            </button>
          ))}
        </nav>
      </div>
      <main className="app-main">
        {inConversations && (
          <div className="chat-layout">
            <aside className="chat-sidebar">
              <div className="sidebar-scroll">
                <Button wide onClick={() => setView({ kind: 'new' })}>
                  <PlusIcon width={16} height={16} />
                  {t('conversation.new')}
                </Button>
                <nav aria-label={t('conversation.plural')}>
                  {groups.length === 0 && <p className="sidebar-empty">{query ? t('search.none') : t('conversation.none')}</p>}
                  {groups.map(({ group, items }) => (
                    <section key={group} style={{ marginBottom: 14 }}>
                      <p className="sidebar-caption">{t(`groups.${group}`)}</p>
                      <ul className="nav-list">
                        {items.map((conversation) => {
                          const active = view.kind === 'conversation' && view.id === conversation.id;
                          return (
                            <li key={conversation.id}>
                              <button
                                className={`nav-row${active ? ' active' : ''}`}
                                aria-current={active ? 'page' : undefined}
                                onClick={() => setView({ kind: 'conversation', id: conversation.id })}
                                title={conversation.title}
                              >
                                <MessageIcon width={15} height={15} />
                                <span className="nav-row-label">{conversation.title}</span>
                                <span className="nav-row-meta">{dollars(conversation.costUsd)}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ))}
                </nav>
              </div>
            </aside>
            {view.kind === 'new' && <ConversationView key="new" id={null} data={data} />}
            {view.kind === 'conversation' && <ConversationView key={view.id} id={view.id} data={data} send={view.send} />}
          </div>
        )}
        {view.kind === 'teams' && <Teams key={view.edit ?? ''} data={data} {...(view.edit ? { edit: view.edit } : {})} />}
        {view.kind === 'usage' && <Usage data={data} />}
      </main>
    </div>
  );
}
