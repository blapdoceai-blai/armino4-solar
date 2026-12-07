import type { Assumptions, InverterSpec, PanelSpec, StringDef, Surface } from './types.js';

/** Design DC voltage limit = min(max DC V, standby V). */
export function designDcLimitV(inv: InverterSpec): number {
  return inv.standbyDcV != null ? Math.min(inv.maxDcV, inv.standbyDcV) : inv.maxDcV;
}

export function stringVocCold(series: number, panel: PanelSpec, a: Assumptions): number {
  return series * panel.vocV * a.coldVocFactor;
}

export function hotVmpFactor(panel: PanelSpec, a: Assumptions): number {
  const coeff = panel.tempCoeffVmpPct ?? panel.tempCoeffPmaxPct ?? -0.3;
  return 1 + (coeff / 100) * (a.hotCellTempC - 25);
}

export function stringVmpHot(series: number, panel: PanelSpec, a: Assumptions): number {
  return series * panel.vmpV * hotVmpFactor(panel, a);
}

/** Largest series count whose cold Voc stays under the design limit (doc 02 §4). */
export function maxSeries(panel: PanelSpec, inv: InverterSpec, a: Assumptions): number {
  return Math.floor((designDcLimitV(inv) - 1e-9) / (panel.vocV * a.coldVocFactor));
}

/** Smallest series count whose hot Vmp clears MPPT min with margin. */
export function minSeries(panel: PanelSpec, inv: InverterSpec, a: Assumptions): number {
  const need = inv.mpptRangeV[0] * (1 + a.mpptMinMargin);
  return Math.max(1, Math.ceil(need / (panel.vmpV * hotVmpFactor(panel, a))));
}

/** Inputs and current limits of one MPPT (1-based), from `mppts` when the trackers differ. */
export function mpptLimits(inv: InverterSpec, mppt: number): { inputs: number; maxInputCurrentA: number; maxIscA: number } {
  const o = inv.mppts?.[mppt - 1];
  return {
    inputs: o?.inputs ?? inv.inputsPerMppt,
    maxInputCurrentA: o?.maxInputCurrentA ?? inv.maxInputCurrentPerMpptA,
    maxIscA: o?.maxIscA ?? inv.maxIscPerMpptA,
  };
}

/** Total string inputs on the inverter. */
export function totalInputs(inv: InverterSpec): number {
  let n = 0;
  for (let m = 1; m <= inv.mpptCount; m++) n += mpptLimits(inv, m).inputs;
  return n;
}

export interface MpptSummary {
  mppt: number;
  strings: StringDef[];
  vocColdV: number; // highest string on this MPPT
  vmpHotV: number; // lowest string on this MPPT
  iscTotalA: number;
  impTotalA: number;
  perInput: { input: number; strings: number; iscA: number; impA: number }[];
  surfaceIds: string[];
}

export function summariseMppts(strings: StringDef[], panel: PanelSpec, a: Assumptions): MpptSummary[] {
  const mppts = [...new Set(strings.map((s) => s.mppt))].sort((x, y) => x - y);
  return mppts.map((m) => {
    const ss = strings.filter((s) => s.mppt === m);
    const inputs = [...new Set(ss.map((s) => s.input))].sort((x, y) => x - y);
    return {
      mppt: m,
      strings: ss,
      vocColdV: Math.max(...ss.map((s) => stringVocCold(s.series, panel, a))),
      vmpHotV: Math.min(...ss.map((s) => stringVmpHot(s.series, panel, a))),
      iscTotalA: ss.length * panel.iscA,
      impTotalA: ss.length * panel.impA,
      perInput: inputs.map((i) => {
        const n = ss.filter((s) => s.input === i).length;
        return { input: i, strings: n, iscA: n * panel.iscA, impA: n * panel.impA };
      }),
      surfaceIds: [...new Set(ss.flatMap((s) => [s.surfaceId, ...(s.alsoSurfaceIds ?? [])]))],
    };
  });
}

/** Two surfaces may share an MPPT only with the same orientation factor and the same (or not-yet-known) direction. */
export function sameOrientation(x: Surface, y: Surface): boolean {
  if (x.orientationFactor !== y.orientationFactor) return false;
  return x.direction === y.direction || x.direction === 'unknown' || y.direction === 'unknown';
}

/** Ways to split n panels into k equal strings within [nMin, nMax], fewest strings first. */
export function equalSplits(n: number, nMin: number, nMax: number): { k: number; len: number }[] {
  const out: { k: number; len: number }[] = [];
  for (let k = 1; k <= n; k++) if (n % k === 0 && n / k >= nMin && n / k <= nMax) out.push({ k, len: n / k });
  return out;
}

