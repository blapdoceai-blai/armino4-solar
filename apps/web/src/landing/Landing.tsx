import { ALSO, FEATURES, FAQ, PLANS, SAMPLE_RESULT, STEPS } from './content';
import { SUPPORT_PHONE, telLink } from '../support';
import { inPageLink } from './route';
import './landing.css';

/**
 * Public page for signed-out visitors at /. Installers read what the app does and what it costs,
 * then go to /signup (free trial) or /signin. Signed-in users never see it: AuthGate shows the
 * workspace instead. Client links (/p/<token>, /c/<token>) are routed before this in main.tsx.
 */
export function Landing() {
  return (
    <div className="landing">
      <header className="lp-top">
        <div className="lp-wrap lp-top-row">
          <a className="lp-brand" href="/">
            <img className="app-logo lp-logo" src="/icons/app-logo-96.png" width={36} height={36} alt="" />
            <span className="lp-brand-name">
              ARMINO4 <b>Solar Edition</b>
            </span>
          </a>
          <nav className="lp-nav" aria-label="Page">
            <a href="#features">Features</a>
            <a href="#pricing">Plans</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="lp-top-cta">
            <a className="lp-btn lp-btn-ghost" href="/signin" onClick={inPageLink}>
              Sign in
            </a>
            <a className="lp-btn lp-btn-primary" href="/signup" onClick={inPageLink}>
              Start free
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-wrap lp-hero-grid">
            <div>
              <p className="lp-eyebrow">For Philippine solar installers</p>
              <h1>From electric bill to solar quote, on your phone.</h1>
              <p className="lp-lead">Scan the bill. The app picks the panels, inverter and battery, runs the safety checks and makes the quote.</p>
              <div className="lp-cta-row">
                <a className="lp-btn lp-btn-primary lp-btn-lg" href="/signup" onClick={inPageLink}>
                  Try it free: 30 days, 3 quotes
                </a>
              </div>
              <p className="lp-fine">No card needed. Any email works.</p>
              <p className="lp-call lp-hero-call">
                Questions? Call or text ARMINO4: <a href={telLink(SUPPORT_PHONE)}>{SUPPORT_PHONE}</a>
              </p>
              {/* Phones: the desktop screenshot is unreadable at 330 px, so show one real result as text. */}
              <div className="lp-result">
                <p className="lp-result-h">Sample home, Quezon City</p>
                <dl>
                  {SAMPLE_RESULT.map((r) => (
                    <div key={r.label}>
                      <dt>{r.label}</dt>
                      <dd>{r.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
            <figure className="lp-shot lp-hero-shot">
              <img src="/landing/sizing.jpg" width="1280" height="900" loading="lazy" alt="Sizing screen with three system options built from an electric bill" />
            </figure>
          </div>
          <div className="lp-wrap">
            <ul className="lp-proof">
              <li>
                <b>₱</b> Peso prices from PH supplier lists, dated
              </li>
              <li>
                <b>PEC</b> Philippine Electrical Code wire and breaker sizes
              </li>
              <li>
                <b>230 V</b> Single-phase homes on Meralco, other utilities or co-ops; three-phase when needed
              </li>
              <li>
                <b>Net metering</b> Application tracked per client, Meralco or your local utility
              </li>
            </ul>
          </div>
        </section>

        <section id="features" className="lp-section lp-alt">
          <div className="lp-wrap">
            <h2>What the app does</h2>
            <p className="lp-sub">Every tool for a solar job, in the order you use them. Each one takes its numbers from the one before, so nothing is typed twice.</p>
            <ol className="lp-features lp-features-num">
              {FEATURES.map((f, i) => (
                <li key={f.title} className="lp-feature">
                  <div className="lp-feature-head">
                    <span className="lp-icon" aria-hidden="true">
                      {f.icon}
                    </span>
                    <span className="lp-feature-n">{i + 1}</span>
                  </div>
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                </li>
              ))}
            </ol>
            <p className="lp-also-h">Also in every plan</p>
            <ul className="lp-also">
              {ALSO.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <a className="lp-btn lp-btn-primary lp-btn-lg lp-mid-cta" href="/signup" onClick={inPageLink}>
              Try it free
            </a>
          </div>
        </section>

        <section id="how" className="lp-section">
          <div className="lp-wrap">
            <h2>How a job runs</h2>
            <p className="lp-sub">One client, one record, from the first bill to the handover. No spreadsheets to copy between.</p>
            <ol className="lp-steps">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="lp-step-n">{i + 1}</span>
                  <div>
                    <h3>{s.title}</h3>
                    <p>{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>


        <section className="lp-section lp-alt">
          <div className="lp-wrap lp-split">
            <div>
              <h2>Safety checks on every design</h2>
              <p>
                Each option is checked before you can quote it: string voltage on a cold morning against the inverter maximum, voltage inside the MPPT range,
                current per MPPT, PV-to-inverter ratio, single- or three-phase, battery voltage class, and whether the battery is on the inverter's compatibility list.
              </p>
              <p>Every check says in plain words what it means and what to change. Unknown brands are flagged.</p>
            </div>
            <figure className="lp-shot">
              <img src="/landing/checks.jpg" width="1280" height="900" loading="lazy" alt="Safety checks screen, each check passed with its numbers" />
            </figure>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-wrap lp-split lp-split-rev">
            <div>
              <h2>A purchasing list you can send to the supplier</h2>
              <p>
                Panels, inverter, battery, breakers, SPDs, cables, MC4s, conduit and mounting, priced from dated Philippine supplier lists or your own prices, with the cheapest supplier per
                item. Print it without prices for your crew or the warehouse.
              </p>
              <p>Your markup, labour, permits and contingency go into the quote, so the margin is set the same way on every job.</p>
            </div>
            <figure className="lp-shot">
              <img src="/landing/bom.jpg" width="1280" height="900" loading="lazy" alt="Purchasing list with quantities and peso prices per item" />
            </figure>
          </div>
        </section>

        <section id="pricing" className="lp-section lp-alt">
          <div className="lp-wrap">
            <h2>Plans</h2>
            <p className="lp-sub">Start with 3 free quotes. Then pay per quote, or take a plan when you quote every week. You see the prices in the app under Plan &amp; billing after you sign up.</p>
            <div className="lp-plans">
              {PLANS.map((p) => (
                <article key={p.name} className={`lp-plan${p.featured ? ' lp-plan-featured' : ''}`}>
                  {p.featured && <span className="lp-badge">Best for weekly quotes</span>}
                  <h3>{p.name}</h3>
                  <p className="lp-plan-alt">{p.alt}</p>
                  <ul>
                    {p.points.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                  <a className={`lp-btn ${p.featured ? 'lp-btn-primary' : 'lp-btn-ghost'} lp-btn-block`} href="/signup" onClick={inPageLink}>
                    {p.cta}
                  </a>
                </article>
              ))}
            </div>
            <p className="lp-fine lp-center">
              Prepaid, no auto-renew: you choose when to pay again. Draft quotes are always free, and re-issuing a quote to the same client within 90 days is free.
            </p>
          </div>
        </section>

        <section id="faq" className="lp-section">
          <div className="lp-wrap lp-narrow">
            <h2>Questions</h2>
            {FAQ.map((f) => (
              <details key={f.q} className="lp-faq">
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="lp-section lp-final">
          <div className="lp-wrap lp-narrow lp-center">
            <h2>Send your next quote from ARMINO4</h2>
            <p className="lp-sub">Create an account, name your company, and try everything free for 30 days, including 3 client quotes.</p>
            <a className="lp-btn lp-btn-primary lp-btn-lg" href="/signup" onClick={inPageLink}>
              Start free trial
            </a>
            <p className="lp-fine">
              Already have an account? <a href="/signin" onClick={inPageLink}>Sign in</a>
            </p>
            <p className="lp-call">
              ARMINO4 cellphone number: <a href={telLink(SUPPORT_PHONE)}>{SUPPORT_PHONE}</a>
            </p>
            <p className="lp-fine">
              By creating an account you agree to our <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.
            </p>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-row">
          <span className="lp-foot-brand">
            <img className="app-logo" src="/icons/app-logo-96.png" width={28} height={28} alt="" />
            <span>
              <b>ARMINO4 Solar Edition</b> · part of the ARMINO4 AI-Automation family
              <br />
              <a href="/terms">Terms of Service</a> · <a href="/privacy">Privacy Policy</a>
              <br />
              ARMINO4 cellphone number: <a className="lp-tel" href={telLink(SUPPORT_PHONE)}>{SUPPORT_PHONE}</a>
            </span>
          </span>
          <span className="lp-fine">Drawings and permit outputs are prepared for review and must be signed and sealed by a licensed PEE before permit submission.</span>
        </div>
      </footer>
    </div>
  );
}
