/**
 * "Check the client's own equipment" (Billy 13 Dec 2026). When the installer can't get the recommended brands, they
 * type the panel, inverter and battery they can get. Each is found in the app's equipment (or added by typing its key
 * specs), the design runs again with them, and the app says whether the combination works, what to confirm, and the
 * closest fix. "Use this equipment" puts them in the option, where every safety check runs as usual.
 */
import { useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkOwnEquipment, type OptionLabel, type OwnEquipmentResult } from '@armino4/solar-engine';
import type { Computed } from '../compute';
import { designInput } from '../compute';
import { More } from '../More';
import { num, pct } from '../format';
import { BATTERIES, INVERTERS, PANELS, type ProjectState } from '../state';
import { equipmentName, matchEquipment, VERDICT_PILL, type Named, type OwnKind } from '../own-equipment';
import { TypeInEquipment } from './TypeInEquipment';
import { Select } from '../Select';

const KINDS: { kind: OwnKind; label: string; placeholder: string }[] = [
  { kind: 'panel', label: 'Panel', placeholder: 'e.g. Trina 650 W or JAM66D45-630' },
  { kind: 'inverter', label: 'Inverter', placeholder: 'e.g. Deye SUN-12K-SG01LP1' },
  { kind: 'battery', label: 'Battery', placeholder: 'e.g. Dyness PowerBrick Plus' },
];
const listOf = (k: OwnKind): Named[] => (k === 'panel' ? PANELS : k === 'inverter' ? INVERTERS : BATTERIES);
const OPTION_NAME = (l: OptionLabel) => (l === 'Near-zero' ? 'Near-zero bill' : l);

interface Props {
  p: ProjectState;
  c: Computed;
  compat: { inverterId: string; batteryId: string }[];
  set: (fn: (p: ProjectState) => ProjectState) => void;
  canEdit: boolean;
  /** Signed in: unlisted equipment can be added by typing (saved for the company). */
  cloud?: { db: SupabaseClient; companyId: string };
  /** After a product is added: load the prices and equipment again for this client. */
  reloadPrices?: () => Promise<void>;
}

