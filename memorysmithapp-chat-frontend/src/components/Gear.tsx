import { useEffect, useState } from 'react';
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
  type ProfileEntry,
  type StreamEvent,
  type Team,
} from '../api';
import { Combo, type ComboOption } from './Combo';
import { Button, Segmented } from './controls';
import { AgentProfileIcon, BookIcon, CloseIcon, CpuIcon } from './icons';
import type { WorkspaceData } from './Workspace';

export type GearTab = 'notebooks' | 'agent' | 'context' | 'calls' | 'settings' | 'events';
/** The most auxiliary notebooks a conversation reads, as the API holds it. */
const MAX_READ_NOTEBOOKS = 8;
/** The most executors a team has, as the API holds it. */
const MAX_EXECUTORS = 8;

const TABS: readonly GearTab[] = ['notebooks', 'agent', 'context', 'calls', 'settings', 'events'];
/** The tabs of the page Settings: who answers and the Bedrock settings; notebooks, and so profiles, are a conversation's own. */
const DEFAULT_TABS: readonly GearTab[] = ['agent', 'settings'];

export type LoggedEvent = StreamEvent & { readonly at: Date };

/** The settings a new conversation starts with: the defaults the person kept, within what the subscription allows now. */
export function defaultsOf(data: WorkspaceData): ConversationSettings {
  const models = data.me.subscription?.models ?? [];
  return models.some((m) => m.id === data.defaults.model) ? data.defaults : { ...data.defaults, model: models[0]?.id ?? '' };
}

