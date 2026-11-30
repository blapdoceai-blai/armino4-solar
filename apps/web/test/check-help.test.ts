import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkHelp } from '../src/check-help';

describe('check explanations (2026-11-30)', () => {
  it('has a plain-language explanation for every check code the engine can produce', () => {
    const src = ['checks.ts', 'project.ts', 'sizing.ts', 'strings.ts']
      .map((f) => { try { return readFileSync(new URL(`../../../packages/solar-engine/src/${f}`, import.meta.url), 'utf8'); } catch { return ''; } })
      .join('\n');
    const codes = [...src.matchAll(/code: [`']([A-Z_]+?)(?:\$\{[^}]+\})?(?:_IN\$\{[^}]+\})?[`']/g)].map((m) => m[1]!.replace(/_MPPT$/, '_MPPT1'));
    expect(codes.length).toBeGreaterThan(15);
    for (const c of codes) expect(checkHelp(c), c).toBeDefined();
  });
  it('strips the MPPT and input number', () => {
    expect(checkHelp('IMP_MPPT2')?.what).toMatch(/working current/);
    expect(checkHelp('INPUT_CURRENT_MPPT1_IN2')?.what).toMatch(/single inverter input/);
  });
});
