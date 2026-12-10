import { useState } from 'react';
import { nextStep, type ClientStep } from '../client-steps';

interface Props {
  steps: ClientStep[];
  /** Shown before the step count, e.g. 'This page' for the steps of one tab. */
  label?: string;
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
export function NextStepBar({ steps, label, view, selectedOption, busy, run, hide }: Props) {
  const [open, setOpen] = useState(false);
  const step = nextStep(steps);
  const num = step ? steps.indexOf(step) + 1 : steps.length;

  // On Sizing the option step is: tap Select on a card, then go on to the checks with that option.
  const pickingHere = step?.action.kind === 'pick' && view === 'sizing';
  const hint = pickingHere ? `Tap Select on the option the client wants (now: ${selectedOption}), then tap the button below.` : step?.hint;
  const button = pickingHere ? `Next: safety checks for ${selectedOption}` : step?.button;

  return (
    <section className={`next-step no-print${open ? ' open' : ''}${step?.stuck ? ' stuck' : ''}`} aria-label="Next step for this client">
      <div className="ns-head">
        <button type="button" className="ns-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="ns-count">{step ? `${label ? `${label} · ` : ''}Step ${num} of ${steps.length}` : 'Ready for review'}</span>
          <span className="ns-dots" aria-hidden="true">
            {steps.map((s) => (
              <i key={s.id} className={s.done ? 'done' : s === step ? 'now' : ''} />
            ))}
          </span>
          <span className="ns-more">{open ? 'Less ▾' : 'All steps ▴'}</span>
        </button>
        <button type="button" className="ns-close" aria-label="Hide the guide for this client" title="Hide the guide for this client" onClick={hide}>
          ✕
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
          The design is ready for review. Go over the purchasing list, prices and terms with the client. Make the quote on the Quote page only when you
          both agree: it is final.{' '}
          <button type="button" className="link" onClick={hide}>
            Hide the guide
          </button>
        </p>
      )}
    </section>
  );
}
