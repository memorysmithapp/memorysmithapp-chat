import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, dollars, type Agent } from '../api';
import type { WorkspaceData } from './Workspace';

interface Draft {
  id: string | null;
  name: string;
  description: string;
  notebook: string;
  profile: string;
  models: string[];
  tools: string;
  budget: string;
  delegates: boolean;
  subAgents: string[];
  maxDepth: string;
  maxConcurrent: string;
  subBudget: string;
}

const draftOf = (agent?: Agent): Draft => ({
  id: agent?.id ?? null,
  name: agent?.name ?? '',
  description: agent?.description ?? '',
  notebook: agent?.profile?.notebook ?? '',
  profile: agent?.profile?.name ?? '',
  models: agent?.models ? [...agent.models] : [],
  tools: agent?.tools?.join(', ') ?? '',
  budget: agent?.budgetUsd != null ? String(agent.budgetUsd) : '',
  delegates: Boolean(agent?.subagents),
  subAgents: agent?.subagents?.agents ? [...agent.subagents.agents] : [],
  maxDepth: String(agent?.subagents?.maxDepth ?? 1),
  maxConcurrent: String(agent?.subagents?.maxConcurrent ?? 1),
  subBudget: String(agent?.subagents?.budgetUsd ?? 0.5),
});

/** The agent definitions of the subscription: a policy the chat enforces, within what the subscription allows. */
export function Agents({ data }: { data: WorkspaceData }) {
  const { t } = useTranslation();
  const subscription = data.me.subscription!;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');

  const save = async () => {
    if (!draft) return;
    setError('');
    const body = {
      name: draft.name,
      description: draft.description,
      profile: draft.notebook && draft.profile ? { notebook: draft.notebook, name: draft.profile } : null,
      models: draft.models,
      tools: draft.tools.trim() ? draft.tools.split(',').map((s) => s.trim()).filter(Boolean) : null,
      budgetUsd: draft.budget.trim() ? Number(draft.budget) : null,
      subagents: draft.delegates
        ? { agents: draft.subAgents, maxDepth: Number(draft.maxDepth), maxConcurrent: Number(draft.maxConcurrent), budgetUsd: Number(draft.subBudget) }
        : null,
    };
    try {
      await api(draft.id ? `/api/agents/${draft.id}` : '/api/agents', draft.id ? 'PUT' : 'POST', body);
      setDraft(null);
      await data.refresh();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : String(failure));
    }
  };

  const remove = async (agent: Agent) => {
    if (!confirm(t('agent.deleteConfirm', { name: agent.name }))) return;
    await api(`/api/agents/${agent.id}`, 'DELETE');
    await data.refresh();
  };

  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  return (
    <div className="panel">
      <h2>{t('agent.plural')}</h2>
      <p className="muted">{t('agent.explain')}</p>
      <ul className="cards">
        {data.agents.map((agent) => (
          <li key={agent.id} className="card">
            <strong>{agent.name}</strong> <span className="muted small">{agent.description}</span>
            <div className="small">
              {agent.models.join(', ')} · {agent.tools ? t('agent.toolCount', { count: agent.tools.length }) : t('agent.allTools')} ·{' '}
              {agent.budgetUsd != null ? dollars(agent.budgetUsd) : t('agent.noBudget')}
              {agent.subagents && ` · ${t('agent.delegatesTo', { count: agent.subagents.agents.length })}`}
            </div>
            <button className="link small" onClick={() => setDraft(draftOf(agent))}>
              {t('edit')}
            </button>{' '}
            <button className="link small danger" onClick={() => void remove(agent)}>
              {t('delete')}
            </button>
          </li>
        ))}
      </ul>
      {!draft && (
        <button className="primary" onClick={() => setDraft(draftOf())}>
          {t('agent.new')}
        </button>
      )}
      {draft && (
        <div className="form">
          <label>
            {t('agent.name')}
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="wide">
            {t('agent.description')}
            <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </label>
          <label>
            {t('agent.profileNotebook')}
            <input value={draft.notebook} onChange={(e) => setDraft({ ...draft, notebook: e.target.value })} placeholder="01M…" />
          </label>
          <label>
            {t('agent.profileName')}
            <input value={draft.profile} onChange={(e) => setDraft({ ...draft, profile: e.target.value })} />
          </label>
          <fieldset className="wide">
            <legend>{t('agent.models')}</legend>
            {subscription.models.map((m) => (
              <label key={m.id} className="check">
                <input type="checkbox" checked={draft.models.includes(m.id)} onChange={() => setDraft({ ...draft, models: toggle(draft.models, m.id) })} /> {m.name}
              </label>
            ))}
          </fieldset>
          <label className="wide">
            {t('agent.tools')}
            <input value={draft.tools} onChange={(e) => setDraft({ ...draft, tools: e.target.value })} placeholder={t('agent.toolsHint')} />
          </label>
          <label>
            {t('agent.budget')} (US$)
            <input type="number" min="0.01" step="0.01" value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: e.target.value })} placeholder={t('agent.noBudget')} />
          </label>
          <fieldset className="wide">
            <legend>
              <label className="check">
                <input type="checkbox" checked={draft.delegates} disabled={subscription.subagents.maxDepth === 0} onChange={() => setDraft({ ...draft, delegates: !draft.delegates })} />{' '}
                {t('agent.delegates')}
              </label>
            </legend>
            {subscription.subagents.maxDepth === 0 && <p className="muted small">{t('agent.noSubagents')}</p>}
            {draft.delegates && (
              <>
                {data.agents
                  .filter((a) => a.id !== draft.id)
                  .map((a) => (
                    <label key={a.id} className="check">
                      <input type="checkbox" checked={draft.subAgents.includes(a.id)} onChange={() => setDraft({ ...draft, subAgents: toggle(draft.subAgents, a.id) })} /> {a.name}
                    </label>
                  ))}
                <label>
                  {t('agent.maxDepth', { max: subscription.subagents.maxDepth })}
                  <input type="number" min="1" max={subscription.subagents.maxDepth} value={draft.maxDepth} onChange={(e) => setDraft({ ...draft, maxDepth: e.target.value })} />
                </label>
                <label>
                  {t('agent.maxConcurrent', { max: subscription.subagents.maxConcurrent })}
                  <input type="number" min="1" max={subscription.subagents.maxConcurrent} value={draft.maxConcurrent} onChange={(e) => setDraft({ ...draft, maxConcurrent: e.target.value })} />
                </label>
                <label>
                  {t('agent.subBudget')} (US$)
                  <input type="number" min="0.01" step="0.01" value={draft.subBudget} onChange={(e) => setDraft({ ...draft, subBudget: e.target.value })} />
                </label>
              </>
            )}
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button className="primary" onClick={() => void save()}>
              {t('save')}
            </button>
            <button className="link" onClick={() => setDraft(null)}>
              {t('cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
