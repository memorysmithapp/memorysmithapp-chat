import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dollars, size } from '../api';
import { gravatarDisplayName } from '../gravatar';
import { applyTheme, storedTheme, storeLanguage, type ThemeChoice } from '../preferences';
import { Avatar, Segmented, UsageBar } from './controls';
import { ChevronRightIcon, MonitorIcon, MoonIcon, SignOutIcon, SunIcon } from './icons';
import type { WorkspaceData } from './Workspace';

const THEMES = [
  { value: 'light', Icon: SunIcon },
  { value: 'dark', Icon: MoonIcon },
  { value: 'system', Icon: MonitorIcon },
] as const;

/**
 * The person's menu, as MemorySmith's user menu: who is signed in, what the
 * subscription allows and how much of it is used, the theme and the language,
 * the profile in MemorySmith, the way out, and the version at its foot.
 */
export function AccountMenu({ data, onSignOut }: { data: WorkspaceData; onSignOut: () => void }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeChoice>(storedTheme());
  const box = useRef<HTMLDivElement>(null);
  const subscription = data.me.subscription!;
  const { email, profile } = data.me;

  /**
   * MemorySmith answers the e-mail as the name of an account with none, and
   * then, as its menu does, Gravatar is asked for one: a name the person gave
   * always wins over one a third party knows about them.
   */
  const nameIsMissing = !profile?.name || profile.name === email;
  const [borrowedName, setBorrowedName] = useState<string | null>(null);
  useEffect(() => {
    if (!nameIsMissing) return;
    let alive = true;
    void gravatarDisplayName(email).then((name) => alive && setBorrowedName(name));
    return () => {
      alive = false;
    };
  }, [nameIsMissing, email]);
  const shownName = nameIsMissing ? (borrowedName ?? '') : profile!.name;
  // With no name, the initials come from the e-mail's local part, not from the whole address.
  const face = profile ? { ...profile, name: shownName } : null;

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

  const renews = new Date(`${subscription.usage.renewsOn}T12:00:00Z`).toLocaleDateString(i18n.language.replace('_', '-'), { day: 'numeric', month: 'long' });
  const { usage, storage } = subscription;

  return (
    <div className="user-menu" ref={box}>
      <button className="user-menu-trigger" aria-haspopup="menu" aria-expanded={open} aria-label={t('account.open')} onClick={() => setOpen(!open)}>
        <Avatar email={email} size={32} profile={face} />
      </button>
      {open && (
        <div className="menu user-menu-panel" role="menu" aria-label={t('account.open')}>
          <div className="user-menu-top" role="none">
            <div className="user-menu-identity">
              <Avatar email={email} size={44} profile={face} />
              <div className="user-menu-who">
                {shownName ? <strong>{shownName}</strong> : null}
                <span className={shownName ? 'user-menu-email' : 'user-menu-email is-alone'}>{email}</span>
              </div>
            </div>
            <div className="user-menu-chips">
              {subscription.status === 'trial' && <span className="chip">{t('account.status.trial')}</span>}
              <span className="chip">{t('account.models', { count: subscription.models.length })}</span>
            </div>
            <UsageBar label={t('usage.month')} used={dollars(usage.costUsd)} of={dollars(usage.quotaUsd)} share={usage.quotaUsd > 0 ? usage.costUsd / usage.quotaUsd : 0} />
            <UsageBar
              label={t('storage')}
              used={size(storage.usedBytes)}
              of={size(storage.quotaBytes)}
              share={storage.quotaBytes > 0 ? storage.usedBytes / storage.quotaBytes : 0}
            />
            <div className="user-menu-facts">
              <span>{t('account.renews', { date: renews })}</span>
            </div>
          </div>
          <div className="menu-divider" />
          <div className="user-menu-settings" role="none">
            <div className="user-menu-setting">
              <p className="user-menu-caption">{t('account.theme')}</p>
              <Segmented
                inMenu
                label={t('account.theme')}
                value={theme}
                onChange={chooseTheme}
                options={THEMES.map(({ value, Icon }) => ({ value, label: t(`account.themes.${value}`), icon: <Icon width={14} height={14} /> }))}
              />
            </div>
            <div className="user-menu-setting">
              <p className="user-menu-caption">{t('account.language')}</p>
              <Segmented
                inMenu
                label={t('account.language')}
                value={i18n.language === 'pt_BR' ? 'pt_BR' : 'en_US'}
                onChange={chooseLanguage}
                options={[
                  { value: 'pt_BR', label: 'Português' },
                  { value: 'en_US', label: 'English' },
                ]}
              />
            </div>
          </div>
          <div className="menu-divider" />
          <div className="user-menu-items" role="none">
            <a className="menu-item" role="menuitem" href={data.config.memorysmith} target="_blank" rel="noopener">
              <span className="menu-item-label">{t('account.profile')}</span>
              <ChevronRightIcon width={12} height={12} />
            </a>
            <div className="menu-divider" />
            <button className="menu-item" role="menuitem" onClick={onSignOut}>
              <SignOutIcon width={14} height={14} />
              <span className="menu-item-label">{t('signOut')}</span>
            </button>
          </div>
          <div className="menu-divider" />
          <div className="user-menu-foot" role="none">
            <p className="user-menu-version">{t('account.version', { version: data.config.version, commit: data.config.commit.slice(0, 7) })}</p>
          </div>
        </div>
      )}
    </div>
  );
}
