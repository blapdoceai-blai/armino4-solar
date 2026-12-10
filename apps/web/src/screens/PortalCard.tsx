import { useEffect, useState } from 'react';
import { publicOrigin } from '../cloud/public-url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createPortalLink, loadPortalLink, monitoringLink, updatePortalLink, type PortalLink, type PortalPatch } from '../cloud/portal';
import { portalUrl, sameSummary, type PortalSummary } from '../portal/view';
import { More } from '../More';

interface Props {
  db: SupabaseClient;
  clientId: string;
  clientName: string;
  /** Owner, engineer, sales: make and change the link. */
  canEdit: boolean;
  summary: PortalSummary;
}

/**
 * Phase 4 (doc 01 module 12): the client's own page. One link per client, no sign-in: system,
 * warranties, maintenance dates, the monitoring app, proposals, and "Report a problem" with photos.
 */
export function PortalCard({ db, clientId, clientName, canEdit, summary }: Props) {
  const [link, setLink] = useState<PortalLink | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [f, setF] = useState({ app: '', url: '', contact: '', note: '' });

  const show = (l: PortalLink | null) => {
    setLink(l);
    if (l) setF({ app: l.monitoringApp ?? '', url: l.monitoringUrl ?? '', contact: l.supportContact ?? '', note: l.welcomeNote ?? '' });
  };

  useEffect(() => {
    let live = true;
    setLoaded(false);
    setErr(null);
    loadPortalLink(db, clientId)
      .then((l) => live && show(l))
      .catch((e: Error) => live && setErr(e.message))
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [clientId]);

  // Keep the client's page in step with the design (equipment, battery, suggested warranties).
  useEffect(() => {
    if (!link || !canEdit || sameSummary(link.summary, summary)) return;
    updatePortalLink(db, link.id, { summary })
      .then(show)
      .catch(() => undefined);
  }, [link?.id, link?.summary, summary, canEdit]);

  const run = async (k: string, fn: () => Promise<PortalLink>) => {
    setBusy(k);
    setErr(null);
    try {
      show(await fn());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const patch = (k: string, p: PortalPatch) => link && run(k, () => updatePortalLink(db, link.id, p));

  if (!loaded) return null;
  const url = link ? portalUrl(publicOrigin(), link.token) : null;
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy the link', url);
    }
  };
  const share = () => {
    if (!url) return;
    const text = `Hi ${clientName.split(' ')[0] || ''}, here is the page for your solar system: warranties, maintenance dates and where to report a problem. ${url}`;
    if (navigator.share) void navigator.share({ title: 'Your solar system', text }).catch(() => undefined);
    else void copy();
  };
  const badUrl = monitoringLink(f.url) === 'bad';
  const blurSave = (k: keyof typeof f, key: keyof PortalPatch, cur: string | null) => {
    if (f[k].trim() === (cur ?? '')) return;
    if (k === 'url' && badUrl) return;
    void patch(k, { [key]: f[k] });
  };

  return (
    <section className="card">
      <div className="row-between">
        <h3>Client portal</h3>
        {link && <span className={`pill ${link.enabled ? 'pass' : ''}`}>{link.enabled ? 'Link on' : 'Paused'}</span>}
      </div>
      <More>
        A private page for {clientName || 'the client'}: system, warranties, maintenance dates, the monitoring app and a "Report a problem" form with photos. No sign-in; anyone
        with the link can open it.
      </More>
      {err && <div className="banner fail">{err}</div>}

      {!link ? (
        canEdit ? (
          <p>
            <button className="primary" disabled={!!busy} onClick={() => run('make', () => createPortalLink(db, clientId, summary))}>
              {busy === 'make' ? 'Making…' : 'Make client link'}
            </button>
          </p>
        ) : (
          <p className="muted">No link yet. The owner, an engineer or sales can make one.</p>
        )
      ) : (
        <>
          <div className="portal-url" style={{ marginTop: 8 }}>
            {url}
          </div>
          <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
            <button className="small" onClick={copy}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <button className="small" onClick={share}>
              Send to client
            </button>
            <a className="small" href={url!} target="_blank" rel="noopener noreferrer">
              Open as the client sees it
            </a>
          </div>
          <small>
            {link.viewCount ? `Opened ${link.viewCount} time${link.viewCount === 1 ? '' : 's'}, last ${new Date(link.lastViewedAt!).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })}` : 'Not opened yet'}
          </small>

          {canEdit && (
            <>
              <div className="portal-admin">
                <label>
                  Monitoring app name
                  <input value={f.app} maxLength={80} placeholder="e.g. SOLARMAN Smart" onChange={(e) => setF({ ...f, app: e.target.value })} onBlur={() => blurSave('app', 'monitoringApp', link.monitoringApp)} />
                </label>
                <label>
                  Monitoring link (the client's plant page)
                  <input value={f.url} maxLength={500} placeholder="https://…" onChange={(e) => setF({ ...f, url: e.target.value })} onBlur={() => blurSave('url', 'monitoringUrl', link.monitoringUrl)} />
                  {badUrl && <span className="danger small">Must be a web address starting with https://</span>}
                </label>
                <label>
                  Service contact shown to the client
                  <input value={f.contact} maxLength={200} placeholder="Blank = company contact" onChange={(e) => setF({ ...f, contact: e.target.value })} onBlur={() => blurSave('contact', 'supportContact', link.supportContact)} />
                </label>
              </div>
              <label style={{ marginTop: 8 }}>
                Note at the top of the client's page
                <textarea rows={2} maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onBlur={() => blurSave('note', 'welcomeNote', link.welcomeNote)} />
              </label>
              <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                <label className="row small">
                  <input type="checkbox" checked={link.allowTickets} disabled={!!busy} onChange={(e) => patch('tickets', { allowTickets: e.target.checked })} />
                  Client can report problems and send photos
                </label>
                <button className="ghost small" disabled={!!busy} onClick={() => patch('enabled', { enabled: !link.enabled })}>
                  {link.enabled ? 'Pause link' : 'Turn link back on'}
                </button>
                <button
                  className="ghost small danger"
                  disabled={!!busy}
                  onClick={() => {
                    if (window.confirm('Make a new link? The old link stops working at once; send the new one to the client.')) void patch('token', { newToken: true });
                  }}
                >
                  New link (old one stops)
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
