import { useEffect, useRef, useState, type ReactNode } from "react";
import { brand } from "../brand";
import { Logo } from "../components/ui";
import { DemoTour, usePresence } from "./Motion";
import "./landing.css";

const HAS_IO = typeof window !== "undefined" && "IntersectionObserver" in window;

/** Fades and lifts its children in the first time they scroll into view. Always visible without IntersectionObserver. */
function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(!HAS_IO);
  useEffect(() => {
    const el = ref.current;
    if (!el || !HAS_IO) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`rv${seen ? " rv-in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

const STEPS = [
  ["Upload", "A notebook, an archive or source files. The code is read as text and never run."],
  ["AI Insights", "Amazon Bedrock lists the risks, each with the file it is in and a suggested fix."],
  ["AI Judge", "It compares what you claim with what the code does, then asks two or three pointed questions."],
  ["Mentor sign-off", "Three human stages. A person makes every decision, and the AI only assists."],
  ["Share the proof", "Switch on a read-only page. A recruiter opens it with no account."],
] as const;

const STAGES = [
  ["1", "Fix", "Two mentors read the findings and either pass the project or send it back with fixes to make."],
  ["2", "Decide", "Legal and ethics mentors accept or reject it, with a written reason for a rejection."],
  ["3", "Full review", "Two senior mentors rate five criteria out of 10. The average becomes a score out of 100."],
] as const;

const ROLES = [
  ["Students", "var(--amber)", ["Upload a project and say what it does", "See every issue with a fix, before anyone else", "Answer the AI Judge's questions", "Share a page that proves the work"]],
  ["Mentors", "var(--teal)", ["See the evidence behind each finding", "Add findings the AI missed", "Pass, reject or request fixes with reasons", "Rate five criteria at the final stage"]],
  ["Recruiters", "var(--accent-hi)", ["Open one link, with no account", "See the score, who signed it off and why", "Check the file's fingerprint yourself", "Never see code or private comments"]],
] as const;

const AWS = ["Amazon Cognito", "API Gateway", "AWS Lambda", "Amazon S3", "Amazon EventBridge", "AWS Step Functions", "Amazon Bedrock", "Amazon DynamoDB", "AWS Amplify Hosting"];

const FAQ = [
  ["Does codeconquest run my code?", "No. Files are read and analysed as text. Notebooks, archives and scripts are never executed, and archives are opened in memory inside strict size limits."],
  ["Who decides, the AI or a person?", "A person. The AI finds issues and questions your claims, but mentors make every decision. Each AI finding shows its evidence and can be overridden by a mentor, so the AI is reviewable, never the final verdict."],
  ["What can a recruiter see?", "The score and how it was reached, who signed it off, what the AI found, and a SHA-256 fingerprint of the exact file reviewed. They never see your code, mentors' private comments, or your answers."],
  ["Can I take the page back?", "Yes. The page is off until you switch it on, and you can switch it off at any time. The link stops working immediately. Uploading a new version also retires the old link."],
  ["How do I know the file is the same?", "The platform records a SHA-256 fingerprint of the uploaded file. A recruiter can ask you for the file, hash it on their own computer, and compare. A match means it is the work the mentors reviewed."],
  ["What about secrets and personal data?", "Anything that looks like a key, token or personal detail is masked before a model sees it. Use made-up sample data in this demo."],
] as const;

function EvidenceMock() {
  return (
    <div className="mock" role="img" aria-label="Example of a public evidence page, with made-up data">
      <div className="mock-top">
        <span className="mock-eyebrow">Verified project evidence</span>
        <span className="pill pill-sm">Example, made-up data</span>
      </div>
      <h3 className="mock-title">Weekly demand forecast</h3>
      <p className="mock-sub">By Asha Rao · version 2 · signed off by 6 mentors</p>
      <div className="mock-score">
        <span className="mock-num">75</span>
        <span className="mock-of">/100</span>
        <span className="pill pill-sm mock-ok">Approved</span>
      </div>
      {[
        ["Feasibility", 8],
        ["Value", 7],
        ["Real-world validity", 6],
        ["Privacy and security", 9],
        ["Ethics and compliance", 8],
      ].map(([label, n]) => (
        <div className="mock-row" key={label as string}>
          <span>{label}</span>
          <span className="mock-bar"><span style={{ width: `${Number(n) * 10}%` }} /></span>
          <span className="mock-n">{n}/10</span>
        </div>
      ))}
      <p className="mock-hash"><span>SHA-256</span> 32f0d4a7c59ab121c453c0cd5565…</p>
    </div>
  );
}

function ClaimMock() {
  return (
    <div className="mock" role="img" aria-label="Example of the AI Judge comparing a claim with the code">
      <div className="mock-top">
        <span className="mock-eyebrow">AI Judge</span>
        <span className="pill pill-sm pill-amber">Conflict found</span>
      </div>
      <p className="mock-claim"><span>You said</span> "Reaches 94% accuracy."</p>
      <p className="mock-claim mock-code"><span>The code shows</span> <code>accuracy_score(y_train, model.predict(X_train))</code></p>
      <p className="mock-q"><span>Question for you</span> Was the 94% measured on data the model had not seen?</p>
      <p className="mock-note">The judge asks. You answer. A mentor reads both.</p>
    </div>
  );
}

export function LandingSections() {
  usePresence();
  return (
    <div className="lp-after">
      <section className="lp-sec lp-problem" id="problem" aria-labelledby="lp-problem">
        <div className="lp-wrap">
          <Reveal>
            <h2 id="lp-problem" className="lp-h2 center">Real work is easy to claim and hard to check.</h2>
          </Reveal>
          <div className="lp-beats">
            <Reveal><div className="beat"><span className="beat-tri" aria-hidden="true" /><p>A notebook says <strong>94% accurate</strong>. The code measures it on the training data.</p></div></Reveal>
            <Reveal delay={120}><div className="beat"><span className="beat-tri" aria-hidden="true" /><p>A recruiter can't tell if anyone qualified has looked at a student's project.</p></div></Reveal>
            <Reveal delay={240}><div className="beat"><span className="beat-tri" aria-hidden="true" /><p>Mentors don't have time to read every file, so good work goes unseen.</p></div></Reveal>
          </div>
        </div>
      </section>

      <section className="lp-sec" id="how" aria-labelledby="lp-how">
        <div className="lp-wrap">
          <Reveal>
            <p className="eyebrow">How it works</p>
            <h2 id="lp-how" className="lp-h2">From upload to proof, in five steps.</h2>
          </Reveal>
          <ol className="lp-steps">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <Reveal delay={i * 90} className="step-card">
                  <span className="step-n" aria-hidden="true">{i + 1}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-sec" id="demo" aria-labelledby="lp-demo">
        <div className="lp-wrap">
          <Reveal className="lp-copy lp-copy-wide">
            <p className="eyebrow">Live tour</p>
            <h2 id="lp-demo" className="lp-h2">Watch one project go through.</h2>
            <p>A sample project, start to finish. It plays on its own. Pick a step to jump to it.</p>
          </Reveal>
          <Reveal delay={100}><DemoTour /></Reveal>
        </div>
      </section>

      <section className="lp-sec" id="judge" aria-labelledby="lp-judge">
        <div className="lp-wrap lp-split">
          <Reveal className="lp-copy">
            <p className="eyebrow">AI Judge</p>
            <h2 id="lp-judge" className="lp-h2">An AI that questions, not one that decides.</h2>
            <p>The AI Judge reads your description and your files together. Where they disagree, it tells you and asks.</p>
            <ul className="lp-ticks">
              <li>Finds claims the code doesn't back up, such as accuracy measured on training data.</li>
              <li>Points to the file and line, and suggests a fix you can read and apply yourself.</li>
              <li>Every finding can be overridden by a mentor. Nothing is a final verdict.</li>
            </ul>
          </Reveal>
          <Reveal delay={120}><ClaimMock /></Reveal>
        </div>
      </section>

      <section className="lp-sec" id="mentors" aria-labelledby="lp-mentors">
        <div className="lp-wrap">
          <Reveal className="lp-copy lp-copy-wide">
            <p className="eyebrow">Mentor sign-off</p>
            <h2 id="lp-mentors" className="lp-h2">Three human stages. A person decides every one.</h2>
            <p>The AI gets mentors to the problems quickly. They do the judging.</p>
          </Reveal>
          <div className="lp-stages">
            {STAGES.map(([n, title, text], i) => (
              <Reveal key={n} delay={i * 110}>
                <div className="stage-card"><span className="stage-n">{n}</span><h3>{title}</h3><p>{text}</p></div>
              </Reveal>
            ))}
          </div>
          <Reveal className="lp-bands">
            <div className="band band-ok"><strong>75 and above</strong><span>Approved</span></div>
            <div className="band band-mid"><strong>50 to 74</strong><span>Conditional</span></div>
            <div className="band band-no"><strong>Below 50</strong><span>Not approved</span></div>
          </Reveal>
        </div>
      </section>

      <section className="lp-sec" id="evidence" aria-labelledby="lp-evidence">
        <div className="lp-wrap lp-split lp-split-rev">
          <Reveal delay={120}><EvidenceMock /></Reveal>
          <Reveal className="lp-copy">
            <p className="eyebrow">The proof</p>
            <h2 id="lp-evidence" className="lp-h2">One link a recruiter can trust.</h2>
            <p>Once a project is signed off, the student can switch on a public evidence page. No account is needed to read it.</p>
            <ul className="lp-ticks">
              <li>The score, how it was reached, and who signed it off.</li>
              <li>What the AI found, labelled as reviewable.</li>
              <li>A SHA-256 fingerprint, so anyone can check the file is the same work.</li>
              <li>Never the source code, mentors' private comments, or the student's answers.</li>
            </ul>
          </Reveal>
        </div>
      </section>

      <section className="lp-sec" id="roles" aria-labelledby="lp-roles">
        <div className="lp-wrap">
          <Reveal>
            <p className="eyebrow">Who it helps</p>
            <h2 id="lp-roles" className="lp-h2">Students, mentors and recruiters, on one page of truth.</h2>
          </Reveal>
          <div className="lp-roles">
            {ROLES.map(([title, color, items], i) => (
              <Reveal key={title} delay={i * 110}>
                <article className="role-card">
                  <span className="role-tri" style={{ ["--c" as string]: color }} aria-hidden="true" />
                  <h3>{title}</h3>
                  <ul>{items.map((t) => <li key={t}>{t}</li>)}</ul>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-sec" id="aws" aria-labelledby="lp-aws">
        <div className="lp-wrap">
          <Reveal className="lp-copy lp-copy-wide">
            <p className="eyebrow">Built on AWS</p>
            <h2 id="lp-aws" className="lp-h2">Serverless from the first click to the last.</h2>
            <p>Every service on this list does real work in the app you are looking at.</p>
          </Reveal>
          <Reveal>
            <ul className="lp-aws" aria-label="AWS services used">
              {AWS.map((s) => <li key={s}>{s}</li>)}
            </ul>
          </Reveal>
        </div>
      </section>

      <section className="lp-sec" id="faq" aria-labelledby="lp-faq">
        <div className="lp-wrap lp-faq-grid">
          <Reveal className="lp-copy">
            <p className="eyebrow">Safety and answers</p>
            <h2 id="lp-faq" className="lp-h2">What happens to your project.</h2>
            <ul className="lp-ticks">
              <li>Code is read as text and never executed.</li>
              <li>Secrets and personal data are masked before any model sees them.</li>
              <li>Every upload, decision and override is in an audit log.</li>
              <li>Uploads are deleted after 30 days. Use made-up sample data here.</li>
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
          <h2 id="lp-final" className="lp-h2 center">Your work deserves proof.<br />Start with one project.</h2>
          <div className="lp-cta-row center">
            <a className="btn" href="#top" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Sign in or create an account</a>
          </div>
        </Reveal>
      </section>

      <footer className="lp-footer">
        <div className="lp-wrap lp-foot-in">
          <span className="brand"><Logo /> {brand.appName}</span>
          <p>The AI can be wrong. It finds and questions; mentors decide, and every decision is kept in an audit log. All sample data in this demo is made up.</p>
        </div>
      </footer>
    </div>
  );
}
