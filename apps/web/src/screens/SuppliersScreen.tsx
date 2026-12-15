import { SupplierAreaEditor } from '../SupplierAreaEditor';
import { publicOrigin } from '../cloud/public-url';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { PriceListUpload } from '../supplier/PriceListUpload';
import { DatasheetReviewList } from './DatasheetReview';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Profile } from '../cloud/api';
import {
  adminPendingProducts,
  adminReviewProduct,
  adminSetListed,
  adminSuppliers,
  areaText,
  supplierAreas,
  type SupplierAreaInfo,
  CATALOG_TYPES,
  freshness,
  installerSuppliers,
  inviteSupplier,
  isPlatformAdmin,
  listSupplierInvites,
  revokeSupplierInvite,
  supplierCatalog,
  supplierFileUrl,
  supplierInviteMessage,
  supplierLink,
  teamAddSupplier,
  teamSupplierPrices,
  type CatalogEntry,
  type AdminSupplier,
  type InstallerSupplier,
  type MyPrice,
  type PendingProduct,
  type SupplierInvite,
} from '../cloud/suppliers';
import { More } from '../More';
import { TypeInEquipment, TypedEquipmentQueue } from './TypeInEquipment';

const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Installer side: invite suppliers by link, see whose prices the quotes use and how fresh they are. */
export function SuppliersScreen({ db, profile }: { db: SupabaseClient; profile: Profile }) {
  const canEdit = ['owner', 'engineer', 'sales'].includes(profile.role);
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    void isPlatformAdmin(db).then(setAdmin);
  }, [db]);
  return (
    <div className="stack">
      {canEdit && <TypeInEquipment db={db} companyId={profile.companyId} />}
      {canEdit && <InviteCard db={db} company={profile.companyName} />}
      <SupplierList db={db} admin={admin} />
      {admin && <AdminCard db={db} />}
      {admin && <TypedEquipmentQueue db={db} />}
      {admin && (
        <DatasheetReviewList
          db={db}
          team
          title="Datasheet specs to check"
          intro="Supplier panels, inverters and batteries. Each datasheet is read automatically; compare the values with the PDF and mark them checked. Until then designs show a “specs not checked” warning on the safety checks."
        />
      )}
    </div>
  );
}

