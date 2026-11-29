import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('generated files are up to date', () => {
  it('supabase/functions/_shared/solar-engine.js matches the engine source (npm run bundle:edge)', () => {
    const committed = readFileSync(new URL('../../../supabase/functions/_shared/solar-engine.js', import.meta.url), 'utf8');
    const fresh = execSync(
      `npx esbuild src/index.ts --bundle --format=esm --target=es2022 --legal-comments=none --log-level=error "--banner:js=// GENERATED from packages/solar-engine by \\\`npm run bundle:edge -w @armino4/solar-engine\\\`. Do not edit."`,
      { cwd: root, encoding: 'utf8' },
    );
    expect(fresh === committed, 'run: npm run bundle:edge -w @armino4/solar-engine').toBe(true);
  });
});
