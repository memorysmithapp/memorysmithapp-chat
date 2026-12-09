import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, settingsOf, stream, type Conversation, type ConversationSettings, type StoredMessage } from '../api';
import { apply, itemsOf, type Item } from '../transcript';
import { Attachments } from './Attachments';
import { BrandSymbol } from './BrandSymbol';
import { defaultsOf, Gear, type GearTab, type LoggedEvent } from './Gear';
import { errorTextOf, ItemView } from './ItemView';
import type { WorkspaceData } from './Workspace';

/**
 * A conversation: its transcript and the composer, with its settings behind the
 * gear. With no id it is a new conversation, kept only once its first message
 * is sent, with the settings chosen before it.
 */
export function ConversationView({ id, data, send: initial }: { id: string | null; data: WorkspaceData; send?: string | undefined }) {
  const { t } = useTranslation();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [draft, setDraft] = useState<ConversationSettings>(() => defaultsOf(data));
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState('');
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
  const agent = settings.agentId ? data.agents.find((a) => a.id === settings.agentId) : undefined;
  const model = subscription.models.find((m) => m.id === settings.model);
  const balance = Math.max(0, subscription.usage.quotaUsd - subscription.usage.costUsd);

  const changeSettings = async (patch: Partial<ConversationSettings>) => {
    if (!conversation) {
      setDraft((current) => ({ ...current, ...patch }));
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
      let live: Item[] = [...items, { kind: 'user', text: message }];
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

  const stop = async () => {
    if (!running) return;
    if (running.runId) await api(`/api/runs/${running.runId}/stop`, 'POST').catch(() => {});
    running.controller.abort();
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

  if (id && !conversation) return <p className="centered muted">{t('loading')}</p>;
  if (subscription.models.length === 0) return <p className="centered" role="alert">{t('conversation.noModels')}</p>;

  return (
    <div className="conversation">
      <header className="conversation-header">
        <div className="heading">
          <h2>{conversation ? conversation.title : t('conversation.new')}</h2>
          <div className="small muted row">
            {conversation ? (
              <>
                <span>
                  {t('conversation.messages', { count: conversation.messageCount })} · {dollars(conversation.costUsd)}
                </span>
                <button className="link small" onClick={() => void rename()}>
                  {t('rename')}
                </button>
                <button className="link small danger" onClick={() => void remove()}>
                  {t('delete')}
                </button>
              </>
            ) : (
              <span>{t('conversation.draft')}</span>
            )}
          </div>
        </div>
        <button className="icon" aria-label={t('gear.open')} title={t('gear.open')} onClick={() => setGear('notebooks')}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </header>
      <div className="transcript">
        {items.length === 0 && !running && (
          <div className="empty">
            <BrandSymbol />
            <h3>{t('conversation.emptyTitle')}</h3>
            <p className="muted">{settings.notebook || settings.readNotebooks.length > 0 ? t('conversation.emptyWithNotebooks') : t('conversation.emptyHint')}</p>
            <button className="link" onClick={() => setGear('notebooks')}>
              {t('conversation.chooseNotebooks')}
            </button>
          </div>
        )}
        {items.map((item, index) => (
          <ItemView key={index} item={item} />
        ))}
        {running && <p className="muted small">{t('conversation.working')}</p>}
        <div ref={bottom} />
      </div>
      <div className="composer-wrap">
        {error && (
          <p role="alert" className="notice error small">
            {error}
          </p>
        )}
        <div className="composer">
          {conversation && <Attachments owner={{ conversationId: conversation.id }} onChanged={data.refresh} compact />}
          <textarea
            rows={2}
            value={text}
            placeholder={t('conversation.placeholder')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(text);
              }
            }}
          />
          <div className="row">
            <div className="row">
              <button className="agent-chip" title={t('conversation.agentChipHint')} onClick={() => setGear('agent')}>
                {agent ? agent.name : (model?.name ?? settings.model)}
              </button>
              <span className="muted small">{t('conversation.balance', { amount: dollars(balance) })}</span>
            </div>
            {running ? (
              <button className="danger" onClick={() => void stop()}>
                {t('conversation.stop')}
              </button>
            ) : (
              <button className="primary" disabled={!text.trim()} onClick={() => void send(text)}>
                {t('conversation.send')}
              </button>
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
