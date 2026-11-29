import { useEffect, useMemo, useState } from 'react';
import { compute } from './compute';
import { loadProject, referenceProject, saveProject, type ProjectState } from './state';
import { SetupScreen } from './screens/SetupScreen';
import { SizingScreen } from './screens/SizingScreen';
import { ChecksScreen } from './screens/ChecksScreen';
import { BomScreen } from './screens/BomScreen';

type Tab = 'setup' | 'sizing' | 'checks' | 'bom';
const TABS: { id: Tab; name: string }[] = [
  { id: 'setup', name: 'Project & assumptions' },
  { id: 'sizing', name: 'Sizing' },
  { id: 'checks', name: 'Safety checks' },
  { id: 'bom', name: 'Purchasing list' },
];

export function App() {
  const [p, setP] = useState<ProjectState>(loadProject);
  const [tab, setTab] = useState<Tab>('sizing');
  useEffect(() => saveProject(p), [p]);
  const c = useMemo(() => compute(p), [p]);
  const v = c.options.find((o) => o.option.label === p.selectedOption) ?? c.options[0];
  const set = (fn: (s: ProjectState) => ProjectState) => setP(fn);

  return (
    <div className="app">
      <header>
        <div>
          <h1>ARMINO4 Solar Edition</h1>
          <span className="muted">{p.clientName || 'Untitled project'}</span>
        </div>
        <div className="row">
          {c.options.length > 0 && (
            <select aria-label="Option" value={p.selectedOption} onChange={(e) => set((s) => ({ ...s, selectedOption: e.target.value as ProjectState['selectedOption'] }))}>
              {c.options.map((o) => (
                <option key={o.option.label} value={o.option.label}>
                  {o.option.label}
                  {o.blocked ? ' · red checks' : ''}
                </option>
              ))}
            </select>
          )}
          <button
            className="ghost small"
            onClick={() => {
              if (window.confirm('Reset to the reference project? Your changes on this device will be lost.')) setP(referenceProject());
            }}
          >
            Reset
          </button>
        </div>
      </header>
      <nav role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.name}
            {t.id === 'checks' && v?.blocked ? <span className="dot fail" aria-label="red checks" /> : null}
          </button>
        ))}
      </nav>
      <main>
        {tab === 'setup' && <SetupScreen p={p} set={set} />}
        {tab === 'sizing' && <SizingScreen p={p} c={c} set={set} goto={setTab} />}
        {tab === 'checks' && (v ? <ChecksScreen p={p} v={v} set={set} /> : <Empty error={c.error} />)}
        {tab === 'bom' && (v ? <BomScreen v={v} set={set} goto={setTab} /> : <Empty error={c.error} />)}
      </main>
      <footer className="muted">
        Phase 1 preview. Saved on this device only. Catalog and prices: Prime Tech Philippines, 28 Nov 2026. Designs are for review and must be checked by a licensed PEE.
      </footer>
    </div>
  );
}

function Empty({ error }: { error?: string }) {
  return <div className="banner warn">{error ? `No design: ${error}` : 'Add a surface and monthly use to see options.'}</div>;
}
