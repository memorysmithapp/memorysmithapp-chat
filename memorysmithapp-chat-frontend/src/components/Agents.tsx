import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, dollars, type Agent } from '../api';
import { Button } from './controls';
import { PencilIcon, PlusIcon, TrashIcon } from './icons';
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

  const field = (label: string, input: ReactNode, wide = false) => (
    <label className={`field${wide ? ' is-wide' : ''}`}>
      <span className="field-label">{label}</span>
      {input}
    </label>
  );

  return (
    <div className="page">
      <div className="page-heading">
        <h1>{t('agent.plural')}</h1>
        {!draft && (
          <Button variant="primary" onClick={() => setDraft(draftOf())}>
            <PlusIcon width={16} height={16} />
            {t('agent.new')}
          </Button>
        )}
      </div>
      <p className="page-intro">{t('agent.explain')}</p>
      {draft && (
        <div className="card">
          <h2>{draft.id ? draft.name || t('agent.one') : t('agent.new')}</h2>
          <div className="form-grid">
            {field(t('agent.name'), <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />)}
            {field(t('agent.description'), <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />, true)}
            {field(t('agent.profileNotebook'), <input value={draft.notebook} onChange={(e) => setDraft({ ...draft, notebook: e.target.value })} placeholder="01M…" />)}
            {field(t('agent.profileName'), <input value={draft.profile} onChange={(e) => setDraft({ ...draft, profile: e.target.value })} />)}
            <fieldset className="choices">
              <legend>{t('agent.models')}</legend>
              {subscription.models.map((m) => (
                <label key={m.id} className="check">
                  <input type="checkbox" checked={draft.models.includes(m.id)} onChange={() => setDraft({ ...draft, models: toggle(draft.models, m.id) })} /> {m.name}
                </label>
              ))}
            </fieldset>
            {field(t('agent.tools'), <input value={draft.tools} onChange={(e) => setDraft({ ...draft, tools: e.target.value })} placeholder={t('agent.toolsHint')} />, true)}
            {field(
              `${t('agent.budget')} (US$)`,
              <input type="number" min="0.01" step="0.01" value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: e.target.value })} placeholder={t('agent.noBudget')} />,
            )}
            <fieldset className="choices">
              <legend>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={draft.delegates}
                    disabled={subscription.subagents.maxDepth === 0}
                    onChange={() => setDraft({ ...draft, delegates: !draft.delegates })}
                  />{' '}
                  {t('agent.delegates')}
                </label>
              </legend>
              {subscription.subagents.maxDepth === 0 && <p className="field-hint">{t('agent.noSubagents')}</p>}
              {draft.delegates && (
                <>
                  {data.agents
                    .filter((a) => a.id !== draft.id)
                    .map((a) => (
                      <label key={a.id} className="check">
                        <input type="checkbox" checked={draft.subAgents.includes(a.id)} onChange={() => setDraft({ ...draft, subAgents: toggle(draft.subAgents, a.id) })} /> {a.name}
                      </label>
                    ))}
                  <div className="form-grid" style={{ width: '100%' }}>
                    {field(
                      t('agent.maxDepth', { max: subscription.subagents.maxDepth }),
                      <input type="number" min="1" max={subscription.subagents.maxDepth} value={draft.maxDepth} onChange={(e) => setDraft({ ...draft, maxDepth: e.target.value })} />,
                    )}
                    {field(
                      t('agent.maxConcurrent', { max: subscription.subagents.maxConcurrent }),
                      <input
                        type="number"
                        min="1"
                        max={subscription.subagents.maxConcurrent}
                        value={draft.maxConcurrent}
                        onChange={(e) => setDraft({ ...draft, maxConcurrent: e.target.value })}
                      />,
                    )}
                    {field(
                      `${t('agent.subBudget')} (US$)`,
                      <input type="number" min="0.01" step="0.01" value={draft.subBudget} onChange={(e) => setDraft({ ...draft, subBudget: e.target.value })} />,
                    )}
                  </div>
                </>
              )}
            </fieldset>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
          </div>
          <div className="card-actions">
            <Button variant="primary" onClick={() => void save()}>
              {t('save')}
            </Button>
            <Button onClick={() => setDraft(null)}>{t('cancel')}</Button>
          </div>
        </div>
      )}
      <ul className="card-grid">
        {data.agents.map((agent) => (
          <li key={agent.id} className="card">
            <h2>{agent.name}</h2>
            {agent.description && <p className="card-meta">{agent.description}</p>}
            <div className="chips">
              {agent.models.map((m) => (
                <span key={m} className="chip">
                  {m}
                </span>
              ))}
            </div>
            <p className="card-meta">
              {agent.tools ? t('agent.toolCount', { count: agent.tools.length }) : t('agent.allTools')} · {agent.budgetUsd != null ? dollars(agent.budgetUsd) : t('agent.noBudget')}
              {agent.subagents && ` · ${t('agent.delegatesTo', { count: agent.subagents.agents.length })}`}
            </p>
            <div className="card-actions">
              <Button small onClick={() => setDraft(draftOf(agent))}>
                <PencilIcon width={13} height={13} />
                {t('edit')}
              </Button>
              <Button small variant="danger" onClick={() => void remove(agent)}>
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