interface MpptSlot {
  mppt: number;
  surfaces: Surface[];
  len: number | null;
  used: number;
}

/**
 * Allocates strings to MPPT inputs following doc 02 §4:
 * equal-length strings on each MPPT, one string per input (no combiner paralleling),
 * a surface shares an MPPT only with a same-orientation surface and the same string length.
 * Equal lengths across the whole surface are tried first; different MPPTs may take different
 * lengths when that places more panels (2026-12-06).
 */
export class StringAllocator {
  readonly nMin: number;
  readonly nMax: number;
  private slots: MpptSlot[];
  readonly strings: StringDef[] = [];

  constructor(
    private panel: PanelSpec,
    private inv: InverterSpec,
    private a: Assumptions,
  ) {
    this.nMin = minSeries(panel, inv, a);
    this.nMax = maxSeries(panel, inv, a);
    this.slots = Array.from({ length: inv.mpptCount }, (_, i) => ({ mppt: i + 1, surfaces: [], len: null, used: 0 }));
  }

  /**
   * Where n panels of this surface could go, or null. Does not commit.
   * One MPPT if possible; otherwise a large surface spreads its equal strings over several MPPTs
   * (each string still on its own input, each MPPT holding one string length and one orientation).
   */
  fit(surface: Surface, n: number): { len: number; parts: { mppt: number; k: number; len?: number }[] } | null {
    // Per-tracker limits: most inverters have identical MPPTs; Deye SG06LP1-CM3 has one 36 A / 2-input
    // tracker and 18 A / 1-input ones (datasheet 2026-07-06).
    const cap = (s: MpptSlot) => mpptLimits(this.inv, s.mppt).inputs;
    const maxA = (s: MpptSlot) => mpptLimits(this.inv, s.mppt).maxInputCurrentA;
    const compatible = (s: MpptSlot, len: number) =>
      s.used === 0 || (s.len === len && s.used < cap(s) && s.surfaces.every((x) => sameOrientation(x, surface)));
    const splits = equalSplits(n, this.nMin, this.nMax);
    // Strings that together exceed one MPPT's operating current would be clipped there; spread them
    // over free MPPTs instead when the inverter has them (Deye SG01LP1: 3 × 26 A, 2026-11-30).
    const clipped = (s: MpptSlot, k: number) => (s.used + k) * this.panel.impA > maxA(s);
    let fallback: { len: number; parts: { mppt: number; k: number; len?: number }[] } | null = null;
    for (const { k, len } of splits) {
      // prefer an empty MPPT (the smallest one that carries the strings unclipped), then a compatible partly-used one
      const empties = this.slots.filter((s) => s.used === 0 && k <= cap(s));
      const empty = [...empties].sort((x, y) => cap(x) - cap(y) || maxA(x) - maxA(y)).find((s) => !clipped(s, k)) ?? empties[0];
      if (empty) {
        if (!clipped(empty, k)) return { len, parts: [{ mppt: empty.mppt, k }] };
        fallback ??= { len, parts: [{ mppt: empty.mppt, k }] };
        continue;
      }
      const shared = this.slots.find((s) => s.used > 0 && s.len === len && s.used + k <= cap(s) && s.surfaces.every((x) => sameOrientation(x, surface)));
      if (shared) {
        if (!clipped(shared, k)) return { len, parts: [{ mppt: shared.mppt, k }] };
        fallback ??= { len, parts: [{ mppt: shared.mppt, k }] };
      }
    }
    // Spread a large surface: first up to what each MPPT carries without clipping (at least one
    // string each), then top up to the input count. 3 strings on a 3-MPPT Deye go 1+1+1, not 2+1.
    const limit = (s: MpptSlot) => Math.max(1, Math.min(cap(s), Math.floor(maxA(s) / this.panel.impA)));
    for (const { k, len } of splits) {
      const take = new Map<number, number>();
      let left = k;
      const order = [...this.slots.filter((s) => s.used === 0), ...this.slots.filter((s) => s.used > 0)].filter((s) => compatible(s, len));
      for (const room of [(s: MpptSlot) => Math.max(0, limit(s) - s.used), (s: MpptSlot) => cap(s) - s.used]) {
        for (const s of order) {
          if (left === 0) break;
          const n = Math.min(left, room(s) - (take.get(s.mppt) ?? 0));
          if (n > 0) {
            take.set(s.mppt, (take.get(s.mppt) ?? 0) + n);
            left -= n;
          }
        }
      }
      const parts = [...take].map(([mppt, n]) => ({ mppt, k: n }));
      const clippedParts = parts.filter((x) => clipped(this.slots[x.mppt - 1]!, x.k)).length;
      if (left === 0 && parts.length > 1 && (!fallback || clippedParts === 0)) return { len, parts };
    }
    // Doc 02 §4 asks for identical lengths only for strings in parallel on ONE MPPT: each MPPT tracks
    // on its own, so different MPPTs may take different lengths (Billy 2026-12-06: 22 JinKo 650 = 2 × 8
    // on MPPT 1 + 1 × 6 on MPPT 2, where equal strings stopped at 21).
    return this.mixedFit(surface, n, clipped) ?? fallback;
  }

