import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, size, upload, type Attachment, type SentAttachment } from '../api';
import { Button } from './controls';
import { CloseIcon, PaperclipIcon } from './icons';

type Owner = { projectId?: string; conversationId?: string };

const download = async (attachment: { id: string }) => {
  const { url } = await api<{ url: string }>(`/api/attachments/${attachment.id}/download`);
  window.open(url, '_blank', 'noopener');
};

/** The attachments a person's message went with: theirs from then, opened but never taken away. */
export function SentAttachments({ attachments }: { attachments: readonly SentAttachment[] }) {
  return (
    <div className="attachments">
      {attachments.map((a) => (
        <span key={a.id} className="chip attachment-chip">
          <button className="link-button" onClick={() => void download(a)}>
            {a.name}
          </button>
          <span className="muted">{size(a.size)}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * The attachments of a project, or those of a conversation not yet sent with a
 * message: sent straight to storage, read by the model. A new conversation has
 * no owner yet: `ownerToBe` keeps it when the first file is attached. While a
 * message is `sending` they are its own, and leave the composer with it.
 */
export function Attachments({
  owner,
  ownerToBe,
  onChanged,
  onList,
  sending = false,
  compact = false,
}: {
  owner: Owner | null;
  ownerToBe?: () => Promise<Owner>;
  onChanged: () => Promise<void>;
  onList?: (attachments: Attachment[]) => void;
  sending?: boolean;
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
    const unsent = (await api<{ attachments: Attachment[] }>(`/api/attachments?${query}`)).attachments.filter((a) => !a.messageAt);
    setAttachments(unsent);
    onList?.(unsent);
  }, [query, onList]);

  useEffect(() => {
    if (!sending) void load();
  }, [load, sending]);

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

  return (
    <>
      {!compact && <h3>{t('attachment.plural')}</h3>}
      <div className="attachments">
        {(sending ? [] : attachments).map((a) => (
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
      <Button small disabled={busy || sending} onClick={() => input.current?.click()}>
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
