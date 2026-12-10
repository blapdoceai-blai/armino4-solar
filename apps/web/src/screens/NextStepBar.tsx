import { useState } from 'react';
import { nextStep, type ClientStep } from '../client-steps';

interface Props {
  steps: ClientStep[];
  /** The page on screen, to word the button when the user is already there. */
  view: string;
  selectedOption: string;
  busy: boolean;
  run: (step: ClientStep, opts?: { pickedHere?: boolean }) => void;
  hide: () => void;
}

/**
 * The "what do I do next" bar for one client (Billy, 10 Dec 2026). Sits at the bottom of the screen on
 * phones and at the bottom of the page on computers: which step, one plain sentence, one big button.
 */
export function NextStepBar({ steps, view, selectedOption, busy, run, hide }: Props) {
  const [open, setOpen] = useState(false);
  const step = nextStep(steps);
  const doneCount = steps.filter((s) => s.done).length;
  const num = step ? steps.indexOf(step) + 1 : steps.length;

  // On Sizing the option step is: tap Select on a card, then go on to the checks with that option.
  const pickingHere = step?.action.kind === 'pick' && view === 'sizing';
  const hint = pickingHere ? `Tap Select on the option the client wants (now: ${selectedOption}), then tap the button below.` : step?.hint;
  const button = pickingHere ? `Next: safety checks for ${selectedOption}` : step?.button;

  return (
    <section className={`next-step no-print${open ? ' open' : ''}${step?.stuck ? ' stuck' : ''}`} aria-label="Next step for this client">
      <div className="ns-head">
        <button type="button" className="ns-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="ns-count">{step ? `Step ${num} of ${steps.length}` : 'All steps done'}</span>
          <span className="ns-dots" aria-hidden="true">
            {steps.map((s) => (
              <i key={s.id} className={s.done ? 'done' : s === step ? 'now' : ''} />
            ))}
          </span>
          <span className="ns-more">{open ? 'Hide steps ▾' : 'All steps ▴'}</span>
        </button>
      </div>
      {open && (
        <ol className="ns-list">
          {steps.map((s, i) => (
            <li key={s.id} className={s.done ? 'done' : s === step ? 'now' : ''}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  run(s);
                }}
              >
                <span className="ns-mark" aria-hidden="true">
                  {s.done ? '✓' : i + 1}
                </span>
                <span>
                  {s.title}
                  {s.done ? <span className="sr-only"> (done)</span> : s === step ? <span className="sr-only"> (next)</span> : null}
                </span>
              </button>
            </li>
          ))}
          <li className="ns-hide">
            <button type="button" className="link" onClick={hide}>
              Hide this guide for this client
            </button>
          </li>
        </ol>
      )}
      {step ? (
        <>
          <h2 className="ns-title">{step.title}</h2>
          {step.stuck ? <p className="ns-stuck">{step.stuck}</p> : <p className="ns-hint">{hint}</p>}
          <button type="button" className="primary ns-go" disabled={busy} onClick={() => run(step, { pickedHere: pickingHere })}>
            {busy && step.action.kind === 'save' ? 'Saving…' : button} →
          </button>
        </>
      ) : (
        <p className="ns-hint">
          Quote made and proposal link sent ({doneCount} of {steps.length}). Next come permits and installation, in the menu under Build.
        </p>
      )}
    </section>
  );
}
