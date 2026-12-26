import { isMeralco, utilityShort } from '@armino4/solar-engine';
import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  APPLICANT_LABEL,
  INSTALLATION_LABEL,
  MERALCO_NM_CHECKED,
  MERALCO_NM_FORMS,
  MERALCO_NM_SOURCE,
  netMeteringPackHtml,
  netMeteringSystem,
  netMeteringWarnings,
  type ApplicantType,
  type InstallationType,
  type NetMeteringForm,
  type NetMeteringPackInput,
} from '@armino4/solar-engine';
import type { OptionView } from '../compute';
import type { ProjectState } from '../state';
import { drawingInfo } from './DrawingsScreen';
import { getCompany } from '../cloud/company';
import { loadNetMeteringForm, saveNetMeteringForm } from '../cloud/net-metering';
import { openPermitDoc, sha256, uploadPermitFile, type PermitDoc } from '../cloud/permits';
import { printHtml } from '../print';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  p: ProjectState;
  v: OptionView;
  companyName?: string;
  logoUrl?: string;
  docs: PermitDoc[];
  cloud: { db: SupabaseClient; companyId: string; clientId: string; canEdit: boolean };
  /** Runs a save that changes the permit file, then reloads it. */
  run: (key: string, fn: () => Promise<void>) => Promise<void>;
  busy: string | null;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Meralco net-metering pack (doc 05): Meralco's June 2026 form data, checklist, technical summary and
 * authorization letter, filled from this client's design. Printed as A4 portrait and filed against
 * the net-metering step.
 */
