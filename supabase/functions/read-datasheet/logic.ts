// Pure logic for read-datasheet: what Claude read -> engine reading, spec and the problems a reviewer
// should look at. No I/O here (tested in logic_test.ts).

// Generated bundle of packages/solar-engine (npm run bundle:edge -w @armino4/solar-engine).
import * as engineJs from '../_shared/solar-engine.js';
import { toReading, type DatasheetExtraction } from '../../../packages/datasheet-reader/src/schema.ts';
import type { DatasheetItemType, DatasheetReading, SpecFromReading, SpecIdentity, SpecProblem } from '../../../packages/solar-engine/src/datasheet-reading.ts';

interface EngineApi {
  specFromReading(type: DatasheetItemType, r: DatasheetReading, who: SpecIdentity): SpecFromReading<Record<string, unknown>>;
}
export const engine = engineJs as unknown as EngineApi;

export const ITEM_TYPES: DatasheetItemType[] = ['panel', 'inverter', 'battery'];

export interface ReadOutcome {
  reading: DatasheetReading;
  /** Null when a required value is missing or the file isn't a datasheet for this product. */
  spec: Record<string, unknown> | null;
  problems: SpecProblem[];
}

/**
 * Turns Claude's extraction into what the database stores. The spec's id, brand, model and brand
 * flags are placeholders here: the database puts the catalog's own on (catalog_spec, migration 50).
 */
export function readOutcome(type: DatasheetItemType, product: { brand: string; model: string }, x: DatasheetExtraction): ReadOutcome {
  const reading = toReading(type, x);
  const built = engine.specFromReading(type, reading, { id: 'pending', brand: product.brand, model: product.model });
  const problems: SpecProblem[] = [];
  if (!x.is_datasheet_for_this_type)
    problems.push({ field: 'model', level: 'error', message: `This file doesn't look like a ${type} datasheet. Upload the right file.` });
  else if (!x.model_matches)
    problems.push({
      field: 'model',
      level: 'check',
      message: `The sheet doesn't list ${product.model} exactly${x.model_on_sheet ? ` (closest: ${x.model_on_sheet})` : ''}. Check the values are for this model.`,
    });
  if (x.column_used) problems.push({ field: 'model', level: 'check', message: `Values read from: ${x.column_used}.` });
  for (const n of x.notes ?? []) if (n.trim()) problems.push({ field: 'notes', level: 'check', message: n.trim().slice(0, 300) });
  problems.push(...built.problems);
  return { reading, spec: x.is_datasheet_for_this_type ? built.spec : null, problems };
}
