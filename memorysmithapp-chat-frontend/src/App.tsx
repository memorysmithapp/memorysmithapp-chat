import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Me } from './api';
import { BrandSymbol, Button, EnvironmentBanner } from './components/controls';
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

  if (state.kind === 'loading') return <p className="status">{t('loading')}</p>;
  if (state.kind === 'failed')
    return (
      <p className="status" role="alert">
        {t('failed', { reason: state.reason })}
      </p>
    );

  const banner = <EnvironmentBanner config={state.config} />;
  if (state.kind === 'ready')
    return (
      <>
        <Workspace me={state.me} config={state.config} onSignOut={signOut} onChanged={load} />
        {banner}
      </>
    );

  const signInError = new URLSearchParams(location.search).get('sign-in');
  return (
    <>
      <main className="login-screen">
        <div className="login-card">
          <BrandSymbol />
          <h1 className="brand-word">
            MemorySmith<span className="brand-suffix">.app</span> {t('chatTag')}
          </h1>
          <p className="login-tagline">{t('lead')}</p>
          <div className="login-form">
            {state.kind === 'signed-out' && (
              <>
                {signInError && (
                  <p className="login-alert" role="alert">
                    {t('signInFailed', { reason: signInError })}
                  </p>
                )}
                <p className="login-hint">{t('signInWith', { host: new URL(state.config.memorysmith).host })}</p>
                <a className="button is-primary is-wide" href="/api/auth/sign-in">
                  {t('signInButton')}
                </a>
              </>
            )}
            {state.kind === 'refused' && (
              <>
                <p className="login-alert" role="alert">
                  {t(`refusal.${state.me.refusal?.code ?? 'no_subscription'}`)}
                </p>
                <p className="login-hint">{t('signedInAs', { email: state.me.email })}</p>
                <Button wide onClick={() => void signOut()}>
                  {t('signOut')}
                </Button>
              </>
            )}
          </div>
        </div>
      </main>
      {banner}
    </>
  );
}
