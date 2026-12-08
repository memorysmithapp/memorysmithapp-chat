import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Conversation } from '../api';
import type { WorkspaceData } from './Workspace';

interface Notebook {
  readonly id: string;
  readonly name: string;
}
interface Profile {
  readonly name: string;
  readonly description: string;
}

/** Starts a conversation: in a project or not, under an agent definition or inside a notebook of MemorySmith. */
export function NewConversation({ data, projectId }: { data: WorkspaceData; projectId?: string | undefined }) {
  const { t } = useTranslation();
  const models = data.me.subscription!.models;
  const [project, setProject] = useState(projectId ?? '');
  const [agentId, setAgentId] = useState('');
  const [notebook, setNotebook] = useState('');
  const [profile, setProfile] = useState('');
  const [model, setModel] = useState(models[0]?.id ?? '');
  const [text, setText] = useState('');
  const [notebooks, setNotebooks] = useState<Notebook[] | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [error, setError] = useState('');

  const agent = data.agents.find((a) => a.id === agentId);
  const allowed = agent ? models.filter((m) => agent.models.includes(m.id)) : models;

  useEffect(() => {
    api<{ notebooks: Notebook[] }>('/api/memorysmith/notebooks')
      .then((r) => setNotebooks(r.notebooks))
      .catch(() => setNotebooks([]));
  }, []);

  useEffect(() => {
    setProfile('');
    setProfiles([]);
    if (!notebook) return;
    api<{ profiles: Profile[] }>(`/api/memorysmith/notebooks/${encodeURIComponent(notebook)}/profiles`)
      .then((r) => setProfiles(r.profiles))
      .catch(() => setProfiles([]));
  }, [notebook]);

  useEffect(() => {
    if (!allowed.some((m) => m.id === model)) setModel(allowed[0]?.id ?? '');
  }, [agentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setError('');
    try {
      const { conversation } = await api<{ conversation: Conversation }>('/api/conversations', 'POST', {
        model,
        ...(project ? { projectId: project } : {}),
        ...(agentId ? { agentId } : { ...(notebook ? { notebook } : {}), ...(profile ? { profile } : {}) }),
      });
      await data.refresh();
      data.open({ kind: 'conversation', id: conversation.id, ...(text.trim() ? { send: text.trim() } : {}) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  if (models.length === 0) return <p role="alert">{t('conversation.noModels')}</p>;

  return (
    <div className="panel">
      <h2>{t('conversation.new')}</h2>
      <div className="form">
        <label>
          {t('project.one')}
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">{t('none')}</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('agent.one')}
          <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">{t('none')}</option>
            {data.agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {agent ? (
          <p className="muted small">{agent.profile ? t('agent.usesProfile', agent.profile) : t('agent.noProfile')}</p>
        ) : (
          <>
            <label>
              {t('notebook')}
              <select value={notebook} onChange={(e) => setNotebook(e.target.value)} disabled={notebooks === null}>
                <option value="">{notebooks === null ? t('loading') : t('none')}</option>
                {(notebooks ?? []).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            {profiles.length > 0 && (
              <label>
                {t('profile')}
                <select value={profile} onChange={(e) => setProfile(e.target.value)}>
                  <option value="">{t('none')}</option>
                  {profiles.map((p) => (
                    <option key={p.name} value={p.name} title={p.description}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <label>
          {t('model')}
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {allowed.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="wide">
          {t('conversation.firstMessage')}
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={!model} onClick={() => void start()}>
          {t('conversation.start')}
        </button>
      </div>
    </div>
  );
}
