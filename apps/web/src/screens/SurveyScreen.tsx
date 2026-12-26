import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { panelLabel, type PanelSpec } from '@armino4/solar-engine';
import {
  clientAddress,
  keepDraft,
  loadSurvey,
  readDraft,
  removeSurveyPhoto,
  saveSurvey,
  surveyPhotoDataUrl,
  surveyPhotoUrls,
  uploadSurveyPhoto,
  type SurveyPhoto,
} from '../cloud/survey';
import { serialByKey } from '../cloud/serial';
import { printHtml } from '../print';
import { DIRECTIONS, SURFACE_TYPES, type ProjectState } from '../state';
import {
  CONDITION_LABEL,
  defaultClearanceMm,
  designFromSurvey,
  emptySurvey,
  fitText,
  LABEL_SECTIONS,
  MATERIAL_LABEL,
  newSurveySurface,
  PHOTO_HINT,
  SHADING_LABEL,
  surfaceFit,
  surveyChecklist,
  surveyReportHtml,
  type PhotoSection,
  type SurveyRecord,
  type SurveySurface,
} from '../survey';
import { More } from '../More';
import { Select } from '../Select';

interface Props {
  p: ProjectState;
  set: (fn: (p: ProjectState) => ProjectState) => void;
  /** The panel the design uses now; "panels that fit" are for this panel. */
  panel: PanelSpec;
  goto: (tab: 'setup' | 'sizing') => void;
  companyName: string;
  cloud: {
    db: SupabaseClient;
    companyId: string;
    clientId: string;
    /** Staff, crew included: fill in the survey and add photos. */
    canWork: boolean;
    /** Owner, engineer, sales: also copy the survey into the design. */
    canEdit: boolean;
    userId: string;
    userName: string | null;
  };
}

type SaveState = { kind: 'saved' } | { kind: 'pending' } | { kind: 'saving' } | { kind: 'error'; message: string };

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const SAVE_DELAY_MS = 800;

/**
 * Site survey on a phone (2026-12-02): measure each roof, wall and carport, note the shade, the main
 * panel board and meter, where the earth rod, inverter and battery go and how long the cable runs
 * are, with photos for each. "Use in design" turns it into the design's surfaces (panels that fit,
 * doc 02 §7), the supply phase and the cable runs on the drawings.
 */
