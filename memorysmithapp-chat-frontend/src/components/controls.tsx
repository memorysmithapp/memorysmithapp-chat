import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RuntimeConfig } from '../runtime-config';

/**
 * The controls of MemorySmith, drawn as `memorysmithapp-frontend/src/shared/components`
 * draws them, so the chat reads as the same product.
 */

export type ButtonVariant = 'primary' | 'quiet' | 'danger' | 'bar' | 'danger-bar';

/** The one button: `primary` for the one action of a screen, `quiet` beside it, `danger` for what destroys. */
export function Button({
  variant = 'quiet',
  small = false,
  wide = false,
  className,
  type = 'button',
  ...rest
}: { variant?: ButtonVariant; small?: boolean; wide?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const look = { primary: 'is-primary', quiet: 'is-quiet', danger: 'is-danger', bar: 'is-quiet is-bar', 'danger-bar': 'is-danger is-bar' }[variant];
  const classes = ['button', look, small && 'is-small', wide && 'is-wide', className].filter(Boolean).join(' ');
  return <button type={type} className={classes} {...rest} />;
}

/** Two or three short options, one chosen: raised in a tint of Tinta, never blue. */
export function Segmented<V extends string>({
  label,
  options,
  value,
  onChange,
  inMenu = false,
}: {
  label: string;
  options: ReadonlyArray<{ value: V; label: string; icon?: ReactNode; disabled?: boolean; title?: string }>;
  value: V;
  onChange: (value: V) => void;
  inMenu?: boolean;
}) {
  return (
    <div className="segmented" role={inMenu ? 'group' : 'radiogroup'} aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role={inMenu ? 'menuitemradio' : 'radio'}
          aria-checked={option.value === value}
          disabled={option.disabled}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The symbol of the theme beside the wordmark, as MemorySmith's header draws it. */
export function BrandMark() {
  return (
    <>
      <img src="/symbol.svg" alt="" className="brand-symbol symbol-light" />
      <img src="/symbol-dark.svg" alt="" className="brand-symbol symbol-dark" />
      <span className="brand-word">
        MemorySmith<span className="brand-suffix">.app</span>
      </span>
    </>
  );
}

/** The symbol of the theme, large, as the sign-in and the empty conversation show it. */
export function BrandSymbol() {
  return (
    <>
      <img src="/symbol.svg" alt="" className="login-symbol symbol-light" />
      <img src="/symbol-dark.svg" alt="" className="login-symbol symbol-dark" />
    </>
  );
}

/** Two letters over the blue of the brand, drawn here, with no request leaving. */
export function Avatar({ email, size }: { email: string; size: number }) {
  return (
    <span className="avatar-initials" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      {initialsOf(email)}
    </span>
  );
}

export const initialsOf = (email: string) =>
  email
    .split('@')[0]!
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('') || '?';

/** How much of a ceiling is used: the numbers over a 6 px track, orange from 80 % and red when full. */
export function UsageBar({ label, used, of, share }: { label: string; used: string; of: string; share: number }) {
  const level = share >= 1 ? 'full' : share >= 0.8 ? 'warn' : 'ok';
  return (
    <div className="storage-bar" data-level={level}>
      <div className="storage-bar-head">
        <span>{label}</span>
        <span>
          <span className="storage-bar-numbers">{used}</span> / {of}
        </span>
      </div>
      <div className="storage-bar-track">
        <span className="storage-bar-fill" style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />
      </div>
    </div>
  );
}

/** The environment and the version, outside production, as the last row of the window. */
export function EnvironmentBanner({ config }: { config: RuntimeConfig | null }) {
  const { t } = useTranslation();
  if (!config || config.environment === 'production') return null;
  return (
    <div className="environment-banner" role="note" title={t('environment.disposable')}>
      <span className="environment-banner-name">{t(`environment.${config.environment}`, { defaultValue: config.environment })}</span>
      <span aria-hidden="true"> · </span>
      <span>
        {config.version} · {config.commit.slice(0, 7)}
      </span>
    </div>
  );
}
