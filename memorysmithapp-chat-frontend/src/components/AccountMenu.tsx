import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dollars, size } from '../api';
import { applyTheme, storedTheme, storeLanguage, type ThemeChoice } from '../preferences';
import type { WorkspaceData } from './Workspace';

export const initialsOf = (email: string) =>
  email
    .split('@')[0]!
    .split(/[._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('') || '?';

/** The person's menu: who is signed in, the subscription, the theme, the language, and the way out. */
export function AccountMenu({ data, onSignOut }: { data: WorkspaceData; onSignOut: () => void }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeChoice>(storedTheme());
  const box = useRef<HTMLDivElement>(null);
  const subscription = data.me.subscription!;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const chooseTheme = (choice: ThemeChoice) => {
    applyTheme(choice);
    setTheme(choice);
  };
  const chooseLanguage = (language: 'pt_BR' | 'en_US') => {
    storeLanguage(language);
    void i18n.changeLanguage(language);
  };
  const go = (kind: 'agents' | 'usage') => {
    setOpen(false);
    data.open({ kind });
  };

  const renews = new Date(`${subscription.usage.renewsOn}T12:00:00Z`).toLocaleDateString(i18n.language.replace('_', '-'), { day: 'numeric', month: 'long' });
  const usedShare = subscription.usage.quotaUsd > 0 ? subscription.usage.costUsd / subscription.usage.quotaUsd : 0;
  const storageShare = subscription.storage.quotaBytes > 0 ? subscription.storage.usedBytes / subscription.storage.quotaBytes : 0;

  return (
    <div ref={box}>
      <button className="avatar" aria-haspopup="menu" aria-expanded={open} aria-label={t('account.open')} onClick={() => setOpen(!open)}>
        {initialsOf(data.me.email)}
      </button>
      {open && (
        <div className="menu" role="menu">
          <section className="identity">
            <span className="avatar" aria-hidden="true" style={{ display: 'grid', placeItems: 'center' }}>
              {initialsOf(data.me.email)}
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="strong" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {data.me.email}
              </div>
              <div className="chips">
                <span className={`badge ${subscription.status === 'active' ? 'ok' : 'accent'}`}>{t(`account.status.${subscription.status === 'active' ? 'active' : 'trial'}`)}</span>
              </div>
            </div>
          </section>
          <section>
            <h4>{t('account.subscription')}</h4>
            <Meter label={t('usage.month')} share={usedShare} text={`${dollars(subscription.usage.costUsd)} / ${dollars(subscription.usage.quotaUsd)}`} />
            <Meter label={t('storage')} share={storageShare} text={`${size(subscription.storage.usedBytes)} / ${size(subscription.storage.quotaBytes)}`} />
            <div className="row small" style={{ justifyContent: 'space-between' }}>
              <span className="muted">{t('account.models', { count: subscription.models.length })}</span>
              <span className="muted">{t('account.renews', { date: renews })}</span>
            </div>
            <div className="row small">
              <button className="link small" onClick={() => go('usage')}>
                {t('usage.title')}
              </button>
              <button className="link small" onClick={() => go('agents')}>
                {t('agent.plural')}
              </button>
            </div>
          </section>
          <section>
            <h4>{t('account.theme')}</h4>
            <div className="segmented" role="group" aria-label={t('account.theme')}>
              {(['light', 'dark', 'system'] as const).map((choice) => (
                <button key={choice} aria-pressed={theme === choice} onClick={() => chooseTheme(choice)}>
                  {t(`account.themes.${choice}`)}
                </button>
              ))}
            </div>
            <h4>{t('account.language')}</h4>
            <div className="segmented" role="group" aria-label={t('account.language')}>
              {(['pt_BR', 'en_US'] as const).map((language) => (
                <button key={language} aria-pressed={i18n.language === language} onClick={() => chooseLanguage(language)}>
                  {language === 'pt_BR' ? 'Português' : 'English'}
                </button>
              ))}
            </div>
          </section>
          <section>
            <a className="item" href={data.config.memorysmith} target="_blank" rel="noopener" style={{ textDecoration: 'none' }}>
              {t('account.profile')}
            </a>
            <button className="item danger" onClick={onSignOut}>
              {t('signOut')}
            </button>
            <span className="muted small">
              {t('environmentLine', { environment: data.config.environment, version: data.config.version, commit: data.config.commit.slice(0, 7) })}
            </span>
          </section>
        </div>
      )}
    </div>
  );
}

function Meter({ label, share, text }: { label: string; share: number; text: string }) {
  return (
    <div className="meter">
      <span>{label}</span>
      <span className="muted">{text}</span>
      <div className="bar">
        <span style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />
      </div>
    </div>
  );
}
