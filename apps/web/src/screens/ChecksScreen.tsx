import { useState } from 'react';
import type { OptionView } from '../compute';
import type { ProjectState } from '../state';

interface Props {
  p: ProjectState;
  v: OptionView;
  set: (fn: (p: ProjectState) => ProjectState) => void;
}

const fmt = (x: number | string | undefined) => (typeof x === 'number' ? (Number.isInteger(x) ? String(x) : x.toFixed(1)) : x ?? '');

export function ChecksScreen({ p, v, set }: Props) {
  const label = v.option.label;
  const fails = v.checks.filter((c) => c.status === 'fail');
  const order = { fail: 0, warn: 1, pass: 2 } as const;
  const sorted = [...v.checks].sort((x, y) => order[x.status] - order[y.status]);
  return (
    <div className="stack">
      <div className={`banner ${v.blocked ? 'fail' : 'pass'}`}>
        {v.blocked
          ? `${v.checks.filter((c) => c.blocking).length} red check(s) on ${label}. The quote is blocked until the design is fixed or a licensed engineer overrides with a reason.`
          : fails.length
            ? `${label}: every red check has an engineer override. The quote can go out; the overrides will be shown on the quote.`
            : `${label}: all safety checks pass.`}
      </div>
      <section className="card">
        <h2>Safety checks · {label}</h2>
        <ul className="checks">
          {sorted.map((c) => (
            <li key={c.code} className={c.override ? 'overridden' : c.status}>
              <span className={`dot ${c.override ? 'warn' : c.status}`} aria-hidden />
              <div className="grow">
                <div className="row-between">
                  <strong>{c.message}</strong>
                  <code>{c.code}</code>
                </div>
                {(c.value !== undefined || c.limit !== undefined) && (
                  <small className="muted">
                    Value {fmt(c.value)}
                    {c.limit !== undefined ? ` · limit ${fmt(c.limit)}` : ''}
                  </small>
                )}
                {c.status === 'fail' && <OverrideBox p={p} label={label} code={c.code} set={set} />}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function OverrideBox({ p, label, code, set }: { p: ProjectState; label: string; code: string; set: Props['set'] }) {
  const key = `${label}:${code}`;
  const existing = p.overrides[key];
  const [open, setOpen] = useState(false);
  const [by, setBy] = useState('');
  const [reason, setReason] = useState('');
  if (existing) {
    return (
      <div className="override">
        <small>
          Overridden by <strong>{existing.by}</strong> on {existing.at.slice(0, 10)}: “{existing.reason}”
        </small>
        <button
          className="ghost danger small"
          onClick={() =>
            set((s) => {
              const o = { ...s.overrides };
              delete o[key];
              return { ...s, overrides: o };
            })
          }
        >
          Remove override
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button className="ghost small" onClick={() => setOpen(true)}>
        Engineer override…
      </button>
    );
  }
  const ok = by.trim().length >= 2 && reason.trim().length >= 10;
  return (
    <div className="override form">
      <small className="muted">Only a licensed engineer (PEE) may override a red check. The name and reason are kept with the design and print on the quote.</small>
      <input placeholder="Engineer name and PRC no." value={by} onChange={(e) => setBy(e.target.value)} aria-label="Engineer name" />
      <textarea placeholder="Reason (at least 10 characters)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Override reason" />
      <div className="row">
        <button
          className="primary small"
          disabled={!ok}
          onClick={() => set((s) => ({ ...s, overrides: { ...s.overrides, [key]: { by: by.trim(), reason: reason.trim(), at: new Date().toISOString() } } }))}
        >
          Save override
        </button>
        <button className="ghost small" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
