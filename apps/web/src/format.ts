const php = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });
const php2 = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const peso = (x: number) => php.format(x);
export const peso2 = (x: number) => php2.format(x);
export const num = (x: number, d = 1) => x.toLocaleString('en-PH', { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (x: number) => `${Math.round(x * 100)}%`;

/** "23:10" → "11:10 pm" */
export function clock12(hhmm: string | null): string {
  if (!hhmm) return 'lasts the night';
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Panel groups (strings) per surface and where they land, e.g. "Surface 1: 4 groups of 7 → MPPT 1 (PV1, PV2), MPPT 2 (PV3, PV4)". */
export function wiringText(
  strings: { surfaceId: string; series: number; mppt: number; input: number }[],
  surfaces: { id: string; name: string }[],
  inputsPerMppt: number | number[] = 2,
): string[] {
  // PV input number on the inverter label: inputs of the MPPTs before this one, plus this input.
  const before = (mppt: number) => {
    let n = 0;
    for (let m = 1; m < mppt; m++) n += Array.isArray(inputsPerMppt) ? (inputsPerMppt[m - 1] ?? 1) : inputsPerMppt;
    return n;
  };
  const bySurface = new Map<string, typeof strings>();
  for (const s of strings) bySurface.set(s.surfaceId, [...(bySurface.get(s.surfaceId) ?? []), s]);
  return [...bySurface.entries()].map(([id, ss]) => {
    const name = surfaces.find((x) => x.id === id)?.name ?? id;
    const lens = [...new Set(ss.map((x) => x.series))];
    const byMppt = new Map<number, number[]>();
    for (const s of ss) byMppt.set(s.mppt, [...(byMppt.get(s.mppt) ?? []), before(s.mppt) + s.input]);
    const where = [...byMppt.entries()].map(([m, pv]) => `MPPT ${m} (${pv.map((x) => `PV${x}`).join(', ')})`).join(', ');
    const n = ss.length;
    if (lens.length === 1) return `${name}: ${n} group${n > 1 ? 's' : ''} of ${lens[0]} panels in series → ${where}`;
    // Different lengths on different MPPTs (2026-12-06): say which length goes where.
    const parts = [...byMppt.entries()].map(([m, pv]) => {
      const len = ss.find((x) => x.mppt === m)!.series;
      return `${pv.length} group${pv.length > 1 ? 's' : ''} of ${len} → MPPT ${m} (${pv.map((x) => `PV${x}`).join(', ')})`;
    });
    return `${name}: ${parts.join('; ')} (panels in series)`;
  });
}
