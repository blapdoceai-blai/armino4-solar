import { describe, expect, it } from 'vitest';
import { designFromSurvey, emptySurvey, newSurveySurface, surfaceFit, surveyChecklist, surveyReportHtml, type SurveyRecord } from '../src/survey';
import { surveyRow } from '../src/cloud/survey';

const PANEL = { lengthMm: 2384, widthMm: 1134 };

function measured(): SurveyRecord {
  return {
    ...emptySurvey(),
    surfaces: [
      { ...newSurveySurface(1, 'r1'), direction: 'S', lengthMm: 9770, widthMm: 6700, tiltDeg: 15, shading: 'none' },
      { ...newSurveySurface(2, 'c1'), name: 'Carport', type: 'carport', direction: 'W', lengthMm: 5000, widthMm: 2600, shading: 'morning' },
      { ...newSurveySurface(3, 'w1'), name: 'North wall', type: 'wall', direction: 'N', lengthMm: null, widthMm: null },
    ],
    supplyPhase: 'single',
    mainBreakerA: 60,
    pvRunM: 18,
    acRunM: 12,
  };
}

describe('site survey', () => {
  it('turns measured surfaces into design surfaces with the panels that fit (doc 02 §7)', () => {
    const u = designFromSurvey(measured(), PANEL);
    expect(u.surfaces).toEqual([
      { id: 'r1', name: 'Main roof', type: 'roof', direction: 'S', orientationFactor: 1, maxPanels: 17, panelsPerRow: 7 },
      // Carports default to no edge clearance: 4 portrait panels, as doc 04.
      { id: 'c1', name: 'Carport', type: 'carport', direction: 'W', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
    ]);
    expect(u.skipped).toEqual(['North wall']);
    expect(u.supplyPhase).toBe('single');
    expect(u.drawing).toEqual({ pvStringM: 18, acM: 12 });
  });

  it('typhoon-exposed roofs keep 500 mm from the edges', () => {
    const s = { ...measured().surfaces[0]!, typhoonExposed: true };
    expect(surfaceFit(s, PANEL)?.panels).toBe(14);
    expect(surfaceFit({ ...s, clearanceMm: 0 }, PANEL)?.panels).toBeGreaterThan(14);
  });

  it('a depth taken from a plan is lengthened by the slope', () => {
    // 2,300 mm on plan at 30° is 2,656 mm on the roof: one portrait row now fits.
    const s = { ...newSurveySurface(1, 'x'), lengthMm: 4000, widthMm: 2300 + 600, tiltDeg: 30, measuredOn: 'plan' as const };
    expect(surfaceFit({ ...s, measuredOn: 'roof' }, PANEL)?.portraitRows).toBe(0);
    expect(surfaceFit(s, PANEL)?.portraitRows).toBe(1);
  });

  it('the checklist says what is still missing', () => {
    const items = surveyChecklist(measured(), { roof: 2, main_panel: 1 });
    const by = Object.fromEntries(items.map((i) => [i.code, i]));
    expect(by.site!.done).toBe(false);
    expect(by.surfaces!.missing).toContain('North wall');
    expect(by.roof_photos!.done).toBe(true);
    expect(by.shading!.missing).toContain('North wall');
    expect(by.main_panel!.done).toBe(true);
    expect(by.meter!.done).toBe(false);
    expect(by.runs!.done).toBe(true);
    expect(surveyChecklist(emptySurvey(), {}).every((i) => !i.done)).toBe(true);
  });

  it('the stored row stays inside the database limits', () => {
    const r = { ...measured(), mainBreakerA: 0, storeys: 0, pvRunM: 18.04, surveyedBy: '  Jun  ', notes: '' };
    const row = surveyRow('c', r);
    expect(row.main_breaker_a).toBeNull();
    expect(row.storeys).toBe(1);
    expect(row.pv_run_m).toBe(18);
    expect(row.surveyed_by).toBe('Jun');
    expect(row.notes).toBeNull();
    expect(row.surfaces).toHaveLength(3);
  });

  it('the printed survey carries the PEE note and escapes what people typed', () => {
    const r = { ...measured(), notes: '<script>x</script>' };
    const html = surveyReportHtml({ companyName: 'A', clientName: 'B', address: null, record: r, panel: { ...PANEL, label: 'P 615 W' }, checklist: surveyChecklist(r, {}), photos: [], printedOn: '2026-12-03' });
    expect(html).toContain('must be signed and sealed by a licensed PEE');
    expect(html).toContain('17 panels: 2 portrait rows of 7 + 1 landscape row of 3');
    expect(html).not.toContain('<script>x');
  });
});
