import { useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { assessEarthing, assessStrings, expectedStrings, insulationTest, panelLabel, type StringAssessment } from '@armino4/solar-engine';
import type { Computed, OptionView } from '../compute';
import type { ProjectState } from '../state';
import { drawingInfo } from './DrawingsScreen';
import {
  loadInstallation,
  loadPermitStatus,
  photoDataUrl,
  photoUrls,
  removePhoto,
  saveJob,
  saveReading,
  saveStage,
  uploadPhoto,
  type InstallPhoto,
  type StoredReading,
} from '../cloud/installation';
import { uploadPermitFile } from '../cloud/permits';
import {
  INSTALL_RULES_CHECKED,
  JOB_STATUS_LABEL,
  STAGE_STATUS_LABEL,
  commissioningReportHtml,
  designKey,
  emptyJob,
  installSummary,
  stageView,
  statusFromTicks,
  type InstallContext,
  type ReportInput,
  type JobRecord,
  type JobStatus,
  type StageRecord,
  type StageStatus,
  type StageView,
} from '../installation';
import { STATUS_LABEL as PERMIT_STATUS_LABEL, type PermitStatus } from '../permits';
import { printHtml } from '../print';
import { serialByKey } from '../cloud/serial';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  p: ProjectState;
  c: Computed;
  /** The option picked at the top; the job installs its own option once scheduled. */
  v: OptionView;
  goto: (tab: 'permits' | 'bom' | 'drawings') => void;
  companyName?: string;
  cloud: {
    db: SupabaseClient;
    companyId: string;
    clientId: string;
    /** Owner, engineer, sales and crew record work. */
    canWork: boolean;
    /** Owner, engineer, sales: file the report with the permits. */
    canEdit: boolean;
    userId: string;
    userName: string | null;
  };
}