interface GearProps {
  /** A conversation's own settings, or the defaults of every new one (the page Settings). */
  readonly scope?: 'conversation' | 'defaults';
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
          <h2 id="gear-title">{props.scope === 'defaults' ? t('gear.defaultsTitle') : t('gear.title', { title: props.conversation?.title ?? t('conversation.new') })}</h2>
          <button className="icon-button is-bare" aria-label={t('gear.close')} title={t('gear.close')} onClick={props.onClose}>
            <CloseIcon width={18} height={18} />
          </button>
        </header>
        <div className="tabs" role="tablist">
          {(props.scope === 'defaults' ? DEFAULT_TABS : TABS).map((tab) => (
            <button key={tab} role="tab" className={`tab${props.tab === tab ? ' is-selected' : ''}`} aria-selected={props.tab === tab} onClick={() => props.onTab(tab)}>
              {t(`gear.tabs.${tab}`)}
            </button>
          ))}
        </div>
        <div className="modal-body">
          {props.scope === 'defaults' && <p className="box-intro">{t('gear.defaultsIntro')}</p>}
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

// ---- Notebooks: one main, read and written; auxiliary ones, read only (#27) --------

/** A notebook as an option of a combo: its name, its description, its notes and whose it is. */
function useNotebookOption() {
  const { t } = useTranslation();
  return (notebook: NotebookEntry): ComboOption => ({
    value: notebook.id,
    title: notebook.name,
    ...(notebook.description ? { detail: notebook.description } : {}),
    meta: `${t('notebooks.notes', { count: notebook.noteCount })} · ${t(`notebooks.access.${notebook.ownership === 'shared' ? notebook.access : 'own'}`)}`,
    tags: [...notebook.tags, ...notebook.personalTags],
  });
}

function NotebooksTab({ settings, change, notebooks, error }: TabProps & { error: string }) {
  const { t } = useTranslation();
  const optionOf = useNotebookOption();
  const all = notebooks ?? [];
  const byName = (a: NotebookEntry, b: NotebookEntry) => a.name.localeCompare(b.name);

  const mainOptions: ComboOption[] = [
    { value: '', title: t('notebooks.noMain'), detail: t('notebooks.noMainDetail') },
    ...all.filter((n) => n.writable).sort(byName).map(optionOf),
    ...all
      .filter((n) => !n.writable)
      .sort(byName)
      .map((n) => ({ ...optionOf(n), disabled: true, group: t('notebooks.readOnlyGroup'), note: t('notebooks.readerOnly') })),
  ];
  const readOptions = all.filter((n) => n.id !== settings.notebook).sort(byName).map(optionOf);

  return (
    <div className="box">
      <p className="box-intro">{t('notebooks.explain')}</p>
      {notebooks === null && <p className="muted">{t('loading')}</p>}
      {error && <p className="callout is-stop">{error}</p>}
      <div className="pair">
        <Combo
          label={t('notebooks.main')}
          hint={t('notebooks.mainHint')}
          icon={<BookIcon width={18} height={18} />}
          options={mainOptions}
          value={settings.notebook ?? ''}
          placeholder={t('notebooks.noMain')}
          searchLabel={t('notebooks.search')}
          footer={t('notebooks.mainFoot')}
          disabled={notebooks === null}
          onChange={(id) => void change({ notebook: id || null, readNotebooks: settings.readNotebooks.filter((n) => n !== id), profile: null })}
        />
        <Combo
          multiple
          label={t('notebooks.auxiliary')}
          hint={t('notebooks.auxiliaryHint', { limit: MAX_READ_NOTEBOOKS })}
          options={readOptions}
          value={settings.readNotebooks}
          limit={MAX_READ_NOTEBOOKS}
          placeholder={t('notebooks.addAuxiliary')}
          searchLabel={t('notebooks.search')}
          footer={t('notebooks.auxiliaryFoot')}
          disabled={notebooks === null}
          onChange={(ids) => void change({ readNotebooks: ids })}
        />
      </div>
    </div>
  );
}

// ---- Who answers: one agent, and the team it may delegate to (#28) -------------------------

export const useForKey = (id: string) => `models.${id.replace(/\./g, '_')}`;

/** The profiles of some notebooks, read from MemorySmith while the gear is open and kept nowhere. */
export function useProfiles(notebookIds: readonly string[]): ReadonlyMap<string, ProfileEntry[]> {
  const [profiles, setProfiles] = useState<ReadonlyMap<string, ProfileEntry[]>>(new Map());
  const key = [...new Set(notebookIds)].sort().join(',');
  useEffect(() => {
    let alive = true;
    const ids = key ? key.split(',') : [];
    void Promise.all(
      ids.map((id) =>
        api<{ profiles: ProfileEntry[] }>(`/api/memorysmith/notebooks/${encodeURIComponent(id)}/profiles`)
          .then((r) => [id, r.profiles] as const)
          .catch(() => [id, []] as const),
      ),
    ).then((pairs) => alive && setProfiles(new Map(pairs.map(([id, list]) => [id, [...list]]))));
    return () => {
      alive = false;
    };
  }, [key]);
  return profiles;
}

/** A model as an option of a combo: its name, what it is good for, and its price. */
export function useModelOption() {
  const { t } = useTranslation();
  return (model: CatalogEntry): ComboOption => ({
    value: model.id,
    title: model.name,
    detail: t(useForKey(model.id), { defaultValue: '' }) || model.provider,
    ...(model.price ? { meta: t('models.price', { input: model.price.input.toFixed(2), output: model.price.output.toFixed(2) }) } : {}),
  });
}

/** The team a conversation starts with when the person switches to a team: the cheapest other model executes. */
function teamToStart(data: WorkspaceData, lead: string): Team {
  const models = data.me.subscription!.models;
  const caps = data.me.subscription!.subagents;
  const cheapest = [...models].filter((m) => m.id !== lead).sort((a, b) => (a.price?.output ?? 0) - (b.price?.output ?? 0))[0] ?? models[0]!;
  return { executors: [cheapest.id], tools: null, budgetUsd: null, delegation: { maxDepth: 1, maxConcurrent: Math.min(2, caps.maxConcurrent), budgetUsd: 0.5 } };
}

/** The limits of a team, edited as text and sent when a field is left. */
function TeamLimits({ team, data, onTeam }: { team: Team; data: WorkspaceData; onTeam: (team: Team) => void }) {
  const { t } = useTranslation();
  const caps = data.me.subscription!.subagents;
  const fields = (x: Team) => ({
    budget: x.budgetUsd != null ? String(x.budgetUsd) : '',
    delegationBudget: String(x.delegation.budgetUsd),
    maxDepth: String(x.delegation.maxDepth),
    maxConcurrent: String(x.delegation.maxConcurrent),
    tools: x.tools?.join(', ') ?? '',
  });
  const [draft, setDraft] = useState(fields(team));
  useEffect(() => setDraft(fields(team)), [team]);
  const send = () =>
    onTeam({
      ...team,
      budgetUsd: draft.budget.trim() ? Number(draft.budget) : null,
      tools: draft.tools.trim() ? draft.tools.split(',').map((x) => x.trim()).filter(Boolean) : null,
      delegation: { maxDepth: Number(draft.maxDepth), maxConcurrent: Number(draft.maxConcurrent), budgetUsd: Number(draft.delegationBudget) },
    });
  const field = (key: keyof typeof draft, label: string, props: Record<string, unknown>, hint?: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input {...props} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} onBlur={send} />
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
  return (
    <div className="box">
      <h3>{t('team.limits')}</h3>
      <div className="form-grid">
        {field('budget', `${t('team.budget')} (US$)`, { type: 'number', min: 0.01, step: 0.01, placeholder: t('team.noBudget') })}
        {field('delegationBudget', `${t('team.delegationBudget')} (US$)`, { type: 'number', min: 0.01, step: 0.01 }, t('team.delegationBudgetHint'))}
        {field('maxDepth', t('team.maxDepth', { max: caps.maxDepth }), { type: 'number', min: 1, max: caps.maxDepth })}
        {field('maxConcurrent', t('team.maxConcurrent', { max: caps.maxConcurrent }), { type: 'number', min: 1, max: caps.maxConcurrent })}
        {field('tools', t('team.tools'), { placeholder: t('team.toolsHint') })}
      </div>
    </div>
  );
}

function AgentTab({ scope, settings, change, data, notebooks, nameOf }: TabProps) {
  const { t } = useTranslation();
  const models = data.me.subscription!.models;
  const modelOption = useModelOption();
  const team = settings.team;
  const profiles = useProfiles(settings.notebook ? [settings.notebook] : []);
  const modelName = (id: string) => models.find((m) => m.id === id)?.name ?? id;
  const noDelegation = data.me.subscription!.subagents.maxDepth === 0;

  const profileOptions: ComboOption[] = [
    { value: '', title: t('agentTab.defaultAssistant'), detail: t('agentTab.defaultAssistantDetail') },
    ...(settings.notebook
      ? (profiles.get(settings.notebook) ?? []).map((p) => ({ value: p.name, title: p.name, ...(p.description ? { detail: p.description } : {}), group: nameOf(settings.notebook!) }))
      : []),
  ];
  const chooseMode = (mode: 'agent' | 'team') => {
    if (mode === 'team' && !team) void change({ team: teamToStart(data, settings.model) });
    if (mode === 'agent' && team) void change({ team: null });
  };

  const writesIn: [string, string][] = scope === 'defaults' ? [] : [[t('agentTab.writesIn'), settings.notebook ? nameOf(settings.notebook) : t('none')]];
  const summary: [string, string][] = team
    ? [
        [t('agentTab.lead'), modelName(settings.model)],
        [t('agentTab.executors'), team.executors.map(modelName).join(', ')],
        ...(team.budgetUsd != null ? [[t('agentTab.limit'), t('team.perConversation', { budget: dollars(team.budgetUsd) })] as [string, string]] : []),
        ...writesIn,
      ]
    : [
        ...(scope === 'defaults' ? [] : [[t('agentTab.agent'), settings.profile ?? t('agentTab.defaultAssistant')] as [string, string]]),
        [t('agentTab.model'), modelName(settings.model)],
        ...writesIn,
      ];

  return (
    <div className="with-summary">
      <div>
        <Segmented
          label={t('agentTab.whoAnswers')}
          value={team ? 'team' : 'agent'}
          onChange={chooseMode}
          options={(['agent', 'team'] as const).map((m) => ({ value: m, label: t(`agentTab.modes.${m}`), ...(m === 'team' && noDelegation ? { disabled: true } : {}) }))}
        />
        {noDelegation && <p className="field-hint">{t('team.noDelegation')}</p>}
        {!team ? (
          <>
            {scope !== 'defaults' && <Combo
              label={t('agentTab.agent')}
              hint={settings.notebook ? t('agentTab.agentHint') : t('agentTab.agentNeedsNotebook')}
              icon={<AgentProfileIcon width={18} height={18} />}
              options={profileOptions}
              value={settings.profile ?? ''}
              placeholder={t('agentTab.defaultAssistant')}
              searchLabel={t('agentTab.searchProfiles')}
              footer={t('agentTab.profilesFoot')}
              disabled={notebooks === null}
              onChange={(name) => void change({ profile: name || null })}
            />}
            <Combo
              label={t('agentTab.model')}
              hint={t('agentTab.modelHint')}
              icon={<CpuIcon width={18} height={18} />}
              options={models.map(modelOption)}
              value={settings.model}
              placeholder={t('agentTab.model')}
              searchLabel={t('agentTab.searchModels')}
              footer={t('agentTab.modelsFoot')}
              onChange={(model) => void change({ model })}
            />
          </>
        ) : (
          <>
            <Combo
              label={t('agentTab.lead')}
              hint={t('agentTab.leadHint')}
              icon={<CpuIcon width={18} height={18} />}
              options={models.map(modelOption)}
              value={settings.model}
              placeholder={t('agentTab.lead')}
              searchLabel={t('agentTab.searchModels')}
              footer={t('agentTab.modelsFoot')}
              onChange={(model) => void change({ model })}
            />
            <Combo
              multiple
              label={t('agentTab.executors')}
              hint={t('agentTab.executorsHint', { limit: MAX_EXECUTORS })}
              icon={<CpuIcon width={18} height={18} />}
              options={models.map(modelOption)}
              value={[...team.executors]}
              limit={MAX_EXECUTORS}
              placeholder={t('agentTab.addExecutor')}
              searchLabel={t('agentTab.searchModels')}
              footer={t('agentTab.executorsFoot')}
              onChange={(executors) => executors.length > 0 && void change({ team: { ...team, executors } })}
            />
            <TeamLimits team={team} data={data} onTeam={(next) => void change({ team: next })} />
          </>
        )}
      </div>
      <aside className="summary" aria-label={t(scope === 'defaults' ? 'agentTab.inNewConversations' : 'agentTab.inThisConversation')}>
        <h3>{t(scope === 'defaults' ? 'agentTab.inNewConversations' : 'agentTab.inThisConversation')}</h3>
        <ul>
          {summary.map(([label, value]) => (
            <li key={label}>
              <span>{label}</span>
              <span>{value}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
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