export function OwnEquipmentCard({ p, c, compat, set, canEdit, cloud, reloadPrices }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<Record<OwnKind, string>>({ panel: '', inverter: '', battery: '' });
  const [picked, setPicked] = useState<Partial<Record<OwnKind, string>>>({});
  const [adding, setAdding] = useState<OwnKind | null>(null);
  const [label, setLabel] = useState<OptionLabel | null>(null);
  const [tick, setTick] = useState(0);
  const [used, setUsed] = useState<string | null>(null);
  const labels = c.options.map((v) => v.option.label);
  const target: OptionLabel = label && labels.includes(label) ? label : labels.includes(p.selectedOption) ? p.selectedOption : (labels[0] ?? 'Better');

  const find = <T extends Named>(k: OwnKind): T | undefined => (picked[k] ? (listOf(k).find((x) => x.id === picked[k]) as T | undefined) : undefined);
  const panel = find<(typeof PANELS)[number]>('panel');
  const inverter = find<(typeof INVERTERS)[number]>('inverter');
  const battery = find<(typeof BATTERIES)[number]>('battery');

  const result = useMemo((): { r?: OwnEquipmentResult; error?: string } => {
    if (!panel && !inverter && !battery) return {};
    try {
      return { r: checkOwnEquipment({ job: designInput(p, compat), label: target, own: { panel, inverter, battery }, batteries: BATTERIES }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    // `tick`: the equipment lists changed after a product was added.
  }, [p, compat, target, panel, inverter, battery, tick, c]);

  const pick = (k: OwnKind, id: string | undefined) => {
    setPicked((x) => ({ ...x, [k]: id }));
    setUsed(null);
    if (id) setAdding(null);
  };
  const useInDesign = () => {
    set((s) => ({
      ...s,
      selectedOption: target,
      optionPicks: {
        ...s.optionPicks,
        [target]: {
          ...s.optionPicks?.[target],
          ...(panel ? { panelId: panel.id } : {}),
          ...(inverter ? { inverterId: inverter.id } : {}),
          ...(battery ? { batteryId: battery.id } : {}),
        },
      },
    }));
    setUsed(`${OPTION_NAME(target)} now uses this equipment. Its safety checks, purchasing list and quote follow it.`);
  };

  if (!open)
    return (
      <section className="card row-between own-equipment">
        <More label="Client can't get these brands?">
          Type the panel, inverter and battery you can actually get. The app runs this client's design with them and tells you if they work
          together: string voltages, MPPT range and current, inverter size, phase, battery voltage and the battery compatibility list.
        </More>
        <button className="small" onClick={() => setOpen(true)}>
          Check own equipment
        </button>
      </section>
    );

  const r = result.r;
  const pill = r ? VERDICT_PILL[r.verdict] : null;
  return (
    <section className="card own-equipment">
      <div className="row-between">
        <h2>Check the client&rsquo;s own equipment</h2>
        <button className="link small" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Type only what you can&rsquo;t get from the recommendation; the rest stays as the app picked it.
      </p>

      <div className="own-rows">
        {KINDS.map(({ kind, label: name, placeholder }) => {
          const chosen = find(kind);
          const matches = chosen ? [] : matchEquipment(text[kind], listOf(kind));
          const typed = text[kind].trim().length > 1;
          return (
            <div key={kind} className="own-row">
              <strong>{name}</strong>
              {chosen ? (
                <div className="own-picked">
                  <span>{equipmentName(chosen)}</span>
                  {chosen.specsUnverified && <span className="pill warn">Specs not checked</span>}
                  <button className="link small" onClick={() => pick(kind, undefined)}>
                    Change
                  </button>
                </div>
              ) : (
                <>
                  <input
                    aria-label={`${name} brand and model`}
                    value={text[kind]}
                    maxLength={100}
                    placeholder={placeholder}
                    onChange={(e) => {
                      setText((t) => ({ ...t, [kind]: e.target.value }));
                      if (adding === kind) setAdding(null);
                    }}
                  />
                  {matches.length > 0 && (
                    <ul className="own-matches">
                      {matches.map((m) => (
                        <li key={m.id}>
                          <span>{equipmentName(m)}</span>
                          {m.specsUnverified && <span className="pill warn small">Specs not checked</span>}
                          <button className="primary small" onClick={() => pick(kind, m.id)}>
                            Use
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {typed && matches.length === 0 && adding !== kind && (
                    <p className="small own-missing">
                      Not in the app yet.{' '}
                      {cloud && canEdit ? (
                        <button className="link" onClick={() => setAdding(kind)}>
                          Add it with its key specs
                        </button>
                      ) : (
                        'Ask the owner, engineer or sales to add it with its key specs.'
                      )}{' '}
                      The checks need its numbers from the nameplate or datasheet.
                    </p>
                  )}
                  {adding === kind && cloud && (
                    <TypeInEquipment
                      key={`${kind}:${text[kind]}`}
                      db={cloud.db}
                      companyId={cloud.companyId}
                      embedded
                      start={{ kind, query: text[kind] }}
                      onSaved={async () => {
                        await reloadPrices?.();
                        setTick((t) => t + 1);
                        const m = matchEquipment(text[kind], listOf(kind))[0];
                        if (m) pick(kind, m.id);
                      }}
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      {labels.length > 1 && (
        <label className="own-option small">
          Check against{' '}
          <Select value={target} onChange={(e) => setLabel(e.target.value as OptionLabel)}>
            {labels.map((l) => (
              <option key={l} value={l}>
                {OPTION_NAME(l)}
              </option>
            ))}
          </Select>
        </label>
      )}

      {result.error && <div className="banner fail small">Could not check: {result.error}</div>}
      {r && pill && (
        <div className="own-result">
          <div className={`banner ${pill.cls}`}>
            <span className={`pill ${pill.cls}`}>{pill.text}</span> <strong>{r.headline}</strong>
          </div>
          <p className="small muted">
            {OPTION_NAME(target)} with this equipment: {r.option.production.panels} × {r.option.panel.watts} W = {num(r.option.production.kWp, 2)} kWp on the{' '}
            {equipmentName(r.option.inverter)}, {r.option.batteryCount} × {equipmentName(r.option.battery)} ({num(r.option.batteryKwh, 1)} kWh), about{' '}
            {pct(r.option.offset)} of the bill.
          </p>
          <ul className="own-findings">
            {r.findings.map((f, i) => (
              <li key={i} className={f.level}>
                <span className={`pill ${f.level === 'ok' ? 'pass' : f.level}`}>{f.level === 'ok' ? 'OK' : f.level === 'warn' ? 'Check' : 'Red'}</span>
                <div>
                  {f.text}
                  {f.fix && <div className="small muted">{f.fix}</div>}
                  {f.use && (
                    <button className="small" onClick={() => pick(f.use!.kind, f.use!.id)}>
                      Try the {f.use.name}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {canEdit && r.verdict !== 'no' && (
            <div className="row" style={{ marginTop: 8 }}>
              <button className="primary small" onClick={useInDesign}>
                Use this equipment for {OPTION_NAME(target)}
              </button>
            </div>
          )}
          {r.verdict === 'no' && <p className="small muted">Fix the red points first; the design keeps the app&rsquo;s equipment until then.</p>}
          {used && <div className="banner pass small">{used}</div>}
        </div>
      )}
    </section>
  );
}
