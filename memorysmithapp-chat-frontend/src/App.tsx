import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loadRuntimeConfig, type RuntimeConfig } from './runtime-config';

type State = { kind: 'loading' } | { kind: 'ready'; config: RuntimeConfig } | { kind: 'failed'; reason: string };

/** The empty chat: what the environment serves, and the MemorySmith it pairs with. */
export function App() {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    loadRuntimeConfig()
      .then((config) => setState({ kind: 'ready', config }))
      .catch((error: unknown) =>
        setState({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) }),
      );
  }, []);

  return (
    <main>
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>
      {state.kind === 'loading' && <p>{t('loading')}</p>}
      {state.kind === 'failed' && <p role="alert">{t('failed', { reason: state.reason })}</p>}
      {state.kind === 'ready' && (
        <>
          <p>{t('notYet')}</p>
          <dl>
            <dt>{t('environment')}</dt>
            <dd>{state.config.environment}</dd>
            <dt>{t('version')}</dt>
            <dd>
              {state.config.version} <code>{state.config.commit.slice(0, 7)}</code>
            </dd>
            <dt>{t('memorysmith')}</dt>
            <dd>
              <a href={state.config.memorysmith}>{new URL(state.config.memorysmith).host}</a>
            </dd>
          </dl>
        </>
      )}
    </main>
  );
}
