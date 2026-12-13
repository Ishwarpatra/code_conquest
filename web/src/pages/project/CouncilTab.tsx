import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { messageFrom } from "../../api/errors";
import type { Council, CouncilQuestion, MemberId, Project } from "../../api/types";
import { ScoreGauge, TeamBot, TriBot, VoteTri, type BotMood } from "../../components/TriBot";
import { Notice } from "../../components/ui";
import { memberShort, memberTitle, SCORE_WORDS, seatPositions, VOTE } from "../../council";
import { prefersReducedMotion } from "../../hooks/useCycle";
import { href } from "../../router";
import { useSession } from "../../session/Session";
import { CouncilGate } from "./CouncilGate";

type Who = MemberId | "team";
interface Turn {
  phase: 1 | 2 | 3;
  from: Who;
  to?: Who;
  text: string;
  concerns?: string[];
}

const PHASES = [
  { n: 1, label: "Discussion", hint: "Each member speaks from their own area" },
  { n: 2, label: "Questions for you", hint: "The council asks the team its own questions" },
  { n: 3, label: "Debate", hint: "They take stances and reach a consensus" },
] as const;

const whoTitle = (w: Who) => (w === "team" ? "Project team" : memberTitle(w));
const whoShort = (w: Who) => (w === "team" ? "Project team" : memberShort(w));

function turnsOf(c: Council): Turn[] {
  const out: Turn[] = [];
  for (const s of c.statements) out.push({ phase: 1, from: s.member, text: s.text, concerns: s.concerns });
  for (const q of c.questions) {
    out.push({ phase: 2, from: q.member, to: "team", text: q.question });
    if (q.answer) out.push({ phase: 2, from: "team", to: q.member, text: q.answer });
  }
  for (const d of c.debate) out.push({ phase: 3, from: d.member, ...(d.to ? { to: d.to } : {}), text: d.text });
  return out;
}

/** Highlights each turn in order, like watching the room talk. Starts when turns arrive; skipped for reduced motion. */
function usePlayback(count: number, autoOnMount: boolean) {
  const [idx, setIdx] = useState<number | null>(null);
  const seen = useRef(autoOnMount ? 0 : count);
  useEffect(() => {
    if (count > seen.current && !prefersReducedMotion()) setIdx(seen.current);
    seen.current = count;
  }, [count]);
  useEffect(() => {
    if (idx === null) return;
    const t = window.setTimeout(() => setIdx((i) => (i !== null && i + 1 < count ? i + 1 : null)), 3400);
    return () => window.clearTimeout(t);
  }, [idx, count]);
  return { idx, replay: () => setIdx(0), stop: () => setIdx(null), jump: (i: number) => setIdx(i) };
}

