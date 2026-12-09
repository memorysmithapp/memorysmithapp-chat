import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckIcon, ChevronDownIcon, CloseIcon, SearchIcon } from './icons';

export interface ComboOption {
  readonly value: string;
  readonly title: string;
  /** A line under the title: what the option is for. */
  readonly detail?: string;
  /** A short fact on the right: a count, a price, who owns it. */
  readonly meta?: string;
  readonly disabled?: boolean;
  /** Why it cannot be chosen, or anything else worth a line of its own. */
  readonly note?: string;
  /** The caption the option is listed under; options keep the order they come in. */
  readonly group?: string;
  /** What the tag filter matches. */
  readonly tags?: readonly string[];
}

interface Common {
  /** The field's name, shown above it and read out for it. */
  readonly label: string;
  readonly hint?: string;
  readonly options: readonly ComboOption[];
  readonly placeholder: string;
  readonly searchLabel: string;
  readonly icon?: ReactNode;
  /** A line at the foot of the open list. */
  readonly footer?: string;
  readonly disabled?: boolean;
}

type Single = Common & { readonly multiple?: false; readonly value: string | null; readonly onChange: (value: string) => void };
type Multiple = Common & { readonly multiple: true; readonly value: readonly string[]; readonly onChange: (value: string[]) => void; readonly limit?: number };

const matches = (option: ComboOption, query: string) =>
  !query || `${option.title} ${option.detail ?? ''}`.toLowerCase().includes(query.trim().toLowerCase());

/**
 * A field that opens a list to choose from, one option or several: each option
 * with its title, a line of detail and a fact, found by a search over the title
 * and the detail, filtered by tags, and grouped under captions.
 */
export function Combo(props: Single | Multiple) {
  const { t } = useTranslation();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<string[]>([]);
  const [active, setActive] = useState(0);

  const chosen = props.multiple ? props.value : props.value ? [props.value] : [];
  const full = props.multiple && props.limit !== undefined && chosen.length >= props.limit;
  const tags = useMemo(() => [...new Set(props.options.flatMap((o) => o.tags ?? []))].sort(), [props.options]);
  const shown = props.options.filter((o) => matches(o, query) && filters.every((f) => (o.tags ?? []).includes(f)));
  const pickable = shown.filter((o) => !o.disabled && !(full && !chosen.includes(o.value)));

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => setActive(0), [query, filters, open]);

  const pick = (option: ComboOption) => {
    if (option.disabled) return;
    if (props.multiple) {
      const has = props.value.includes(option.value);
      if (!has && full) return;
      props.onChange(has ? props.value.filter((v) => v !== option.value) : [...props.value, option.value]);
    } else {
      props.onChange(option.value);
      setOpen(false);
    }
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      // The list closes, not the dialog around it.
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, pickable.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter' && pickable[active]) {
      event.preventDefault();
      pick(pickable[active]);
    }
  };

  const current = !props.multiple ? props.options.find((o) => o.value === props.value) : undefined;
  const titleOf = (value: string) => props.options.find((o) => o.value === value)?.title ?? value;
  let lastGroup: string | undefined;

  return (
    <div className="combo" ref={box} onKeyDown={onKey}>
      <span className="field-label" id={`${id}-label`}>
        {props.label}
      </span>
      {props.hint && <span className="field-hint">{props.hint}</span>}
      {props.multiple ? (
        <div className={`combo-box${open ? ' is-open' : ''}`}>
          {props.value.map((value) => (
            <span key={value} className="combo-chip">
              {titleOf(value)}
              <button type="button" aria-label={t('combo.remove', { name: titleOf(value) })} onClick={() => pick({ value, title: titleOf(value) })} disabled={props.disabled}>
                <CloseIcon width={12} height={12} />
              </button>
            </span>
          ))}
          <button
            type="button"
            className="combo-add"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-labelledby={`${id}-label`}
            disabled={props.disabled}
            onClick={() => setOpen(!open)}
          >
            {props.value.length === 0 ? props.placeholder : t('combo.add')}
            <ChevronDownIcon width={14} height={14} />
          </button>
          {props.limit !== undefined && <span className="combo-count">{t('combo.count', { count: props.value.length, limit: props.limit })}</span>}
        </div>
      ) : (
        <button
          type="button"
          className={`combo-trigger${open ? ' is-open' : ''}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-labelledby={`${id}-label ${id}-value`}
          disabled={props.disabled}
          onClick={() => setOpen(!open)}
        >
          {props.icon && <span className="combo-icon">{props.icon}</span>}
          <span className="combo-text" id={`${id}-value`}>
            <span className="combo-title">{current?.title ?? props.placeholder}</span>
            {current?.detail && <span className="combo-detail">{current.detail}</span>}
          </span>
          {current?.meta && <span className="combo-meta">{current.meta}</span>}
          <ChevronDownIcon width={16} height={16} className="combo-chevron" />
        </button>
      )}
      {open && (
        <div className="combo-panel">
          <div className="search-box">
            <SearchIcon className="search-box-icon" width={16} height={16} />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={props.searchLabel}
              aria-label={props.searchLabel}
              aria-controls={`${id}-list`}
            />
          </div>
          {tags.length > 0 && (
            <div className="chips combo-tags" role="group" aria-label={t('notebooks.filterByTag')}>
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="filter-chip"
                  aria-pressed={filters.includes(tag)}
                  onClick={() => setFilters(filters.includes(tag) ? filters.filter((f) => f !== tag) : [...filters, tag])}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
          <ul className="combo-list" role="listbox" id={`${id}-list`} aria-labelledby={`${id}-label`} aria-multiselectable={props.multiple || undefined}>
            {shown.length === 0 && <li className="combo-empty">{t('combo.none')}</li>}
            {shown.map((option) => {
              const caption = option.group !== lastGroup ? option.group : undefined;
              lastGroup = option.group;
              const selected = chosen.includes(option.value);
              const blocked = option.disabled || (full && !selected);
              return (
                <li key={option.value} role="presentation">
                  {caption && <p className="combo-caption">{caption}</p>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-disabled={blocked || undefined}
                    className={`combo-option${pickable[active] === option ? ' is-active' : ''}`}
                    onClick={() => !blocked && pick(option)}
                  >
                    <span className={props.multiple ? 'combo-check' : 'combo-mark'} aria-hidden="true">
                      {selected && <CheckIcon width={props.multiple ? 12 : 16} height={props.multiple ? 12 : 16} />}
                    </span>
                    <span className="combo-option-title">{option.title}</span>
                    {option.meta && <span className="combo-option-meta">{option.meta}</span>}
                    {option.detail && <span className="combo-option-detail">{option.detail}</span>}
                    {option.note && <span className="combo-option-note">{option.note}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {props.footer && <p className="combo-foot">{props.footer}</p>}
        </div>
      )}
    </div>
  );
}
