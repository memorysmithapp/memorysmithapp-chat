import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, settingsOf, stream, type Attachment, type Conversation, type ConversationSettings, type StoredMessage } from '../api';
import { apply, itemsOf, type Item } from '../transcript';
import { titleOf } from '../conversations';
import { Attachments } from './Attachments';
import { Button } from './controls';
import { defaultsOf, Gear, type GearTab, type LoggedEvent } from './Gear';
import { GearIcon, PencilIcon, SendIcon, StopIcon, TrashIcon } from './icons';
import { errorTextOf, ItemView } from './ItemView';
import type { WorkspaceData } from './Workspace';

/** How long a stop waits for the run to end on its own before the page closes its stream. */
const STOP_WAIT_MS = 15_000;

/**
 * A conversation: its transcript and the composer, with its settings behind the
 * gear. With no id it is a new conversation, kept only once its first message
 * is sent, with the settings chosen before it.
 */
export function ConversationView({ id, data, send: initial, draft: written }: { id: string | null; data: WorkspaceData; send?: string | undefined; draft?: string | undefined }) {
  const { t } = useTranslation();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  // A new conversation's settings: the defaults, which may still be loading, and what its gear changed over them.
  const [draftPatch, setDraftPatch] = useState<Partial<ConversationSettings>>({});
  const draft: ConversationSettings = { ...defaultsOf(data), ...draftPatch };
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState(written ?? '');
  // A new conversation kept by its first attachment, opened once the file is sent.
  const created = useRef<string | null>(null);
  // The conversation's attachments not yet sent, which go with the next message.
  const unsent = useRef<Attachment[]>([]);
  const listUnsent = useCallback((attachments: Attachment[]) => {
    unsent.current = attachments;
  }, []);
  const [running, setRunning] = useState<{ runId: string | null; controller: AbortController } | null>(null);
  const [error, setError] = useState('');
  const [gear, setGear] = useState<GearTab | null>(null);
  const [events, setEvents] = useState<LoggedEvent[]>([]);
  const sent = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const body = await api<{ conversation: Conversation; messages: StoredMessage[] }>(`/api/conversations/${id}`);
    setConversation(body.conversation);
    setItems(itemsOf(body.messages));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [items]);

  const settings = conversation ? settingsOf(conversation) : draft;
  const subscription = data.me.subscription!;
  const balance = Math.max(0, subscription.usage.quotaUsd - subscription.usage.costUsd);

  const changeSettings = async (patch: Partial<ConversationSettings>) => {
    if (!conversation) {
      setDraftPatch((current) => ({ ...current, ...patch }));
      return;
    }
    const body = await api<{ conversation: Conversation }>(`/api/conversations/${conversation.id}`, 'PUT', patch);
    setConversation(body.conversation);
    await data.refresh();
  };

  const send = useCallback(
    async (message: string) => {
      if (!message.trim() || running) return;
      setError('');
      if (!conversation) {
        // A new conversation is kept with the settings chosen before its first message.
        try {
          const { conversation: created } = await api<{ conversation: Conversation }>('/api/conversations', 'POST', draft);
          await data.refresh();
          data.open({ kind: 'conversation', id: created.id, send: message.trim() });
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
        return;
      }
      setText('');
      const controller = new AbortController();
      const state = { runId: null as string | null, controller };
      setRunning(state);
      const going = unsent.current.filter((a) => a.state === 'ready').map(({ id, name, size }) => ({ id, name, size }));
      let live: Item[] = [...items, { kind: 'user', text: message, ...(going.length ? { attachments: going } : {}) }];
      setItems(live);
      // A run refused before it keeps the message keeps nothing: the message goes back to the composer, and its failure stays shown (RN-CHAT-004).
      let before: number | null = null;
      let after: number | null = null;
      let failure = '';
      try {
        for await (const event of stream(`/api/conversations/${conversation.id}/messages`, { text: message }, controller.signal)) {
          setEvents((current) => [...current, { at: new Date(), ...event }]);
          if (event.event === 'run') {
            state.runId = String(event.data['runId']);
            before = (event.data['conversation'] as Conversation).messageCount;
            setRunning({ ...state });
          } else if (event.event === 'context' || event.event === 'call' || event.event === 'usage') {
            // Shown in the gear, not in the transcript.
            if (event.event === 'usage') {
              live = apply(structuredClone(live), event);
              setItems(live);
            }
          } else if (event.event === 'done') {
            after = (event.data['conversation'] as Conversation).messageCount;
          } else {
            if (event.event === 'error' && !event.data['delegation']) failure = errorTextOf(t, String(event.data['code']), String(event.data['message']));
            live = apply(structuredClone(live), event);
            setItems(live);
          }
        }
      } catch (thrown) {
        if (!controller.signal.aborted) failure = thrown instanceof Error ? thrown.message : String(thrown);
      } finally {
        setRunning(null);
        setStopping(false);
        const kept = before !== null && after !== null && after > before;
        if (!kept && !controller.signal.aborted) {
          setText((current) => current || message);
          if (failure) setError(failure);
        }
        await load();
        await data.refresh();
      }
    },
    [conversation, draft, items, running, load, data, t],
  );

  useEffect(() => {
    if (initial && conversation && !sent.current) {
      sent.current = true;
      void send(initial);
    }
  }, [initial, conversation, send]);

  // A stop asked of the API ends the run, which sends what it kept; the stream is closed only if it does not.
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    if (!running || stopping) return;
    setStopping(true);
    const asked = running.runId ? await api(`/api/runs/${running.runId}/stop`, 'POST').then(() => true, () => false) : false;
    if (!asked) running.controller.abort();
    else setTimeout(() => running.controller.abort(), STOP_WAIT_MS);
  };

  const rename = async () => {
    if (!conversation) return;
    const title = prompt(t('conversation.renamePrompt'), conversation.title);
    if (!title) return;
    await api(`/api/conversations/${conversation.id}`, 'PUT', { title });
    await load();
    await data.refresh();
  };

  const remove = async () => {
    if (!conversation || !confirm(t('conversation.deleteConfirm'))) return;
    await api(`/api/conversations/${conversation.id}`, 'DELETE');
    await data.refresh();
    data.open({ kind: 'new' });
  };

  if (id && !conversation) return <p className="status">{t('loading')}</p>;
  if (subscription.models.length === 0)
    return (
      <p className="status" role="alert">
        {t('conversation.noModels')}
      </p>
    );

  return (
    <div className="conversation">
      <header className="conversation-bar">
        <div className="conversation-heading">
          <h1>{conversation ? titleOf(conversation, t('conversation.new')) : t('conversation.new')}</h1>
          <span className="conversation-meta">
            {conversation ? `${t('conversation.messages', { count: conversation.messageCount })} · ${dollars(conversation.costUsd)}` : t('conversation.draft')}
          </span>
        </div>
        {conversation && (
          <>
            <Button variant="bar" onClick={() => void rename()}>
              <PencilIcon width={15} height={15} />
              <span className="action-word">{t('rename')}</span>
            </Button>
            <Button variant="danger-bar" onClick={() => void remove()}>
              <TrashIcon width={15} height={15} />
              <span className="action-word">{t('delete')}</span>
            </Button>
          </>
        )}
      </header>
      <div className="transcript">
        {items.map((item, index) => (
          <ItemView key={index} item={item} />
        ))}
        {running && <p className="working">{t('conversation.working')}</p>}
        <div ref={bottom} />
      </div>
      <div className="composer-wrap">
        {error && (
          <p role="alert" className="callout is-stop">
            {error}
          </p>
        )}
        <div className="composer">
          <textarea
            rows={2}
            value={text}
            placeholder={t('conversation.placeholder')}
            aria-label={t('conversation.firstMessage')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(text);
              }
            }}
          />
          <div className="composer-foot">
            <Attachments
              owner={conversation ? { conversationId: conversation.id } : null}
              ownerToBe={async () => {
                const { conversation: kept } = await api<{ conversation: Conversation }>('/api/conversations', 'POST', draft);
                created.current = kept.id;
                return { conversationId: kept.id };
              }}
              onList={listUnsent}
              sending={Boolean(running)}
              onChanged={async () => {
                await data.refresh();
                if (!conversation && created.current) data.open({ kind: 'conversation', id: created.current, draft: text });
              }}
              compact
            />
            <button className="icon-button is-small" aria-label={t('gear.open')} title={t('gear.open')} aria-expanded={gear !== null} onClick={() => setGear('notebooks')}>
              <GearIcon width={16} height={16} />
            </button>
            <span className="composer-balance">{t('conversation.balance', { amount: dollars(balance) })}</span>
            <span className="spacer" />
            {running ? (
              <Button variant="danger" disabled={stopping} onClick={() => void stop()}>
                <StopIcon width={14} height={14} />
                {stopping ? t('conversation.stopping') : t('conversation.stop')}
              </Button>
            ) : (
              <Button variant="primary" disabled={!text.trim()} onClick={() => void send(text)}>
                <SendIcon width={15} height={15} />
                {t('conversation.send')}
              </Button>
            )}
          </div>
        </div>
      </div>
      {gear && (
        <Gear
          tab={gear}
          onTab={setGear}
          conversation={conversation}
          settings={settings}
          onChange={changeSettings}
          data={data}
          events={events}
          onClose={() => setGear(null)}
        />
      )}
    </div>
  );
}
