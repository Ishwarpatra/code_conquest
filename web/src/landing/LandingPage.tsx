import { useEffect, useState, type ReactNode } from "react";
import type { PlatformConfig, UserProfile } from "../api/types";
import { brand } from "../brand";
import { Logo } from "../components/ui";
import { HAS_IO, useInView } from "../hooks/useInView";
import { prefersReducedMotion } from "../hooks/useCycle";
import { ROLE } from "../status";
import { initials } from "./DemoPicker";
import { CouncilShowcase } from "./CouncilShowcase";
import { DemoTour } from "./DemoTour";
import { HeroArt } from "./HeroArt";
import { JudgeShowcase } from "./JudgeShowcase";
import { StepArt } from "./StepArt";

function jump(id: string) {
  const el = document.getElementById(id);
  el?.scrollIntoView?.({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  if (el) {
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
}

function Jump({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        jump(to);
      }}
    >
      {children}
    </a>
  );
}

/** Fades and lifts its children in the first time they scroll into view. */
function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const [ref, inView] = useInView<HTMLDivElement>("0px 0px -8% 0px");
  const [seen, setSeen] = useState(!HAS_IO);
  useEffect(() => {
    if (inView) setSeen(true);
  }, [inView]);
  return (
    <div ref={ref} className={`rv${seen ? " rv-in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

const HOW = [
  ["Upload", "Notebooks, archives or source files. The code is read, never run."],
  ["AI Insights", "Amazon Bedrock reads the code and lists the issues with file references. Help me fix this shows a small edit to read."],
  ["AI Judge", "A robot judge compares the team's claims with the code, asks pointed questions, then approves or rejects."],
  ["AI Council", "Specialist robots, as many as the project needs, discuss it, question the team, debate, and agree a score out of 100."],
] as const;

const FAQ = [
  ["Does codeconquest run my code?", "No. Files are read and analysed as text. Notebooks, archives and scripts are never executed."],
  ["Which model reads my project?", "Amazon Bedrock, with structured output that is validated before it is used. If no model is configured, a built-in rule set still produces the same screens, labelled as rules and not a model."],
  ["What does the council's score mean?", "It is the average of the council's ratings for feasibility, value, real-world validity, privacy and security, and ethics and compliance. It shows as green, amber or red, and always comes with the issues to fix. It never says accepted or rejected."],
  ["Who makes the decision, the AI or a person?", "The AI Judge and AI Council decide. Reviewers have read-only access and can add or dismiss findings, and every verdict, council phase and score is recorded in the audit log. The AI can be wrong, which is why the reasoning is always shown."],
  ["Does every project get a full council?", "No. One small, clean file takes the fast track with no council. Larger or riskier projects get more seats, up to twelve, with specialists seated only when the findings call for them."],
] as const;

export function LandingPage({
  mode,
  config,
  onPickDemo,
  mismatch,
}: {
  mode: "demo" | "cognito";
  config: PlatformConfig;
  onPickDemo?: (id: string) => void;
  mismatch?: ReactNode;
}) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const quick = (["team", "reviewer", "admin"] as const)
    .map((r) => config.demoUsers.find((u) => u.role === r))
    .filter((u): u is UserProfile => Boolean(u));

  return (
    <div className="lp">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className={`lp-header${scrolled ? " is-scrolled" : ""}`}>
        <a className="brand" href="#/" aria-label={`${brand.appName} home`} onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" }); }}>
          <Logo />
          <span>{brand.appName}</span>
        </a>
        <nav className="lp-nav" aria-label="Sections">
          <Jump to="how">How it works</Jump>
          <Jump to="judge">AI Judge</Jump>
          <Jump to="council">AI Council</Jump>
          <Jump to="roles">Who it's for</Jump>
          <Jump to="faq">FAQ</Jump>
        </nav>
        <div className="lp-actions">
          <Jump to="demo" className="btn btn-ghost btn-sm">Demo</Jump>
          <a className="btn btn-sm" href="#/signin">Sign in</a>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="lp-main">
        {mismatch ? <div className="lp-wrap lp-mismatch">{mismatch}</div> : null}

        <section className="lp-hero lp-wrap" aria-labelledby="lp-h1">
          <div className="lp-hero-copy">
            <p className="eyebrow">{brand.tagline}</p>
            <h1 id="lp-h1">Ship AI that has been checked.</h1>
            <p className="lp-lede">
              {brand.appName} reads your project's actual files, questions the team where the claims and the code disagree, and lets an AI Judge and a council of
              specialist robots decide whether it goes through.
            </p>
            <div className="lp-cta-row">
              <a className="btn" href="#/signin">Sign in</a>
              <Jump to="demo" className="btn btn-ghost">Watch the demo</Jump>
            </div>
            <ul className="lp-trust" aria-label="Highlights">
              <li>Code is read, never run</li>
              <li>Every verdict in the audit log</li>
              <li>Fixes shown, never applied</li>
            </ul>
          </div>
          <HeroArt />
        </section>

        <section className="lp-sec lp-problem" aria-labelledby="lp-problem">
          <div className="lp-wrap">
            <Reveal><h2 id="lp-problem" className="lp-h2 center">AI projects are easy to claim and hard to check.</h2></Reveal>
            <div className="lp-beats">
              <Reveal delay={0}><div className="beat"><span className="beat-tri" aria-hidden="true" /><p>A notebook says <strong>94% accurate</strong>. The code measures it on the training data.</p></div></Reveal>
              <Reveal delay={120}><div className="beat"><span className="beat-tri" aria-hidden="true" /><p>Reviews sit in inboxes. Nobody has the time to read every notebook line by line.</p></div></Reveal>
              <Reveal delay={240}><div className="beat"><span className="beat-tri" aria-hidden="true" /><p>The people who should decide end up hunting for the problems instead.</p></div></Reveal>
            </div>
          </div>
        </section>

        <section className="lp-sec" id="how" aria-labelledby="lp-how">
          <div className="lp-wrap">
            <Reveal>
              <p className="eyebrow">How it works</p>
              <h2 id="lp-how" className="lp-h2">Four steps from upload to a score.</h2>
            </Reveal>
            <ol className="lp-how">
              {HOW.map(([title, text], n) => (
                <li key={title}>
                  <Reveal delay={n * 110} className="how-card">
                    <StepArt step={n as 0 | 1 | 2 | 3} />
                    <span className="how-n" aria-hidden="true">{n + 1}</span>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </Reveal>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-sec" id="judge" aria-labelledby="lp-judge">
          <div className="lp-wrap lp-split">
            <Reveal className="lp-copy">
              <p className="eyebrow">Step 3 · AI Judge</p>
              <h2 id="lp-judge" className="lp-h2">A judge that actually reads the code.</h2>
              <p>The robot judge sits at its desk with the team's description and the files. It types, searches, thinks, and raises an eyebrow when something doesn't add up.</p>
              <ul className="lp-ticks">
                <li>Asks whether this already exists, whether it can be built, and whether it is worth the investment.</li>
                <li>Compares what the team says with what the code shows.</li>
                <li>Approves or rejects with reasons. A rejection tells you what to fix before you upload again.</li>
              </ul>
            </Reveal>
            <JudgeShowcase />
          </div>
        </section>

        <section className="lp-sec" id="council" aria-labelledby="lp-council">
          <div className="lp-wrap">
            <Reveal className="lp-copy lp-copy-wide">
              <p className="eyebrow">Step 4 · AI Council</p>
              <h2 id="lp-council" className="lp-h2">A jury of specialists, sized to your project.</h2>
              <p>Once the judge approves, a council of triangle robots, each with a role prop, takes it through three phases.</p>
            </Reveal>
            <CouncilShowcase />
            <div className="lp-phase-cards">
              <Reveal delay={0}><div className="pc"><span>1</span><h3>Discuss</h3><p>Each member speaks from their own area: documents, code clean-up, privacy, legal, ethics.</p></div></Reveal>
              <Reveal delay={120}><div className="pc"><span>2</span><h3>Ask the team</h3><p>The council asks its own questions, different from the judge's, before it decides.</p></div></Reveal>
              <Reveal delay={240}><div className="pc"><span>3</span><h3>Debate</h3><p>Members take stances, trade arguments and agree a score with the issues to fix.</p></div></Reveal>
            </div>
            <Reveal className="lp-tiers">
              <div className="tier-card"><span className="tier tier-fast">Fast track</span><p>One small, clean file. No council; the judge's ratings give the score.</p></div>
              <div className="tier-card"><span className="tier tier-standard">Standard</span><p>The standing members plus the specialists the findings call for.</p></div>
              <div className="tier-card"><span className="tier tier-full">Full</span><p>All seven core members plus specialists, up to twelve seats, for big or risky projects.</p></div>
            </Reveal>
          </div>
        </section>

        <section className="lp-sec" id="roles" aria-labelledby="lp-roles">
          <div className="lp-wrap">
            <Reveal>
              <p className="eyebrow">Who it's for</p>
              <h2 id="lp-roles" className="lp-h2">One workflow, three kinds of people.</h2>
            </Reveal>
            <div className="lp-roles">
              <Reveal><article className="role-card"><span className="role-tri" style={{ ["--c" as string]: "var(--amber)" }} /><h3>Project teams</h3><ul><li>Upload a project and its description</li><li>Read the issues and a suggested fix for each</li><li>Answer the judge and the council</li><li>Upload a new version after a rejection</li></ul></article></Reveal>
              <Reveal delay={120}><article className="role-card"><span className="role-tri" style={{ ["--c" as string]: "var(--teal)" }} /><h3>Reviewers</h3><ul><li>Read every project, finding and verdict</li><li>Add findings the AI missed</li><li>Dismiss findings with a written reason</li><li>See the council's full reasoning</li></ul></article></Reveal>
              <Reveal delay={240}><article className="role-card"><span className="role-tri" style={{ ["--c" as string]: "var(--accent-hi)" }} /><h3>Admins</h3><ul><li>Set who is a team member, reviewer or admin</li><li>Follow every verdict in the audit log</li><li>Keep the platform's roles in one place</li></ul></article></Reveal>
            </div>
          </div>
        </section>

        <section className="lp-sec" id="demo" aria-labelledby="lp-demo">
          <div className="lp-wrap">
            <Reveal className="lp-copy lp-copy-wide">
              <p className="eyebrow">Demo</p>
              <h2 id="lp-demo" className="lp-h2">Watch one project go through.</h2>
              <p>A short scripted tour of a sample project. Click a step to jump to it.</p>
            </Reveal>
            <DemoTour />
            {mode === "demo" && quick.length ? (
              <div className="lp-try">
                <h3>Or try the real thing with sample data</h3>
                <p className="dim">Demo mode has no passwords, and everyone shares the same data. Don't use real or confidential projects.</p>
                <ul className="lp-try-list">
                  {quick.map((u) => (
                    <li key={u.id}>
                      <button type="button" className="picker-btn" onClick={() => onPickDemo?.(u.id)}>
                        <span className="avatar" aria-hidden="true">{initials(u.name)}</span>
                        <span className="picker-who"><strong>Try as {u.name}</strong><span>{ROLE[u.role]}</span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : mode === "cognito" ? (
              <p className="lp-try dim">Ready to use your own project? <a href="#/signin">Sign in or create an account</a>.</p>
            ) : null}
          </div>
        </section>

        <section className="lp-sec" id="faq" aria-labelledby="lp-faq">
          <div className="lp-wrap lp-faq-grid">
            <Reveal className="lp-copy">
              <p className="eyebrow">Safety and answers</p>
              <h2 id="lp-faq" className="lp-h2">What happens to your project.</h2>
              <ul className="lp-ticks">
                <li>Code is read as text and never executed.</li>
                <li>Anything the team types is masked before a model sees it.</li>
                <li>Every AI verdict, council phase and score is kept in the audit log.</li>
                <li>Fix suggestions are shown for you to read. Nothing is applied.</li>
              </ul>
            </Reveal>
            <Reveal delay={120}>
              <div className="lp-faq">
                {FAQ.map(([q, a]) => (
                  <details key={q}>
                    <summary>{q}</summary>
                    <p>{a}</p>
                  </details>
                ))}
              </div>
            </Reveal>
          </div>
        </section>

        <section className="lp-sec lp-final" aria-labelledby="lp-final">
          <Reveal className="lp-wrap lp-final-in">
            <span className="final-tri" aria-hidden="true" />
            <h2 id="lp-final" className="lp-h2 center">Your project has a story.<br />Let the judge check it.</h2>
            <div className="lp-cta-row center">
              <a className="btn" href="#/signin">Sign in</a>
              <Jump to="demo" className="btn btn-ghost">Watch the demo</Jump>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-foot-in">
          <span className="brand"><Logo /> {brand.appName}</span>
          <nav aria-label="Footer">
            <Jump to="how">How it works</Jump>
            <Jump to="demo">Demo</Jump>
            <Jump to="faq">FAQ</Jump>
            <a href="#/signin">Sign in</a>
          </nav>
          <p>The AI Judge and AI Council can be wrong. Every verdict is kept in the audit log, and reviewers can add or dismiss findings.</p>
        </div>
      </footer>
    </div>
  );
}
