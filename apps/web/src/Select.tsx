import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { currentOption, moveActive, readOptions, searchOptions, type SelectOption } from './select-options';

export { Opt } from './select-options';

interface Props {
  value?: string | number;
  /** Starting value when the parent does not keep the value itself. */
  defaultValue?: string;
  onChange: (e: { target: { value: string } }) => void;
  /** <option>, <optgroup> or <Opt> elements, as in a browser <select>. */
  children: ReactNode;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
}

/** Lists longer than this get a search box. */
const SEARCH_FROM = 10;
const PHONE = '(max-width: 640px)';

/**
 * The app's dropdown (Billy, 2026-12-26). The browser's own list cannot be styled, so on a phone
 * every option was one long run of big text. This one opens a sheet from the bottom on phones and
 * a list under the box on larger screens. Takes the same children and onChange as <select>.
 */
export function Select({ value, defaultValue = '', onChange, children, disabled, id, 'aria-label': ariaLabel }: Props) {
  const [own, setOwn] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const options = useMemo(() => readOptions(children), [children]);
  const now = currentOption(options, value === undefined ? own : String(value));

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        id={id}
        className="select"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={(e) => {
          // A tap on the label's text or on help text inside the label is passed on to this button.
          // It should only focus the box, not open the list (keyboard and screen reader clicks carry no position).
          const r = e.currentTarget.getBoundingClientRect();
          const passedOn = (e.clientX || e.clientY) && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
          if (passedOn) e.currentTarget.focus();
          else setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="select-value">
          {now?.rich ? (
            <>
              <span className="select-title">{now.title}</span>
              <span className="select-detail">{[now.detail, now.price].filter(Boolean).join(' · ')}</span>
            </>
          ) : (
            now?.text || '\u00a0'
          )}
        </span>
        <svg className="select-arrow" viewBox="0 0 12 8" width="12" height="8" aria-hidden="true">
          <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && button.current && (
        <SelectList
          anchor={button.current}
          listId={listId}
          title={ariaLabel ?? labelText(button.current)}
          options={options}
          current={now}
          onClose={close}
          onPick={(o) => {
            close();
            if (o.value === now?.value) return;
            setOwn(o.value);
            onChange({ target: { value: o.value } });
          }}
        />
      )}
    </>
  );
}

/** The label's own words, without the help text that may follow the box. */
function labelText(button: HTMLButtonElement): string {
  const label = button.labels?.[0];
  if (!label) return 'Choose';
  let text = '';
  for (const n of Array.from(label.childNodes)) {
    if (n.contains(button)) break;
    text += n.textContent ?? '';
  }
  return text.trim() || 'Choose';
}

interface ListProps {
  anchor: HTMLElement;
  listId: string;
  title: string;
  options: SelectOption[];
  current?: SelectOption;
  onClose: () => void;
  onPick: (o: SelectOption) => void;
}

