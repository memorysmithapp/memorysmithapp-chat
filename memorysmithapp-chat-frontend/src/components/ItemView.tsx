import { useTranslation } from 'react-i18next';
import { dollars } from '../api';
import type { Item } from '../transcript';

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
  if (item.kind === 'user') return <div className="message user">{item.text}</div>;
  if (item.kind === 'assistant') {
    return (
      <div className="message assistant">
        {item.text}
        {item.model && <span className="model small muted">{item.model}</span>}
      </div>
    );
  }
  if (item.kind === 'guardrail') {
    return (
      <div className="notice guardrail" role="status">
        <strong>{t('guardrail.title')}</strong> {item.text}
      </div>
    );
  }
  if (item.kind === 'error') {
    return (
      <div className="notice error" role="alert">
        {errorTextOf(t, item.code, item.message)}
      </div>
    );
  }
  const delegation = item.delegation;
  return (
    <details className={`tool ${item.result?.isError ? 'failed' : ''}`}>
      <summary>
        {delegation ? t('tool.delegation', { agent: delegation.agent, model: delegation.model }) : t('tool.call', { name: item.name })}
        {delegation?.costUsd !== undefined && <span className="muted small"> · {dollars(delegation.costUsd)}</span>}
        {!item.result && <span className="muted small"> · {t('tool.running')}</span>}
        {item.result?.isError && <span className="small"> · {t('tool.error')}</span>}
      </summary>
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
    </details>
  );
}
