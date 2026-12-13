import { ScoreGauge, TriBot, VoteTri } from "../components/TriBot";
import { useInView, useScript } from "../hooks/useInView";

const STEPS = [
  ["Upload", "Drop in a notebook, an archive or source files."],
  ["AI Insights", "Issues with file references, and a small fix to read."],
  ["AI Judge", "Questions about the claims, then approve or reject."],
  ["AI Council", "Specialists discuss, ask, debate and vote."],
  ["Score", "A colour, a number and the issues to fix."],
] as const;
const DURATIONS = [3600, 4600, 4200, 4400, 5200] as const;

const FILES = [
  ["credit_scoring.ipynb", "212 KB"],
  ["README.md", "3 KB"],
  ["data/sample.csv", "48 KB"],
];
const FINDINGS = [
  ["high", "Accuracy is reported on the training data only", "credit_scoring.ipynb · cell 14"],
  ["medium", "No validation of input columns", "pipeline.py · line 31"],
  ["low", "Unused import left in the notebook", "credit_scoring.ipynb · cell 2"],
] as const;

/** A scripted tour of one project through the five stages, in a mock window. Auto-plays; the steps are clickable. */
export function DemoTour() {
  const [ref, inView] = useInView<HTMLDivElement>("-10% 0px");
  const [i, setI] = useScript(DURATIONS, inView, 4);

  return (
    <div className="tour" ref={ref}>
      <ol className="tour-steps" aria-label="Tour steps">
        {STEPS.map(([title, text], n) => (
          <li key={title}>
            <button type="button" className={`tour-step${n === i ? " is-now" : n < i ? " is-done" : ""}`} aria-current={n === i ? "step" : undefined} onClick={() => setI(n)}>
              <span className="tour-n" aria-hidden="true">{n + 1}</span>
              <span>
                <strong>{title}</strong>
                <span className="tour-text">{text}</span>
              </span>
              <span className="tour-bar" aria-hidden="true"><i key={n === i ? `p${i}` : "x"} style={{ animationDuration: `${DURATIONS[n]}ms` }} /></span>
            </button>
          </li>
        ))}
      </ol>

      <div className="mock" role="img" aria-label={`Mock screen: ${STEPS[i]![0]}`}>
        <div className="mock-bar"><i /><i /><i /><span>credit-scoring-v1 · {STEPS[i]![0]}</span></div>
        <div className="mock-track" aria-hidden="true">
          {STEPS.map(([t], n) => (
            <span key={t} className={n === i ? "is-now" : n < i ? "is-done" : ""}><svg viewBox="0 0 20 18" width="14" height="13"><polygon points="10,1.5 18.5,16.5 1.5,16.5" /></svg>{t}</span>
          ))}
        </div>
        <div className="mock-body" key={i}>
          {i === 0 ? (
            <ul className="mock-files">
              {FILES.map(([name, size], n) => (
                <li key={name} style={{ ["--i" as string]: n }}>
                  <span>{name}</span><em>{size}</em><i className="mock-prog" />
                </li>
              ))}
              <li className="mock-note">Code is read, never run.</li>
            </ul>
          ) : i === 1 ? (
            <ul className="mock-finds">
              {FINDINGS.map(([sev, title, where], n) => (
                <li key={title} style={{ ["--i" as string]: n }}>
                  <span className={`sev sev-${sev}`}>{sev}</span>
                  <div><strong>{title}</strong><small>{where}</small></div>
                  {n === 0 ? <span className="mock-help">Help me fix this</span> : null}
                </li>
              ))}
              <li className="mock-diff" style={{ ["--i" as string]: 3 }}>
                <code className="d-old">- score = accuracy(model, X_train, y_train)</code>
                <code className="d-new">+ score = accuracy(model, X_test, y_test)</code>
                <small>Suggestion only. Nothing is changed or run.</small>
              </li>
            </ul>
          ) : i === 2 ? (
            <div className="mock-judge">
              <TriBot member="legal" mood="talk" size={96} />
              <div className="mock-chat">
                <p className="m-q" style={{ ["--i" as string]: 0 }}>Does this already exist?</p>
                <p className="m-a" style={{ ["--i" as string]: 1 }}>Not as an open model for our data.</p>
                <p className="m-q" style={{ ["--i" as string]: 2 }}>Is 94% measured on data it has never seen?</p>
                <p className="m-a" style={{ ["--i" as string]: 3 }}>We re-ran it on a held-out set: 88%.</p>
                <p className="m-v" style={{ ["--i" as string]: 4 }}>APPROVED</p>
              </div>
            </div>
          ) : i === 3 ? (
            <div className="mock-council">
              <p className="mock-phases"><span>1 Discuss</span><span>2 Ask the team</span><span>3 Debate</span></p>
              <div className="mock-votes">
                {(["approve", "approve", "conditional", "approve", "approve", "conditional"] as const).map((v, n) => (
                  <span key={n} style={{ ["--i" as string]: n }}><VoteTri vote={v} size={34} /></span>
                ))}
              </div>
              <p className="dim">Six seats, chosen for what this project needs.</p>
            </div>
          ) : (
            <div className="mock-score">
              <div className="mock-gauge"><ScoreGauge total={78} label="Score" /></div>
              <div>
                <p className="lp-result-head">Goes through</p>
                <ul className="issue-list"><li>Document where the data comes from</li><li>Add a test for the input check</li></ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
