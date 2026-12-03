# @armino4/solar-engine

The ARMINO4 Solar Edition calculation engine (doc 02), as pure TypeScript functions. Every assumption is an input (`withAssumptions({...})`) and is returned with every design option.

| Module | Doc 02 | What it does |
|---|---|---|
| `consumption` | §2 | Bill ₱ or kWh → monthly / daily / night / day load; 12-bill average |
| `production` | §3 | kWp, panels, daily production by surface (orientation factor), offset, surplus |
| `strings` | §4 | Cold Voc, hot Vmp, max/min series, MPPT summaries, string allocator (one string per input, orientation rules) |
| `checks` | §4–6, rule 1–2 | Phase, battery class/voltage/compatibility, brand flags, PV max, cold Voc vs limit (incl. standby), hot Vmp, Isc/Imp per MPPT, per-input current, parallel length, orientation |
| `battery` | §6 | Battery sizing, night coverage and run-out time, 2nd-battery verdict |
| `mounting` | §8 | Rails, splices, L-feet, Tek screws, clamps, lugs, clips (+ spares) |
| `bom` | §5, §8 | Priced lines, section and supplier totals, unpriced "buy elsewhere" lines |
| `savings` | §9 | Zero-export self-consumption, monthly saving, payback |
| `hourly` | doc 08 §4 | One day per season, hour by hour: solar (sine, west/east skew) → house → battery → export → grid; battery run-out time and caption; months by PAGASA season |
| `proposal-money` | doc 08 §3 | Bill projection, two-stage new bill (before/after net metering, never below fixed charges, credits carried not paid), payback with the waiting months, financing, LCOE, 25-yr net savings, assumption lines |
| `proposal-story` | doc 08 | Everything one option's proposal page shows, as plain JSON (frozen in proposals.content) |
| `quote` | doc 07 | Markup, labor, permits, contingency, validity; PEE disclaimer |
| `sizing` | doc 07 | Good / Better / Best options with strings, night coverage and checks |
| `catalog/primetech-2026-11-28` | doc 03 | Seed catalog and prices (dated) |

```
npm install
npm test        # Vitest: doc 04 acceptance + unit tests
npm run build   # emits dist/
```

`test/acceptance.doc04.test.ts` is the doc 07 gate: Phase 2 starts only when it passes.
