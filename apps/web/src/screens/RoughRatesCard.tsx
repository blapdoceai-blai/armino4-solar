import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NumberField } from '../NumberField';
import { peso } from '../format';
import { companyRoughRates, DEFAULT_ROUGH_RATES, roughRates, saveCompanyRoughRates, type RoughRates } from '../cloud/price-list';
import { roughRange } from '../rough-price';

/**
 * Company tab (migration 78, Billy 8 Dec 2026): the owner's own rates for the rough price range that Sizing,
 * Purchasing list and Quote show before a client's purchasing list is opened. Blank = the ARMINO4 default.
 */
export function RoughRatesCard({ db, companyId, isOwner }: { db: SupabaseClient; companyId: string; isOwner: boolean }) {
  const [def, setDef] = useState<RoughRates>(DEFAULT_ROUGH_RATES);
  const [own, setOwn] = useState<RoughRates | null>(null);
  const [d, setD] = useState<RoughRates>(DEFAULT_ROUGH_RATES);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    void Promise.all([roughRates(db), companyRoughRates(db, companyId)]).then(([dr, o]) => {
      setDef(dr);
      setOwn(o);
      setD(o ?? dr);
    });
  }, [db, companyId]);

  const shown = own ?? def;
  const same = (a: RoughRates, b: RoughRates) =>
    a.perKwpLow === b.perKwpLow && a.perKwpHigh === b.perKwpHigh && a.perBatteryKwhLow === b.perBatteryKwhLow && a.perBatteryKwhHigh === b.perBatteryKwhHigh;
  const changed = !same(d, shown);
  const bad = d.perKwpLow > d.perKwpHigh || d.perBatteryKwhLow > d.perBatteryKwhHigh || !(d.perKwpHigh > 0);
  const example = roughRange(10, 16, d);

  const run = async (next: RoughRates | null, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      if (!(await saveCompanyRoughRates(db, companyId, next))) throw new Error('Only the owner can change the price-range rates.');
      setOwn(next ? { ...next, own: true } : null);
      setD(next ?? def);
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const box = (label: string, k: keyof Omit<RoughRates, 'own'>, unit: string) => (
    <label>
      {label}
      <div className="with-unit">
        <NumberField min={0} step={1000} disabled={!isOwner || busy} value={d[k]} onChange={(v) => setD({ ...d, [k]: v })} />
        <span>{unit}</span>
      </div>
    </label>
  );

  return (
    <section className="card">
      <div className="row-between">
        <h2>Price range estimate</h2>
        <span className={`pill ${own ? 'pass' : ''}`}>{own ? 'Your own rates' : 'ARMINO4 default'}</span>
      </div>
      <p>
        Before a client's purchasing list is opened, Sizing, Purchasing list and Quote show a rough price range from these rates (installed price). It
        is always labelled an estimate and never uses supplier prices. Set your own to match your area and suppliers, or keep the ARMINO4 default.
      </p>
      <div className="grid4">
        {box('Per kWp of panels, low', 'perKwpLow', '₱/kWp')}
        {box('Per kWp of panels, high', 'perKwpHigh', '₱/kWp')}
        {box('Per kWh of battery, low', 'perBatteryKwhLow', '₱/kWh')}
        {box('Per kWh of battery, high', 'perBatteryKwhHigh', '₱/kWh')}
      </div>
      <p className="small">
        ARMINO4 default: {peso(def.perKwpLow)}–{peso(def.perKwpHigh)} per kWp and {peso(def.perBatteryKwhLow)}–{peso(def.perBatteryKwhHigh)} per kWh of
        battery.{example && !bad ? ` Example with these rates: 10 kWp with a 16 kWh battery = ${peso(example.low)} – ${peso(example.high)}.` : ''}
      </p>
      {bad && <div className="banner fail">Each low rate must be at most its high rate, and the per kWp high rate must be above zero.</div>}
      {isOwner && (
        <div className="row">
          <button className="primary" disabled={!changed || bad || busy} onClick={() => run(d, 'Saved. The price range now uses your rates.')}>
            Save my rates
          </button>
          <button className="ghost" disabled={!own || busy} onClick={() => run(null, 'Back to the ARMINO4 default rates.')}>
            Reset to default
          </button>
        </div>
      )}
      {msg && <div className={`banner ${msg.ok ? 'pass' : 'fail'}`}>{msg.text}</div>}
    </section>
  );
}
