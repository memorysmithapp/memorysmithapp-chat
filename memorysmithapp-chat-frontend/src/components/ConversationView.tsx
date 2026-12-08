import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, dollars, stream, type Conversation, type StoredMessage } from '../api';
import { apply, itemsOf, type Item } from '../transcript';
import { Attachments } from './Attachments';
import { errorTextOf, ItemView } from './ItemView';
import type { WorkspaceData } from './Workspace';

interface Section {
  readonly source: string;
  readonly title: string;
  readonly text: string;
}

/** A conversation: its transcript, what the model was given, its policy, and the composer. */
export function ConversationView({ id, data, send: initial }: { id: string; data: WorkspaceData; send?: string | undefined }) {
  const { t } = useTranslation();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [text, setText] = useState('');
  const [model, setModel] = useState('');
  const [running, setRunning] = useState<{ runId: string | null; controller: AbortController } | null>(null);
  const [error, setError] = useState('');
  const sent = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const body = await api<{ conversation: Conversation; messages: StoredMessage[] }>(`/api/conversations/${id}`);
    setConversation(body.conversation);
    setModel((current) => current || body.conversation.model);
    setItems(itemsOf(body.messages));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [items]);

  const agent = conversation?.agentId ? data.agents.find((a) => a.id === conversation.agentId) : undefined;
  const models = data.me.subscription!.models.filter((m) => !agent || agent.models.includes(m.id));

  const send = useCallback(
    async (message: string) => {
      if (!message.trim() || running) return;
      setError('');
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
        for await (const event of stream(`/api/conversations/${id}/messages`, { text: message, ...(model ? { model } : {}) }, controller.signal)) {
          if (event.event === 'run') {
            state.runId = String(event.data['runId']);
            before = (event.data['conversation'] as Conversation).messageCount;
            setRunning({ ...state });
          } else if (event.event === 'context' && !event.data['delegation']) {
            setSections(event.data['sections'] as Section[]);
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
    [id, items, model, running, load, data, t],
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
    const title = prompt(t('conversation.renamePrompt'), conversation?.title);
    if (!title) return;
    await api(`/api/conversations/${id}`, 'PUT', { title });
    await load();
    await data.refresh();
  };

  const remove = async () => {
    if (!confirm(t('conversation.deleteConfirm'))) return;
    await api(`/api/conversations/${id}`, 'DELETE');
    await data.refresh();
    data.open({ kind: 'new' });
  };

  if (!conversation) return <p>{t('loading')}</p>;

  return (
    <div className="conversation">
      <header className="conversation-header">
        <h2>{conversation.title}</h2>
        <div className="small muted">
          {conversation.notebook && <span>{t('conversation.insideNotebook', { notebook: conversation.notebook })} </span>}
          {conversation.profile && <span>· {t('conversation.asProfile', { profile: conversation.profile })} </span>}
          <span>· {dollars(conversation.costUsd)}</span>
        </div>
        <div className="actions">
          <button className="link small" onClick={() => void rename()}>
            {t('rename')}
          </button>
          <button className="link small danger" onClick={() => void remove()}>
            {t('delete')}
          </button>
        </div>
        {agent && (
          <details className="policy">
            <summary>{t('agent.policyOf', { name: agent.name })}</summary>
            <ul className="small">
              <li>{t('agent.models')}: {agent.models.join(', ')}</li>
              <li>{t('agent.tools')}: {agent.tools ? agent.tools.join(', ') : t('agent.allTools')}</li>
              <li>{t('agent.budget')}: {agent.budgetUsd !== null ? dollars(agent.budgetUsd) : t('agent.noBudget')}</li>
              {agent.subagents && (
                <li>
                  {t('agent.subagentsSummary', {
                    agents: agent.subagents.agents.map((a) => data.agents.find((x) => x.id === a)?.name ?? a).join(', '),
                    depth: agent.subagents.maxDepth,
                    concurrent: agent.subagents.maxConcurrent,
                    budget: dollars(agent.subagents.budgetUsd),
                  })}
                </li>
              )}
            </ul>
          </details>
        )}
        {sections.length > 0 && (
          <details className="context">
            <summary>{t('context.summary', { count: sections.length })}</summary>
            {sections.map((section, index) => (
              <details key={index}>
                <summary>
                  {section.title} <span className="muted small">({section.text.length.toLocaleString()} {t('context.characters')})</span>
                </summary>
                <pre>{section.text}</pre>
              </details>
            ))}
          </details>
        )}
      </header>
      <div className="transcript">
        {items.map((item, index) => (
          <ItemView key={index} item={item} />
        ))}
        {running && <p className="muted small">{t('conversation.working')}</p>}
        <div ref={bottom} />
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="composer">
        <Attachments owner={{ conversationId: id }} onChanged={data.refresh} compact />
        <textarea
          rows={3}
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
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label={t('model')}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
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
  );
}
