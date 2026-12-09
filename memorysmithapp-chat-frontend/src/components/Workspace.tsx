import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, type Conversation, type ConversationSettings, type Me, type Project } from '../api';
import { groupsOf, titleOf } from '../conversations';
import type { RuntimeConfig } from '../runtime-config';
import { AccountMenu } from './AccountMenu';
import { BrandMark, Button } from './controls';
import { ConversationView } from './ConversationView';
import { Gear, type GearTab } from './Gear';
import { CloseIcon, DashboardIcon, GearIcon, MessageIcon, PlusIcon, SearchIcon } from './icons';
import { Usage } from './Usage';

/** A conversation opens with a message to send, or with one still being written in its composer. */
export type View = { kind: 'new' } | { kind: 'conversation'; id: string; send?: string; draft?: string } | { kind: 'usage' };

export interface WorkspaceData {
  readonly me: Me;
  readonly config: RuntimeConfig;
  readonly projects: Project[];
  readonly conversations: Conversation[];
  /** What every new conversation starts with, kept in the account: the page Settings (RN-CHAT-006). */
  readonly defaults: ConversationSettings;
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
  const [defaults, setDefaults] = useState<ConversationSettings>({ team: null, model: me.subscription?.models[0]?.id ?? '', notebook: null, readNotebooks: [], inference: null });
  const [settingsTab, setSettingsTab] = useState<GearTab | null>(null);
  const [view, setView] = useState<View>({ kind: 'new' });
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const [p, c, d] = await Promise.all([
      api<{ projects: Project[] }>('/api/projects'),
      api<{ conversations: Conversation[] }>('/api/conversations'),
      api<{ defaults: ConversationSettings }>('/api/defaults'),
    ]);
    setProjects(p.projects);
    setConversations(c.conversations);
    setDefaults(d.defaults);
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

  const data: WorkspaceData = { me, config, projects, conversations, defaults, refresh: refreshAll, open: setView };
  const inConversations = view.kind === 'new' || view.kind === 'conversation';
  const groups = groupsOf(conversations, query, new Date());
  const menu = [
    { key: 'conversations', label: t('nav.conversations'), Icon: MessageIcon, active: inConversations && !settingsTab, go: () => setView({ kind: 'new' }) },
    { key: 'settings', label: t('nav.settings'), Icon: GearIcon, active: settingsTab !== null, go: () => setSettingsTab('agent') },
    { key: 'usage', label: t('nav.usage'), Icon: DashboardIcon, active: view.kind === 'usage' && !settingsTab, go: () => setView({ kind: 'usage' }) },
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
                                title={titleOf(conversation, t('conversation.new'))}
                              >
                                <MessageIcon width={15} height={15} />
                                <span className="nav-row-label">{titleOf(conversation, t('conversation.new'))}</span>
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
            {view.kind === 'conversation' && <ConversationView key={view.id} id={view.id} data={data} send={view.send} draft={view.draft} />}
          </div>
        )}
        {view.kind === 'usage' && <Usage data={data} />}
      </main>
      {settingsTab && (
        <Gear
          scope="defaults"
          tab={settingsTab}
          onTab={setSettingsTab}
          conversation={null}
          settings={defaults}
          onChange={async (patch) => {
            const { defaults: saved } = await api<{ defaults: ConversationSettings }>('/api/defaults', 'PUT', patch);
            setDefaults(saved);
          }}
          data={data}
          events={[]}
          onClose={() => setSettingsTab(null)}
        />
      )}
    </div>
  );
}
