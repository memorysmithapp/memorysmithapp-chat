import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  api,
  dollars,
  type CallRecord,
  type CatalogEntry,
  type ContextSection,
  type Conversation,
  type ConversationSettings,
  type Inference,
  type NotebookEntry,
  type StreamEvent,
} from '../api';
import { Button, Segmented } from './controls';
import { CloseIcon, SearchIcon } from './icons';
import type { WorkspaceData } from './Workspace';

export type GearTab = 'notebooks' | 'agent' | 'context' | 'calls' | 'settings' | 'events';
const TABS: readonly GearTab[] = ['notebooks', 'agent', 'context', 'calls', 'settings', 'events'];

export type LoggedEvent = StreamEvent & { readonly at: Date };

const DEFAULTS_KEY = 'chat.defaults';

/** The settings a new conversation starts with: those the person kept, within what the subscription allows now. */
export function defaultsOf(data: WorkspaceData): ConversationSettings {
  const models = data.me.subscription?.models ?? [];
  const blank: ConversationSettings = { agentId: null, model: models[0]?.id ?? '', notebook: null, profile: null, readNotebooks: [], inference: null };
  try {
    const kept = JSON.parse(localStorage.getItem(DEFAULTS_KEY) ?? 'null') as ConversationSettings | null;
    if (!kept || !models.some((m) => m.id === kept.model)) return blank;
    return { ...blank, ...kept, agentId: kept.agentId && data.agents.some((a) => a.id === kept.agentId) ? kept.agentId : null };
  } catch {
    return blank;
  }
}

interface GearProps {
  readonly tab: GearTab;
  readonly onTab: (tab: GearTab) => void;
  readonly conversation: Conversation | null;
  readonly settings: ConversationSettings;
  readonly onChange: (patch: Partial<ConversationSettings>) => Promise<void>;
  readonly data: WorkspaceData;
  readonly events: readonly LoggedEvent[];
  readonly onClose: () => void;
}

/** The settings of a conversation, and what a person needs to debug it, behind the gear. */
export function Gear(props: GearProps) {
  const { t } = useTranslation();
  const [notebooks, setNotebooks] = useState<NotebookEntry[] | null>(null);
  const [notebooksError, setNotebooksError] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ notebooks: NotebookEntry[] }>('/api/memorysmith/notebooks')
      .then((r) => setNotebooks(r.notebooks))
      .catch((failure: unknown) => {
        setNotebooks([]);
        setNotebooksError(failure instanceof Error ? failure.message : String(failure));
      });
  }, []);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && props.onClose();
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [props]);

  const change = async (patch: Partial<ConversationSettings>) => {
    setError('');
    try {
      await props.onChange(patch);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const nameOf = (id: string) => notebooks?.find((n) => n.id === id)?.name ?? id;
  const shared = { ...props, change, notebooks, nameOf };

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="gear-title">
        <header className="modal-head">
          <h2 id="gear-title">{t('gear.title', { title: props.conversation?.title ?? t('conversation.new') })}</h2>
          <button className="icon-button is-bare" aria-label={t('gear.close')} title={t('gear.close')} onClick={props.onClose}>
            <CloseIcon width={18} height={18} />
          </button>
        </header>
        <div className="tabs" role="tablist">
          {TABS.map((tab) => (
            <button key={tab} role="tab" className={`tab${props.tab === tab ? ' is-selected' : ''}`} aria-selected={props.tab === tab} onClick={() => props.onTab(tab)}>
              {t(`gear.tabs.${tab}`)}
            </button>
          ))}
        </div>
        <div className="modal-body">
          {error && (
            <p role="alert" className="callout is-stop">
              {error}
            </p>
          )}
          {props.tab === 'notebooks' && <NotebooksTab {...shared} error={notebooksError} />}
          {props.tab === 'agent' && <AgentTab {...shared} />}
          {props.tab === 'context' && <ContextTab {...shared} />}
          {props.tab === 'calls' && <CallsTab {...shared} />}
          {props.tab === 'settings' && <BedrockTab {...shared} />}
          {props.tab === 'events' && <EventsTab events={props.events} />}
        </div>
      </div>
    </div>
  );
}

type TabProps = GearProps & {
  readonly change: (patch: Partial<ConversationSettings>) => Promise<void>;
  readonly notebooks: NotebookEntry[] | null;
  readonly nameOf: (id: string) => string;
};

