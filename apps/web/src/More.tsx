import { useState, type ReactNode } from 'react';

/**
 * Help text folded behind a small arrow (Billy, 2026-12-10: the screens were too crowded on a phone).
 * Closed by default: tap "▸ More info" (or "▸ Why") to read it, tap "▾ Hide" to fold it again.
 * Use it for explanations only. Inputs, results and real warnings stay visible.
 */
export function More({ children, label = 'More info', className }: { children: ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={className ? `more ${className}` : 'more'}>
      <button
        type="button"
        className="more-toggle"
        aria-expanded={open}
        onClick={(e) => {
          // Inside a <label> the click must not reach the form control.
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        <span className="more-arrow" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
        {open ? 'Hide' : label}
      </button>
      {open ? <span className="more-body">{children}</span> : null}
    </span>
  );
}

/**
 * A titled block that folds (Billy, 2026-12-10): the title stays visible as the arrow button,
 * the block under it (a results table, a grid of inputs, details of a warning) starts closed.
 */
export function Fold({
  title,
  as = 'h3',
  children,
  className,
}: {
  title: ReactNode;
  as?: 'h2' | 'h3' | 'div';
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const Head = as;
  return (
    <>
      <Head className={className ? `fold-head ${className}` : 'fold-head'}>
        <button type="button" className="fold-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="more-arrow" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
          <span className="fold-title">{title}</span>
          <span className="fold-hint">{open ? 'Hide' : 'Show'}</span>
        </button>
      </Head>
      {open ? children : null}
    </>
  );
}
