import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars } from '../api';
import { Attachments } from './Attachments';
import type { WorkspaceData } from './Workspace';

/** A project: its instructions, which every conversation in it reads, its attachments and its conversations. */
export function ProjectView({ id, data }: { id: string; data: WorkspaceData }) {
  const { t } = useTranslation();
  const project = data.projects.find((p) => p.id === id);
  const [name, setName] = useState(project?.name ?? '');
  const [instructions, setInstructions] = useState(project?.instructions ?? '');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setName(project?.name ?? '');
    setInstructions(project?.instructions ?? '');
  }, [project?.name, project?.instructions]);

  if (!project) return <p>{t('loading')}</p>;
  const conversations = data.conversations.filter((c) => c.projectId === id);

  const save = async () => {
    await api(`/api/projects/${id}`, 'PUT', { name, instructions });
    await data.refresh();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const remove = async () => {
    if (!confirm(t('project.deleteConfirm', { count: conversations.length }))) return;
    await api(`/api/projects/${id}`, 'DELETE');
    await data.refresh();
    data.open({ kind: 'new' });
  };

  return (
    <div className="panel">
      <div className="form">
        <label>
          {t('project.name')}
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="wide">
          {t('project.instructions')}
          <textarea rows={6} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder={t('project.instructionsHint')} />
        </label>
        <div className="row">
          <button className="primary" onClick={() => void save()}>
            {saved ? t('saved') : t('save')}
          </button>
          <button className="link danger" onClick={() => void remove()}>
            {t('project.delete')}
          </button>
        </div>
      </div>
      <Attachments owner={{ projectId: id }} onChanged={data.refresh} />
      <h3>{t('conversation.plural')}</h3>
      <ul>
        {conversations.map((c) => (
          <li key={c.id}>
            <button className="link" onClick={() => data.open({ kind: 'conversation', id: c.id })}>
              {c.title}
            </button>{' '}
            <span className="muted small">{dollars(c.costUsd)}</span>
          </li>
        ))}
      </ul>
      <button className="primary" onClick={() => data.open({ kind: 'new', projectId: id })}>
        {t('conversation.newInProject')}
      </button>
    </div>
  );
}
