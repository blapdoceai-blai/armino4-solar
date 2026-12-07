import { useEffect } from 'react';
import { PRIVACY, TERMS, placeholderParts, type Block } from './content';
import '../landing/landing.css';
import './legal.css';

function Text({ t }: { t: string }) {
  return (
    <>
      {placeholderParts(t).map((p, i) =>
        p.placeholder ? (
          <mark key={i} className="lg-todo" title="To be filled in">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function BlockView({ b }: { b: Block }) {
  if (typeof b === 'string')
    return (
      <p>
        <Text t={b} />
      </p>
    );
  return (
    <ul>
      {b.list.map((li) => (
        <li key={li}>
          <Text t={li} />
        </li>
      ))}
    </ul>
  );
}

function longDate(iso: string): string {
  return new Date(iso + 'T00:00:00+08:00').toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' });
}

/** Public Terms of Service (/terms) and Privacy Policy (/privacy). Always light and printable. */
export function LegalPage({ kind }: { kind: 'terms' | 'privacy' }) {
  const doc = kind === 'terms' ? TERMS : PRIVACY;
  const other = kind === 'terms' ? PRIVACY : TERMS;
  useEffect(() => {
    document.title = `${doc.title} · ARMINO4 Solar Edition`;
  }, [doc.title]);
  return (
    <div className="landing legal">
      <header className="lp-top">
        <div className="lp-wrap lp-top-row">
          <a className="lp-brand" href="/">
            <img className="app-logo lp-logo" src="/icons/app-logo-96.png" width={36} height={36} alt="" />
            <span>
              ARMINO4 <b>Solar Edition</b>
            </span>
          </a>
          <div className="lp-top-cta">
            <a className="lp-btn lp-btn-ghost" href="/">
              Home
            </a>
          </div>
        </div>
      </header>
      <main className="lp-wrap lp-narrow lg-main">
        <h1>{doc.title}</h1>
        <p className="lg-date">Effective {longDate(doc.version)}</p>
        <p className="lg-intro">
          <Text t={doc.intro} />
        </p>
        <nav className="lg-toc" aria-label="Contents">
          <ol>
            {doc.sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.title.replace(/^\d+\.\s*/, '')}</a>
              </li>
            ))}
          </ol>
        </nav>
        {doc.sections.map((s) => (
          <section key={s.id} id={s.id} className="lg-sec">
            <h2>{s.title}</h2>
            {s.body.map((b, i) => (
              <BlockView key={i} b={b} />
            ))}
          </section>
        ))}
        <p className="lg-other">
          See also our <a href={other.kind === 'terms' ? '/terms' : '/privacy'}>{other.title}</a>.
        </p>
      </main>
      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-row">
          <span>
            <b>ARMINO4 Solar Edition</b> · part of the ARMINO4 AI-Automation family
          </span>
          <span className="lg-foot-links">
            <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
