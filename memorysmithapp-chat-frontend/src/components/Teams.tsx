import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, dollars, type NotebookEntry, type Team } from '../api';
import { Button } from './controls';
import { useProfiles, useTeamLine } from './Gear';
import { CloseIcon, PencilIcon, PlusIcon, TrashIcon } from './icons';
import type { WorkspaceData } from './Workspace';

/** A seat of the team as the form holds it: a profile of a notebook, on a model. */
interface Seat {
  notebook: string;
  profile: string;
  model: string;
}

interface Draft {
  id: string | null;
  name: string;
  lead: Seat;
  members: Seat[];
  tools: string;
  budget: string;
  maxDepth: string;
  maxConcurrent: string;
  delegationBudget: string;
}

const draftOf = (models: readonly string[], team?: Team): Draft => ({
  id: team?.id ?? null,
  name: team?.name ?? '',
  lead: { notebook: team?.lead.profile?.notebook ?? '', profile: team?.lead.profile?.name ?? '', model: team?.lead.model ?? models[0] ?? '' },
  members: (team?.members ?? []).map((m) => ({ notebook: m.profile.notebook, profile: m.profile.name, model: m.model })),
  tools: team?.tools?.join(', ') ?? '',
  budget: team?.budgetUsd != null ? String(team.budgetUsd) : '',
  maxDepth: String(team?.delegation?.maxDepth ?? 1),
  maxConcurrent: String(team?.delegation?.maxConcurrent ?? 1),
  delegationBudget: String(team?.delegation?.budgetUsd ?? 0.5),
});

/**
 * The teams of the subscription (#28): a profile that leads and profiles that
 * take tasks, each on its model, and the limits the chat enforces. A team has
 * no description of its own: what each member does is what its profile says.
 */
