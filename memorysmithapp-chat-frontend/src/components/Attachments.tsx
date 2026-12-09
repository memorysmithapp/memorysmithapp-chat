import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, size, upload, type Attachment } from '../api';
import { Button } from './controls';
import { CloseIcon, PaperclipIcon } from './icons';

type Owner = { projectId?: string; conversationId?: string };

/**
 * The attachments of a project or a conversation: sent straight to storage,
 * read by the model. A new conversation has no owner yet: `ownerToBe` keeps it
 * when the first file is attached.
 */
export function Attachments({
  owner,
  ownerToBe,
  onChanged,
  compact = false,
}: {
  owner: Owner | null;
  ownerToBe?: () => Promise<Owner>;
  onChanged: () => Promise<void>;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const query = !owner ? null : owner.projectId ? `projectId=${owner.projectId}` : `conversationId=${owner.conversationId}`;

  const load = useCallback(async () => {
    if (!query) return;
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
      const target = owner ?? (await ownerToBe?.());
      if (!target) return;
      for (const file of Array.from(files)) await upload(file, target);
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
    <>
      {!compact && <h3>{t('attachment.plural')}</h3>}
      <div className="attachments">
        {attachments.map((a) => (
          <span key={a.id} className="chip attachment-chip">
            <button className="link-button" onClick={() => void download(a)} disabled={a.state !== 'ready'}>
              {a.name}
            </button>
            <span className="muted">{a.state === 'ready' ? size(a.size) : t('attachment.pending')}</span>
            <button className="attachment-remove" aria-label={t('delete')} title={t('delete')} onClick={() => void remove(a)}>
              <CloseIcon width={12} height={12} />
            </button>
          </span>
        ))}
      </div>
      <input ref={input} type="file" multiple hidden onChange={(e) => void add(e.target.files)} />
      <Button small disabled={busy} onClick={() => input.current?.click()}>
        <PaperclipIcon width={14} height={14} />
        {busy ? t('attachment.sending') : t('attachment.add')}
      </Button>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </>
  );
}
