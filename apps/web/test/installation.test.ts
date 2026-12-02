import { describe, expect, it } from 'vitest';
import { assessStrings, expectedStrings, expectedVocAt } from '@armino4/solar-engine';
import { compute } from '../src/compute';
import { referenceProject } from '../src/state';
import {
  STAGES,
  commissioningReportHtml,
  designKey,
  emptyJob,
  installSummary,
  materialItems,
  stageView,
  statusFromTicks,
  type InstallContext,
  type StageRecord,
} from '../src/installation';

const p = referenceProject();
const c = compute(p);
const v = c.options.find((o) => o.option.label === 'Better')!;
const ctx: InstallContext = { hasBattery: v.option.batteryCount > 0, hasCarport: true, exportMode: 'zero', bom: v.bom.lines };
const exp = expectedStrings(v.option.strings, c.eq.panel, p.surfaces, v.option.assumptions);

describe('installation stages', () => {
  it('materials are ticked against every purchasing-list line, with no prices', () => {
    const items = materialItems(v.bom.lines);
    expect(items.length).toBe(v.bom.lines.filter((l) => l.qty > 0).length);
    expect(new Set(items.map((i) => i.code)).size).toBe(items.length);
    expect(items.every((i) => i.code.startsWith('bom:') && !i.label.includes('₱'))).toBe(true);
  });
  it('battery, carport and zero-export items appear only when they apply', () => {
    const codes = (x: InstallContext) => stageView(x, [], {}).flatMap((s) => s.items.map((i) => `${s.def.code}:${i.code}`));
    const all = codes(ctx);
    expect(all).toContain('mounting:carport');
    expect(all).toContain('ac_tiein:ct');
    expect(all).toContain('commissioning:export_limit');
    const plain = codes({ ...ctx, hasBattery: false, hasCarport: false, exportMode: 'net-metering' });
    expect(plain).not.toContain('mounting:carport');
    expect(plain).not.toContain('inverter_battery:bms');
    expect(plain).not.toContain('commissioning:backup_test');
    expect(plain).not.toContain('ac_tiein:ct');
  });
  it('status follows the ticks, but a reported problem stays', () => {
    expect(statusFromTicks('not_started', 1, 5)).toBe('in_progress');
    expect(statusFromTicks('in_progress', 5, 5)).toBe('done');
    expect(statusFromTicks('done', 4, 5)).toBe('in_progress');
    expect(statusFromTicks('issue', 5, 5)).toBe('issue');
  });
  it('the design fingerprint changes when the strings change', () => {
    const d = { option: 'Better', panel: 'X 615 W', panels: 24, inverter: 'GoodWe 12K', batteryCount: 1, strings: v.option.strings };
    expect(designKey(d)).toBe(designKey({ ...d }));
    expect(designKey({ ...d, strings: v.option.strings.slice(1) })).not.toBe(designKey(d));
  });
});

describe('commissioning summary and report', () => {
  const done: StageRecord[] = STAGES.filter((s) => s.code !== 'commissioning').map((s) => ({ code: s.code, status: 'done', doneOn: '2026-12-08', checked: [], notes: null }));
  const good = exp.map((e) => ({ key: e.key, vocV: expectedVocAt(e.series, c.eq.panel, 52), moduleTempC: 52, iscA: c.eq.panel.iscA * 0.85, irradianceWm2: 850, risoPosMOhm: 30, risoNegMOhm: 30, polarityOk: true }));

  it('ready to commission only when stages are done, strings pass and earthing is under 5 Ω', () => {
    const tests = assessStrings(exp, good, c.eq.panel, v.option.inverter);
    const view = stageView(ctx, done, {});
    expect(installSummary(view, tests, 3.1).readyToCommission).toBe(true);
    expect(installSummary(view, tests, 6).readyToCommission).toBe(false);
    expect(installSummary(view, tests, null).readyToCommission).toBe(false);
    expect(installSummary(stageView(ctx, [], {}), tests, 3.1).readyToCommission).toBe(false);
  });

  it('report: A4, page numbers, every string, the failure, and the PEE line', () => {
    const bad = [...good];
    bad[0] = { ...bad[0]!, vocV: expectedVocAt(exp[0]!.series - 1, c.eq.panel, 52) };
    const tests = assessStrings(exp, bad, c.eq.panel, v.option.inverter);
    const html = commissioningReportHtml({
      clientName: 'Reference residence <test>',
      siteAddress: 'Quezon City',
      option: 'Better',
      pvText: '24 × panel',
      inverterText: 'GoodWe',
      batteryText: null,
      exportMode: 'zero',
      job: { ...emptyJob('Better'), earthOhm: 3.1, asBuiltNotes: 'Moved 2 panels\nlonger AC run' },
      stages: stageView(ctx, done, {}),
      tests,
      printedOn: '2026-12-09',
      photos: [],
      designChanged: false,
    });
    expect(html).toContain('size: A4');
    expect(html).toContain('counter(pages)');
    expect(html).toContain('Reference residence &lt;test&gt;');
    for (const e of exp) expect(html).toContain(`<td>${e.key}</td>`);
    expect(html).toContain('FAILED');
    expect(html).toContain(`like ${exp[0]!.series - 1} panels`);
    expect(html).toContain('Moved 2 panels<br>longer AC run');
    expect(html).toContain('must be signed and sealed by a licensed PEE');
  });
});