function SelectList({ anchor, listId, title, options, current, onClose, onPick }: ListProps) {
  const [sheet] = useState(() => window.matchMedia(PHONE).matches);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchOptions(options, query), [options, query]);
  const [active, setActive] = useState(() => (current ? options.indexOf(current) : -1));
  const [place, setPlace] = useState<CSSProperties>({});
  const search = options.length > SEARCH_FROM;
  const list = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const closing = useRef(onClose);
  closing.current = onClose;

  // Where it goes: above the on-screen keyboard on a phone, next to the box elsewhere.
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    const update = () => {
      if (sheet) {
        const height = vv?.height ?? window.innerHeight;
        setPlace({ bottom: Math.max(0, window.innerHeight - height - (vv?.offsetTop ?? 0)), maxHeight: height * 0.85 });
        return;
      }
      const r = anchor.getBoundingClientRect();
      const gap = 4;
      const below = window.innerHeight - r.bottom - gap - 8;
      const above = r.top - gap - 8;
      const up = below < 280 && above > below;
      const width = Math.min(Math.max(r.width, 240), window.innerWidth - 16);
      setPlace({
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
        minWidth: width,
        maxWidth: Math.min(Math.max(width, 460), window.innerWidth - 16),
        maxHeight: Math.min(440, Math.max(160, up ? above : below)),
        ...(up ? { bottom: window.innerHeight - r.top + gap } : { top: r.bottom + gap }),
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    vv?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      vv?.removeEventListener('resize', update);
    };
  }, [anchor, sheet]);

  // Phones focus the list, not the search box, so the keyboard does not cover the options.
  useEffect(() => {
    (search && !sheet ? searchBox.current : list.current)?.focus({ preventScroll: true });
    if (!sheet) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = before;
    };
  }, [search, sheet]);

  // Android's Back closes the list instead of leaving the page (where the browser supports it).
  useEffect(() => {
    const Watcher = (window as unknown as { CloseWatcher?: new () => { onclose: (() => void) | null; destroy(): void } }).CloseWatcher;
    if (!Watcher) return;
    const w = new Watcher();
    w.onclose = () => closing.current();
    return () => w.destroy();
  }, []);

  useEffect(() => {
    list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [active, shown, place]);

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    const inSearch = e.target === searchBox.current;
    const go = (i: number) => {
      e.preventDefault();
      setActive(i);
    };
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') go(moveActive(shown, active, 1));
    else if (e.key === 'ArrowUp') go(active < 0 ? active : moveActive(shown, active, -1));
    else if (e.key === 'Home' && !inSearch) go(moveActive(shown, -1, 1));
    else if (e.key === 'End' && !inSearch) go(moveActive(shown, shown.length, -1));
    else if (e.key === 'Enter' || (e.key === ' ' && !inSearch)) {
      if ((e.target as HTMLElement).closest('.select-close')) return;
      e.preventDefault();
      const o = shown[active];
      if (o && !o.disabled) onPick(o);
    } else if (!inSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const t = Date.now();
      typed.current = { text: (t - typed.current.at < 800 ? typed.current.text : '') + e.key.toLowerCase(), at: t };
      const i = shown.findIndex((o) => !o.disabled && o.text.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) go(i);
    }
  };

  const optionId = (i: number) => `${listId}-${i}`;
  const activeId = active >= 0 && active < shown.length ? optionId(active) : undefined;

  return createPortal(
    <div className={sheet ? 'select-layer sheet' : 'select-layer'} onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
      <div className="select-scrim" onClick={onClose} />
      <div className="select-panel" role="dialog" aria-modal="true" aria-label={title} style={place}>
        {sheet && (
          <div className="select-head">
            <strong>{title}</strong>
            <button type="button" className="select-close" aria-label="Close" onClick={onClose}>
              ✕
            </button>
          </div>
        )}
        {search && (
          <input
            ref={searchBox}
            className="select-search"
            type="search"
            placeholder="Search…"
            aria-label={`Search ${title}`}
            aria-controls={listId}
            aria-activedescendant={activeId}
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(moveActive(searchOptions(options, e.target.value), -1, 1));
            }}
          />
        )}
        <div className="select-list" id={listId} ref={list} role="listbox" tabIndex={-1} aria-label={title} aria-activedescendant={activeId}>
          {shown.map((o, i) => (
            <SelectRow
              key={`${o.value}-${i}`}
              id={optionId(i)}
              o={o}
              heading={o.group !== shown[i - 1]?.group ? o.group : undefined}
              picked={o === current || (o.value === current?.value && o.text === current.text)}
              active={i === active}
              onPick={onPick}
            />
          ))}
          {!shown.length && <div className="select-none">Nothing matches "{query}".</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function SelectRow({ id, o, heading, picked, active, onPick }: { id: string; o: SelectOption; heading?: string; picked: boolean; active: boolean; onPick: (o: SelectOption) => void }) {
  return (
    <>
      {heading && (
        <div className="select-group" role="presentation">
          {heading}
        </div>
      )}
      <div
        id={id}
        role="option"
        className="select-option"
        aria-selected={picked}
        aria-disabled={o.disabled || undefined}
        data-active={active || undefined}
        onClick={() => !o.disabled && onPick(o)}
      >
        <span className="select-mark" aria-hidden="true">
          {picked && (
            <svg viewBox="0 0 14 11" width="14" height="11">
              <path d="M1.5 5.5 5.3 9.3 12.5 1.7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
        <span className="select-main">
          <span className="select-title">{o.title || '—'}</span>
          {o.detail && <span className="select-detail">{o.detail}</span>}
          {!!o.tags?.length && (
            <span className="select-tags">
              {o.tags.map((t) => (
                <span key={t.text} className={`select-tag ${t.tone}`}>
                  {t.text}
                </span>
              ))}
            </span>
          )}
        </span>
        {o.price && (
          <span className="select-price">
            <strong>{o.price}</strong>
            {o.unitPrice && <span>{o.unitPrice}</span>}
          </span>
        )}
      </div>
    </>
  );
}
