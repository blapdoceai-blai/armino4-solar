import {
  catalog,
  DEFAULT_ASSUMPTIONS,
  type Assumptions,
  type BomLine,
  type Direction,
  type SupplyPhase,
  type Surface,
  type SurfaceType,
} from '@armino4/solar-engine';

export interface SurfaceInput extends Surface {
  panelsPerRow: number;
}

export interface Override {
  by: string;
  reason: string;
  at: string;
}

export interface ProjectState {
  clientName: string;
  supplyPhase: SupplyPhase;
  /** Average monthly consumption, kWh (from bills; up to 12-month average). */
  monthlyKwh: number;
  assumptions: Assumptions;
  surfaces: SurfaceInput[];
  panelId: string;
  batteryId: string;
  selectedOption: 'Good' | 'Better' | 'Best';
  /** Engineer overrides keyed by `${option}:${checkCode}`. */
  overrides: Record<string, Override>;
  /** BOM edits keyed by `${option}:${itemId}`. */
  bomEdits: Record<string, { qty?: number; unitPricePhp?: number | null }>;
  /** Extra lines the installer added, per option. */
  bomExtra: Record<string, BomLine[]>;
}

export const PANELS = [catalog.TCL_615];
export const INVERTERS = [catalog.GOODWE_ES_UNIQ_12K, catalog.GOODWE_GW12K_ET];
export const BATTERIES = [catalog.TIANNENG_16, catalog.TIANNENG_5];

export const SURFACE_TYPES: SurfaceType[] = ['roof', 'wall', 'carport'];
export const DIRECTIONS: Direction[] = ['unknown', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'flat'];

/** Reference residence (doc 04) with the Rev B site: west wall dropped, carport added. Real Nov 2026 bill: 1,566 kWh. */
export function referenceProject(): ProjectState {
  return {
    clientName: 'Reference residence (doc 04, Rev B)',
    supplyPhase: 'single',
    monthlyKwh: 1566,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
    surfaces: [
      { id: 'roof1', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16, panelsPerRow: 7 },
      { id: 'roof2', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
      { id: 'carport', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
    ],
    panelId: catalog.TCL_615.id,
    batteryId: catalog.TIANNENG_16.id,
    selectedOption: 'Good',
    overrides: {},
    bomEdits: {},
    bomExtra: {},
  };
}

const KEY = 'armino4-solar:project:v1';

export function loadProject(): ProjectState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...referenceProject(), ...(JSON.parse(raw) as ProjectState) };
  } catch {
    /* storage unavailable */
  }
  return referenceProject();
}

export function saveProject(p: ProjectState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

let nextId = 1;
export function newSurfaceId(): string {
  return `s${Date.now().toString(36)}${nextId++}`;
}
