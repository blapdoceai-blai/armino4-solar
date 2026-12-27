/**
 * Protection sizes that need no catalog: string fuse, PV wire, DC isolator and equipment ground (doc 02 §5).
 * No imports on purpose: the purchasing list, the drawings and Ask ARMINO4 (help-answer function) all use this file,
 * so the chat always gives the same sizes as the materials list without bundling the whole engine.
 */
const STANDARD_FUSES_A = [10, 12, 15, 16, 20, 25, 30, 32];
export const STRING_FUSE_FACTOR = 1.56;

/** Doc 02 §5: string fuse ≥ 1.56 × Isc and ≤ panel max series fuse. Null when no standard size fits. */
export function stringFuseA(panel: { iscA: number; maxSeriesFuseA?: number }): number | null {
  const min = STRING_FUSE_FACTOR * panel.iscA;
  const f = STANDARD_FUSES_A.find((x) => x >= min);
  if (f == null) return null;
  if (panel.maxSeriesFuseA != null && f > panel.maxSeriesFuseA) return null;
  return f;
}

/** PV1-F / H1Z2Z2-K size the purchasing list and drawings use for every string, mm². */
export const PV_CABLE_MM2 = 6;
/** DC isolator, 1000 V DC, one per string: at least this rating, A. */
export const DC_ISOLATOR_MIN_A = 32;

/** PEC 2017 Table 2.50.6.13 (copper equipment grounding conductor by OCPD rating), in PH sizes. */
const EGC_TABLE: [number, number][] = [
  [15, 2.0],
  [20, 3.5],
  [60, 5.5],
  [100, 8.0],
  [200, 14],
  [300, 22],
  [400, 30],
  [500, 38],
  [600, 50],
  [800, 60],
];

/** Equipment grounding conductor for an overcurrent device of `ocpdA`, mm² copper. */
export function egcMm2(ocpdA: number): number {
  return (EGC_TABLE.find(([a]) => a >= ocpdA - 1e-9) ?? EGC_TABLE[EGC_TABLE.length - 1]!)[1];
}
