import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_RUNS, drawingSet, drawingSetHtml, type DrawingSetInput } from '@armino4/solar-engine';
import type { Computed, OptionView } from '../compute';
import type { DrawingInfo, ProjectState } from '../state';
import { printHtml } from '../print';

interface Props {
  p: ProjectState;
  c: Computed;
  v: OptionView;
  set: (fn: (s: ProjectState) => ProjectState) => void;
  goto: (tab: 'checks') => void;
  companyName?: string;
  /** Company logo (public link), printed in the sheet header. */
  logoUrl?: string;
  canEdit: boolean;
  /** Cloud only: fills the site address from the client record the first time. */
  cloud?: { db: SupabaseClient; clientId: string };
}

const today = () => new Date().toISOString().slice(0, 10);

/** The project's drawing settings with defaults filled in. */
export function drawingInfo(p: ProjectState): Required<DrawingInfo> {
  const d = p.drawing ?? {};
  return {
    siteAddress: d.siteAddress ?? '',
    revision: d.revision || 'A',
    date: d.date || today(),
    pvStringM: d.pvStringM ?? DEFAULT_RUNS.pvStringM,
    batteryM: d.batteryM ?? DEFAULT_RUNS.batteryM,
    acM: d.acM ?? DEFAULT_RUNS.acM,
  };
}

/** Engine input for the permit set of one option, from what the screens already show. */
export function drawingInput(p: ProjectState, c: Computed, v: OptionView, companyName?: string, logoUrl?: string): DrawingSetInput {
  const d = drawingInfo(p);
  const overrides: DrawingSetInput['overrides'] = {};
  for (const ch of v.checks) if (ch.override) overrides[ch.code] = { by: ch.override.by, reason: ch.override.reason };
  return {
    option: v.option,
    panel: v.option.panel,
    battery: v.option.battery,
    surfaces: p.surfaces,
    supplyPhase: p.supplyPhase,
    project: { clientName: p.clientName, siteAddress: d.siteAddress, companyName, logoUrl, revision: d.revision, date: d.date },
    runs: { pvStringM: d.pvStringM, batteryM: d.batteryM, acM: d.acM },
    overrides,
  };
}

/**
 * Phase 2 (doc 05): the permit drawing set E-1 … E-7 for the selected option, drawn from the same
 * design as the purchasing list. Printed from the browser as A4 landscape PDF pages.
 */
export function DrawingsScreen({ p, c, v, set, goto, companyName, logoUrl, canEdit, cloud }: Props) {
  const d = drawingInfo(p);
  const input = useMemo(() => drawingInput(p, c, v, companyName, logoUrl), [p, c, v, companyName, logoUrl]);
  const sheets = useMemo(() => drawingSet(input), [input]);
  const [open, setOpen] = useState(0);

  useEffect(() => {
    if (!cloud || p.drawing?.siteAddress !== undefined) return;
    let live = true;
    cloud.db
      .from('clients')
      .select('address')
      .eq('id', cloud.clientId)
      .single()
      .then(({ data }) => {
        const address = (data as { address: string | null } | null)?.address;
        if (live && address) set((s) => (s.drawing?.siteAddress === undefined ? { ...s, drawing: { ...s.drawing, siteAddress: address } } : s));
      });
    return () => {
      live = false;
    };
  }, [cloud?.clientId]);

  const edit = (patch: Partial<DrawingInfo>) => set((s) => ({ ...s, drawing: { ...s.drawing, ...patch } }));
  const num = (x: string, fallback: number) => {
    const n = Number(x);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const blocking = v.checks.filter((x) => x.blocking);

  return (
    <div className="stack">
      {blocking.length > 0 && (
        <div className="banner fail">
          This option has {blocking.length} red safety check{blocking.length > 1 ? 's' : ''} without an engineer override, so every sheet is stamped
          “NOT FOR PERMIT”.{' '}
          <button className="link" onClick={() => goto('checks')}>
            See checks
          </button>
        </div>
      )}
      {c.preliminary && <div className="banner warn">These drawings use the bill-only design on an ideal roof. Add the client’s surfaces first.</div>}
      <section className="card">
        <div className="row-between">
          <h2>Permit drawings · {v.option.label}</h2>
          <button
            className="primary small"
            title="Opens the print dialog: choose Save as PDF. A4 landscape, one sheet per page."
            onClick={() => printHtml(drawingSetHtml(input))}
          >
            Print / save as PDF (7 sheets)
          </button>
        </div>
        <p className="muted">
          Sheets E-1 to E-7 (doc 05) for this option: notes and equipment, panel layout, PV strings, battery, AC single-line, earthing, and the load schedule with
          voltage drop. Every number comes from the design and the datasheets. Each sheet has a PEE seal box and must be signed and sealed by a licensed PEE before
          permit submission.
        </p>
        <div className="grid3">
          <label>
            Site address
            <input value={d.siteAddress} disabled={!canEdit} placeholder="Street, barangay, city" onChange={(e) => edit({ siteAddress: e.target.value })} />
          </label>
          <label>
            Revision
            <input value={d.revision} disabled={!canEdit} maxLength={3} onChange={(e) => edit({ revision: e.target.value.toUpperCase() })} />
          </label>
          <label>
            Issue date
            <input type="date" value={d.date} disabled={!canEdit} onChange={(e) => edit({ date: e.target.value })} />
          </label>
        </div>
        <div className="grid3" style={{ marginTop: 12 }}>
          <label>
            PV string run, m (one way)
            <input type="number" min={1} step={1} value={d.pvStringM} disabled={!canEdit} onChange={(e) => edit({ pvStringM: num(e.target.value, DEFAULT_RUNS.pvStringM) })} />
          </label>
          <label>
            Battery to inverter, m
            <input type="number" min={0.5} step={0.5} value={d.batteryM} disabled={!canEdit} onChange={(e) => edit({ batteryM: num(e.target.value, DEFAULT_RUNS.batteryM) })} />
          </label>
          <label>
            Inverter to panels (AC), m
            <input type="number" min={1} step={1} value={d.acM} disabled={!canEdit} onChange={(e) => edit({ acM: num(e.target.value, DEFAULT_RUNS.acM) })} />
          </label>
        </div>
        <small className="muted">Lengths feed the voltage-drop table on E-7. They are estimates until measured on site.</small>
      </section>

      <section className="card">
        <div className="sheet-tabs" role="group" aria-label="Sheets">
          {sheets.map((s, k) => (
            <button key={s.number} className={k === open ? 'primary small' : 'ghost small'} onClick={() => setOpen(k)} title={s.title}>
              {s.number}
            </button>
          ))}
          <span className="muted">{sheets[open]?.title}</span>
        </div>
        {/* SVG is generated by the engine; every text value in it is escaped. */}
        <div className="sheet-preview" dangerouslySetInnerHTML={{ __html: sheets[open]?.svg ?? '' }} />
      </section>
    </div>
  );
}