  /** n panels as strings of different lengths on different MPPTs (one length per MPPT); fewest strings first. */
  private mixedFit(
    surface: Surface,
    n: number,
    clipped: (s: MpptSlot, k: number) => boolean,
  ): { len: number; parts: { mppt: number; k: number; len: number }[] } | null {
    const usable = this.slots.filter((s) => s.used === 0 || (s.used < mpptLimits(this.inv, s.mppt).inputs && s.surfaces.every((x) => sameOrientation(x, surface))));
    type Part = { mppt: number; k: number; len: number };
    let best: { parts: Part[]; score: number[] } | null = null;
    const better = (a: number[], b: number[]) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
      return false;
    };
    const walk = (i: number, left: number, parts: Part[]) => {
      if (left === 0) {
        if (parts.length < 2 || new Set(parts.map((p) => p.len)).size < 2) return;
        const strings = parts.reduce((t, p) => t + p.k, 0);
        const clips = parts.filter((p) => clipped(this.slots[p.mppt - 1]!, p.k)).length;
        // Unclipped first, then fewest strings, fewest MPPTs, then the most even lengths (smallest spread, longest shortest string).
        const lens = parts.map((p) => p.len);
        const score = [clips, strings, parts.length, Math.max(...lens) - Math.min(...lens), -Math.min(...lens)];
        if (!best || better(score, best.score)) best = { parts: [...parts], score };
        return;
      }
      if (i >= usable.length) return;
      walk(i + 1, left, parts);
      const s = usable[i]!;
      const room = mpptLimits(this.inv, s.mppt).inputs - s.used;
      const lens = s.used > 0 && s.len != null ? [s.len] : Array.from({ length: this.nMax - this.nMin + 1 }, (_, j) => this.nMin + j);
      for (const len of lens)
        for (let k = 1; k <= room && k * len <= left; k++) walk(i + 1, left - k * len, [...parts, { mppt: s.mppt, k, len }]);
    };
    if (this.nMin <= this.nMax) walk(0, n, []);
    const found = best as { parts: Part[] } | null;
    return found ? { len: Math.max(...found.parts.map((p) => p.len)), parts: found.parts } : null;
  }

  /** An MPPT is free, or one already holds only panels facing the same way and has an input left. */
  hasRoomFor(surface: Surface): boolean {
    return this.slots.some((s) => s.used === 0 || (s.used < mpptLimits(this.inv, s.mppt).inputs && s.surfaces.every((x) => sameOrientation(x, surface))));
  }

  place(surface: Surface, n: number): boolean {
    const f = this.fit(surface, n);
    if (!f) return false;
    for (const part of f.parts) {
      const slot = this.slots[part.mppt - 1]!;
      const len = part.len ?? f.len;
      for (let i = 0; i < part.k; i++) {
        slot.used += 1;
        this.strings.push({ surfaceId: surface.id, series: len, mppt: part.mppt, input: slot.used });
      }
      slot.len = len;
      slot.surfaces.push(surface);
    }
    return true;
  }
}

/** Proposes strings for fixed panel counts. Panels that cannot be strung validly are returned as `unstrung`. */
export function proposeStrings(
  arrays: { surfaceId: string; panels: number }[],
  surfaces: Surface[],
  panel: PanelSpec,
  inv: InverterSpec,
  a: Assumptions,
): { strings: StringDef[]; unstrung: { surfaceId: string; panels: number }[] } {
  const alloc = new StringAllocator(panel, inv, a);
  const unstrung: { surfaceId: string; panels: number }[] = [];
  const ordered = [...arrays]
    .filter((x) => x.panels > 0)
    .map((x) => ({ ...x, s: surfaces.find((s) => s.id === x.surfaceId) }))
    .sort((x, y) => y.panels * (y.s?.orientationFactor ?? 0) - x.panels * (x.s?.orientationFactor ?? 0));
  for (const arr of ordered) {
    if (!arr.s) throw new Error(`Unknown surface ${arr.surfaceId}`);
    if (!alloc.place(arr.s, arr.panels)) unstrung.push({ surfaceId: arr.surfaceId, panels: arr.panels });
  }
  return { strings: alloc.strings, unstrung };
}
