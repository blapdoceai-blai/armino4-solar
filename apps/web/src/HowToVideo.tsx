import { useRef, useState } from 'react';
import { More } from './More';

/**
 * Short how-to video for new installers (Billy, 27 Dec 2026: many sign up, few make a first design).
 * The file name carries its date: a new version gets a new name, so browsers never show an old copy.
 * Nothing downloads until play is tapped (preload none), except the small poster picture.
 */
const VIDEO = '/help/first-design-2026-12-27b.mp4';
const POSTER = '/help/first-design-2026-12-27b.jpg';

function Player({ autoPlay = false }: { autoPlay?: boolean }) {
  const [failed, setFailed] = useState(false);
  /** Small until played, then as wide as a phone screen, so the app's text in it can be read. */
  const [played, setPlayed] = useState(false);
  if (failed)
    return (
      <p className="banner warn">
        The video did not load. Check the signal, or <a href={VIDEO}>open the video by itself</a>.
      </p>
    );
  return (
    <video
      className={played ? 'howto-video played' : 'howto-video'}
      src={VIDEO}
      poster={POSTER}
      width={720}
      height={1280}
      controls
      playsInline
      preload="none"
      autoPlay={autoPlay}
      aria-label="How to make your first solar design"
      onPlay={() => setPlayed(true)}
      onError={() => setFailed(true)}
    />
  );
}

/** The same steps in words, for anyone who cannot play the video. */
function Steps() {
  return (
    <More label="Read the steps instead">
      1. Open Clients, type the client's name and tap Create and open. 2. Scan the electric bill, or type the month, kWh and amount and tap Add this bill, then
      Use for sizing. 3. Tap + Add surface: which way the roof faces and how many panels fit. 4. Tap Save. Sizing opens with Good, Better and Best: tap Select
      on one. 5. Open Safety checks: a red check must be fixed first. Then open the purchasing list and the quote when you are ready.
    </More>
  );
}

/** On Get started and on Clients while there is no client yet. */
export function HowToCard({ onStart }: { onStart?: () => void }) {
  return (
    <section className="card howto-card">
      <Player />
      <div className="howto-text">
        <h2>See how it works</h2>
        <p>Your first solar design in 5 steps, from the electric bill to the safety checks. It has captions, so you can watch without sound.</p>
        {onStart && (
          <button type="button" className="primary" onClick={onStart}>
            Add your first client now
          </button>
        )}
        <Steps />
      </div>
    </section>
  );
}

/** In the menu on every page, so the video is easy to find again. */
export function HowToButton() {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ghost small howto-open"
        onClick={() => {
          setOpen(true);
          box.current?.showModal();
        }}
      >
        ▶ How-to video
      </button>
      <dialog
        ref={box}
        className="howto-dialog"
        aria-label="How-to video"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) box.current?.close();
        }}
      >
        <div className="howto-dialog-in">
          <div className="row-between">
            <h2>Your first design in 5 steps</h2>
            <button type="button" className="ghost small" onClick={() => box.current?.close()}>
              Close
            </button>
          </div>
          {/* Mounted only while open, so closing stops the sound. */}
          {open && <Player autoPlay />}
        </div>
      </dialog>
    </>
  );
}