export function Teams({ data, edit }: { data: WorkspaceData; edit?: string }) {
  const { t } = useTranslation();
  const subscription = data.me.subscription!;
  const modelIds = subscription.models.map((m) => m.id);
  const teamLine = useTeamLine();
  const editing = edit ? data.teams.find((x) => x.id === edit) : undefined;
  const [draft, setDraft] = useState<Draft | null>(editing ? draftOf(modelIds, editing) : null);
  const [error, setError] = useState('');
  const [notebooks, setNotebooks] = useState<NotebookEntry[]>([]);
  const profiles = useProfiles(draft ? [draft.lead, ...draft.members].map((s) => s.notebook).filter(Boolean) : []);
  const noDelegation = subscription.subagents.maxDepth === 0;

  useEffect(() => {
    api<{ notebooks: NotebookEntry[] }>('/api/memorysmith/notebooks')
      .then((r) => setNotebooks([...r.notebooks].sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setNotebooks([]));
  }, []);

  const modelName = (id: string) => subscription.models.find((m) => m.id === id)?.name ?? id;
  const notebookName = (id: string) => notebooks.find((n) => n.id === id)?.name ?? id;

  const save = async () => {
    if (!draft) return;
    setError('');
    const seat = (s: Seat) => ({ profile: s.notebook && s.profile ? { notebook: s.notebook, name: s.profile } : null, model: s.model });
    const body = {
      name: draft.name,
      lead: seat(draft.lead),
      members: draft.members.map(seat),
      tools: draft.tools.trim() ? draft.tools.split(',').map((s) => s.trim()).filter(Boolean) : null,
      budgetUsd: draft.budget.trim() ? Number(draft.budget) : null,
      delegation:
        draft.members.length > 0
          ? { maxDepth: Number(draft.maxDepth), maxConcurrent: Number(draft.maxConcurrent), budgetUsd: Number(draft.delegationBudget) }
          : null,
    };
    try {
      await api(draft.id ? `/api/teams/${draft.id}` : '/api/teams', draft.id ? 'PUT' : 'POST', body);
      setDraft(null);
      await data.refresh();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : String(failure));
    }
  };

  const remove = async (team: Team) => {
    if (!confirm(t('team.deleteConfirm', { name: team.name }))) return;
    await api(`/api/teams/${team.id}`, 'DELETE');
    await data.refresh();
  };

  const field = (label: string, input: ReactNode, hint?: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      {input}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );

  /** One seat: the notebook, the profile of it, and the model it runs on. */
  const seatRow = (seat: Seat, onSeat: (s: Seat) => void, lead: boolean, onRemove?: () => void) => {
    const list = profiles.get(seat.notebook) ?? [];
    const description = list.find((p) => p.name === seat.profile)?.description;
    return (
      <div className="member-row">
        {field(
          t('team.notebook'),
          <select value={seat.notebook} onChange={(e) => onSeat({ ...seat, notebook: e.target.value, profile: '' })}>
            <option value="">{lead ? t('team.noNotebook') : t('team.pickNotebook')}</option>
            {notebooks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>,
        )}
        {field(
          t('profile'),
          <select value={seat.profile} disabled={!seat.notebook} onChange={(e) => onSeat({ ...seat, profile: e.target.value })}>
            <option value="">{lead ? t('agentTab.defaultAssistant') : t('team.pickProfile')}</option>
            {list.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>,
          description,
        )}
        {field(
          t('agentTab.model'),
          <select value={seat.model} onChange={(e) => onSeat({ ...seat, model: e.target.value })}>
            {subscription.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>,
        )}
        {onRemove ? (
          <button type="button" className="icon-button is-bare" aria-label={t('team.removeMember', { name: seat.profile || t('team.member') })} onClick={onRemove}>
            <CloseIcon width={16} height={16} />
          </button>
        ) : (
          <span />
        )}
      </div>
    );
  };

  return (
    <div className="page">
      <div className="page-heading">
        <h1>{t('team.plural')}</h1>
        {!draft && (
          <Button variant="primary" onClick={() => setDraft(draftOf(modelIds))}>
            <PlusIcon width={16} height={16} />
            {t('team.new')}
          </Button>
        )}
      </div>
      <p className="page-intro">{t('team.explain')}</p>
      {draft && (
        <div className="card">
          <h2>{draft.id ? draft.name || t('team.one') : t('team.new')}</h2>
          <div className="form-grid">
            {field(t('team.name'), <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />)}
          </div>
          <h3>{t('team.leads')}</h3>
          {seatRow(draft.lead, (lead) => setDraft({ ...draft, lead }), true)}
          <h3>{t('team.takesTasks')}</h3>
          {noDelegation && <p className="field-hint">{t('team.noDelegation')}</p>}
          {draft.members.map((member, index) => (
            <div key={index}>
              {seatRow(
                member,
                (seat) => setDraft({ ...draft, members: draft.members.map((m, i) => (i === index ? seat : m)) }),
                false,
                () => setDraft({ ...draft, members: draft.members.filter((_, i) => i !== index) }),
              )}
            </div>
          ))}
          {!noDelegation && (
            <div className="card-actions">
              <Button small onClick={() => setDraft({ ...draft, members: [...draft.members, { notebook: '', profile: '', model: modelIds[0] ?? '' }] })}>
                <PlusIcon width={14} height={14} />
                {t('team.addMember')}
              </Button>
            </div>
          )}
          <h3>{t('team.limits')}</h3>
          <div className="form-grid">
            {field(
              `${t('team.budget')} (US$)`,
              <input type="number" min="0.01" step="0.01" value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: e.target.value })} placeholder={t('team.noBudget')} />,
            )}
            {draft.members.length > 0 && (
              <>
                {field(
                  `${t('team.delegationBudget')} (US$)`,
                  <input type="number" min="0.01" step="0.01" value={draft.delegationBudget} onChange={(e) => setDraft({ ...draft, delegationBudget: e.target.value })} />,
                  t('team.delegationBudgetHint'),
                )}
                {field(
                  t('team.maxDepth', { max: subscription.subagents.maxDepth }),
                  <input type="number" min="1" max={subscription.subagents.maxDepth} value={draft.maxDepth} onChange={(e) => setDraft({ ...draft, maxDepth: e.target.value })} />,
                )}
                {field(
                  t('team.maxConcurrent', { max: subscription.subagents.maxConcurrent }),
                  <input
                    type="number"
                    min="1"
                    max={subscription.subagents.maxConcurrent}
                    value={draft.maxConcurrent}
                    onChange={(e) => setDraft({ ...draft, maxConcurrent: e.target.value })}
                  />,
                )}
              </>
            )}
            {field(t('team.tools'), <input value={draft.tools} onChange={(e) => setDraft({ ...draft, tools: e.target.value })} placeholder={t('team.toolsHint')} />)}
          </div>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="card-actions">
            <Button variant="primary" onClick={() => void save()}>
              {t('save')}
            </Button>
            <Button onClick={() => setDraft(null)}>{t('cancel')}</Button>
          </div>
        </div>
      )}
      <ul className="card-grid">
        {data.teams.map((team) => (
          <li key={team.id} className="card">
            <h2>{team.name}</h2>
            <p className="card-meta">{teamLine(team).meta}</p>
            <ul className="who-does-what">
              <li>
                <span className="role">{t('team.leads')}</span>
                <span>
                  <strong>{team.lead.profile?.name ?? t('agentTab.defaultAssistant')}</strong>
                  {team.lead.profile && <span className="detail">{notebookName(team.lead.profile.notebook)}</span>}
                </span>
                <span>{modelName(team.lead.model)}</span>
              </li>
              {team.members.map((m) => (
                <li key={m.profile.name}>
                  <span className="role">{t('team.takesTasks')}</span>
                  <span>
                    <strong>{m.profile.name}</strong>
                    <span className="detail">{notebookName(m.profile.notebook)}</span>
                  </span>
                  <span>{modelName(m.model)}</span>
                </li>
              ))}
            </ul>
            <p className="card-meta">
              {team.tools ? t('team.toolCount', { count: team.tools.length }) : t('team.allTools')}
              {team.delegation &&
                ` · ${t('team.delegationSummary', { depth: team.delegation.maxDepth, concurrent: team.delegation.maxConcurrent, budget: dollars(team.delegation.budgetUsd) })}`}
            </p>
            <div className="card-actions">
              <Button small onClick={() => setDraft(draftOf(modelIds, team))}>
                <PencilIcon width={13} height={13} />
                {t('edit')}
              </Button>
              <Button small variant="danger" onClick={() => void remove(team)}>
                <TrashIcon width={13} height={13} />
                {t('delete')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
