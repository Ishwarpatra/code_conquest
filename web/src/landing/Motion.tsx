import { useEffect, useRef, useState } from "react";

export const LANDING_EVENT = "landing-presence";

export function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView?.({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
}

/** True while the element is on screen. Always true where IntersectionObserver is missing. */
function useVisible<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [on, setOn] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => setOn(e.some((x) => x.isIntersecting)), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, on];
}

/** Counts up to `to` when mounted. Shows the final value straight away with reduced motion. */
export function CountUp({ to, ms = 1100 }: { to: number; ms?: number }) {
  const [n, setN] = useState(reducedMotion() ? to : 0);
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return <>{n}</>;
}

/** Thin bar across the top showing how far down the page you are. */
export function ScrollProgress() {
  const [p, setP] = useState(0);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setP(h > 0 ? Math.min(1, window.scrollY / h) : 0);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);
  return <div className="scroll-progress" aria-hidden="true" style={{ transform: `scaleX(${p})` }} />;
}

/** Tells the header the landing sections are on the page, and removes the signal when they leave. */
export function usePresence() {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(LANDING_EVENT, { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent(LANDING_EVENT, { detail: false }));
    };
  }, []);
}

const NAV = [
  ["how", "How it works"],
  ["demo", "Live tour"],
  ["judge", "AI Judge"],
  ["mentors", "Mentors"],
  ["evidence", "Evidence"],
  ["faq", "FAQ"],
] as const;