export function NetMeteringCard({ p, v, companyName, logoUrl, docs, cloud, run, busy }: Props) {
  const { db, companyId, clientId, canEdit } = cloud;
  const [form, setForm] = useState<NetMeteringForm | null>(null);
  const [savedJson, setSavedJson] = useState('');
  const [company, setCompany] = useState<{ address: string; contact: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const exportMode = p.assumptions.exportMode === 'net-metering' ? 'net-metering' : 'zero';
  const du = utilityShort(p.assumptions);
  const meralco = isMeralco(p.assumptions);
  // Another utility or cooperative (2026-12-07): same ERC rules, its own forms.
  const otherDu = !meralco && (
    <div className="banner warn" role="status">
      The client's utility is {du}. This pack follows Meralco's June 2026 forms. {du} uses the same ERC net-metering rules (up to 100 kW, exports credited at its
      generation cost) but its own application form and checklist: get them from {du}, then copy the entries from sheets NM-2 and NM-3, which are filled in from
      this design. The NM-4 authorization letter is addressed to Meralco; edit the addressee before printing or use {du}'s own form.
    </div>
  );
  const d = drawingInfo(p);

  useEffect(() => {
    let live = true;
    setForm(null);
    loadNetMeteringForm(db, clientId, p.clientName)
      .then((r) => {
        if (!live) return;
        setForm(r.form);
        setSavedJson(r.saved ? JSON.stringify(r.form) : '');
      })
      .catch((e) => live && setErr((e as Error).message));
    getCompany(db, companyId)
      .then((c) => live && setCompany({ address: c.address, contact: c.contact }))
      .catch(() => live && setCompany({ address: '', contact: '' }));
    return () => {
      live = false;
    };
  }, [clientId]);

  const sys = useMemo(() => netMeteringSystem(v.option, p.supplyPhase), [v.option, p.supplyPhase]);
  const blocking = v.checks.filter((x) => x.blocking).length;
  const warnings = form ? netMeteringWarnings(sys, form, { blockingChecks: blocking, exportMode }) : [];

  const input = (f: NetMeteringForm): NetMeteringPackInput => ({
    form: f,
    option: v.option,
    surfaces: p.surfaces,
    supplyPhase: p.supplyPhase,
    exportMode,
    blockingChecks: blocking,
    installer: { name: companyName ?? '', address: company?.address, contact: company?.contact, logoUrl },
    drawings: { revision: d.revision, date: d.date },
    today: today(),
  });

  const lastPack = docs.find((x) => x.kind === 'net_metering_pack');
  const [packSha, setPackSha] = useState<string | null>(null);
  useEffect(() => {
    if (!form) return;
    // Compare without the print date, so a pack filed yesterday is not "changed" today.
    void sha256(netMeteringPackHtml({ ...input(form), today: '' })).then(setPackSha);
  }, [form, v.option, company, companyName, logoUrl, d.revision, d.date, blocking, exportMode]);
  const packStale = !!lastPack && !!packSha && lastPack.detail.sha256 !== packSha;

  if (exportMode !== 'net-metering' && !open)
    return (
      <section className="card">
        <div className="row-between">
          <h3>{meralco ? 'Meralco net-metering pack' : 'Net-metering pack (Meralco forms)'}</h3>
          <button className="ghost small" onClick={() => setOpen(true)}>
            Show
          </button>
        </div>
        <small>This design is zero export, so {du} needs only the own-use notification. Set Export to net metering in Project &amp; assumptions if the client wants export credits.</small>
      </section>
    );

  const dirty = !!form && JSON.stringify(form) !== savedJson;
  const save = async (f: NetMeteringForm) => {
    await saveNetMeteringForm(db, clientId, f);
    setSavedJson(JSON.stringify(f));
  };
  const set = <K extends keyof NetMeteringForm>(k: K, val: NetMeteringForm[K]) => setForm((f) => (f ? { ...f, [k]: val } : f));

  const print = async () => {
    if (!form) return;
    setErr(null);
    try {
      if (dirty && canEdit) await save(form);
      printHtml(netMeteringPackHtml(input(form)));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const attach = () =>
    run('nm-pack', async () => {
      if (!form) return;
      if (dirty) await save(form);
      const html = netMeteringPackHtml(input(form));
      const hash = await sha256(netMeteringPackHtml({ ...input(form), today: '' }));
      await uploadPermitFile(
        db,
        { companyId, clientId },
        'meralco_net_metering',
        'application_form',
        new Blob([html], { type: 'text/html' }),
        `Net-metering pack NM-1 to NM-4 · ${v.option.label} · ${today()}.html`,
        'net_metering_pack',
        { option: v.option.label, revision: d.revision, issueDate: today(), sha256: hash },
      );
    });

  const text = (k: keyof NetMeteringForm, label: string, ph = '', max = 120) => (
    <label>
      {label}
      <input value={String(form?.[k] ?? '')} maxLength={max} placeholder={ph} disabled={!canEdit} onChange={(e) => set(k, e.target.value as never)} />
    </label>
  );

  return (
    <section className="card">
      <div className="row-between">
        <h3>{meralco ? 'Meralco net-metering pack' : 'Net-metering pack (Meralco forms)'}</h3>
        <div className="row">
          <button className="ghost small" disabled={!form} onClick={() => void print()} title="A4: checklist, form data, technical summary, authorization letter">
            Print pack
          </button>
          {canEdit && (
            <button className="small" disabled={!form || !!busy} onClick={() => void attach()}>
              {busy === 'nm-pack' ? 'Filing…' : lastPack ? 'File again' : 'File with net-metering step'}
            </button>
          )}
        </div>
      </div>
      {err && <div className="banner fail">{err}</div>}
      {otherDu}
      <More>
        Fills Meralco’s Net Metering Application Form for Solar PV Systems ({MERALCO_NM_FORMS[0].version}) from this client and the {v.option.label} design:{' '}
        {sys.panel.count} × {sys.panel.brand} {sys.panel.model} = {sys.panel.kWp} kWp, {sys.inverter.brand} {sys.inverter.model} {sys.inverter.totalAcKw} kW
        {sys.battery ? `, ${sys.battery.totalKwh} kWh battery` : ''}. Meralco’s own form must still be used: copy sheet NM-2 onto it.
      </More>
      {lastPack && (
        <p>
          Filed:{' '}
          <button className="link" onClick={() => openPermitDoc(db, lastPack).catch((e) => setErr((e as Error).message))}>
            {lastPack.name}
          </button>
          {packStale && <span className="tag">Design or form changed since</span>}
        </p>
      )}
      {warnings.length > 0 && (
        <ul className="permit-notes">
          {warnings.map((w) => (
            <li key={w.text} className={w.level === 'fail' ? 'danger' : w.level === 'warn' ? 'warn-text' : 'muted'}>
              {w.text}
            </li>
          ))}
        </ul>
      )}
      {!form && !err && <p className="muted">Loading…</p>}
      {form && (
        <>
          <div className="grid3" style={{ marginTop: 8 }}>
            {text('can', 'Customer Account Number (CAN)', '10 digits on the bill', 40)}
            {text('serviceId', 'Service ID Number', 'On the bill', 40)}
            <label>
              Type of applicant
              <Select value={form.applicantType} disabled={!canEdit} onChange={(e) => set('applicantType', e.target.value as ApplicantType)}>
                {(Object.keys(APPLICANT_LABEL) as ApplicantType[]).map((t) => (
                  <option key={t} value={t}>
                    {APPLICANT_LABEL[t]}
                  </option>
                ))}
              </Select>
            </label>
            {text('customerName', 'Full customer name (as on the bill)')}
            {text('contact', 'Contact number')}
            {text('email', 'Email address')}
          </div>
          {text('serviceAddress', 'Service address (location of the PV system)', '', 300)}
          <div className="grid3" style={{ marginTop: 8 }}>
            <label>
              Installation start
              <input type="date" value={form.installStart} disabled={!canEdit} onChange={(e) => set('installStart', e.target.value)} />
            </label>
            <label>
              Installation completion
              <input type="date" value={form.installEnd} min={form.installStart || undefined} disabled={!canEdit} onChange={(e) => set('installEnd', e.target.value)} />
            </label>
            <label>
              Type of installation
              <Select value={form.installationType} disabled={!canEdit} onChange={(e) => set('installationType', e.target.value as InstallationType)}>
                {(Object.keys(INSTALLATION_LABEL) as InstallationType[]).map((t) => (
                  <option key={t} value={t}>
                    {INSTALLATION_LABEL[t]}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              REC meter
              <Select value={form.recMeter ? 'yes' : 'no'} disabled={!canEdit} onChange={(e) => set('recMeter', e.target.value === 'yes')}>
                <option value="yes">Yes, install it</option>
                <option value="no">No (affidavit and waiver)</option>
              </Select>
            </label>
            <label>
              Transformer kVA (pole tag)
              <input
                type="number"
                min={0}
                step={5}
                value={form.transformerKva ?? ''}
                disabled={!canEdit}
                placeholder="If known"
                onChange={(e) => set('transformerKva', e.target.value === '' ? null : Math.max(0, Number(e.target.value)))}
              />
            </label>
            <label>
              Who files with Meralco
              <Select value={form.useRepresentative ? 'rep' : 'self'} disabled={!canEdit} onChange={(e) => set('useRepresentative', e.target.value === 'rep')}>
                <option value="rep">Authorized representative</option>
                <option value="self">The customer, in person</option>
              </Select>
            </label>
          </div>
          {form.useRepresentative && (
            <div className="grid3" style={{ marginTop: 8 }}>
              {text('repName', 'Representative’s name')}
              {text('repPosition', 'Position', 'e.g. Project engineer')}
              {text('repContact', 'Representative’s contact number')}
              {text('repEmail', 'Representative’s email')}
              {text('repIdType', 'Valid ID type', 'e.g. PRC ID, driver’s license')}
              {text('repIdNo', 'ID number', '', 60)}
              <label>
                Authorization document
                <Select value={form.authKind} disabled={!canEdit} onChange={(e) => set('authKind', e.target.value as NetMeteringForm['authKind'])}>
                  <option value="letter">Authorization Letter</option>
                  <option value="spa">Special Power of Attorney (notarized)</option>
                </Select>
              </label>
              <label>
                Net Metering Agreement signed by
                <Select value={form.nmaSignatory} disabled={!canEdit} onChange={(e) => set('nmaSignatory', e.target.value as NetMeteringForm['nmaSignatory'])}>
                  <option value="customer">The customer</option>
                  <option value="representative">The representative</option>
                </Select>
              </label>
            </div>
          )}
          {canEdit && (
            <div className="row" style={{ marginTop: 8 }}>
              <button
                className="small"
                disabled={!dirty || busy === 'nm-save'}
                onClick={() =>
                  void (async () => {
                    setErr(null);
                    try {
                      await save(form);
                    } catch (e) {
                      setErr((e as Error).message);
                    }
                  })()
                }
              >
                {dirty ? 'Save pack details' : 'Saved'}
              </button>
            </div>
          )}
          <More>
            Meralco requirements read on {MERALCO_NM_CHECKED} from{' '}
            <a href={MERALCO_NM_SOURCE} target="_blank" rel="noreferrer">
              Meralco’s net-metering page
            </a>{' '}
            and its June 2026{' '}
            {MERALCO_NM_FORMS.map((f, k) => (
              <span key={f.code}>
                {k ? ', ' : ''}
                <a href={f.url} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
              </span>
            ))}
            . Where doc 05 asks for more, the pack lists both.
          </More>
        </>
      )}
    </section>
  );
}
