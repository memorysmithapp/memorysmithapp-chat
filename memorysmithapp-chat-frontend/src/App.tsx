import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Me } from './api';
import { BrandSymbol } from './components/BrandSymbol';
import { Workspace } from './components/Workspace';
import { loadRuntimeConfig, type RuntimeConfig } from './runtime-config';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: string }
  | { kind: 'signed-out'; config: RuntimeConfig }
  | { kind: 'refused'; config: RuntimeConfig; me: Me }
  | { kind: 'ready'; config: RuntimeConfig; me: Me };

/** Signs the person in with their MemorySmith account, and opens the chat their subscription allows. */
export function App() {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    try {
      const config = await loadRuntimeConfig();
      try {
        const me = await api<Me>('/api/me');
        setState(me.subscription ? { kind: 'ready', config, me } : { kind: 'refused', config, me });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) setState({ kind: 'signed-out', config });
        else throw error;
      }
    } catch (error) {
      setState({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const signOut = async () => {
    await api('/api/auth/sign-out', 'POST');
    await load();
  };

  if (state.kind === 'loading') return <p className="centered muted">{t('loading')}</p>;
  if (state.kind === 'failed') return <p className="centered" role="alert">{t('failed', { reason: state.reason })}</p>;
  if (state.kind === 'ready') return <Workspace me={state.me} config={state.config} onSignOut={signOut} onChanged={load} />;

  const signInError = new URLSearchParams(location.search).get('sign-in');
  return (
    <main className="welcome">
      <div className="card">
        <BrandSymbol />
        <div className="wordmark">
          MemorySmith<span className="app">.app</span> <span className="tag">{t('chatTag')}</span>
        </div>
        <p className="lead">{t('lead')}</p>
        {state.kind === 'signed-out' && (
          <>
            {signInError && <p role="alert">{t('signInFailed', { reason: signInError })}</p>}
            <a className="button primary" href="/api/auth/sign-in">
              {t('signInButton')}
            </a>
            <p className="muted small">{t('signInWith', { host: new URL(state.config.memorysmith).host })}</p>
          </>
        )}
        {state.kind === 'refused' && (
          <>
            <p role="alert">{t(`refusal.${state.me.refusal?.code ?? 'no_subscription'}`)}</p>
            <p className="muted">{t('signedInAs', { email: state.me.email })}</p>
            <button onClick={() => void signOut()}>{t('signOut')}</button>
          </>
        )}
        <p className="muted small">
          {t('environmentLine', { environment: state.config.environment, version: state.config.version, commit: state.config.commit.slice(0, 7) })}
        </p>
      </div>
    </main>
  );
}