/** Section links for the top bar. Renders nothing unless the landing sections are mounted. */
export function LandingNav() {
  const [present, setPresent] = useState(false);
  const [active, setActive] = useState<string>("");
  useEffect(() => {
    const on = (e: Event) => setPresent(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(LANDING_EVENT, on);
    setPresent(Boolean(document.getElementById("how")));
    return () => window.removeEventListener(LANDING_EVENT, on);
  }, []);
  useEffect(() => {
    if (!present || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const [id] of NAV) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [present]);
  if (!present) return null;
  return (
    <nav className="topnav landing-nav" aria-label="Sections">
      {NAV.map(([id, label]) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={active === id ? "true" : undefined}
          onClick={(e) => {
            e.preventDefault();
            jump(id);
          }}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* Hero card: a file is scanned, checks tick off, then it is stamped.   */
/* ------------------------------------------------------------------ */

const CHECKS = ["Read as text, never run", "Claims compared with code", "Three mentor stages passed", "Fingerprint recorded"];

export function HeroProof() {
  const still = reducedMotion();
  const [step, setStep] = useState(still ? CHECKS.length + 1 : 0);
  const [ref, visible] = useVisible<HTMLDivElement>();
  useEffect(() => {
    if (still || !visible) return;
    const id = window.setInterval(() => setStep((s) => (s >= CHECKS.length + 2 ? 0 : s + 1)), 1100);
    return () => window.clearInterval(id);
  }, [still, visible]);
  const done = step > CHECKS.length;
  return (
    <div className="hp" ref={ref} role="img" aria-label="Animation: a project file is checked in four steps and then marked verified. Example data.">
      <div className="hp-file">
        <span className="hp-doc" aria-hidden="true" />
        <span className="hp-name">demand_forecast.zip</span>
        <span className="hp-size">2.1 MB</span>
        <span className={`hp-scan${done ? "" : " is-on"}`} aria-hidden="true" />
      </div>
      <ul className="hp-checks" aria-hidden="true">
        {CHECKS.map((c, i) => (
          <li key={c} className={step > i ? "is-done" : ""}>
            <span className="hp-tick" />
            {c}
          </li>
        ))}
      </ul>
      <div className={`hp-stamp${done ? " is-on" : ""}`} aria-hidden="true">
        <strong>Verified</strong>
        <span>{done ? <CountUp to={75} ms={700} key={step} /> : 0}/100</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Live tour: five scripted scenes with made-up data.                   */
/* ------------------------------------------------------------------ */

const SCENES = [
  ["Upload", "Drop in a notebook, archive or source file."],
  ["AI Insights", "Risks are listed with the file and a fix."],
  ["AI Judge", "Claims are checked against the code."],
  ["Mentor sign-off", "Three human stages decide."],
  ["Share the proof", "One read-only link for recruiters."],
] as const;

function Scene({ i }: { i: number }) {
  if (i === 0)
    return (
      <div className="sc">
        <div className="sc-file"><span className="hp-doc" aria-hidden="true" /><span>demand_forecast.zip</span><span className="dim">2.1 MB</span></div>
        <div className="sc-progress"><span /></div>
        <p className="sc-line sc-d1">12 files found: 9 Python, 2 notebooks, 1 README</p>
        <p className="sc-line sc-d2">Opened in memory. Nothing was executed.</p>
        <p className="sc-line sc-d3"><span className="sc-hash">SHA-256</span> 32f0d4a7c59ab121c453c0cd5565…</p>
      </div>
    );
  if (i === 1)
    return (
      <div className="sc">
        {[
          ["High", "Accuracy is measured on training data", "train.py:48", "danger"],
          ["Medium", "Missing values are dropped without a count", "clean.py:21", "amber"],
          ["Low", "Random seed is not fixed", "train.py:12", "faint"],
        ].map(([sev, text, file, tone], k) => (
          <div className={`sc-find sc-d${k + 1}`} key={text}>
            <span className={`sev sev-${tone}`}>{sev}</span>
            <span className="sc-find-t">{text}</span>
            <code>{file}</code>
          </div>
        ))}
        <p className="sc-line sc-d4">Each finding has a suggested fix to read. Nothing is changed for you.</p>
      </div>
    );
  if (i === 2)
    return (
      <div className="sc">
        <p className="sc-box sc-d1"><span>You said</span>"Reaches 94% accuracy."</p>
        <p className="sc-box sc-box-bad sc-d2"><span>The code shows</span><code>accuracy_score(y_train, model.predict(X_train))</code></p>
        <p className="sc-box sc-box-q sc-d3"><span>Question for you</span>Was the 94% measured on data the model had not seen?</p>
        <p className="sc-line sc-d4">You answer. A mentor reads the answer and the code.</p>
      </div>
    );
  if (i === 3)
    return (
      <div className="sc">
        {[
          ["1", "Fix", "Meera Iyer, Daniel Fernandes", "Passed"],
          ["2", "Decide", "Priya Menon, Arjun Patel", "Accepted"],
          ["3", "Full review", "Kavita Nair, Sameer Rao", "Rated 7.5 on average"],
        ].map(([n, t, who, res], k) => (
          <div className={`sc-stage sc-d${k + 1}`} key={n}>
            <span className="sc-n">{n}</span>
            <span className="sc-stage-t"><strong>{t}</strong><span className="dim">{who}</span></span>
            <span className="sc-ok">{res}</span>
          </div>
        ))}
        <p className="sc-line sc-d4">Names are made up for this example.</p>
      </div>
    );
  return (
    <div className="sc">
      <div className="sc-score sc-d1"><span className="sc-big"><CountUp to={75} /></span><span className="dim">/100</span><span className="pill pill-sm sc-approved">Approved</span></div>
      {[["Feasibility", 8], ["Value", 7], ["Real-world validity", 6], ["Privacy and security", 9], ["Ethics and compliance", 8]].map(([l, n], k) => (
        <div className="sc-row" key={l as string}>
          <span>{l}</span>
          <span className="mock-bar"><span className="sc-fill" style={{ width: `${Number(n) * 10}%`, animationDelay: `${0.25 + k * 0.12}s` }} /></span>
          <span className="dim">{n}/10</span>
        </div>
      ))}
      <p className="sc-line sc-d4">A recruiter opens this with no account. No code is shown.</p>
    </div>
  );
}

export function DemoTour() {
  const still = reducedMotion();
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(!still);
  const [ref, visible] = useVisible<HTMLDivElement>();
  useEffect(() => {
    if (!auto || !visible) return;
    const id = window.setTimeout(() => setI((x) => (x + 1) % SCENES.length), 5200);
    return () => window.clearTimeout(id);
  }, [auto, visible, i]);
  return (
    <div className="tour" ref={ref}>
      <ol className="tour-steps" aria-label="Tour steps">
        {SCENES.map(([t, d], k) => (
          <li key={t}>
            <button
              type="button"
              className={k === i ? "is-on" : ""}
              aria-current={k === i ? "step" : undefined}
              onClick={() => {
                setI(k);
                setAuto(false);
              }}
            >
              <span className="tour-n">{k + 1}</span>
              <span className="tour-t"><strong>{t}</strong><span>{d}</span></span>
              {k === i && auto ? <span className="tour-bar" key={`${i}-${auto}`} aria-hidden="true" /> : null}
            </button>
          </li>
        ))}
      </ol>
      <div className="tour-stage" aria-live="polite">
        <div className="tour-top">
          <span className="mock-eyebrow">{SCENES[i]![0]}</span>
          <span className="pill pill-sm">Example, made-up data</span>
          <button type="button" className="tour-play" onClick={() => setAuto((a) => !a)} aria-pressed={auto}>
            {auto ? "Pause" : "Play"}
          </button>
        </div>
        <div key={i} className="tour-scene">
          <Scene i={i} />
        </div>
      </div>
    </div>
  );
}
