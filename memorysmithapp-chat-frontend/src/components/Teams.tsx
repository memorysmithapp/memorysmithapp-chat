import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, dollars, type Team } from '../api';
import { Combo } from './Combo';
import { Button } from './controls';
import { useModelOption, useTeamLine } from './Gear';
import { CpuIcon, PencilIcon, PlusIcon, TrashIcon } from './icons';
import type { WorkspaceData } from './Workspace';

/** The most models a team delegates to, as the API holds it. */
const MAX_MODELS = 8;

interface Draft {
  id: string | null;
  name: string;
  models: string[];
  tools: string;
  budget: string;
  maxDepth: string;
  maxConcurrent: string;
  delegationBudget: string;
}

const draftOf = (team?: Team): Draft => ({
  id: team?.id ?? null,
  name: team?.name ?? '',
  models: [...(team?.models ?? [])],
  tools: team?.tools?.join(', ') ?? '',
  budget: team?.budgetUsd != null ? String(team.budgetUsd) : '',
  maxDepth: String(team?.delegation.maxDepth ?? 1),
  maxConcurrent: String(team?.delegation.maxConcurrent ?? 1),
  delegationBudget: String(team?.delegation.budgetUsd ?? 0.5),
});

/**
 * The teams of the subscription (#28): the models a conversation's agent may
 * delegate to, and the limits the chat enforces. A team names no notebook and
 * no profile: those are the conversation's, and a delegation works as its agent.
 */
export function Teams({ data, edit }: { data: WorkspaceData; edit?: string }) {
  const { t } = useTranslation();
  const subscription = data.me.subscription!;
  const teamLine = useTeamLine(subscription.models);
  const modelOption = useModelOption();
  const editing = edit ? data.teams.find((x) => x.id === edit) : undefined;
  const [draft, setDraft] = useState<Draft | null>(editing ? draftOf(editing) : null);
  const [error, setError] = useState('');
  const noDelegation = subscription.subagents.maxDepth === 0;
  const modelName = (id: string) => subscription.models.find((m) => m.id === id)?.name ?? id;

  const save = async () => {
    if (!draft) return;
    setError('');
    const body = {
      name: draft.name,
      models: draft.models,
      tools: draft.tools.trim() ? draft.tools.split(',').map((s) => s.trim()).filter(Boolean) : null,
      budgetUsd: draft.budget.trim() ? Number(draft.budget) : null,
      delegation: { maxDepth: Number(draft.maxDepth), maxConcurrent: Number(draft.maxConcurrent), budgetUsd: Number(draft.delegationBudget) },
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

  return (
    <div className="page">
      <div className="page-heading">
        <h1>{t('team.plural')}</h1>
        {!draft && !noDelegation && (
          <Button variant="primary" onClick={() => setDraft(draftOf())}>
            <PlusIcon width={16} height={16} />
            {t('team.new')}
          </Button>
        )}
      </div>
      <p className="page-intro">{t('team.explain')}</p>
      {noDelegation && <p className="callout">{t('team.noDelegation')}</p>}
      {draft && (
        <div className="card">
          <h2>{draft.id ? draft.name || t('team.one') : t('team.new')}</h2>
          <div className="form-grid">
            {field(t('team.name'), <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />)}
          </div>
          <Combo
            multiple
            label={t('team.modelsLabel')}
            hint={t('team.modelsHint', { limit: MAX_MODELS })}
            icon={<CpuIcon width={18} height={18} />}
            options={subscription.models.map(modelOption)}
            value={draft.models}
            limit={MAX_MODELS}
            placeholder={t('team.addModel')}
            searchLabel={t('agentTab.searchModels')}
            footer={t('agentTab.modelsFoot')}
            onChange={(models) => setDraft({ ...draft, models })}
          />
          <h3>{t('team.limits')}</h3>
          <div className="form-grid">
            {field(
              `${t('team.budget')} (US$)`,
              <input type="number" min="0.01" step="0.01" value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: e.target.value })} placeholder={t('team.noBudget')} />,
            )}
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
            <ul className="chip-list">
              {team.models.map((id) => (
                <li key={id} className="chip">
                  {modelName(id)}
                </li>
              ))}
            </ul>
            <p className="card-meta">
              {team.tools ? t('team.toolCount', { count: team.tools.length }) : t('team.allTools')}
              {` · ${t('team.delegationSummary', { depth: team.delegation.maxDepth, concurrent: team.delegation.maxConcurrent, budget: dollars(team.delegation.budgetUsd) })}`}
            </p>
            <div className="card-actions">
              <Button small onClick={() => setDraft(draftOf(team))}>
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
