import { useState } from 'react';
import type { OptionView } from '../compute';
import type { Override } from '../state';

export interface OverridePolicy {
  /** null = allowed; otherwise why the override button is disabled. */
  blockedReason: string | null;
  /** Fixed engineer name (signed-in user), or null to type it (local preview). */
  engineerName: string | null;
  /** Save (override) or remove (null) an override for `${option}:${code}`. */
  apply: (key: string, o: Override | null) => Promise<void>;
}

interface Props {
  v: OptionView;
  policy: OverridePolicy;
}

const fmt = (x: number | string | undefined) => (typeof x === 'number' ? (Number.isInteger(x) ? String(x) : x.toFixed(1)) : x ?? '');

export function ChecksScreen({ v, policy }: Props) {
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
                {c.status === 'fail' && <OverrideBox existing={c.override} okey={`${label}:${c.code}`} policy={policy} />}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function OverrideBox({ existing, okey, policy }: { existing?: Override; okey: string; policy: OverridePolicy }) {
  const [open, setOpen] = useState(false);
  const [by, setBy] = useState(policy.engineerName ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = (o: Override | null) => {
    setBusy(true);
    setErr(null);
    policy
      .apply(okey, o)
      .then(() => setOpen(false))
      .catch((e: Error) => setErr(e.message))
      .finally(() => setBusy(false));
  };

  if (existing) {
    return (
      <div className="override">
        <small>
          Overridden by <strong>{existing.by}</strong> on {existing.at.slice(0, 10)}: “{existing.reason}”
        </small>
        {err && <small className="banner fail">{err}</small>}
        <button className="ghost danger small" disabled={busy || !!policy.blockedReason} onClick={() => run(null)}>
          Remove override
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <div className="override">
        <button className="ghost small" disabled={!!policy.blockedReason} onClick={() => setOpen(true)}>
          Engineer override…
        </button>
        {policy.blockedReason && <small className="muted">{policy.blockedReason}</small>}
      </div>
    );
  }
  const ok = by.trim().length >= 2 && reason.trim().length >= 10;
  return (
    <div className="override form">
      <small className="muted">Only a licensed engineer (PEE) may override a red check. The name and reason are kept with the design and will be shown on the quote.</small>
      <input
        placeholder="Engineer name and PRC no."
        value={by}
        disabled={policy.engineerName !== null}
        onChange={(e) => setBy(e.target.value)}
        aria-label="Engineer name"
      />
      <textarea placeholder="Reason (at least 10 characters)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Override reason" />
      {err && <small className="banner fail">{err}</small>}
      <div className="row">
        <button className="primary small" disabled={!ok || busy} onClick={() => run({ by: by.trim(), reason: reason.trim(), at: new Date().toISOString() })}>
          Save override
        </button>
        <button className="ghost small" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