export function InviteCard({ db, company, onChange }: { db: SupabaseClient; company: string; onChange?: () => void }) {
  const [invites, setInvites] = useState<SupplierInvite[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const origin = publicOrigin();

  const load = useCallback(() => listSupplierInvites(db).then(setInvites), [db]);
  useEffect(() => {
    load().catch((e: Error) => setMsg({ ok: false, text: e.message }));
  }, [load]);

  const copy = async (i: SupplierInvite) => {
    const text = supplierInviteMessage(company, supplierLink(origin, i.token), i.expiresAt);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i.id);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      window.prompt('Copy this message', text);
    }
  };

  const make = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const i = await inviteSupplier(db, note);
      setNote('');
      await load();
      onChange?.();
      await copy(i);
      setMsg({ ok: true, text: 'Link made and the message copied. Paste it to your supplier by Messenger, Viber, SMS or email.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>Invite a supplier</h2>
      <More>
        Send your supplier a link. They register their company for free and keep their own price list, stock and validity up to date, so your purchasing list
        and quotes use their latest prices. They can also give you a dealer price that only your company sees. Suppliers never see your clients, designs or
        quotes.
      </More>
      <div className="row invite-row">
        <label>
          Which supplier is this for? (only you see this)
          <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 1SOLARMAN Quezon City" />
        </label>
        <button className="primary small" disabled={busy} onClick={make}>
          Make link and copy message
        </button>
      </div>
      {invites.length > 0 && (
        <div className="table-wrap">
          <table className="bom suppliers-table">
            <thead>
              <tr>
                <th>Open link</th>
                <th>Made</th>
                <th>Works until</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => (
                <tr key={i.id}>
                  <td>{i.note || <span className="muted">Supplier link</span>}</td>
                  <td>{shortDate(i.createdAt)}</td>
                  <td>{shortDate(i.expiresAt)}</td>
                  <td className="row">
                    <button className="link" onClick={() => copy(i)}>
                      {copied === i.id ? 'Copied' : 'Copy message'}
                    </button>
                    <button
                      className="link danger"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await revokeSupplierInvite(db, i.id);
                          await load();
                        } catch (e) {
                          setMsg({ ok: false, text: (e as Error).message });
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Cancel
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}

/** `admin`: the ARMINO4 team may upload a typed-in supplier's newest price list (migration 61). */
export function SupplierList({ db, admin = false }: { db: SupabaseClient; admin?: boolean }) {
  const [rows, setRows] = useState<InstallerSupplier[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [uploadFor, setUploadFor] = useState<string | null>(null);
  const [areaFor, setAreaFor] = useState<string | null>(null);
  const [areas, setAreas] = useState<Map<string, SupplierAreaInfo>>(new Map());
  const load = useCallback(
    () =>
      Promise.all([installerSuppliers(db), supplierAreas(db)])
        .then(([r, a]) => {
          setRows(r);
          setAreas(a);
        })
        .catch((e: Error) => setErr(e.message)),
    [db],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (uploadFor) document.getElementById(`price-upload-${uploadFor}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [uploadFor]);
  return (
    <section className="card">
      <h2>Suppliers</h2>
      <More>
        Quotes use the cheapest current price per item from these suppliers (VAT included), with the supplier shown on each line. Out-of-stock prices are left
        out. Your dealer prices count only for your company. Each job uses the suppliers that deliver to its region; another region's price is used only
        when no local supplier has the item, and the purchasing list says "add shipping".
      </More>
      {admin && (
        <p className="small muted">ARMINO4 team: tap <strong>Upload price list</strong> under a supplier&rsquo;s name to load its newest list. New supplier? Add it below first.</p>
      )}
      {admin && (
        <TeamAddSupplier
          db={db}
          onAdded={async (id) => {
            await load();
            setUploadFor(id);
          }}
        />
      )}
      {err && <div className="banner fail">{err}</div>}
      {!rows && !err && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="muted">No suppliers yet.</p>}
      {rows && rows.length > 0 && (
        <div className="table-wrap">
          <table className="bom suppliers-table">
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Contact</th>
                <th className="num">Prices</th>
                <th>Latest price date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const f = freshness(s);
                const canUpload = admin && !s.registered && !s.own;
                // Registered suppliers set their own area; typed-in ones by their installer or the ARMINO4 team.
                const canArea = !s.registered && (s.own || admin);
                const area = areas.get(s.id);
                return (
                  <Fragment key={s.id}>
                  <tr>
                    <td>
                      <strong>{s.name}</strong>
                      <div className="row small">
                        {s.registered ? <span className="pill pass">Keeps own list</span> : s.own ? <span className="pill">Your own</span> : <span className="pill">Typed in from their list</span>}
                        {s.linked && <span className="pill">Invited by you</span>}
                        {s.registered && !s.listed && <span className="pill warn" title="The ARMINO4 team has not checked this supplier yet. Its prices reach only the installers who invited it.">Only your company</span>}
                      </div>
                      {s.address && <small className="muted">{s.address}</small>}
                      {canUpload && (
                        <div>
                          <button className={uploadFor === s.id ? 'small' : 'primary small'} onClick={() => setUploadFor(uploadFor === s.id ? null : s.id)}>
                            {uploadFor === s.id ? 'Close upload' : 'Upload price list'}
                          </button>
                        </div>
                      )}
                      <div className="small">
                        <span className={area?.island || area?.nationwide ? 'muted' : 'pill warn'}>{areaText(area)}</span>
                        {canArea && (
                          <button className="link small" onClick={() => setAreaFor(areaFor === s.id ? null : s.id)}>
                            {areaFor === s.id ? 'Close' : area?.island ? 'Change area' : 'Set area'}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="small">
                      {[s.contact, s.phone, s.email].filter(Boolean).join(' · ') || '—'}
                      {s.website && (
                        <div>
                          <a href={/^https?:\/\//.test(s.website) ? s.website : `https://${s.website}`} target="_blank" rel="noreferrer">
                            {s.website}
                          </a>
                        </div>
                      )}
                    </td>
                    <td className="num">
                      {s.priceCount}
                      {s.dealerCount > 0 && <small className="muted"> + {s.dealerCount} dealer</small>}
                    </td>
                    <td>{shortDate(s.latestPriceDate)}</td>
                    <td>
                      <span className={`pill ${f.ok ? 'pass' : 'warn'}`}>{f.text}</span>
                    </td>
                  </tr>
                  {canArea && areaFor === s.id && (
                    <tr>
                      <td colSpan={5}>
                        <SupplierAreaEditor db={db} supplierId={s.id} area={area} onSaved={load} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {/* Below the table, not inside it: a wide table row made the boxes scroll sideways on a phone. */}
      {admin &&
        rows
          ?.filter((s) => s.id === uploadFor && !s.registered && !s.own)
          .map((s) => (
            <div key={s.id} id={`price-upload-${s.id}`}>
              <TeamPriceListUpload db={db} supplier={s} onSaved={load} />
            </div>
          ))}
    </section>
  );
}

/** ARMINO4 team: add a new shared supplier (typed in from its price list, migration 90), then upload its list. */
function TeamAddSupplier({ db, onAdded }: { db: SupabaseClient; onAdded: (id: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!open) {
    return (
      <div>
        <p>
          <button className="small" onClick={() => setOpen(true)}>
            + Add a supplier from its price list
          </button>
        </p>
        {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
      </div>
    );
  }
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const id = await teamAddSupplier(db, name, address, contact, phone);
      const added = name.trim();
      setName('');
      setAddress('');
      setContact('');
      setPhone('');
      setOpen(false);
      await onAdded(id);
      setMsg({ ok: true, text: `${added} added (area Luzon / NCR; change it with Change area). Upload its price list below its name.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="review-item stack">
      <strong>Add a supplier from its price list</strong>
      <p className="small muted">Shared with every installer. Only the name is needed; the area starts as Luzon / NCR.</p>
      <label>
        Supplier name (as printed on the list)
        <input value={name} maxLength={120} placeholder="e.g. Angel Solar New Energy Corp" onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Address (optional)
        <input value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <label>
        Contact person (optional)
        <input value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} />
      </label>
      <label>
        Phone (optional)
        <input value={phone} maxLength={60} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <div className="row">
        <button className="primary small" disabled={busy || name.trim().length < 2} onClick={save}>
          Add supplier
        </button>
        <button className="link small" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </div>
  );
}

/** ARMINO4 team: upload a typed-in supplier's price list (same read and review as a supplier's own upload). */
function TeamPriceListUpload({ db, supplier, onSaved }: { db: SupabaseClient; supplier: InstallerSupplier; onSaved: () => Promise<void> }) {
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [prices, setPrices] = useState<Map<string, MyPrice>>(new Map());
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([supplierCatalog(db), teamSupplierPrices(db, supplier.id)]);
      setCatalog(c);
      setPrices(new Map(p.map((x) => [x.itemId, x])));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [db, supplier.id]);
  useEffect(() => {
    void reload();
  }, [reload]);
  if (err) return <div className="banner fail small">{/migration|team_supplier_prices/i.test(err) ? 'Paste migration 61 in the SQL Editor first.' : err}</div>;
  if (!catalog) return <p className="muted small">Loading…</p>;
  return (
    <PriceListUpload
      db={db}
      team
      supplier={supplier}
      catalog={catalog}
      prices={prices}
      reload={async () => {
        await reload();
        await onSaved();
      }}
    />
  );
}

/** ARMINO4 team only: list registered suppliers for every installer, review products suppliers add. */
function AdminCard({ db }: { db: SupabaseClient }) {
  const [sups, setSups] = useState<AdminSupplier[]>([]);
  const [products, setProducts] = useState<PendingProduct[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const [s, p] = await Promise.all([adminSuppliers(db), adminPendingProducts(db)]);
    setSups(s);
    setProducts(p);
  }, [db]);
  useEffect(() => {
    load().catch((e: Error) => setMsg({ ok: false, text: e.message }));
  }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await load();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const open = async (path: string) => {
    try {
      window.open(await supplierFileUrl(db, path), '_blank', 'noopener');
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  const typeName = (t: string) => CATALOG_TYPES.find((x) => x.id === t)?.name ?? t;

  return (
    <section className="card">
      <h2>ARMINO4 team review</h2>
      <More>
        Only the ARMINO4 team sees this. A registered supplier's prices reach only the installers who invited it until you list it here. Check the company
        (name, TIN, contact) first, and hide an old typed-in list once its supplier keeps its own.
      </More>
      <h3>Suppliers</h3>
      <div className="table-wrap">
        <table className="bom suppliers-table">
          <thead>
            <tr>
              <th>Supplier</th>
              <th>Details</th>
              <th className="num">Installers</th>
              <th className="num">Prices</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sups.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>{s.name}</strong>
                  <div className="small muted">{s.registeredAt ? `Registered ${shortDate(s.registeredAt)}` : 'Typed in from a price list'}</div>
                  {!s.registeredAt && <div className="small muted">New list? Use Upload price list on the Suppliers card at the top.</div>}
                </td>
                <td className="small">{[s.address, s.contact, s.phone, s.email, s.tin && `TIN ${s.tin}`].filter(Boolean).join(' · ') || '—'}</td>
                <td className="num">{s.registeredAt ? s.linkedCompanies : '—'}</td>
                <td className="num">{s.priceCount}</td>
                <td>
                  {s.listed ? (
                    <button className="link danger" disabled={busy} onClick={() => run(() => adminSetListed(db, s.id, false), `${s.name} hidden from installers who did not invite it.`)}>
                      Hide from everyone
                    </button>
                  ) : (
                    <button className="primary small" disabled={busy} onClick={() => run(() => adminSetListed(db, s.id, true), `${s.name} listed for every installer.`)}>
                      List for every installer
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Products waiting for review ({products.length})</h3>
      {products.length === 0 && <p className="muted small">Nothing waiting.</p>}
      {products.map((p) => (
        <div key={p.id} className="review-item">
          <div>
            <strong>
              {p.brand} {p.model}
            </strong>{' '}
            <span className="muted small">
              {typeName(p.type)} · from {p.supplierName ?? 'a supplier'}
            </span>
            {!p.knownBrand && <span className="tag">Unknown brand: check PH warranty support</span>}
            {p.note && <div className="small">{p.note}</div>}
            {p.datasheetPath ? (
              <button className="link" onClick={() => open(p.datasheetPath!)}>
                Open datasheet
              </button>
            ) : (
              <div className="small danger">No datasheet</div>
            )}
          </div>
          <div className="row">
            <input
              aria-label="Review note"
              placeholder="Note (optional)"
              value={notes[p.id] ?? ''}
              maxLength={300}
              onChange={(e) => setNotes((n) => ({ ...n, [p.id]: e.target.value }))}
            />
            <button className="primary small" disabled={busy} onClick={() => run(() => adminReviewProduct(db, p.id, true, notes[p.id] ?? ''), `${p.brand} ${p.model} approved.`)}>
              Approve
            </button>
            <button className="ghost small" disabled={busy} onClick={() => run(() => adminReviewProduct(db, p.id, false, notes[p.id] ?? ''), `${p.brand} ${p.model} rejected.`)}>
              Reject
            </button>
          </div>
          {(p.type === 'panel' || p.type === 'inverter' || p.type === 'battery') && (
            <More>Approving lets installers see it. Designs can use it once its datasheet specs are read, with a warning until they are checked below.</More>
          )}
        </div>
      ))}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}
