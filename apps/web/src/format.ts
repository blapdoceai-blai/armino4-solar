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
