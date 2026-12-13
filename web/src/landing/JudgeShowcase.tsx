import { JudgeScene, type JudgeMood } from "../components/JudgeRobot";
import { useInView, useScript } from "../hooks/useInView";

interface Step {
  mood: JudgeMood;
  /** Said out loud in a speech bubble. */
  say?: string;
  /** Shown in a thinking bubble. */
  thought?: string;
  ms: number;
  /** Index of the question being asked, if any. */
  q?: number;
  verdict?: "approve" | "reject";
}

interface Case {
  file: string;
  claim: string;
  evidence: string;
  reason: string;
  steps: Step[];
}

const QUESTIONS = ["Does this already exist?", "Can it really be built?", "Is it worth the investment?", "Does the code match the claims?"];

const CASES: Case[] = [
  {
    file: "demand-forecast.ipynb",
    claim: "Forecast error of 6% on held-out weeks",
    evidence: "Held-out split found in cell 14",
    reason: "The claims match the code and the evaluation is sound. A mentor reads it next.",
    steps: [
      { mood: "typing", thought: "…", ms: 1700 },
      { mood: "searching", thought: "Searching the code…", ms: 2300 },
      { mood: "thinking", thought: "hmm", ms: 1500 },
      { mood: "asking", say: QUESTIONS[0]!, q: 0, ms: 2500 },
      { mood: "asking", say: QUESTIONS[1]!, q: 1, ms: 2500 },
      { mood: "thinking", thought: "Weighing it up…", ms: 1700 },
      { mood: "asking", say: QUESTIONS[2]!, q: 2, ms: 2500 },
      { mood: "asking", say: QUESTIONS[3]!, q: 3, ms: 2500 },
      { mood: "approve", say: "No conflicts. Over to the mentors.", verdict: "approve", ms: 4200 },
    ],
  },
  {
    file: "credit-scoring-v1.ipynb",
    claim: "94% accuracy",
    evidence: "Measured on the training data only",
    reason: "Accuracy is measured on the training data only. A fix is suggested, and a mentor makes the call.",
    steps: [
      { mood: "typing", thought: "…", ms: 1700 },
      { mood: "searching", thought: "Searching the code…", ms: 2300 },
      { mood: "thinking", thought: "hmm", ms: 1500 },
      { mood: "asking", say: QUESTIONS[0]!, q: 0, ms: 2500 },
      { mood: "asking", say: QUESTIONS[1]!, q: 1, ms: 2500 },
      { mood: "thinking", thought: "Thinking…", ms: 1700 },
      { mood: "asking", say: QUESTIONS[2]!, q: 2, ms: 2500 },
      { mood: "asking", say: QUESTIONS[3]!, q: 3, ms: 2500 },
      { mood: "reject", say: "Conflict found. See the fixes.", verdict: "reject", ms: 4200 },
    ],
  },
];

const FLAT = CASES.flatMap((c, ci) => c.steps.map((s, si) => ({ ...s, ci, si })));
const DURATIONS = FLAT.map((s) => s.ms);
const REST = CASES[0]!.steps.length - 1;

/** The robot judge on a loop: types, searches, thinks, raises an eyebrow, and flags or clears two sample cases. */
export function JudgeShowcase() {
  const [ref, inView] = useInView<HTMLDivElement>("-10% 0px");
  const [i] = useScript(DURATIONS, inView, REST);
  const step = FLAT[i]!;
  const c = CASES[step.ci]!;
  const askedUpTo = step.verdict ? 4 : step.q !== undefined ? step.q : step.si >= 6 ? 3 : step.si >= 4 ? 2 : step.si >= 3 ? 1 : 0;

  return (
    <div className="lp-judge" ref={ref}>
      <JudgeScene mood={step.mood} {...(step.say ? { say: step.say } : {})} {...(step.thought ? { thought: step.thought } : {})} caption="Example, made-up data, played on a loop" />
      <aside className={`case${step.verdict ? ` case-${step.verdict}` : ""}`} key={step.ci} aria-label="Sample case file">
        <div className="case-head">
          <span className="case-tag">Case file</span>
          <strong>{c.file}</strong>
        </div>
        <dl className="case-claims">
          <div><dt>The team says</dt><dd>{c.claim}</dd></div>
          <div className={step.si >= 2 ? "is-on" : ""}><dt>The code shows</dt><dd>{step.si >= 2 ? c.evidence : "Reading the files…"}</dd></div>
        </dl>
        <ol className="case-q">
          {QUESTIONS.map((q, n) => {
            const state = n < askedUpTo || step.verdict ? "done" : n === step.q ? "now" : "todo";
            return (
              <li key={q} className={`cq cq-${state}`}>
                <span className="cq-mark" aria-hidden="true" />
                {q}
              </li>
            );
          })}
        </ol>
        <div className="case-verdict" aria-live="off">
          {step.verdict ? (
            <>
              <span className="case-stamp">{step.verdict === "approve" ? "NO CONFLICT" : "CONFLICT FOUND"}</span>
              <p>{c.reason}</p>
            </>
          ) : (
            <p className="dim">Waiting for the judge…</p>
          )}
        </div>
      </aside>
    </div>
  );
}