// ---- Notebooks: one main, read and written; auxiliary ones, read only --------------

type Role = 'main' | 'read' | 'none';

function NotebooksTab({ settings, change, notebooks, nameOf, data, error }: TabProps & { error: string }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<string[]>([]);
  const [match, setMatch] = useState<'all' | 'any'>('all');
  const [profiles, setProfiles] = useState<{ name: string; description: string }[]>([]);
  const agent = settings.agentId ? data.agents.find((a) => a.id === settings.agentId) : undefined;
  const fixed = Boolean(agent?.profile);

  useEffect(() => {
    setProfiles([]);
    if (!settings.notebook) return;
    api<{ profiles: { name: string; description: string }[] }>(`/api/memorysmith/notebooks/${encodeURIComponent(settings.notebook)}/profiles`)
      .then((r) => setProfiles(r.profiles))
      .catch(() => setProfiles([]));
  }, [settings.notebook]);

  const roleOf = (id: string): Role => (settings.notebook === id ? 'main' : settings.readNotebooks.includes(id) ? 'read' : 'none');
  const setRole = (id: string, role: Role) => {
    const read = settings.readNotebooks.filter((n) => n !== id);
    if (role === 'main') void change({ notebook: id, readNotebooks: read, profile: null });
    else if (role === 'read') void change({ notebook: settings.notebook === id ? null : settings.notebook, readNotebooks: [...read, id] });
    else void change({ notebook: settings.notebook === id ? null : settings.notebook, readNotebooks: read });
  };

  const tags = useMemo(() => [...new Set((notebooks ?? []).flatMap((n) => [...n.tags, ...n.personalTags]))].sort(), [notebooks]);
  const shown = (notebooks ?? [])
    .filter((n) => n.name.toLowerCase().includes(query.trim().toLowerCase()))
    .filter((n) => {
      if (filters.length === 0) return true;
      const own = new Set([...n.tags, ...n.personalTags].map((tag) => tag.toLowerCase()));
      const hit = (tag: string) => own.has(tag.toLowerCase());
      return match === 'all' ? filters.every(hit) : filters.some(hit);
    })
    .sort((a, b) => {
      const rank = (n: NotebookEntry) => ({ main: 0, read: 1, none: 2 })[roleOf(n.id)];
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    });

  return (
    <>
      <div className="box">
        <h3>{t('notebooks.title')}</h3>
        <p className="box-intro">{t('notebooks.explain')}</p>
        <dl className="facts">
          <dt>{t('notebooks.main')}</dt>
          <dd>{settings.notebook ? nameOf(settings.notebook) : t('none')}</dd>
          <dt>{t('notebooks.auxiliary')}</dt>
          <dd>{settings.readNotebooks.length ? settings.readNotebooks.map(nameOf).join(', ') : t('none')}</dd>
        </dl>
        {fixed && <p className="box-intro">{t('notebooks.fixedByAgent', { name: agent!.name })}</p>}
        {settings.notebook && profiles.length > 0 && !fixed && (
          <label className="field" style={{ maxWidth: 360 }}>
            <span className="field-label">{t('profile')}</span>
            <select value={settings.profile ?? ''} onChange={(e) => void change({ profile: e.target.value || null })}>
              <option value="">{t('notebooks.anyProfile')}</option>
              {profiles.map((p) => (
                <option key={p.name} value={p.name} title={p.description}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="toolbar">
        <div className="search-box">
          <SearchIcon className="search-box-icon" width={16} height={16} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('notebooks.search')} aria-label={t('notebooks.search')} />
        </div>
        {tags.length > 0 && (
          <>
            <span className="toolbar-caption">{t('notebooks.filterByTag')}</span>
            <div className="chips">
              {tags.map((tag) => (
                <button
                  key={tag}
                  className="filter-chip"
                  aria-pressed={filters.includes(tag)}
                  onClick={() => setFilters(filters.includes(tag) ? filters.filter((f) => f !== tag) : [...filters, tag])}
                >
                  {tag}
                </button>
              ))}
            </div>
            <Segmented
              label={t('notebooks.match')}
              value={match}
              onChange={setMatch}
              options={(['all', 'any'] as const).map((m) => ({ value: m, label: t(`notebooks.matchOf.${m}`) }))}
            />
            {filters.length > 0 && (
              <button className="link-button small" onClick={() => setFilters([])}>
                {t('notebooks.clear')}
              </button>
            )}
          </>
        )}
      </div>
      {notebooks === null && <p className="muted">{t('loading')}</p>}
      {error && <p className="callout is-stop">{error}</p>}
      {notebooks !== null && shown.length === 0 && !error && <p className="muted">{t('notebooks.none')}</p>}
      <div className="notebook-grid">
        {shown.map((notebook) => {
          const role = roleOf(notebook.id);
          return (
            <article key={notebook.id} className="notebook-card" data-role={role}>
              <div className="notebook-card-text">
                <h3>{notebook.name}</h3>
                {notebook.description && <p>{notebook.description}</p>}
                {(notebook.tags.length > 0 || notebook.personalTags.length > 0) && (
                  <div className="chips">
                    {notebook.tags.map((tag) => (
                      <span key={tag} className="chip">
                        {tag}
                      </span>
                    ))}
                    {notebook.personalTags.map((tag) => (
                      <span key={tag} className="chip is-personal" title={t('notebooks.personalTag')}>
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <footer>
                <span className="notebook-card-meta">
                  {t('notebooks.notes', { count: notebook.noteCount })}
                  {notebook.ownership === 'shared' && ` · ${t(`notebooks.access.${notebook.access}`)}`}
                </span>
                <Segmented
                  label={notebook.name}
                  value={role}
                  onChange={(r) => setRole(notebook.id, r)}
                  options={(['main', 'read', 'none'] as const).map((r) => ({
                    value: r,
                    label: t(`notebooks.roles.${r}`),
                    disabled: fixed || (r === 'main' && !notebook.writable),
                    ...(r === 'main' && !notebook.writable ? { title: t('notebooks.readerOnly') } : {}),
                  }))}
                />
              </footer>
            </article>
          );
        })}
      </div>
    </>
  );
}

// ---- Agent and models ------------------------------------------------------------------

/** Who makes a model is a fact, so its mark wears no colour of its own. */
const PROVIDERS: Record<string, string> = { Amazon: 'Am', Anthropic: 'An', OpenAI: 'Oa' };

function ProviderMark({ provider }: { provider: string }) {
  return (
    <span className="provider" title={provider}>
      {PROVIDERS[provider] ?? provider.slice(0, 2)}
    </span>
  );
}

export const useForKey = (id: string) => `models.${id.replace(/\./g, '_')}`;

function ModelRow({ model, picked, onPick, role }: { model: CatalogEntry; picked?: boolean; onPick?: () => void; role?: string }) {
  const { t } = useTranslation();
  return (
    <div className="model-row">
      <ProviderMark provider={model.provider} />
      <div>
        <div className="model-row-head">
          {onPick ? (
            <label className="check">
              <input type="radio" checked={picked} onChange={onPick} />
              {model.name}
            </label>
          ) : (
            <span>{model.name}</span>
          )}
          {role && <span className="state-chip">{role}</span>}
          {model.documents && <span className="chip">{t('models.documents')}</span>}
          {model.images && <span className="chip">{t('models.images')}</span>}
        </div>
        <div className="model-row-use">{t(useForKey(model.id), { defaultValue: '' })}</div>
      </div>
      {model.price ? <div className="model-row-price">{t('models.price', { input: model.price.input.toFixed(2), output: model.price.output.toFixed(2) })}</div> : <span />}
    </div>
  );
}

function AgentTab({ settings, change, data, onClose }: TabProps) {
  const { t } = useTranslation();
  const [kept, setKept] = useState(false);
  const models = data.me.subscription!.models;
  const agent = settings.agentId ? data.agents.find((a) => a.id === settings.agentId) : undefined;
  const allowed = agent ? models.filter((m) => agent.models.includes(m.id)) : models;
  const subagents = agent?.subagents ? data.agents.filter((a) => agent.subagents!.agents.includes(a.id)) : [];
  const roleOf = (id: string) => {
    const roles: string[] = [];
    if (settings.model === id) roles.push(agent ? t('agentTab.root') : t('agentTab.thisConversation'));
    if (subagents.some((s) => s.models.includes(id))) roles.push(t('agentTab.subagent'));
    return roles.join(' · ') || undefined;
  };

  const keep = () => {
    localStorage.setItem(DEFAULTS_KEY, JSON.stringify(settings));
    setKept(true);
  };

  return (
    <>
      <div className="box">
        <h3>{t('agentTab.title')}</h3>
        <p className="box-intro">{t('agentTab.explain')}</p>
        <div className="toolbar">
          <label className="field" style={{ flex: '0 1 360px' }}>
          <select value={settings.agentId ?? ''} onChange={(e) => void change({ agentId: e.target.value || null })} aria-label={t('agentTab.title')}>
            <option value="">{t('agentTab.none')}</option>
            {data.agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          </label>
          <button
            className="link-button small"
            onClick={() => {
              onClose();
              data.open({ kind: 'agents' });
            }}
          >
            {t('agentTab.manage')}
          </button>
        </div>
        {agent && (
          <dl className="facts">
            {agent.description && (
              <>
                <dt>{t('agent.description')}</dt>
                <dd>{agent.description}</dd>
              </>
            )}
            <dt>{t('agent.tools')}</dt>
            <dd>{agent.tools ? agent.tools.join(', ') : t('agent.allTools')}</dd>
            <dt>{t('agent.budget')}</dt>
            <dd>{agent.budgetUsd !== null ? dollars(agent.budgetUsd) : t('agent.noBudget')}</dd>
            {agent.profile && (
              <>
                <dt>{t('profile')}</dt>
                <dd>{t('agent.usesProfile', agent.profile)}</dd>
              </>
            )}
            <dt>{t('agentTab.subagents')}</dt>
            <dd>
              {agent.subagents
                ? t('agent.subagentsSummary', {
                    agents: subagents.map((s) => `${s.name} (${s.models.join(', ')})`).join(', ') || '—',
                    depth: agent.subagents.maxDepth,
                    concurrent: agent.subagents.maxConcurrent,
                    budget: dollars(agent.subagents.budgetUsd),
                  })
                : t('none')}
            </dd>
            <dt>{t('agentTab.steps')}</dt>
            <dd>{t('agentTab.stepsValue')}</dd>
          </dl>
        )}
        <h3>{agent ? t('agentTab.rootModel') : t('agentTab.model')}</h3>
        <div className="model-list">
          {allowed.map((m) => (
            <ModelRow key={m.id} model={m} picked={settings.model === m.id} onPick={() => void change({ model: m.id })} />
          ))}
        </div>
        <div className="card-actions">
          <Button onClick={keep}>{t('agentTab.keep')}</Button>
          {kept && <span className="state-chip" data-state="ready">{t('saved')}</span>}
        </div>
      </div>
      <div className="box">
        <h3>{t('agentTab.granted', { count: models.length })}</h3>
        <p className="box-intro">{t('agentTab.grantedExplain')}</p>
        <div className="model-list">
          {models.map((m) => {
            const role = roleOf(m.id);
            return <ModelRow key={m.id} model={m} {...(role ? { role } : {})} />;
          })}
        </div>
      </div>
    </>
  );
}

// ---- Context: what a run starts with ------------------------------------------------

const tokensOf = (characters: number) => Math.ceil(characters / 4);

function ContextTab({ conversation, settings, nameOf }: TabProps) {
  const { t } = useTranslation();
  const [sections, setSections] = useState<ContextSection[] | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(0);
  const key = JSON.stringify(settings);

  useEffect(() => {
    if (!conversation) return;
    setSections(null);
    setError('');
    api<{ sections: ContextSection[] }>(`/api/conversations/${conversation.id}/context`)
      .then((r) => setSections(r.sections))
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)));
  }, [conversation, key]);

  if (!conversation) return <p className="muted">{t('contextTab.draft')}</p>;
  if (error) return <p className="callout is-stop">{error}</p>;
  if (!sections) return <p className="muted">{t('contextTab.reading')}</p>;

  const total = sections.reduce((sum, s) => sum + s.text.length, 0);
  const groups: { title: string; items: { section: ContextSection; index: number }[] }[] = [];
  sections.forEach((section, index) => {
    const title = section.notebook ? nameOf(section.notebook) : t('contextTab.chat');
    const group = groups.find((g) => g.title === title) ?? groups[groups.push({ title, items: [] }) - 1]!;
    group.items.push({ section, index });
  });
  const current = sections[picked] ?? sections[0];

  return (
    <>
      <p className="box-intro">
        {t('contextTab.summary', { count: sections.length, characters: total.toLocaleString(), tokens: tokensOf(total).toLocaleString() })}
      </p>
      <div className="split">
        <div className="pick-list">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="sidebar-caption">{group.title}</p>
              {group.items.map(({ section, index }) => (
                <button key={index} className={`nav-row is-tall${index === picked ? ' active' : ''}`} aria-current={index === picked} onClick={() => setPicked(index)}>
                  <span className="nav-row-label">{section.part ? t(`contextTab.parts.${section.part}`) : section.title}</span>
                  <span className="nav-row-meta">{t('contextTab.size', { characters: section.text.length.toLocaleString(), tokens: tokensOf(section.text.length).toLocaleString() })}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        {current && (
          <div className="detail">
            <h3>{current.title}</h3>
            <pre>{current.text}</pre>
          </div>
        )}
      </div>
    </>
  );
}

// ---- Calls: what was sent to Bedrock and what came back -----------------------------

function CallsTab({ conversation, events }: TabProps) {
  const { t } = useTranslation();
  const [calls, setCalls] = useState<CallRecord[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const count = events.filter((e) => e.event === 'call').length;

  useEffect(() => {
    if (!conversation) return;
    void api<{ calls: CallRecord[] }>(`/api/conversations/${conversation.id}/calls`).then((r) => setCalls(r.calls));
  }, [conversation, count]);

  if (!conversation) return <p className="muted">{t('callsTab.draft')}</p>;
  if (!calls) return <p className="muted">{t('loading')}</p>;
  if (calls.length === 0) return <p className="muted">{t('callsTab.none')}</p>;
  const index = picked ?? calls.length - 1;
  const call = calls[index]!;
  const total = calls.reduce((sum, c) => sum + c.costUsd, 0);
  const d = call.detail;

  return (
    <>
      <p className="box-intro">{t('callsTab.summary', { count: calls.length, cost: dollars(total) })}</p>
      <div className="split">
        <div className="pick-list" style={{ gap: 0 }}>
          {calls.map((c, i) => (
            <button key={c.id} className={`nav-row is-tall${i === index ? ' active' : ''}`} aria-current={i === index} onClick={() => setPicked(i)}>
              <span className="nav-row-label">
                #{i + 1} {c.model}
              </span>
              <span className="nav-row-meta">
                {c.depth > 0 ? t('callsTab.subagent', { name: c.agent ?? '' }) : (c.agent ?? t('callsTab.conversation'))} · {c.inputTokens.toLocaleString()} → {c.outputTokens.toLocaleString()} ·{' '}
                {dollars(c.costUsd)}
              </span>
            </button>
          ))}
        </div>
        <div className="detail">
          <div className="box">
            <h3>{t('callsTab.sent')}</h3>
            <dl className="facts">
              <dt>{t('model')}</dt>
              <dd>{call.model}</dd>
              <dt>{t('callsTab.at')}</dt>
              <dd>{new Date(call.at).toLocaleString()}</dd>
              {d && (
                <>
                  <dt>{t('callsTab.system')}</dt>
                  <dd>
                    {t('contextTab.size', { characters: d.systemCharacters.toLocaleString(), tokens: tokensOf(d.systemCharacters).toLocaleString() })}
                    <div className="muted small">{d.sections.join(' · ')}</div>
                  </dd>
                  <dt>{t('callsTab.messages')}</dt>
                  <dd>{d.messages}</dd>
                  <dt>{t('callsTab.tools')}</dt>
                  <dd>{d.tools}</dd>
                  <dt>maxTokens</dt>
                  <dd>{d.maxTokens.toLocaleString()}</dd>
                  <dt>inferenceConfig</dt>
                  <dd>{inferenceText(d.inference, t('callsTab.defaults'))}</dd>
                  <dt>guardrailConfig</dt>
                  <dd>
                    {d.guardrail.id} · v{d.guardrail.version}
                  </dd>
                </>
              )}
            </dl>
          </div>
          <div className="box">
            <h3>{t('callsTab.back')}</h3>
            <dl className="facts">
              {d && (
                <>
                  <dt>stopReason</dt>
                  <dd>{d.stopReason}</dd>
                  <dt>{t('callsTab.latency')}</dt>
                  <dd>{(d.latencyMs / 1000).toFixed(2)} s</dd>
                </>
              )}
              <dt>{t('usage.input')}</dt>
              <dd>{call.inputTokens.toLocaleString()}</dd>
              <dt>{t('usage.output')}</dt>
              <dd>{call.outputTokens.toLocaleString()}</dd>
              <dt>{t('callsTab.cache')}</dt>
              <dd>
                {call.cacheReadTokens.toLocaleString()} / {call.cacheWriteTokens.toLocaleString()}
              </dd>
              <dt>{t('callsTab.guardrailUnits')}</dt>
              <dd>{call.guardrailUnits}</dd>
              <dt>{t('usage.cost')}</dt>
              <dd>{dollars(call.costUsd)}</dd>
            </dl>
          </div>
        </div>
      </div>
    </>
  );
}

function inferenceText(inference: Inference | null, defaults: string): string {
  if (!inference) return defaults;
  const parts = [
    inference.temperature !== null ? `temperature ${inference.temperature}` : null,
    inference.topP !== null ? `topP ${inference.topP}` : null,
    inference.maxTokens !== null ? `maxTokens ≤ ${inference.maxTokens}` : null,
    inference.stopSequences.length ? `stopSequences ${JSON.stringify(inference.stopSequences)}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : defaults;
}

// ---- Bedrock settings ------------------------------------------------------------------

function BedrockTab({ settings, change }: TabProps) {
  const { t } = useTranslation();
  const current = settings.inference;
  const [temperature, setTemperature] = useState(current?.temperature != null ? String(current.temperature) : '');
  const [topP, setTopP] = useState(current?.topP != null ? String(current.topP) : '');
  const [maxTokens, setMaxTokens] = useState(current?.maxTokens != null ? String(current.maxTokens) : '');
  const [stops, setStops] = useState((current?.stopSequences ?? []).join('\n'));
  const [saved, setSaved] = useState(false);
  const num = (value: string) => (value.trim() === '' ? null : Number(value.replace(',', '.')));

  const save = async () => {
    setSaved(false);
    await change({
      inference: {
        temperature: num(temperature),
        topP: num(topP),
        maxTokens: num(maxTokens),
        stopSequences: stops
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      },
    });
    setSaved(true);
  };

  return (
    <div className="box">
      <h3>{t('bedrock.title')}</h3>
      <p className="box-intro">{t('bedrock.explain')}</p>
      <div className="form-grid">
        <label className="field">
          <span className="field-label">temperature</span>
          <input type="number" min={0} max={1} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder={t('bedrock.modelDefault')} />
          <span className="field-hint">{t('bedrock.temperature')}</span>
        </label>
        <label className="field">
          <span className="field-label">topP</span>
          <input type="number" min={0} max={1} step={0.05} value={topP} onChange={(e) => setTopP(e.target.value)} placeholder={t('bedrock.modelDefault')} />
          <span className="field-hint">{t('bedrock.topP')}</span>
        </label>
        <label className="field">
          <span className="field-label">maxTokens</span>
          <input type="number" min={1} step={1} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder={t('bedrock.byQuota')} />
          <span className="field-hint">{t('bedrock.maxTokens')}</span>
        </label>
        <label className="field">
          <span className="field-label">stopSequences</span>
          <textarea rows={3} value={stops} onChange={(e) => setStops(e.target.value)} />
          <span className="field-hint">{t('bedrock.stopSequences')}</span>
        </label>
      </div>
      <dl className="facts">
        <dt>guardrailConfig</dt>
        <dd>
          <span className="state-chip" data-state="ready">
            {t('bedrock.mandatory')}
          </span>{' '}
          {t('bedrock.guardrail')}
        </dd>
      </dl>
      <div className="card-actions">
        <Button variant="primary" onClick={() => void save()}>
          {t('save')}
        </Button>
        {saved && (
          <span className="state-chip" data-state="ready">
            {t('saved')}
          </span>
        )}
      </div>
    </div>
  );
}

// ---- Events: what the runs streamed since the page opened ---------------------------

function EventsTab({ events }: { events: readonly LoggedEvent[] }) {
  const { t } = useTranslation();
  if (events.length === 0) return <p className="muted">{t('eventsTab.none')}</p>;
  return (
    <div>
      <p className="box-intro" style={{ marginBottom: 10 }}>
        {t('eventsTab.explain')}
      </p>
      {events.map((e, i) => (
        <div key={i} className="event">
          <span className="muted">{e.at.toLocaleTimeString()}</span>
          <strong>
            {e.event}
            {e.data['delegation'] ? ' ↳' : ''}
          </strong>
          <span className="event-data">{JSON.stringify(e.data).slice(0, 300)}</span>
        </div>
      ))}
    </div>
  );
}
