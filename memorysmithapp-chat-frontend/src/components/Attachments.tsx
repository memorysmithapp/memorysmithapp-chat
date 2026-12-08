import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, size, upload, type Attachment } from '../api';

/** The attachments of a project or a conversation: sent straight to storage, read by the model. */
export function Attachments({ owner, onChanged, compact = false }: { owner: { projectId?: string; conversationId?: string }; onChanged: () => Promise<void>; compact?: boolean }) {
  const { t } = useTranslation();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const query = owner.projectId ? `projectId=${owner.projectId}` : `conversationId=${owner.conversationId}`;

  const load = useCallback(async () => {
    setAttachments((await api<{ attachments: Attachment[] }>(`/api/attachments?${query}`)).attachments);
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true);
    setError('');
    try {
      for (const file of Array.from(files)) await upload(file, owner);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
      await load();
      await onChanged();
    }
  };

  const remove = async (attachment: Attachment) => {
    await api(`/api/attachments/${attachment.id}`, 'DELETE');
    await load();
    await onChanged();
  };

  const download = async (attachment: Attachment) => {
    const { url } = await api<{ url: string }>(`/api/attachments/${attachment.id}/download`);
    window.open(url, '_blank', 'noopener');
  };

  return (
    <div className={`attachments ${compact ? 'compact' : ''}`}>
      {!compact && <h3>{t('attachment.plural')}</h3>}
      <ul>
        {attachments.map((a) => (
          <li key={a.id} className="chip">
            <button className="link" onClick={() => void download(a)} disabled={a.state !== 'ready'}>
              {a.name}
            </button>{' '}
            <span className="muted small">{a.state === 'ready' ? size(a.size) : t('attachment.pending')}</span>{' '}
            <button className="link small danger" aria-label={t('delete')} onClick={() => void remove(a)}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <input ref={input} type="file" multiple hidden onChange={(e) => void add(e.target.files)} />
      <button className="link small" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? t('attachment.sending') : `+ ${t('attachment.add')}`}
      </button>
      {error && <p role="alert" className="small">{error}</p>}
    </div>
  );
}
