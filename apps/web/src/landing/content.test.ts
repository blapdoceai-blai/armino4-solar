import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALSO, FAQ, FEATURES, PLANS, STEPS } from './content';

const page = readFileSync(new URL('./Landing.tsx', import.meta.url), 'utf8');
const words = JSON.stringify({ ALSO, FAQ, FEATURES, PLANS, STEPS }) + page;

describe('landing page words', () => {
  it('lists the features in the owner’s order', () => {
    expect(FEATURES.map((f) => f.title)).toEqual([
      'Scan the electric bill',
      'Recommended panel, inverter and battery',
      'Final quotation',
      'Complete permit drawings',
      'Permits',
      'Material expense monitoring',
      'Budget vs actual dashboard',
      'Job costing',
      'Installation and guides',
      'Net metering',
      'Supplier prices and equipment',
      'Commissioning',
      'After-sales',
    ]);
  });
  it('shows no peso amounts and no tool or personal names', () => {
    expect(words).not.toMatch(/₱\s?\d/);
    expect(words).not.toMatch(/claude|anthropic|billy/i);
  });
  it('keeps the PEE sign-and-seal note and the trial offer', () => {
    expect(page).toContain('signed and sealed by a licensed PEE');
    expect(page).toContain('30 days, 3 quotes');
  });
});
