import { useTranslation } from 'react-i18next';
import { dollars } from '../api';
import { shownTextOf, type Item } from '../transcript';
import { SentAttachments } from './Attachments';
import { ChevronRightIcon } from './icons';

const ERROR_CODES = new Set([
  'throttled',
  'model_unavailable',
  'context_too_long',
  'unavailable',
  'no_guardrail',
  'model_error',
  'model_not_allowed',
  'memorysmith',
  'storage_quota',
]);

/** A failure in the person's language; the quota and the budgets say their amounts and dates themselves. */
export function errorTextOf(t: (key: string) => string, code: string, message: string): string {
  return ERROR_CODES.has(code) ? t(`errors.${code}`) : message;
}

/** One item of a transcript: a message, a tool call with its result, a delegation with its subagent's work. */
export function ItemView({ item }: { item: Item }) {
  const { t } = useTranslation();
  if (item.kind === 'user') {
    return (
      <div className="message user">
        {item.text}
        {item.attachments && <SentAttachments attachments={item.attachments} />}
      </div>
    );
  }
  if (item.kind === 'assistant') {
    const text = shownTextOf(item.text);
    if (!text) return null;
    return (
      <div className="message assistant">
        {text}
        {item.model && <span className="message-model">{item.model}</span>}
      </div>
    );
  }
  if (item.kind === 'guardrail') {
    return (
      <div className="callout is-warn" role="status">
        <strong>{t('guardrail.title')}</strong> {item.text}
      </div>
    );
  }
  if (item.kind === 'error') {
    return (
      <div className="callout is-stop" role="alert">
        {errorTextOf(t, item.code, item.message)}
      </div>
    );
  }
  const delegation = item.delegation;
  // The profile a Work session or a delegation works as, which the person sees without opening the call.
  const profile = (item.input as { profile?: unknown } | null)?.profile;
  return (
    <details className={`tool ${item.result?.isError ? 'failed' : ''}`}>
      <summary>
        <ChevronRightIcon width={12} height={12} />
        <strong>{delegation ? t('tool.delegation', { agent: delegation.agent, model: delegation.model }) : t('tool.call', { name: item.name })}</strong>
        {typeof profile === 'string' && profile && <span>· {t('conversation.asProfile', { profile })}</span>}
        {delegation?.costUsd !== undefined && <span>· {dollars(delegation.costUsd)}</span>}
        {!item.result && <span>· {t('tool.running')}</span>}
        {item.result?.isError && <span className="state-chip" data-state="attention">{t('tool.error')}</span>}
      </summary>
      <div className="tool-body">
        <h4>{t('tool.arguments')}</h4>
        <pre>{JSON.stringify(item.input, null, 2)}</pre>
        {delegation && delegation.items.length > 0 && (
          <div className="delegation">
            {delegation.items.map((inner, index) => (
              <ItemView key={index} item={inner} />
            ))}
          </div>
        )}
        {item.result && (
          <>
            <h4>{t('tool.result')}</h4>
            <pre>{item.result.text}</pre>
          </>
        )}
      </div>
    </details>
  );
}