export function SurveyScreen({ p, set, panel, goto, companyName, cloud }: Props) {
  const { db, companyId, clientId, canWork, canEdit, userId } = cloud;
  const [rec, setRec] = useState<SurveyRecord | null>(null);
  const [photos, setPhotos] = useState<SurveyPhoto[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: 'saved' });
  const serial = useRef(serialByKey());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<SurveyRecord | null>(null);
  // updated_at of the stored row this phone's edits build on (to tell if another device saved since).
  const base = useRef<string | null>(null);

  const reloadPhotos = async () => {
    const r = await loadSurvey(db, clientId);
    setPhotos(r.photos);
    setUrls(await surveyPhotoUrls(db, r.photos));
  };

  useEffect(() => {
    let live = true;
    setLoaded(false);
    setErr(null);
    loadSurvey(db, clientId)
      .then(async (r) => {
        if (!live) return;
        const draft = readDraft(clientId);
        // Unsaved edits on this phone win, unless someone saved the survey elsewhere since.
        const useDraft = !!draft && (!r.record || (draft.updatedAt ?? '') >= (r.record.updatedAt ?? ''));
        if (draft && !useDraft) {
          keepDraft(clientId, null);
          setInfo('This survey was saved on another device after the unsaved edits on this phone, so the saved survey is shown.');
        }
        const record = useDraft ? draft : r.record;
        base.current = r.record?.updatedAt ?? null;
        setRec(record);
        latest.current = record;
        setPhotos(r.photos);
        setUrls(await surveyPhotoUrls(db, r.photos));
        if (useDraft && draft) {
          setSave({ kind: 'pending' });
          schedule(draft, 0);
        }
      })
      .catch((e) => live && setErr((e as Error).message))
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
      // Leaving the tab: save what is still waiting.
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        if (latest.current) void flush(latest.current);
      }
    };
  }, [clientId]);

  const flush = async (r: SurveyRecord) => {
    setSave({ kind: 'saving' });
    try {
      const at = await serial.current('survey', () => saveSurvey(db, clientId, r));
      base.current = at;
      if (latest.current === r) {
        keepDraft(clientId, null);
        setSave({ kind: 'saved' });
      }
    } catch (e) {
      if (latest.current) keepDraft(clientId, { ...latest.current, updatedAt: base.current });
      const msg = (e as Error).message;
      setSave({ kind: 'error', message: /fetch|network|offline/i.test(msg) ? 'No signal. Your entries are kept on this phone; tap Retry when you are back online.' : msg });
    }
  };

  const schedule = (r: SurveyRecord, delay = SAVE_DELAY_MS) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void flush(r);
    }, delay);
  };

  const patch = (fn: (r: SurveyRecord) => SurveyRecord) => {
    if (!canWork) return;
    const next = fn(latest.current ?? { ...emptySurvey(), surveyedOn: today(), surveyedBy: cloud.userName });
    latest.current = next;
    setRec(next);
    keepDraft(clientId, { ...next, updatedAt: base.current });
    setSave({ kind: 'pending' });
    schedule(next);
  };
  const field = <K extends keyof SurveyRecord>(k: K) => (v: SurveyRecord[K]) => patch((r) => ({ ...r, [k]: v }));
  const updSurface = (id: string, change: Partial<SurveySurface>) => patch((r) => ({ ...r, surfaces: r.surfaces.map((s) => (s.id === id ? { ...s, ...change } : s)) }));

  const r = rec ?? emptySurvey();
  const photoCount = useMemo(() => photos.reduce<Partial<Record<PhotoSection, number>>>((m, x) => ({ ...m, [x.section]: (m[x.section] ?? 0) + 1 }), {}), [photos]);
  const checklist = useMemo(() => surveyChecklist(r, photoCount), [rec, photoCount]);
  const done = checklist.filter((i) => i.done).length;
  const update = useMemo(() => designFromSurvey(r, panel), [rec, panel]);

  const run = async (k: string, fn: () => Promise<void>) => {
    setBusy(k);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const upload = (section: PhotoSection, surfaceKey: string | null) => async (files: File[], caption: string | null) =>
    run(`up:${section}:${surfaceKey ?? ''}`, async () => {
      setWarn(null);
      // The row must exist so the survey shows as started even if only photos were taken.
      if (!rec) patch((x) => x);
      const issues: string[] = [];
      for (const f of files) {
        const found = await uploadSurveyPhoto(db, { companyId, clientId }, section, surfaceKey, f, caption);
        if (LABEL_SECTIONS.includes(section)) issues.push(...found.map((i) => `${f.name}: ${i}`));
      }
      if (issues.length) setWarn(`Photo saved, but check it: ${issues.join(' ')} The engineer needs to read the labels.`);
      await reloadPhotos();
    });
  const remove = (ph: SurveyPhoto) => {
    if (window.confirm(`Remove photo ${ph.caption ?? ph.name}?`)) void run(`rm:${ph.id}`, async () => {
      await removeSurveyPhoto(db, ph);
      await reloadPhotos();
    });
  };

  const useInDesign = () => {
    const u = update;
    if (!u.surfaces.length) return;
    const others = p.surfaces.filter((s) => !u.surfaces.some((x) => x.id === s.id));
    if (others.length && !window.confirm(`Replace the design's ${p.surfaces.length} surface${p.surfaces.length > 1 ? 's' : ''} with the ${u.surfaces.length} measured here?`)) return;
    set((s) => ({
      ...s,
      surfaces: u.surfaces,
      supplyPhase: u.supplyPhase ?? s.supplyPhase,
      drawing: { ...s.drawing, ...u.drawing },
    }));
    setInfo(
      `Design updated: ${u.surfaces.map((x) => `${x.name} ${x.maxPanels}`).join(', ')} panels max` +
        (u.skipped.length ? ` (left out: ${u.skipped.join(', ')})` : '') +
        `. Tap Save at the top to keep it.`,
    );
  };

  const printSurvey = () =>
    run('print', async () => {
      const picked = photos.slice(0, 24);
      const [srcs, address] = await Promise.all([Promise.all(picked.map((x) => surveyPhotoDataUrl(db, x))), clientAddress(db, clientId)]);
      printHtml(
        surveyReportHtml({
          companyName,
          clientName: p.clientName,
          address,
          record: r,
          panel: { lengthMm: panel.lengthMm, widthMm: panel.widthMm, label: panelLabel(panel) },
          checklist,
          photos: picked.flatMap((x, i) => (srcs[i] ? [{ section: x.section, caption: x.caption, src: srcs[i]! }] : [])),
          printedOn: today(),
        }),
      );
    });

  if (!loaded) return <p className="muted">Loading survey…</p>;

  const photoProps = { photos, urls, canWork, canEdit, userId, busy, remove };
  const ro = !canWork;

  return (
    <div className="stack survey">
      {err && <div className="banner fail">{err}</div>}
      {info && (
        <div className="banner pass">
          {info}{' '}
          <button className="link" onClick={() => setInfo(null)}>
            OK
          </button>
        </div>
      )}
      {warn && (
        <div className="banner warn">
          {warn}{' '}
          <button className="link" onClick={() => setWarn(null)}>
            OK
          </button>
        </div>
      )}

      <section className="card">
        <div className="row-between">
          <h2>Site survey</h2>
          <span className={`pill ${r.status === 'done' ? 'pass' : done === checklist.length ? 'pass' : 'warn'}`}>
            {r.status === 'done' ? 'Complete' : `${done} of ${checklist.length} ready`}
          </span>
        </div>
        <p className="muted">
          Fill this in at the house. Everything saves as you type
          {save.kind === 'error' ? '' : save.kind === 'saved' ? (rec ? ' · Saved' : '') : ' · Saving…'}.
        </p>
        {save.kind === 'error' && (
          <div className="banner fail">
            Not saved: {save.message}{' '}
            <button className="link" onClick={() => latest.current && void flush(latest.current)}>
              Retry
            </button>
          </div>
        )}
        <ul className="survey-checklist">
          {checklist.map((i) => (
            <li key={i.code} className={i.done ? 'pass' : ''}>
              <span aria-hidden>{i.done ? '✓' : '○'}</span> <strong>{i.label}</strong>
              {i.missing && <small> · needs {i.missing}</small>}
            </li>
          ))}
        </ul>
        <div className="survey-fields">
          <label>
            Surveyed on
            <input type="date" value={r.surveyedOn ?? ''} disabled={ro} onChange={(e) => field('surveyedOn')(e.target.value || null)} />
          </label>
          <label>
            Surveyed by
            <TextField value={r.surveyedBy} disabled={ro} max={120} onChange={field('surveyedBy')} />
          </label>
        </div>
        <PhotoBlock title="House from the street" section="site" surfaceKey={null} upload={upload('site', null)} {...photoProps} />
        <div className="row" style={{ marginTop: 8 }}>
          {canWork && (
            <button
              className={r.status === 'done' ? 'ghost small' : 'small'}
              onClick={() => patch((x) => ({ ...x, status: x.status === 'done' ? 'in_progress' : 'done' }))}
              title={done < checklist.length && r.status !== 'done' ? 'Some items are still missing; you can still mark it complete' : undefined}
            >
              {r.status === 'done' ? 'Reopen survey' : 'Mark survey complete'}
            </button>
          )}
          <button className="ghost small" disabled={!!busy} onClick={printSurvey} title="A4 survey with the measurements and photos">
            {busy === 'print' ? 'Preparing…' : 'Print survey'}
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Roofs, walls and carports</h2>
        <More>
          Measure each surface as a rectangle with a tape. <strong>Length</strong> runs along the eave (along the wall or carport beam); <strong>depth</strong> runs from eave to ridge on the roof itself (a wall's height). Panels that fit are for {panelLabel(panel)} ({panel.lengthMm} × {panel.widthMm} mm) with 20 mm gaps.
        </More>
        <div className="stack">
          {r.surfaces.map((s, i) => (
            <SurfaceCard
              key={s.id}
              n={i + 1}
              s={s}
              panel={panel}
              ro={ro}
              upd={(c) => updSurface(s.id, c)}
              removeSurface={() => {
                if (window.confirm(`Remove ${s.name || 'this surface'} from the survey?`)) patch((x) => ({ ...x, surfaces: x.surfaces.filter((y) => y.id !== s.id) }));
              }}
            >
              <PhotoBlock title={`Photos of ${s.name || 'this surface'}`} section="roof" surfaceKey={s.id} upload={upload('roof', s.id)} {...photoProps} />
            </SurfaceCard>
          ))}
        </div>
        {canWork && r.surfaces.length < 20 && (
          <button className="ghost" style={{ marginTop: 8 }} onClick={() => patch((x) => ({ ...x, surfaces: [...x.surfaces, newSurveySurface(x.surfaces.length + 1)] }))}>
            + Add roof, wall or carport
          </button>
        )}
        <PhotoBlock title="Shading" section="shading" surfaceKey={null} upload={upload('shading', null)} {...photoProps} />
        {canEdit && (
          <div className="survey-use">
            <div>
              <strong>Use in design</strong>
              <small>
                {update.surfaces.length
                  ? `Sets the design to ${update.surfaces.length} surface${update.surfaces.length > 1 ? 's' : ''} (${update.surfaces.reduce((t, x) => t + x.maxPanels, 0)} panels max)` +
                    (update.supplyPhase ? `, ${update.supplyPhase} phase` : '') +
                    (Object.keys(update.drawing).length ? ' and the cable runs on the drawings' : '') +
                    '.'
                  : 'Measure at least one surface first.'}
                {update.skipped.length ? ` Left out until measured: ${update.skipped.join(', ')}.` : ''}
              </small>
            </div>
            <div className="row">
              <button className="primary small" disabled={!update.surfaces.length} onClick={useInDesign}>
                Use in design
              </button>
              <button className="ghost small" onClick={() => goto('setup')}>
                Open design surfaces
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Main panel board and meter</h2>
        <div className="survey-fields">
          <label>
            Supply
            <Choice value={r.supplyPhase} disabled={ro} onChange={field('supplyPhase')} options={[['single', 'Single phase'], ['three', 'Three phase']]} />
          </label>
          <label>
            Main breaker (A)
            <NumField value={r.mainBreakerA} disabled={ro} step={1} onChange={field('mainBreakerA')} placeholder="e.g. 60" />
          </label>
          <label>
            Voltage measured (V)
            <NumField value={r.serviceVoltageV} disabled={ro} step={0.1} onChange={field('serviceVoltageV')} placeholder="e.g. 228" />
          </label>
          <label>
            Spare breaker slots
            <NumField value={r.spareSlots} disabled={ro} step={1} onChange={field('spareSlots')} />
          </label>
          <label>
            Service drop
            <Choice value={r.serviceDrop} disabled={ro} onChange={field('serviceDrop')} options={[['overhead', 'Overhead'], ['underground', 'Underground']]} />
          </label>
          <label className="wide">
            Panel board location
            <TextField value={r.panelLocation} disabled={ro} max={300} onChange={field('panelLocation')} placeholder="e.g. garage wall beside the kitchen door" />
          </label>
        </div>
        <PhotoBlock title="Panel board" section="main_panel" surfaceKey={null} upload={upload('main_panel', null)} {...photoProps} />
        <div className="survey-fields">
          <label>
            Utility meter number
            <TextField value={r.meterNumber} disabled={ro} max={60} onChange={field('meterNumber')} />
          </label>
          <label className="wide">
            Meter location
            <TextField value={r.meterLocation} disabled={ro} max={300} onChange={field('meterLocation')} placeholder="e.g. front gate post" />
          </label>
        </div>
        <PhotoBlock title="Meter" section="meter" surfaceKey={null} upload={upload('meter', null)} {...photoProps} />
      </section>

      <section className="card">
        <h2>Earthing</h2>
        <div className="survey-fields">
          <label>
            Existing earth rod
            <Choice value={r.existingEarth} disabled={ro} onChange={field('existingEarth')} options={[['rod', 'Yes'], ['none', 'None'], ['unknown', 'Not known']]} />
          </label>
          <label>
            Ground at the rod
            <Choice value={r.soil} disabled={ro} onChange={field('soil')} options={[['soil', 'Garden soil'], ['clay', 'Clay'], ['sand', 'Sand'], ['rocky', 'Rocky / adobe'], ['paved', 'Paved (needs coring)']]} />
          </label>
          <label className="wide">
            Where the earth rod goes
            <TextField value={r.earthLocation} disabled={ro} max={300} onChange={field('earthLocation')} placeholder="e.g. garden strip below the panel board" />
          </label>
        </div>
        <PhotoBlock title="Earthing" section="earthing" surfaceKey={null} upload={upload('earthing', null)} {...photoProps} />
      </section>

      <section className="card">
        <h2>Inverter and battery location</h2>
        <div className="survey-fields">
          <label className="wide">
            Inverter goes
            <TextField value={r.inverterLocation} disabled={ro} max={300} onChange={field('inverterLocation')} placeholder="e.g. garage wall, 1.5 m from the panel board" />
          </label>
          <label className="wide">
            Battery goes
            <TextField value={r.batteryLocation} disabled={ro} max={300} onChange={field('batteryLocation')} placeholder="e.g. floor below the inverter" />
          </label>
          <label>
            The spot is
            <Choice value={r.locationExposure} disabled={ro} onChange={field('locationExposure')} options={[['indoor', 'Indoors'], ['covered', 'Outdoors, covered'], ['exposed', 'Outdoors, in sun and rain']]} />
          </label>
          <label>
            Wi-Fi at the spot
            <Choice value={r.wifiSignal} disabled={ro} onChange={field('wifiSignal')} options={[['good', 'Good'], ['weak', 'Weak'], ['none', 'None']]} />
          </label>
        </div>
        {r.locationExposure === 'exposed' && <p className="note warn">Most hybrid inverters and batteries need shade and rain cover. Plan a roof or enclosure over them.</p>}
        <PhotoBlock title="Inverter and battery spot" section="equipment" surfaceKey={null} upload={upload('equipment', null)} {...photoProps} />
      </section>

      <section className="card">
        <h2>Cable runs</h2>
        <More>One way, in metres, along the route the cable will take. They go to the permit drawings for the voltage drop check (E-7).</More>
        <div className="survey-fields">
          <label>
            Roof to inverter (PV)
            <NumField value={r.pvRunM} disabled={ro} step={0.5} onChange={field('pvRunM')} unit="m" />
          </label>
          <label>
            Inverter to battery
            <NumField value={r.batteryRunM} disabled={ro} step={0.5} onChange={field('batteryRunM')} unit="m" />
          </label>
          <label>
            Inverter to panel board (AC)
            <NumField value={r.acRunM} disabled={ro} step={0.5} onChange={field('acRunM')} unit="m" />
          </label>
          <label>
            Earth rod to panel board
            <NumField value={r.earthRunM} disabled={ro} step={0.5} onChange={field('earthRunM')} unit="m" />
          </label>
        </div>
        <PhotoBlock title="Cable route" section="route" surfaceKey={null} upload={upload('route', null)} {...photoProps} />
      </section>

      <section className="card">
        <h2>Access and notes</h2>
        <div className="survey-fields">
          <label>
            Storeys
            <NumField value={r.storeys} disabled={ro} step={1} onChange={field('storeys')} />
          </label>
          <label className="wide">
            Roof access
            <TextField value={r.roofAccess} disabled={ro} max={500} onChange={field('roofAccess')} placeholder="e.g. 24 ft ladder from the side yard; no scaffolding needed" />
          </label>
          <label className="wide">
            Notes for the engineer
            <TextArea value={r.notes} disabled={ro} max={8000} onChange={field('notes')} placeholder="Client requests, roof repairs needed, parking, dogs, best time to work" />
          </label>
        </div>
        <PhotoBlock title="Other" section="other" surfaceKey={null} upload={upload('other', null)} {...photoProps} />
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- surface

function SurfaceCard({ n, s, panel, ro, upd, removeSurface, children }: { n: number; s: SurveySurface; panel: PanelSpec; ro: boolean; upd: (c: Partial<SurveySurface>) => void; removeSurface: () => void; children: ReactNode }) {
  const fit = surfaceFit(s, panel);
  const clearance = defaultClearanceMm(s);
  return (
    <div className="survey-surface">
      <div className="row-between">
        <input className="surface-name" aria-label={`Surface ${n} name`} value={s.name} disabled={ro} maxLength={80} onChange={(e) => upd({ name: e.target.value })} />
        {!ro && (
          <button className="ghost small danger" onClick={removeSurface}>
            Remove
          </button>
        )}
      </div>
      <div className="survey-fields">
        <label>
          Type
          <Select value={s.type} disabled={ro} onChange={(e) => upd({ type: e.target.value as SurveySurface['type'] })}>
            {SURFACE_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </label>
        <label>
          Faces
          <Select value={s.direction} disabled={ro} onChange={(e) => upd({ direction: e.target.value as SurveySurface['direction'] })}>
            {DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {d === 'unknown' ? 'Pick…' : d}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Length
          <NumField value={s.lengthMm} scale={1000} disabled={ro} step={0.01} onChange={(v) => upd({ lengthMm: v })} unit="m" />
        </label>
        <label>
          Depth
          <NumField value={s.widthMm} scale={1000} disabled={ro} step={0.01} onChange={(v) => upd({ widthMm: v })} unit="m" />
        </label>
        {s.type === 'roof' && (
          <label>
            Tilt
            <NumField value={s.tiltDeg} disabled={ro} step={1} onChange={(v) => upd({ tiltDeg: v })} unit="°" placeholder="e.g. 15" />
          </label>
        )}
        {s.type === 'roof' && (
          <label>
            Measured
            <Select value={s.measuredOn} disabled={ro} onChange={(e) => upd({ measuredOn: e.target.value as 'roof' | 'plan' })}>
              <option value="roof">On the roof</option>
              <option value="plan">From a plan</option>
            </Select>
          </label>
        )}
        {s.type === 'roof' && (
          <label>
            Material
            <Choice value={s.material} disabled={ro} onChange={(v) => upd({ material: v })} options={Object.entries(MATERIAL_LABEL) as [SurveySurface['material'] & string, string][]} />
          </label>
        )}
        <label>
          Condition
          <Choice value={s.condition} disabled={ro} onChange={(v) => upd({ condition: v })} options={Object.entries(CONDITION_LABEL) as [SurveySurface['condition'] & string, string][]} />
        </label>
        <label>
          Shade
          <Choice value={s.shading} disabled={ro} onChange={(v) => upd({ shading: v })} options={Object.entries(SHADING_LABEL) as [SurveySurface['shading'] & string, string][]} />
        </label>
        {s.shading && s.shading !== 'none' && (
          <label className="wide">
            Shade from
            <TextField value={s.shadeSource} disabled={ro} max={300} onChange={(v) => upd({ shadeSource: v })} placeholder="e.g. mango tree on the east side" />
          </label>
        )}
        <label>
          Edge clearance
          <NumField value={s.clearanceMm} disabled={ro} step={50} onChange={(v) => upd({ clearanceMm: v })} unit="mm" placeholder={String(clearance)} />
        </label>
        {s.type === 'roof' && (
          <label className="check">
            <input type="checkbox" checked={s.typhoonExposed} disabled={ro} onChange={(e) => upd({ typhoonExposed: e.target.checked })} />
            Typhoon-exposed edges (500 mm)
          </label>
        )}
      </div>
      <p className={`survey-fit ${fit && fit.panels > 0 ? 'pass' : ''}`}>
        <strong>Panels that fit:</strong> {fitText(fit)}
        {s.measuredOn === 'plan' && s.type === 'roof' && s.tiltDeg && s.widthMm ? <small> · depth on the slope {(Math.round(s.widthMm / Math.cos((s.tiltDeg * Math.PI) / 180)) / 1000).toFixed(2)} m</small> : null}
      </p>
      {s.condition === 'poor' && <p className="note warn">Roof needs repair before panels go on. Note it in the quote.</p>}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- photos

interface PhotoBlockProps {
  title: string;
  section: PhotoSection;
  surfaceKey: string | null;
  photos: SurveyPhoto[];
  urls: Record<string, string>;
  canWork: boolean;
  canEdit: boolean;
  userId: string;
  busy: string | null;
  upload: (files: File[], caption: string | null) => void;
  remove: (p: SurveyPhoto) => void;
}

function PhotoBlock({ title, section, surfaceKey, photos, urls, canWork, canEdit, userId, busy, upload, remove }: PhotoBlockProps) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState('');
  const mine = photos.filter((x) => x.section === section && (surfaceKey == null ? true : x.surfaceKey === surfaceKey));
  const uploading = busy === `up:${section}:${surfaceKey ?? ''}`;
  const take = (list: FileList | null) => {
    const files = Array.from(list ?? []).slice(0, 10);
    if (!files.length) return;
    upload(files, caption || null);
    setCaption('');
  };
  return (
    <div className="survey-photos">
      <div>
        <strong>{title}</strong> <small className="muted">{PHOTO_HINT[section]}</small>
      </div>
      {mine.length > 0 && (
        <div className="install-photos">
          {mine.map((ph) => (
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
      {canWork && (
        <div className="row survey-photo-add">
          <input value={caption} maxLength={300} placeholder="Caption (optional)" onChange={(e) => setCaption(e.target.value)} />
          <button className="small" disabled={uploading} onClick={() => camera.current?.click()}>
            {uploading ? 'Uploading…' : 'Take photo'}
          </button>
          <button className="ghost small" disabled={uploading} onClick={() => gallery.current?.click()}>
            From gallery
          </button>
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              take(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={gallery}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              take(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- inputs

/** A number box that lets people type "1." or clear it; `scale` shows mm as metres. */
function NumField({ value, onChange, scale = 1, step, unit, disabled, placeholder }: { value: number | null; onChange: (v: number | null) => void; scale?: number; step?: number; unit?: string; disabled?: boolean; placeholder?: string }) {
  const shown = (v: number | null) => (v == null ? '' : String(Math.round((v / scale) * 1000) / 1000));
  const [text, setText] = useState(shown(value));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(shown(value));
    }
  }, [value]);
  return (
    <span className="num-unit">
      <input
        type="number"
        inputMode="decimal"
        step={step}
        min={0}
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.trim();
          const n = t === '' ? null : Number(t);
          if (n === null || (Number.isFinite(n) && n >= 0)) {
            const v = n === null ? null : Math.round(n * scale * 1000) / 1000;
            last.current = v;
            onChange(v);
          }
        }}
      />
      {unit && <span className="muted">{unit}</span>}
    </span>
  );
}

function TextField({ value, onChange, max, disabled, placeholder }: { value: string | null; onChange: (v: string | null) => void; max: number; disabled?: boolean; placeholder?: string }) {
  return <input value={value ?? ''} maxLength={max} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value || null)} />;
}

function TextArea({ value, onChange, max, disabled, placeholder }: { value: string | null; onChange: (v: string | null) => void; max: number; disabled?: boolean; placeholder?: string }) {
  return <textarea rows={3} value={value ?? ''} maxLength={max} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value || null)} />;
}

function Choice<T extends string>({ value, onChange, options, disabled }: { value: T | null; onChange: (v: T | null) => void; options: [T, string][]; disabled?: boolean }) {
  return (
    <Select value={value ?? ''} disabled={disabled} onChange={(e) => onChange((e.target.value || null) as T | null)}>
      <option value="">Pick…</option>
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </Select>
  );
}
