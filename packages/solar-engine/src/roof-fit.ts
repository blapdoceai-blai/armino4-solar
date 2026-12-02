/**
 * Panels that fit a measured rectangle (doc 02 §7, site survey 2026-12-02).
 *
 * Doc 02 §7: 20 mm gaps between panels, 300 mm edge clearance (500 mm on typhoon-exposed edges),
 * portrait and landscape rows, maximise the count. The full polygon layout is Phase 2 (module 2);
 * the site survey measures each roof, wall or carport as a rectangle on site, so this fits portrait
 * rows first and fills the depth left over with landscape rows, trying every split.
 *
 * Length = along the eave (or along the wall / carport beam). Width = up the slope from eave to
 * ridge (or the wall's height). Both measured on the surface itself, not on plan.
 */

export const FIT_GAP_MM = 20;
export const FIT_CLEARANCE_MM = 300;
export const FIT_TYPHOON_CLEARANCE_MM = 500;

export interface RectFitInput {
  lengthMm: number;
  widthMm: number;
  /** Panel long side, mm (datasheet). */
  panelLengthMm: number;
  /** Panel short side, mm (datasheet). */
  panelWidthMm: number;
  /** Edge clearance on every side, mm (default 300; 500 for typhoon-exposed edges). */
  clearanceMm?: number;
  /** Gap between panels, mm (default 20). */
  gapMm?: number;
}

export interface RectFit {
  panels: number;
  /** Rows with the panel's long side up the slope. */
  portraitRows: number;
  perPortraitRow: number;
  /** Rows with the panel's long side along the eave, in the depth the portrait rows leave. */
  landscapeRows: number;
  perLandscapeRow: number;
  /** The longest row, for the rail and clamp counts (Setup "Panels per row"). */
  panelsPerRow: number;
  /** Usable rectangle after the edge clearance, mm. */
  usableLengthMm: number;
  usableWidthMm: number;
}

const count = (space: number, size: number, gap: number) => (space < size ? 0 : Math.floor((space + gap) / (size + gap) + 1e-9));

export function fitRectangle(x: RectFitInput): RectFit {
  const gap = x.gapMm ?? FIT_GAP_MM;
  const clr = x.clearanceMm ?? FIT_CLEARANCE_MM;
  const L = Math.max(0, x.lengthMm - 2 * clr);
  const W = Math.max(0, x.widthMm - 2 * clr);
  const pl = x.panelLengthMm;
  const pw = x.panelWidthMm;
  const none: RectFit = { panels: 0, portraitRows: 0, perPortraitRow: 0, landscapeRows: 0, perLandscapeRow: 0, panelsPerRow: 0, usableLengthMm: L, usableWidthMm: W };
  if (!(L > 0 && W > 0 && pl > 0 && pw > 0)) return none;

  const perP = count(L, pw, gap); // portrait: short side along the eave
  const perL = count(L, pl, gap); // landscape: long side along the eave
  const maxP = perP > 0 ? count(W, pl, gap) : 0;
  let best = none;
  for (let k = 0; k <= maxP; k++) {
    const used = k > 0 ? k * pl + (k - 1) * gap : 0;
    const rest = k > 0 ? W - used - gap : W;
    const m = perL > 0 ? count(rest, pw, gap) : 0;
    const panels = k * perP + m * perL;
    // More panels wins; on a tie, fewer rows (less rail, fewer roof penetrations).
    if (panels > best.panels || (panels === best.panels && panels > 0 && k + m < best.portraitRows + best.landscapeRows)) {
      best = {
        panels,
        portraitRows: k,
        perPortraitRow: k > 0 ? perP : 0,
        landscapeRows: m,
        perLandscapeRow: m > 0 ? perL : 0,
        panelsPerRow: Math.max(k > 0 ? perP : 0, m > 0 ? perL : 0),
        usableLengthMm: L,
        usableWidthMm: W,
      };
    }
  }
  return best;
}

/** A dimension taken from a plan (horizontal) turned into the length along a slope of `tiltDeg` (doc 02 §7). */
export function slopeLength(planMm: number, tiltDeg: number): number {
  const t = Math.min(Math.max(tiltDeg, 0), 80);
  return planMm / Math.cos((t * Math.PI) / 180);
}