export function CouncilTab({ project: p, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const c = p.council?.version === p.version ? p.council : undefined;
  const beyondJudge = p.status === "judge_approved" || p.status === "council_discuss" || p.status === "council_questions" || p.status === "council_debate" || p.status === "scored";
  const turns = c ? turnsOf(c) : [];
  const playback = usePlayback(turns.length, p.status !== "scored");

  if (!c || !beyondJudge) {
    return (
      <div className="card placeholder">
        <TriBot member="caio" size={70} />
        <p>The AI Council sits after the AI Judge approves.</p>
        <a className="btn btn-ghost btn-sm" href={href.project(p.id, "judge")}>Go to the AI Judge</a>
      </div>
    );
  }

  const convened = c.phase > 0;
  const working = (p.status === "council_discuss" || p.status === "council_debate") && !p.aiError;
  const active = playback.idx !== null ? turns[playback.idx] : undefined;
  const phaseNow = p.status === "council_discuss" ? 1 : p.status === "council_questions" ? 2 : p.status === "council_debate" ? 3 : p.status === "scored" ? 4 : 0;
  const voted = c.stances.length > 0;

  return (
    <div className="council">
      {convened ? <PhaseSteps now={phaseNow} /> : null}

      {p.status === "scored" ? <Result project={p} council={c} /> : null}

      <section className="card council-room" aria-labelledby="room-h">
        <div className="room-head">
          <h2 id="room-h" className="card-title">
            {convened ? "The council room" : "The council that would sit"}
            <span className={`tier tier-${c.plan.tier}`}>{c.plan.tier === "fast" ? "Fast track" : c.plan.tier === "standard" ? "Standard council" : "Full council"} · {c.plan.seats.length} seat{c.plan.seats.length === 1 ? "" : "s"}</span>
          </h2>
          <p className="dim">{c.plan.reason}</p>
        </div>

        <CouncilStage council={c} status={p.status} working={working} active={active} voted={voted} />

        <div className="speaker-strip" role="status" aria-live="polite">
          {active ? (
            <p key={playback.idx}>
              <strong>{whoTitle(active.from)}</strong>
              {active.to ? <span className="dim"> to {whoShort(active.to)}</span> : null}
              <span className="speaker-text">{active.text}</span>
            </p>
          ) : working ? (
            <p className="dim">{p.status === "council_discuss" ? "The members are reading the project and preparing what to say…" : "The members are arguing it out and settling on a stance…"}</p>
          ) : p.aiError && (p.status === "council_discuss" || p.status === "council_debate") ? (
            <p className="dim">The council stopped. Use “Try again” above.</p>
          ) : turns.length ? (
            <p className="dim">
              {playback.idx === null ? "Press replay to watch the room talk it through, or read the transcript below." : ""}
              <button type="button" className="text-btn" onClick={playback.replay}>Replay the discussion</button>
            </p>
          ) : (
            <p className="dim">Nobody has spoken yet.</p>
          )}
          {playback.idx !== null ? <button type="button" className="text-btn" onClick={playback.stop}>Skip</button> : null}
        </div>

        <details className="seat-why">
          <summary>Who is seated, and why</summary>
          <ul>
            {c.plan.seats.map((s) => (
              <li key={s.id}><strong>{memberTitle(s.id)}</strong> <span className="dim">— {s.why}</span></li>
            ))}
          </ul>
          {c.plan.dropped.length ? <p className="hint">Also useful but the room was full: {c.plan.dropped.map((d) => memberShort(d)).join(", ")}.</p> : null}
        </details>
      </section>

      <CouncilGate project={p} onChange={onChange} />

      {p.status === "council_questions" ? <CouncilQuestions project={p} council={c} onChange={onChange} /> : null}

      {turns.length ? <Transcript turns={turns} activeIndex={playback.idx} onPick={playback.jump} /> : null}

      {voted ? <Stances council={c} /> : null}
    </div>
  );
}

function PhaseSteps({ now }: { now: number }) {
  return (
    <ol className="phases" aria-label="Council phases">
      {PHASES.map((ph) => {
        const state = now > ph.n || now === 4 ? "done" : now === ph.n ? "current" : "todo";
        return (
          <li key={ph.n} className={`phase phase-${state}`} aria-current={state === "current" ? "step" : undefined}>
            <svg viewBox="0 0 24 22" width="26" height="24" aria-hidden="true">
              <polygon points="12,2 22,20 2,20" fill={state === "todo" ? "none" : "currentColor"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            </svg>
            <span><strong>{ph.label}</strong><span className="dim small"> {ph.hint}</span></span>
            <span className="sr-only"> ({state === "done" ? "done" : state === "current" ? "now" : "later"})</span>
          </li>
        );
      })}
    </ol>
  );
}

function CouncilStage({ council: c, status, working, active, voted }: { council: Council; status: Project["status"]; working: boolean; active: Turn | undefined; voted: boolean }) {
  const pos = seatPositions(c.plan.seats.length);
  const asking = status === "council_questions";
  return (
    <div className={`council-stage${working ? " is-working" : ""}`} data-seats={c.plan.seats.length}>
      <div className="council-table" aria-hidden="true" />
      <div className="council-center" aria-hidden="true">
        {asking ? (
          <>
            <TeamBot size={64} />
            <span className="center-label">Your turn</span>
          </>
        ) : active?.from === "team" ? (
          <>
            <TeamBot size={64} />
            <span className="center-label">Project team</span>
          </>
        ) : (
          <span className="center-label">{status === "judge_approved" ? "Not yet convened" : status === "scored" ? "Done" : working ? "In session" : ""}</span>
        )}
      </div>
      <ul className="seats">
        {c.plan.seats.map((s, i) => {
          const stance = c.stances.find((x) => x.member === s.id);
          const speaking = active?.from === s.id;
          const listening = active?.to === s.id;
          const mood: BotMood = speaking ? "talk" : listening ? "listen" : working ? "think" : "idle";
          return (
            <li
              key={s.id}
              className={`seat${speaking ? " is-speaking" : ""}${listening ? " is-listening" : ""}`}
              style={{ ["--x" as string]: `${pos[i]!.x}%`, ["--y" as string]: `${pos[i]!.y}%`, ["--i" as string]: i } as CSSProperties}
            >
              <TriBot member={s.id} mood={mood} />
              <span className="seat-name">{memberShort(s.id)}</span>
              {voted && stance ? (
                <span className="seat-vote"><VoteTri vote={stance.vote} /></span>
              ) : null}
              <span className="sr-only">{memberTitle(s.id)}{stance ? `: ${VOTE[stance.vote].label}` : ""}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CouncilQuestions({ project: p, council: c, onChange }: { project: Project; council: Council; onChange: (p: Project) => void }) {
  const { api, user } = useSession();
  const isOwner = p.ownerId === user.id;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = c.questions.filter((q) => !q.answer);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    const answers = open.map((q) => ({ questionId: q.id, answer: (drafts[q.id] ?? "").trim() })).filter((a) => a.answer);
    if (answers.length === 0) {
      setError("Answer at least one question.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onChange(await api.answerCouncil(p.id, answers));
      setDrafts({});
      setAttempted(false);
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card questions council-questions" onSubmit={submit} noValidate aria-labelledby="cq-h">
      <h2 id="cq-h" className="card-title">The council's questions for the team</h2>
      <p className="hint">These are different from the judge's. The debate starts once every question is answered.</p>
      {!isOwner ? <Notice tone="info">Waiting for {p.ownerName} to answer.</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <ol className="q-list">
        {c.questions.map((q) => (
          <CouncilQuestionRow key={q.id} q={q} canAnswer={isOwner && !busy} draft={drafts[q.id] ?? ""} invalid={attempted && !(drafts[q.id] ?? "").trim()} onDraft={(v) => setDrafts((d) => ({ ...d, [q.id]: v }))} />
        ))}
      </ol>
      {isOwner && open.length > 0 ? <button type="submit" className="btn" disabled={busy}>{busy ? "Saving…" : "Send answers to the council"}</button> : null}
    </form>
  );
}

function CouncilQuestionRow({ q, canAnswer, draft, invalid, onDraft }: { q: CouncilQuestion; canAnswer: boolean; draft: string; invalid: boolean; onDraft: (v: string) => void }) {
  return (
    <li className="q q-council">
      <div className="q-asker">
        <TriBot member={q.member} size={44} />
        <span className="small"><strong>{memberTitle(q.member)}</strong> asks</span>
      </div>
      <p className="q-text" id={`cq-${q.id}`}>{q.question}</p>
      {q.answer ? (
        <blockquote className="answer">{q.answer}</blockquote>
      ) : canAnswer ? (
        <>
          <label className="sr-only" htmlFor={`ca-${q.id}`}>Your answer</label>
          <textarea id={`ca-${q.id}`} className="input textarea" rows={3} aria-describedby={`cq-${q.id}`} aria-invalid={invalid ? true : undefined} value={draft} onChange={(e) => onDraft(e.target.value)} />
        </>
      ) : (
        <p className="dim small">Not answered yet.</p>
      )}
    </li>
  );
}

function Result({ project: p, council: c }: { project: Project; council: Council }) {
  const score = p.score;
  if (!score) return null;
  const words = SCORE_WORDS[score.band];
  const issues =
    c.conditions.length > 0
      ? c.conditions.map((text) => ({ text, fix: "" }))
      : p.findings.filter((f) => f.version === p.version && f.status === "open").map((f) => ({ text: f.title, fix: f.fix }));
  const ranCouncil = c.phase > 0;
  return (
    <section className={`card result result-${score.band}`} aria-labelledby="result-h">
      <ScoreGauge total={score.total} label="Approval score" />
      <div className="result-body">
        <p className="eyebrow">{ranCouncil ? "The council's consensus" : "The judge's score"}</p>
        <h2 id="result-h" className="result-head">{words.headline}</h2>
        <p>{words.line}</p>
        {c.summary ? <p className="result-summary">{c.summary}</p> : null}
        {!ranCouncil ? <p className="hint">A council wasn't needed. {c.plan.reason}</p> : null}
        <h3 className="mini-h">{issues.length ? "Issues to fix" : "Nothing left to fix"}</h3>
        {issues.length ? (
          <ul className="issue-list">
            {issues.map((it, i) => (
              <li key={i}>{it.text}{it.fix ? <span className="dim"> — {it.fix}</span> : null}</li>
            ))}
          </ul>
        ) : (
          <p className="dim">No open issues were left.</p>
        )}
        <p className="hint">Score {score.total}/100 from {score.reviewers} rating{score.reviewers === 1 ? "" : "s"}. Bands: 75+ green, 50–74 amber, below 50 red.</p>
        <a className="btn btn-sm" href={href.project(p.id, "report")}>Open the full report</a>
      </div>
    </section>
  );
}

function Transcript({ turns, activeIndex, onPick }: { turns: Turn[]; activeIndex: number | null; onPick: (i: number) => void }) {
  const groups = PHASES.map((ph) => ({ ph, items: turns.map((t, i) => ({ t, i })).filter((x) => x.t.phase === ph.n) })).filter((g) => g.items.length);
  return (
    <section className="card transcript" aria-labelledby="tr-h">
      <h2 id="tr-h" className="card-title">What was said</h2>
      {groups.map(({ ph, items }) => (
        <div key={ph.n} className="tr-group">
          <h3 className="mini-h">Phase {ph.n} · {ph.label}</h3>
          <ol className="tr-list">
            {items.map(({ t, i }) => (
              <li key={i} className={`tr-turn${activeIndex === i ? " is-active" : ""}`}>
                {t.from === "team" ? <TeamBot size={38} /> : <TriBot member={t.from} size={38} />}
                <div>
                  <p className="tr-who"><strong>{whoTitle(t.from)}</strong>{t.to ? <span className="dim"> to {whoShort(t.to)}</span> : null}</p>
                  <p>{t.text}</p>
                  {t.concerns?.length ? <p className="tr-concerns">{t.concerns.map((x) => <span key={x} className="chip">{x}</span>)}</p> : null}
                  <button type="button" className="text-btn tr-play" onClick={() => onPick(i)}>Show at the table</button>
                </div>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}

function Stances({ council: c }: { council: Council }) {
  return (
    <section className="card stances" aria-labelledby="st-h">
      <h2 id="st-h" className="card-title">Where each member landed</h2>
      <p className="hint">
        <span className="legend"><VoteTri vote="approve" size={16} /> approves</span>
        <span className="legend"><VoteTri vote="conditional" size={16} /> approves if fixed</span>
        <span className="legend"><VoteTri vote="against" size={16} /> against</span>
      </p>
      <ul className="stance-list">
        {c.stances.map((s) => (
          <li key={s.member} className={`stance stance-${s.vote}`}>
            <TriBot member={s.member} size={44} />
            <div>
              <p className="tr-who"><strong>{memberTitle(s.member)}</strong> <VoteTri vote={s.vote} size={16} /> <span className="dim small">{VOTE[s.vote].label}</span></p>
              <p>{s.reasoning}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