/** "GoodWe" + "GoodWe ES Uniq 10 kW" reads once. */
const named = (brand: string, model: string) => (model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`);
const today = () => new Date().toISOString().slice(0, 10);
const JOB_STATUSES: JobStatus[] = ['scheduled', 'in_progress', 'on_hold', 'commissioned', 'handed_over'];
const STAGE_STATUSES: StageStatus[] = ['not_started', 'in_progress', 'done', 'issue'];
const pillOf = (st: string) => (st === 'pass' || st === 'done' ? 'pass' : st === 'fail' || st === 'issue' ? 'fail' : st === 'todo' || st === 'not_started' ? '' : 'warn');
const RESULT: Record<string, string> = { pass: 'Pass', warn: 'Check', fail: 'Fail', todo: 'To test' };

/** Permit steps to clear before work starts, and the ones the installation feeds after. */
const PERMITS_BEFORE = [
  { code: 'lgu_electrical', title: 'LGU electrical permit' },
  { code: 'building_permit', title: 'Building permit' },
];
const PERMITS_AFTER = [
  { code: 'cfei', title: 'CFEI (final electrical inspection)' },
  { code: 'coc_engineer', title: 'Engineer’s Certificate of Compliance' },
];

/**
 * Phase 3 (doc 01 module 10): the installation job for one client. Schedule and crew, a checklist per
 * stage with photos, the commissioning tests compared with the design string by string, as-built
 * notes, and the commissioning report for the engineer's CoC and the CFEI.
 */
export function InstallationScreen({ p, c, v, goto, companyName, cloud }: Props) {
  const { db, companyId, clientId, canWork, canEdit } = cloud;
  const [job, setJob] = useState<JobRecord | null>(null);
  const [stages, setStages] = useState<StageRecord[]>([]);
  const [readings, setReadings] = useState<StoredReading[]>([]);
  const [photos, setPhotos] = useState<InstallPhoto[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [permits, setPermits] = useState<Record<string, { status: string; approvedOn: string | null }>>({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Saves of the same row run in order, so a quick second change is never overwritten by the first.
  const serial = useRef(serialByKey());

  // The job installs the option it was scheduled with, whatever is picked at the top.
  const ov = (job?.optionLabel && c.options.find((o) => o.option.label === job.optionLabel)) || v;
  const o = ov.option;
  const panel = o.panel;
  const hasBattery = o.batteryCount > 0;
  const exportMode = p.assumptions.exportMode === 'net-metering' ? 'net-metering' : 'zero';
  const ctx: InstallContext = { hasBattery, hasCarport: p.surfaces.some((s) => s.type === 'carport'), exportMode, bom: ov.bom.lines };
  const photoCount = useMemo(() => photos.reduce<Record<string, number>>((m, x) => ({ ...m, [x.stageCode]: (m[x.stageCode] ?? 0) + 1 }), {}), [photos]);
  const view = useMemo(() => stageView(ctx, stages, photoCount), [ov, stages, photoCount, hasBattery, exportMode]);
  const expected = useMemo(() => expectedStrings(o.strings, panel, p.surfaces, o.assumptions), [o, panel, p.surfaces]);
  const tests = useMemo(() => assessStrings(expected, readings, panel, o.inverter), [expected, readings, panel, o.inverter]);
  const summary = installSummary(view, tests, job?.earthOhm ?? null);
  const key = designKey({
    option: o.label,
    panel: panelLabel(panel),
    panels: o.production.panels,
    inverter: `${o.inverter.brand} ${o.inverter.model}`,
    batteryCount: o.batteryCount,
    strings: o.strings,
  });
  const designChanged = !!job?.designKey && job.designKey !== key;

  const refresh = async () => {
    const [r, pm] = await Promise.all([loadInstallation(db, clientId), loadPermitStatus(db, clientId)]);
    setJob(r.job);
    setStages(r.stages);
    setReadings(r.readings);
    setPhotos(r.photos);
    setPermits(pm);
    setUrls(await photoUrls(db, r.photos));
  };

  useEffect(() => {
    let live = true;
    setLoaded(false);
    setErr(null);
    refresh()
      .catch((e) => live && setErr((e as Error).message))
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [clientId]);

  const run = async (k: string, fn: () => Promise<void>, reload = true) => {
    setBusy(k);
    setErr(null);
    try {
      await serial.current(k, fn);
      if (reload) await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const updateJob = (patch: Partial<JobRecord>) => {
    const base = job ?? { ...emptyJob(v.option.label), designKey: key };
    const next = { ...base, ...patch };
    if (patch.status === 'in_progress' && !next.startOn) next.startOn = today();
    if (patch.status === 'commissioned' && !next.commissionedOn) next.commissionedOn = today();
    if (patch.status === 'commissioned' && !next.commissionedBy) next.commissionedBy = cloud.userName;
    setJob(next);
    void run('job', () => saveJob(db, clientId, next), false);
  };

  const recordOf = (s: StageView): StageRecord => s.record ?? { code: s.def.code, status: s.status, doneOn: null, checked: [], notes: null };
  const updateStage = (s: StageView, patch: Partial<StageRecord>) => {
    const next = { ...recordOf(s), ...patch };
    if (next.status === 'done' && !next.doneOn) next.doneOn = today();
    if (next.status !== 'done' && !patch.doneOn) next.doneOn = null;
    setStages((rs) => [...rs.filter((r) => r.code !== next.code), next]);
    void run(`stage:${s.def.code}`, () => saveStage(db, clientId, next), false);
    // Work on site starts the job.
    if (job && job.status === 'scheduled' && next.checked.length > 0 && s.def.code !== 'materials') updateJob({ status: 'in_progress' });
  };

  const tick = (s: StageView, code: string, on: boolean) => {
    const set = new Set(recordOf(s).checked);
    if (on) set.add(code);
    else set.delete(code);
    const valid = new Set(s.items.map((i) => i.code));
    const ticked = [...set].filter((x) => valid.has(x)).length;
    updateStage(s, { checked: [...set], status: statusFromTicks(s.status, ticked, s.items.length) });
  };

  const saveRow = (r: StoredReading) => {
    setReadings((rs) => [...rs.filter((x) => x.key !== r.key), r]);
    void run(`read:${r.key}`, () => saveReading(db, clientId, r), false);
  };

  const copyConditions = (from: StoredReading) => {
    for (const e of expected) {
      if (e.key === from.key) continue;
      const cur = readings.find((x) => x.key === e.key) ?? { key: e.key, measuredOn: null, notes: null };
      if (cur.moduleTempC != null && cur.irradianceWm2 != null) continue;
      saveRow({ ...cur, moduleTempC: cur.moduleTempC ?? from.moduleTempC, irradianceWm2: cur.irradianceWm2 ?? from.irradianceWm2, measuredOn: cur.measuredOn ?? from.measuredOn });
    }
  };

  const d = drawingInfo(p);
  const reportInput = async (withPhotos: boolean): Promise<ReportInput> => {
    const picked = withPhotos ? photos.slice(0, 18) : [];
    const srcs = await Promise.all(picked.map((x) => photoDataUrl(db, x)));
    return {
      clientName: p.clientName,
      siteAddress: d.siteAddress,
      companyName,
      option: o.label,
      pvText: `${o.production.panels} × ${panelLabel(panel)}, ${o.production.kWp.toFixed(2)} kWp`,
      inverterText: named(o.inverter.brand, o.inverter.model),
      batteryText: hasBattery ? `${o.batteryCount} × ${named(o.battery.brand, o.battery.model)}, ${o.batteryKwh.toFixed(1)} kWh` : null,
      exportMode,
      job: job ?? emptyJob(o.label),
      stages: view,
      tests,
      printedOn: today(),
      photos: picked
        .map((x, i) => ({ stage: view.find((s) => s.def.code === x.stageCode)?.def.title ?? x.stageCode, caption: x.caption ?? '', src: srcs[i] }))
        .filter((x): x is { stage: string; caption: string; src: string } => !!x.src),
      designChanged,
    };
  };

  const printReport = () => run('print', async () => printHtml(commissioningReportHtml(await reportInput(true))), false);

  const fileReport = () =>
    run('file', async () => {
      const html = commissioningReportHtml(await reportInput(true));
      const name = `Commissioning report · ${o.label} · ${today()}.html`;
      await uploadPermitFile(db, { companyId, clientId }, 'coc_engineer', 'commissioning', new Blob([html], { type: 'text/html' }), name);
      setInfo('Commissioning report filed under the engineer’s Certificate of Compliance on the Permits tab.');
    });

  const permitPill = (code: string) => {
    const st = permits[code]?.status as PermitStatus | undefined;
    return <span className={`pill ${st === 'approved' ? 'pass' : st === 'not_needed' ? '' : st === 'rejected' ? 'fail' : 'warn'}`}>{st ? PERMIT_STATUS_LABEL[st] : 'Not started'}</span>;
  };
  const lguOk = permits.lgu_electrical?.status === 'approved';

  if (!loaded) return <p className="muted">Loading installation…</p>;

  return (
    <div className="stack">
      {err && <div className="banner fail">{err}</div>}
      {info && (
        <div className="banner pass">
          {info}{' '}
          <button className="link" onClick={() => setInfo(null)}>
            OK
          </button>
        </div>
      )}

      <section className="card">
        <div className="row-between">
          <h2>Installation</h2>
          <div className="row">
            <button className="ghost small" disabled={!!busy} onClick={printReport} title="A4 report with string tests, earthing, stages, as-built notes and photos">
              {busy === 'print' ? 'Preparing…' : 'Print commissioning report'}
            </button>
            {canEdit && job && (
              <button className="small" disabled={!!busy || summary.testStatus === 'todo'} onClick={fileReport} title="Saves the report into the Permits tab, under the engineer’s Certificate of Compliance">
                {busy === 'file' ? 'Filing…' : 'File report with CoC'}
              </button>
            )}
          </div>
        </div>
        <div className="facts">
          <div className="fact">
            <strong>{job ? JOB_STATUS_LABEL[job.status] : 'Not scheduled'}</strong>
            <span className="muted">{job?.startOn ? `${job.startOn}${job.endOn ? ` to ${job.endOn}` : ''}` : 'no dates yet'}</span>
          </div>
          <div className="fact">
            <strong>
              {summary.stagesDone} of {summary.stages}
            </strong>
            <span className="muted">stages done</span>
          </div>
          <div className="fact">
            <strong className={summary.testStatus === 'fail' ? 'danger' : ''}>
              {summary.stringsPassed} of {summary.strings}
            </strong>
            <span className="muted">strings passed</span>
          </div>
          <div className="fact">
            <strong>{summary.next ? summary.next.def.title : 'All done'}</strong>
            <span className="muted">next stage</span>
          </div>
        </div>
        {designChanged && (
          <div className="banner warn" style={{ marginTop: 8 }}>
            The design changed after this job was scheduled (panels, inverter, battery or strings). The tests below follow the current {o.label} design.
            {canWork && (
              <>
                {' '}
                <button className="link" onClick={() => updateJob({ designKey: key })}>
                  This is what we are building
                </button>
              </>
            )}
          </div>
        )}
        {!!job?.optionLabel && job.optionLabel !== v.option.label && (
          <small>
            This job installs {job.optionLabel}; the option picked at the top ({v.option.label}) is not used here.
          </small>
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <h3>Permits</h3>
          <button className="link" onClick={() => goto('permits')}>
            Open Permits
          </button>
        </div>
        <div className="install-permits">
          <div>
            <strong>Before work starts</strong>
            {PERMITS_BEFORE.map((x) => (
              <div key={x.code} className="row-between">
                <span>{x.title}</span>
                {permitPill(x.code)}
              </div>
            ))}
          </div>
          <div>
            <strong>After commissioning</strong>
            {PERMITS_AFTER.map((x) => (
              <div key={x.code} className="row-between">
                <span>{x.title}</span>
                {permitPill(x.code)}
              </div>
            ))}
          </div>
        </div>
        {!lguOk && (!job || job.status === 'scheduled') && (
          <small className="warn-text">The LGU electrical permit is not approved yet. Start installation only once it is (doc 05).</small>
        )}
      </section>

      <section className="card">
        <h3>Schedule and crew</h3>
        {!job ? (
          canWork ? (
            <div className="row">
              <span className="muted">No installation scheduled for this client.</span>
              <button className="primary small" disabled={!!busy || c.preliminary} onClick={() => updateJob({})}>
                Schedule {v.option.label}
              </button>
            </div>
          ) : (
            <p className="muted">No installation scheduled.</p>
          )
        ) : (
          <JobForm job={job} canWork={canWork} options={c.options.map((x) => x.option.label)} update={updateJob} />
        )}
      </section>

      {job &&
        view.map((s, i) => (
          <StageCard
            key={s.def.code}
            n={i + 1}
            s={s}
            defaultOpen={s.status === 'in_progress' || s.status === 'issue' || s.def.code === summary.next?.def.code}
            photos={photos.filter((x) => x.stageCode === s.def.code)}
            urls={urls}
            canWork={canWork}
            canEdit={canEdit}
            userId={cloud.userId}
            busy={busy}
            tick={(code, on) => tick(s, code, on)}
            update={(patch) => updateStage(s, patch)}
            goto={goto}
            upload={(file, caption) => run(`up:${s.def.code}`, () => uploadPhoto(db, { companyId, clientId }, s.def.code, file, caption))}
            remove={(ph) => {
              if (window.confirm(`Remove photo ${ph.name}?`)) void run(`rm:${ph.id}`, () => removePhoto(db, ph));
            }}
          >
            {s.def.code === 'commissioning' && (
              <Commissioning
                tests={tests}
                readings={readings}
                job={job}
                canWork={canWork}
                saveRow={saveRow}
                copyConditions={copyConditions}
                updateJob={updateJob}
              />
            )}
          </StageCard>
        ))}

      {job && (
        <section className="card">
          <h3>As-built notes</h3>
          <AsBuilt value={job.asBuiltNotes ?? ''} canWork={canWork} save={(asBuiltNotes) => updateJob({ asBuiltNotes })} />
          <More>
            Anything built differently from the permit drawings: moved panels, longer cable runs, other breakers, a second earth rod. The engineer updates the as-built
            single-line diagram for the CFEI from these.
          </More>
        </section>
      )}
      <p className="muted">
        Stage items follow drawing sheets E-1 to E-7; tests follow IEC 62446-1:2016, checked {INSTALL_RULES_CHECKED}. Prepared for review — must be signed and sealed by a
        licensed PEE before permit submission.
      </p>
    </div>
  );
}

function JobForm({ job, canWork, options, update }: { job: JobRecord; canWork: boolean; options: string[]; update: (p: Partial<JobRecord>) => void }) {
  const [lead, setLead] = useState(job.crewLead ?? '');
  const [crew, setCrew] = useState(job.crew.join(', '));
  useEffect(() => setLead(job.crewLead ?? ''), [job.crewLead]);
  useEffect(() => setCrew(job.crew.join(', ')), [job.crew.join(',')]);
  return (
    <div className="grid3">
      <label>
        Status
        <Select value={job.status} disabled={!canWork} onChange={(e) => update({ status: e.target.value as JobStatus })}>
          {JOB_STATUSES.map((x) => (
            <option key={x} value={x}>
              {JOB_STATUS_LABEL[x]}
            </option>
          ))}
        </Select>
      </label>
      <label>
        Option installed
        <Select value={job.optionLabel ?? ''} disabled={!canWork} onChange={(e) => update({ optionLabel: e.target.value })}>
          {options.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </Select>
      </label>
      <label>
        Start
        <input type="date" value={job.startOn ?? ''} disabled={!canWork} onChange={(e) => update({ startOn: e.target.value || null })} />
      </label>
      <label>
        Finish
        <input type="date" value={job.endOn ?? ''} min={job.startOn ?? undefined} disabled={!canWork} onChange={(e) => update({ endOn: e.target.value || null })} />
      </label>
      <label>
        Crew lead
        <input value={lead} maxLength={120} disabled={!canWork} onChange={(e) => setLead(e.target.value)} onBlur={() => lead !== (job.crewLead ?? '') && update({ crewLead: lead })} />
      </label>
      <label>
        Crew (comma separated)
        <input
          value={crew}
          disabled={!canWork}
          placeholder="Jun, Ramil, Toto"
          onChange={(e) => setCrew(e.target.value)}
          onBlur={() => {
            const list = crew.split(',').map((x) => x.trim()).filter(Boolean);
            if (list.join(',') !== job.crew.join(',')) update({ crew: list });
          }}
        />
      </label>
    </div>
  );
}

interface StageProps {
  n: number;
  s: StageView;
  defaultOpen: boolean;
  photos: InstallPhoto[];
  urls: Record<string, string>;
  canWork: boolean;
  canEdit: boolean;
  userId: string;
  busy: string | null;
  tick: (code: string, on: boolean) => void;
  update: (patch: Partial<StageRecord>) => void;
  goto: (tab: 'permits' | 'bom' | 'drawings') => void;
  upload: (file: File, caption: string | null) => void;
  remove: (p: InstallPhoto) => void;
  children?: React.ReactNode;
}

function StageCard({ n, s, defaultOpen, photos, urls, canWork, canEdit, userId, busy, tick, update, goto, upload, remove, children }: StageProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [notes, setNotes] = useState(s.record?.notes ?? '');
  useEffect(() => setNotes(s.record?.notes ?? ''), [s.record?.notes]);
  const done = s.items.filter((x) => x.done).length;
  const bom = s.items.filter((x) => x.code.startsWith('bom:'));
  const rest = s.items.filter((x) => !x.code.startsWith('bom:'));
  const item = (it: StageView['items'][number]) => (
    <li key={it.code} className={it.done ? 'done' : ''}>
      <label className="permit-req">
        <input type="checkbox" checked={it.done} disabled={!canWork} onChange={(e) => tick(it.code, e.target.checked)} />
        <span>
          {it.label}
          {it.hint && <small>{it.hint}</small>}
        </span>
      </label>
    </li>
  );
  return (
    <section className="card permit-step">
      <div className="row-between">
        <button className="link permit-title" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          {n}. {s.def.title}
        </button>
        <div className="row">
          {s.photos > 0 && <span className="muted">{s.photos} photo{s.photos > 1 ? 's' : ''}</span>}
          <span className={`pill ${pillOf(s.status)}`}>{STAGE_STATUS_LABEL[s.status]}</span>
        </div>
      </div>
      <small>
        {done} of {s.items.length} items ticked{s.def.sheets ? ` · works from ${s.def.sheets}` : ''}
        {s.record?.doneOn ? ` · done ${s.record.doneOn}` : ''}
      </small>
      {open && (
        <>
          <div className="grid3" style={{ marginTop: 12 }}>
            <label>
              Status
              <Select value={s.status} disabled={!canWork} onChange={(e) => update({ status: e.target.value as StageStatus })}>
                {STAGE_STATUSES.map((x) => (
                  <option key={x} value={x}>
                    {STAGE_STATUS_LABEL[x]}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Done on
              <input type="date" value={s.record?.doneOn ?? ''} disabled={!canWork} onChange={(e) => update({ doneOn: e.target.value || null })} />
            </label>
          </div>
          {bom.length > 0 && (
            <>
              <div className="row-between" style={{ marginTop: 12 }}>
                <strong>Delivered against the purchasing list</strong>
                <span className="row">
                  {canWork && bom.some((x) => !x.done) && (
                    <button className="link" onClick={() => bom.filter((x) => !x.done).forEach((x) => tick(x.code, true))}>
                      Tick all
                    </button>
                  )}
                  <button className="link" onClick={() => goto('bom')}>
                    Purchasing list
                  </button>
                </span>
              </div>
              <ul className="permit-reqs">{bom.map(item)}</ul>
            </>
          )}
          <ul className="permit-reqs">{rest.map(item)}</ul>
          {s.def.sheets && s.def.sheets.startsWith('E-') && (
            <small>
              Work from sheet{s.def.sheets.includes(',') ? 's' : ''} {s.def.sheets} of the permit drawings.{' '}
              <button className="link" onClick={() => goto('drawings')}>
                Drawings
              </button>
            </small>
          )}
          {children}
          <div style={{ marginTop: 12 }}>
            <strong>Photos</strong> <small>{s.def.photoHint}</small>
            {photos.length > 0 && (
              <div className="install-photos">
                {photos.map((ph) => (
                  <figure key={ph.id}>
                    {urls[ph.id] ? (
                      <a href={urls[ph.id]} target="_blank" rel="noreferrer">
                        <img src={urls[ph.id]} alt={ph.caption ?? ph.name} loading="lazy" />
                      </a>
                    ) : (
                      <div className="install-photo-missing">{ph.name}</div>
                    )}
                    <figcaption>
                      {ph.caption ?? ph.createdAt.slice(0, 10)}
                      {(canEdit || ph.uploadedBy === userId) && (
                        <button className="link danger" onClick={() => remove(ph)} aria-label={`Remove ${ph.name}`}>
                          Remove
                        </button>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {canWork && <PhotoUpload busy={busy === `up:${s.def.code}`} onFile={upload} />}
          </div>
          <label style={{ marginTop: 8 }}>
            Notes
            <textarea
              rows={2}
              maxLength={4000}
              value={notes}
              disabled={!canWork}
              placeholder="Problems found, what was changed, what is still missing"
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (s.record?.notes ?? '') && update({ notes })}
            />
          </label>
        </>
      )}
    </section>
  );
}

function PhotoUpload({ busy, onFile }: { busy: boolean; onFile: (f: File, caption: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState('');
  return (
    <div className="row" style={{ marginTop: 6 }}>
      <input value={caption} maxLength={300} placeholder="Caption (optional)" onChange={(e) => setCaption(e.target.value)} style={{ flex: '1 1 180px' }} />
      <button className="ghost small" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : 'Add photo'}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            onFile(f, caption || null);
            setCaption('');
          }
        }}
      />
    </div>
  );
}

function AsBuilt({ value, canWork, save }: { value: string; canWork: boolean; save: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <textarea
      className="install-asbuilt"
      rows={4}
      maxLength={8000}
      value={text}
      disabled={!canWork}
      placeholder="Built as per drawings, except…"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && save(text)}
    />
  );
}

// ---------------------------------------------------------------- commissioning readings

interface CommissioningProps {
  tests: StringAssessment[];
  readings: StoredReading[];
  job: JobRecord;
  canWork: boolean;
  saveRow: (r: StoredReading) => void;
  copyConditions: (from: StoredReading) => void;
  updateJob: (p: Partial<JobRecord>) => void;
}

function Commissioning({ tests, readings, job, canWork, saveRow, copyConditions, updateJob }: CommissioningProps) {
  const iso = insulationTest(Math.max(0, ...tests.map((t) => t.expected.vocColdV)));
  const earth = assessEarthing(job.earthOhm);
  const [ohm, setOhm] = useState(job.earthOhm == null ? '' : String(job.earthOhm));
  const [by, setBy] = useState(job.commissionedBy ?? '');
  useEffect(() => setOhm(job.earthOhm == null ? '' : String(job.earthOhm)), [job.earthOhm]);
  useEffect(() => setBy(job.commissionedBy ?? ''), [job.commissionedBy]);
  return (
    <div className="install-tests">
      <h4>String tests</h4>
      <More>
        With the DC isolators OFF. Enter the module temperature (back of the panel) and the irradiance so the app can work out what each string should read. Insulation:
        test + and − to earth at {iso.testV} V DC, at least {iso.minMOhm} MΩ.
      </More>
      {tests.length === 0 && <p className="muted">This design has no strings yet.</p>}
      {tests.map((t) => (
        <ReadingRow
          key={t.expected.key}
          t={t}
          stored={readings.find((r) => r.key === t.expected.key) ?? null}
          canWork={canWork}
          save={saveRow}
          copyConditions={tests.length > 1 ? copyConditions : undefined}
        />
      ))}
      <h4>Earthing</h4>
      <div className="grid3">
        <label>
          Earth resistance, Ω
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step={0.1}
            value={ohm}
            disabled={!canWork}
            onChange={(e) => setOhm(e.target.value)}
            onBlur={() => {
              const n = ohm.trim() === '' ? null : Number(ohm);
              if (n !== job.earthOhm && (n == null || Number.isFinite(n))) updateJob({ earthOhm: n, earthTestedOn: job.earthTestedOn ?? (n == null ? null : today()) });
            }}
          />
        </label>
        <label>
          Tested on
          <input type="date" value={job.earthTestedOn ?? ''} disabled={!canWork} onChange={(e) => updateJob({ earthTestedOn: e.target.value || null })} />
        </label>
        <div>
          <span className={`pill ${pillOf(earth.status)}`}>{RESULT[earth.status]}</span> <small>{earth.message}</small>
        </div>
      </div>
      <h4>Sign-off</h4>
      <div className="grid3">
        <label>
          Commissioned on
          <input type="date" value={job.commissionedOn ?? ''} disabled={!canWork} onChange={(e) => updateJob({ commissionedOn: e.target.value || null })} />
        </label>
        <label>
          Commissioned by
          <input value={by} maxLength={120} disabled={!canWork} onChange={(e) => setBy(e.target.value)} onBlur={() => by !== (job.commissionedBy ?? '') && updateJob({ commissionedBy: by })} />
        </label>
      </div>
    </div>
  );
}

type Field = 'vocV' | 'moduleTempC' | 'iscA' | 'irradianceWm2' | 'risoPosMOhm' | 'risoNegMOhm';
const FIELDS: { f: Field; label: string; step: number }[] = [
  { f: 'vocV', label: 'Voc, V', step: 0.1 },
  { f: 'moduleTempC', label: 'Module °C', step: 0.5 },
  { f: 'iscA', label: 'Isc, A', step: 0.01 },
  { f: 'irradianceWm2', label: 'W/m²', step: 10 },
  { f: 'risoPosMOhm', label: 'Riso +, MΩ', step: 0.1 },
  { f: 'risoNegMOhm', label: 'Riso −, MΩ', step: 0.1 },
];

function ReadingRow({
  t,
  stored,
  canWork,
  save,
  copyConditions,
}: {
  t: StringAssessment;
  stored: StoredReading | null;
  canWork: boolean;
  save: (r: StoredReading) => void;
  copyConditions?: (from: StoredReading) => void;
}) {
  const e = t.expected;
  const base: StoredReading = stored ?? { key: e.key, measuredOn: null, notes: null };
  const toText = (r: StoredReading) => Object.fromEntries(FIELDS.map(({ f }) => [f, r[f] == null ? '' : String(r[f])])) as Record<Field, string>;
  const [text, setText] = useState(toText(base));
  useEffect(() => setText(toText(base)), [stored]);
  const commit = (patch: Partial<StoredReading> = {}) => {
    const next: StoredReading = { ...base, ...patch };
    for (const { f } of FIELDS) {
      const s = text[f].trim();
      const n = s === '' ? null : Number(s);
      next[f] = n == null || Number.isFinite(n) ? n : base[f] ?? null;
    }
    const changed = FIELDS.some(({ f }) => (next[f] ?? null) !== (base[f] ?? null)) || Object.keys(patch).length > 0;
    if (!changed) return;
    if (!next.measuredOn) next.measuredOn = today();
    save(next);
  };
  return (
    <div className={`install-reading ${t.status}`}>
      <div className="row-between">
        <strong>
          {e.key} · {e.surfaceName} · {e.series} panels
        </strong>
        <span className={`pill ${pillOf(t.status)}`}>{RESULT[t.status]}</span>
      </div>
      <small>
        {e.label}. Expect about {t.expectedVocV.toFixed(1)} V{stored?.moduleTempC == null ? ' at 25 °C' : ` at ${stored.moduleTempC} °C`}
        {t.expectedIscA != null ? ` and ${t.expectedIscA.toFixed(1)} A` : ''}. Design cold Voc {e.vocColdV.toFixed(0)} V.
      </small>
      <div className="install-fields">
        {FIELDS.map(({ f, label, step }) => (
          <label key={f}>
            {label}
            <input
              type="number"
              inputMode="decimal"
              step={step}
              min={0}
              value={text[f]}
              disabled={!canWork}
              onChange={(ev) => setText((x) => ({ ...x, [f]: ev.target.value }))}
              onBlur={() => commit()}
            />
          </label>
        ))}
        <label>
          Polarity
          <Select
            value={base.polarityOk == null ? '' : base.polarityOk ? 'ok' : 'rev'}
            disabled={!canWork}
            onChange={(ev) => commit({ polarityOk: ev.target.value === '' ? null : ev.target.value === 'ok' })}
          >
            <option value="">—</option>
            <option value="ok">Correct</option>
            <option value="rev">Reversed</option>
          </Select>
        </label>
      </div>
      <ul className="install-checks">
        {t.checks
          .filter((x) => x.status !== 'pass' || x.code === 'VOC')
          .map((x) => (
            <li key={x.code} className={x.status}>
              {x.message}
            </li>
          ))}
      </ul>
      {canWork && copyConditions && stored && (stored.moduleTempC != null || stored.irradianceWm2 != null) && (
        <button className="link" onClick={() => copyConditions(stored)}>
          Use this temperature and irradiance for the other strings
        </button>
      )}
    </div>
  );
}
