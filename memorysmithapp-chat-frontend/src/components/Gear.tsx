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
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="gear-title">
        <header>
          <h2 id="gear-title">{t('gear.title', { title: props.conversation?.title ?? t('conversation.new') })}</h2>
          <button className="icon" aria-label={t('gear.close')} onClick={props.onClose}>
            ×
          </button>
        </header>
        <div className="tabs" role="tablist">
          {TABS.map((tab) => (
            <button key={tab} role="tab" aria-selected={props.tab === tab} onClick={() => props.onTab(tab)}>
              {t(`gear.tabs.${tab}`)}
            </button>
          ))}
        </div>
        <div className="body">
          {error && (
            <p role="alert" className="notice error small">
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
        <p className="muted small" style={{ margin: 0 }}>
          {t('notebooks.explain')}
        </p>
        <dl className="facts">
          <dt>{t('notebooks.main')}</dt>
          <dd>{settings.notebook ? nameOf(settings.notebook) : t('none')}</dd>
          <dt>{t('notebooks.auxiliary')}</dt>
          <dd>{settings.readNotebooks.length ? settings.readNotebooks.map(nameOf).join(', ') : t('none')}</dd>
        </dl>
        {fixed && <p className="small muted">{t('notebooks.fixedByAgent', { name: agent!.name })}</p>}
        {settings.notebook && profiles.length > 0 && !fixed && (
          <label className="row small">
            {t('profile')}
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
      <div className="row">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('notebooks.search')} aria-label={t('notebooks.search')} />
        {tags.length > 0 && (
          <>
            <span className="muted small">{t('notebooks.filterByTag')}</span>
            <div className="chips">
              {tags.map((tag) => (
                <button
                  key={tag}
                  className="tag-chip"
                  aria-pressed={filters.includes(tag)}
                  onClick={() => setFilters(filters.includes(tag) ? filters.filter((f) => f !== tag) : [...filters, tag])}
                >
                  {tag}
                </button>
              ))}
            </div>
            <div className="segmented" role="group" aria-label={t('notebooks.match')}>
              {(['all', 'any'] as const).map((m) => (
                <button key={m} aria-pressed={match === m} onClick={() => setMatch(m)}>
                  {t(`notebooks.matchOf.${m}`)}
                </button>
              ))}
            </div>
            {filters.length > 0 && (
              <button className="link small" onClick={() => setFilters([])}>
                {t('notebooks.clear')}
              </button>
            )}
          </>
        )}
      </div>
      {notebooks === null && <p className="muted">{t('loading')}</p>}
      {error && <p className="notice error small">{error}</p>}
      {notebooks !== null && shown.length === 0 && !error && <p className="muted">{t('notebooks.none')}</p>}
      <div className="cards">
        {shown.map((notebook) => {
          const role = roleOf(notebook.id);
          return (
            <article key={notebook.id} className="card notebook-card" data-role={role}>
              <h3>{notebook.name}</h3>
              {notebook.description && <p className="description">{notebook.description}</p>}
              {(notebook.tags.length > 0 || notebook.personalTags.length > 0) && (
                <div className="chips">
                  {notebook.tags.map((tag) => (
                    <span key={tag} className="tag-chip">
                      {tag}
                    </span>
                  ))}
                  {notebook.personalTags.map((tag) => (
                    <span key={tag} className="tag-chip personal" title={t('notebooks.personalTag')}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}
              <div className="row small muted">
                <span>{t('notebooks.notes', { count: notebook.noteCount })}</span>
                {notebook.ownership === 'shared' && <span>· {t(`notebooks.access.${notebook.access}`)}</span>}
              </div>
              <div className="segmented" role="group" aria-label={notebook.name}>
                {(['main', 'read', 'none'] as const).map((r) => (
                  <button
                    key={r}
                    aria-pressed={role === r}
                    disabled={fixed || (r === 'main' && !notebook.writable)}
                    title={r === 'main' && !notebook.writable ? t('notebooks.readerOnly') : undefined}
                    onClick={() => setRole(notebook.id, r)}
                  >
                    {t(`notebooks.roles.${r}`)}
                  </button>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

// ---- Agent and models ------------------------------------------------------------------

const PROVIDERS: Record<string, { color: string; mark: string }> = {
  Amazon: { color: '#ff9900', mark: 'Am' },
  Anthropic: { color: '#d97757', mark: 'An' },
  OpenAI: { color: '#10a37f', mark: 'O' },
};

function ProviderMark({ provider }: { provider: string }) {
  return (
    <span className="provider" title={provider} style={{ background: PROVIDERS[provider]?.color ?? '#545d73' }}>
      {PROVIDERS[provider]?.mark ?? provider.slice(0, 2)}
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
        <div className="row">
          {onPick ? (
            <label className="row strong">
              <input type="radio" checked={picked} onChange={onPick} />
              {model.name}
            </label>
          ) : (
            <span className="strong">{model.name}</span>
          )}
          {role && <span className="badge accent">{role}</span>}
          {model.documents && <span className="badge">{t('models.documents')}</span>}
          {model.images && <span className="badge">{t('models.images')}</span>}
        </div>
        <div className="small muted">{t(useForKey(model.id), { defaultValue: '' })}</div>
      </div>
      {model.price && (
        <div className="small muted" style={{ textAlign: 'right' }}>
          {t('models.price', { input: model.price.input.toFixed(2), output: model.price.output.toFixed(2) })}
        </div>
      )}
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
        <p className="muted small" style={{ margin: 0 }}>
          {t('agentTab.explain')}
        </p>
        <label className="row">
          <select value={settings.agentId ?? ''} onChange={(e) => void change({ agentId: e.target.value || null })} aria-label={t('agentTab.title')}>
            <option value="">{t('agentTab.none')}</option>
            {data.agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <button
            className="link small"
            onClick={() => {
              onClose();
              data.open({ kind: 'agents' });
            }}
          >
            {t('agentTab.manage')}
          </button>
        </label>
        {agent && (
          <dl className="facts small">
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
        <div>
          {allowed.map((m) => (
            <ModelRow key={m.id} model={m} picked={settings.model === m.id} onPick={() => void change({ model: m.id })} />
          ))}
        </div>
        <div className="row">
          <button onClick={keep}>{t('agentTab.keep')}</button>
          {kept && <span className="small muted">{t('saved')}</span>}
        </div>
      </div>
      <div className="box">
        <h3>{t('agentTab.granted', { count: models.length })}</h3>
        <p className="muted small" style={{ margin: 0 }}>
          {t('agentTab.grantedExplain')}
        </p>
        <div>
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
  if (error) return <p className="notice error small">{error}</p>;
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
      <p className="small muted" style={{ margin: 0 }}>
        {t('contextTab.summary', { count: sections.length, characters: total.toLocaleString(), tokens: tokensOf(total).toLocaleString() })}
      </p>
      <div className="split">
        <div className="list">
          {groups.map((group) => (
            <div key={group.title}>
              <h4>{group.title}</h4>
              {group.items.map(({ section, index }) => (
                <button key={index} aria-current={index === picked} onClick={() => setPicked(index)}>
                  <span>{section.part ? t(`contextTab.parts.${section.part}`) : section.title}</span>
                  <span className="small muted">{t('contextTab.size', { characters: section.text.length.toLocaleString(), tokens: tokensOf(section.text.length).toLocaleString() })}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        {current && (
          <div>
            <h3 style={{ fontSize: 15 }}>{current.title}</h3>
            <pre style={{ maxHeight: 'none' }}>{current.text}</pre>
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
      <p className="small muted" style={{ margin: 0 }}>
        {t('callsTab.summary', { count: calls.length, cost: dollars(total) })}
      </p>
      <div className="split">
        <div className="list">
          {calls.map((c, i) => (
            <button key={c.id} aria-current={i === index} onClick={() => setPicked(i)}>
              <span>
                #{i + 1} {c.model}
              </span>
              <span className="small muted">
                {c.depth > 0 ? t('callsTab.subagent', { name: c.agent ?? '' }) : (c.agent ?? t('callsTab.conversation'))} · {c.inputTokens.toLocaleString()} → {c.outputTokens.toLocaleString()} ·{' '}
                {dollars(c.costUsd)}
              </span>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="box">
            <h3>{t('callsTab.sent')}</h3>
            <dl className="facts small">
              <dt>{t('model')}</dt>
              <dd>{call.model}</dd>
              <dt>{t('callsTab.at')}</dt>
              <dd>{new Date(call.at).toLocaleString()}</dd>
              {d && (
                <>
                  <dt>{t('callsTab.system')}</dt>
                  <dd>
                    {t('contextTab.size', { characters: d.systemCharacters.toLocaleString(), tokens: tokensOf(d.systemCharacters).toLocaleString() })}
                    <div className="muted">{d.sections.join(' · ')}</div>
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
            <dl className="facts small">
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
      <p className="muted small" style={{ margin: 0 }}>
        {t('bedrock.explain')}
      </p>
      <div className="form">
        <label>
          temperature
          <input type="number" min={0} max={1} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder={t('bedrock.modelDefault')} />
          <span className="small muted">{t('bedrock.temperature')}</span>
        </label>
        <label>
          topP
          <input type="number" min={0} max={1} step={0.05} value={topP} onChange={(e) => setTopP(e.target.value)} placeholder={t('bedrock.modelDefault')} />
          <span className="small muted">{t('bedrock.topP')}</span>
        </label>
        <label>
          maxTokens
          <input type="number" min={1} step={1} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder={t('bedrock.byQuota')} />
          <span className="small muted">{t('bedrock.maxTokens')}</span>
        </label>
        <label>
          stopSequences
          <textarea rows={3} value={stops} onChange={(e) => setStops(e.target.value)} />
          <span className="small muted">{t('bedrock.stopSequences')}</span>
        </label>
      </div>
      <dl className="facts small">
        <dt>guardrailConfig</dt>
        <dd>
          <span className="badge ok">{t('bedrock.mandatory')}</span> {t('bedrock.guardrail')}
        </dd>
      </dl>
      <div className="row">
        <button className="primary" onClick={() => void save()}>
          {t('save')}
        </button>
        {saved && <span className="small muted">{t('saved')}</span>}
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
      <p className="small muted">{t('eventsTab.explain')}</p>
      {events.map((e, i) => (
        <div key={i} className="event">
          <span className="muted">{e.at.toLocaleTimeString()}</span>
          <span className="strong">
            {e.event}
            {e.data['delegation'] ? ' ↳' : ''}
          </span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{JSON.stringify(e.data).slice(0, 300)}</span>
        </div>
      ))}
    </div>
  );
}
