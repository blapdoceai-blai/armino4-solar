/**
 * Tiny SVG builder for the permit drawing sheets. Units are millimetres on an A4 landscape page
 * (297 × 210), so a sheet prints 1:1 with `@page { size: A4 landscape }`.
 */

export const PAGE_W = 297;
export const PAGE_H = 210;

export const esc = (s: string | number) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Rounded number for labels: 1 decimal under 100, whole numbers above. */
export const n1 = (x: number) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString('en-US') : (Math.round(x * 10) / 10).toString());
export const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
/** Wire size the way PH drawings write it: 8.0 mm², 14 mm², 5.5 mm². */
export const mm2 = (x: number) => `${Number.isInteger(x) && x < 10 ? x.toFixed(1) : x} mm²`;

export interface Style {
  stroke?: string;
  fill?: string;
  width?: number;
  dash?: string;
}

export interface TextStyle {
  size?: number;
  anchor?: 'start' | 'middle' | 'end';
  weight?: 'normal' | 'bold';
  fill?: string;
  italic?: boolean;
}

/** Average glyph width as a share of the font size (Helvetica/Arial, mixed text). */
const CHAR_W = 0.5;

/** Splits text into lines that fit `widthMm` at `size`. */
export function wrap(text: string, widthMm: number, size: number): string[] {
  const max = Math.max(8, Math.floor(widthMm / (size * CHAR_W)));
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word;
      else if (line.length + 1 + word.length <= max) line += ` ${word}`;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export class Svg {
  private parts: string[] = [];

  raw(s: string): this {
    this.parts.push(s);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, s: Style = {}, rx = 0): this {
    return this.raw(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${rx}"` : ''} fill="${s.fill ?? 'none'}" stroke="${s.stroke ?? '#000'}" stroke-width="${s.width ?? 0.25}"${dash(s)}/>`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, s: Style = {}): this {
    return this.raw(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${s.stroke ?? '#000'}" stroke-width="${s.width ?? 0.25}"${dash(s)}/>`);
  }

  /** Orthogonal polyline through the points. */
  path(points: [number, number][], s: Style = {}): this {
    const d = points.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join(' ');
    return this.raw(`<path d="${d}" fill="none" stroke="${s.stroke ?? '#000'}" stroke-width="${s.width ?? 0.25}"${dash(s)}/>`);
  }

  circle(cx: number, cy: number, r: number, s: Style = {}): this {
    return this.raw(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${s.fill ?? 'none'}" stroke="${s.stroke ?? '#000'}" stroke-width="${s.width ?? 0.25}"/>`);
  }

  text(x: number, y: number, t: string, ts: TextStyle = {}): this {
    return this.raw(
      `<text x="${f(x)}" y="${f(y)}" font-size="${ts.size ?? 2.2}"${ts.anchor && ts.anchor !== 'start' ? ` text-anchor="${ts.anchor}"` : ''}${
        ts.weight === 'bold' ? ' font-weight="bold"' : ''
      }${ts.italic ? ' font-style="italic"' : ''} fill="${ts.fill ?? '#000'}">${esc(t)}</text>`,
    );
  }

  /** Several centred or left-aligned lines; returns the y below the last line. */
  lines(x: number, y: number, ls: string[], ts: TextStyle = {}, lead = 1.3): number {
    const size = ts.size ?? 2.2;
    ls.forEach((l, i) => this.text(x, y + i * size * lead, l, ts));
    return y + ls.length * size * lead;
  }

  /** Wrapped paragraph; returns the y below it. */
  para(x: number, y: number, widthMm: number, t: string, ts: TextStyle = {}, lead = 1.3): number {
    return this.lines(x, y, wrap(t, widthMm, ts.size ?? 2.2), ts, lead);
  }

  /** A labelled box with centred lines; the first line bold. */
  box(x: number, y: number, w: number, h: number, ls: string[], s: Style = {}, size = 2): this {
    this.rect(x, y, w, h, { fill: '#fff', ...s });
    const top = y + h / 2 - ((ls.length - 1) * size * 1.3) / 2 + size * 0.35;
    ls.forEach((l, i) => this.text(x + w / 2, top + i * size * 1.3, l, { size, anchor: 'middle', weight: i === 0 ? 'bold' : 'normal' }));
    return this;
  }

  /** An image fitted inside the box, right-aligned and centred vertically (logos). */
  image(x: number, y: number, w: number, h: number, href: string): this {
    return this.raw(`<image x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" href="${esc(href)}" preserveAspectRatio="xMaxYMid meet"/>`);
  }

  /** Earth symbol hanging below (x, y). */
  earth(x: number, y: number, color = '#2e7d32'): this {
    this.line(x, y, x, y + 2, { stroke: color });
    this.line(x - 2, y + 2, x + 2, y + 2, { stroke: color });
    this.line(x - 1.3, y + 2.8, x + 1.3, y + 2.8, { stroke: color });
    return this.line(x - 0.6, y + 3.6, x + 0.6, y + 3.6, { stroke: color });
  }

  toString(): string {
    return this.parts.join('');
  }
}

const f = (x: number) => (Math.round(x * 100) / 100).toString();
const dash = (s: Style) => (s.dash ? ` stroke-dasharray="${s.dash}"` : '');

export const COLORS = {
  pos: '#c62828',
  neg: '#000',
  earth: '#2e7d32',
  comms: '#1565c0',
  ac: '#5e35b1',
  electrode: '#a0522d',
  muted: '#555',
  disclaimer: '#b00020',
  hold: '#fff8e1',
};

/** Fill and stroke per MPPT (1-based), cycling. */
export const MPPT_COLORS: { fill: string; stroke: string }[] = [
  { fill: '#dbe8f7', stroke: '#1565c0' },
  { fill: '#f9e7c8', stroke: '#c77700' },
  { fill: '#f6d5d5', stroke: '#b71c1c' },
  { fill: '#dcefd9', stroke: '#2e7d32' },
  { fill: '#e6dcf3', stroke: '#5e35b1' },
  { fill: '#d6f0f0', stroke: '#00796b' },
];
export const mpptColor = (mppt: number) => MPPT_COLORS[(mppt - 1) % MPPT_COLORS.length]!;
export const mpptLetter = (mppt: number) => String.fromCharCode(64 + mppt);
