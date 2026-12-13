import type { CSSProperties } from "react";
import type { MemberId, Vote } from "../api/types";
import { MEMBERS, memberShort, memberTitle, scoreTone, seatPositions } from "../council";
import { ScoreGauge, TeamBot, TriBot, VoteTri, type BotMood } from "../components/TriBot";
import { useInView, useScript } from "../hooks/useInView";

const SEATS: MemberId[] = ["caio", "legal", "privacy", "ethics", "domain", "qa", "validator"];

type Phase = 1 | 2 | 3;

interface Beat {
  phase: Phase;
  ms: number;
  /** Who is talking: a seat, or the project team. */
  from?: MemberId | "team";
  to?: MemberId;
  text?: string;
  /** How many votes are showing. */
  votes?: number;
  /** Show the score. */
  done?: boolean;
}

interface Round {
  votes: Vote[];
  score: number;
  headline: string;
  issues: string[];
  beats: Beat[];
}

const DISCUSS: Beat[] = [
  { phase: 1, ms: 1900, from: "caio", text: "The model and the data pipeline look well structured." },
  { phase: 1, ms: 1900, from: "qa", text: "Docs are thin. The README skips how to run it." },
  { phase: 1, ms: 1900, from: "privacy", text: "I see a column that could identify a person." },
  { phase: 1, ms: 1900, from: "legal", text: "Where did the training data come from?" },
];

const ROUNDS: Round[] = [
  {
    votes: ["approve", "approve", "approve", "conditional", "approve", "approve", "approve"],
    score: 84,
    headline: "Goes through",
    issues: ["Add run steps to the README", "Mask the customer id column"],
    beats: [
      ...DISCUSS,
      { phase: 2, ms: 2300, from: "legal", to: "domain", text: "Question for the team: where did the training data come from?" },
      { phase: 2, ms: 2300, from: "team", text: "Licensed from a partner, and the licence is in the repo." },
      { phase: 3, ms: 1800, from: "ethics", text: "Fine by me, if the id column is masked.", votes: 2 },
      { phase: 3, ms: 1800, from: "validator", text: "The evaluation holds up. I'm in.", votes: 5 },
      { phase: 3, ms: 1700, votes: 7 },
      { phase: 3, ms: 5200, votes: 7, done: true },
    ],
  },
  {
    votes: ["approve", "conditional", "against", "conditional", "approve", "conditional", "against"],
    score: 52,
    headline: "Goes through with fixes",
    issues: ["Measure accuracy on held-out data", "Document where the data comes from", "Remove the personal data column"],
    beats: [
      { phase: 1, ms: 1900, from: "caio", text: "The idea is sound, but the evidence is weak." },
      { phase: 1, ms: 1900, from: "validator", text: "Accuracy is measured on the training data only." },
      { phase: 1, ms: 1900, from: "privacy", text: "Personal data is stored in plain text." },
      { phase: 1, ms: 1900, from: "qa", text: "No tests, and the notebook can't run top to bottom." },
      { phase: 2, ms: 2300, from: "privacy", to: "domain", text: "Question for the team: why is the raw data stored?" },
      { phase: 2, ms: 2300, from: "team", text: "It was a shortcut for the first version. We can drop it." },
      { phase: 3, ms: 1800, from: "legal", text: "Then it needs a data source note before it ships.", votes: 3 },
      { phase: 3, ms: 1800, from: "ethics", text: "I'll back it once those fixes land.", votes: 5 },
      { phase: 3, ms: 1700, votes: 7 },
      { phase: 3, ms: 5200, votes: 7, done: true },
    ],
  },
];

const FLAT = ROUNDS.flatMap((r, ri) => r.beats.map((b, bi) => ({ ...b, ri, bi })));
const DURATIONS = FLAT.map((b) => b.ms);
const REST = ROUNDS[0]!.beats.length - 1;
const POS = seatPositions(SEATS.length);
const PHASES = ["Discuss", "Ask the team", "Debate"] as const;

/** A self-playing council: members talk in turn, question the team, vote with triangles, and the score gauge fills. */
export function CouncilShowcase() {
  const [ref, inView] = useInView<HTMLDivElement>("-10% 0px");
  const [i] = useScript(DURATIONS, inView, REST);
  const beat = FLAT[i]!;
  const round = ROUNDS[beat.ri]!;
  const speaker = beat.from && beat.from !== "team" ? SEATS.indexOf(beat.from) : -1;
  const tone = scoreTone(round.score);
  const working = !beat.done;
  const from = speaker >= 0 ? POS[speaker] : null;

  return (
    <div className="lp-council" ref={ref}>
      <div className={`council-stage${working ? " is-working" : ""}`} data-seats={SEATS.length}>
        <div className="council-table" aria-hidden="true" />
        <svg className="council-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {from ? <line key={`${i}`} x1={from.x} y1={from.y} x2="50" y2="64" /> : null}
        </svg>
        <div className="council-center" aria-hidden="true">
          {beat.from === "team" ? (
            <>
              <TeamBot size={64} />
              <span className="center-label">Project team</span>
            </>
          ) : beat.phase === 2 ? (
            <>
              <TeamBot size={64} />
              <span className="center-label">Your turn</span>
            </>
          ) : (
            <span className="center-label">{beat.done ? "Done" : "In session"}</span>
          )}
        </div>
        <ul className="seats">
          {SEATS.map((id, n) => {
            const speaking = speaker === n;
            const listening = beat.to === id;
            const mood: BotMood = speaking ? "talk" : listening ? "listen" : working ? "think" : "idle";
            const showVote = (beat.votes ?? 0) > n && round.votes[n];
            return (
              <li
                key={id}
                className={`seat${speaking ? " is-speaking" : ""}${listening ? " is-listening" : ""}`}
                style={{ ["--x" as string]: `${POS[n]!.x}%`, ["--y" as string]: `${POS[n]!.y}%`, ["--i" as string]: n } as CSSProperties}
              >
                <TriBot member={id} mood={mood} />
                <span className="seat-name">{memberShort(id)}</span>
                {showVote ? (
                  <span className="seat-vote" key={`${beat.ri}-${n}`}>
                    <VoteTri vote={round.votes[n]!} />
                  </span>
                ) : null}
                <span className="sr-only">{memberTitle(id)}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="lp-council-side">
        <ol className="lp-phases" aria-label="The three phases">
          {PHASES.map((p, n) => (
            <li key={p} className={beat.done || n + 1 < beat.phase ? "is-done" : n + 1 === beat.phase ? "is-now" : ""}>
              <svg viewBox="0 0 20 18" width="18" height="16" aria-hidden="true"><polygon points="10,1.5 18.5,16.5 1.5,16.5" /></svg>
              <span>{n + 1}. {p}</span>
            </li>
          ))}
        </ol>

        <div className="speaker-strip lp-strip" aria-live="off">
          {beat.done ? (
            <p>
              <strong>Consensus reached</strong>
              <span className="speaker-text">Seven votes in. The score is the average of the council's ratings.</span>
            </p>
          ) : beat.text ? (
            <p key={i}>
              <strong>{beat.from === "team" ? "Project team" : memberTitle(beat.from as MemberId)}</strong>
              <span className="speaker-text">{beat.text}</span>
            </p>
          ) : (
            <p key={i}>
              <strong>The council votes</strong>
              <span className="speaker-text">Each triangle is a vote.</span>
            </p>
          )}
        </div>

        <div className={`lp-result lp-result-${tone}${beat.done ? " is-on" : ""}`} key={beat.ri}>
          <div className="lp-gauge">{beat.done ? <ScoreGauge total={round.score} label="Council score" /> : <GaugeGhost />}</div>
          <div className="lp-result-body">
            {beat.done ? (
              <>
                <p className="lp-result-head">{round.headline}</p>
                <ul className="issue-list">
                  {round.issues.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="dim">The score appears once the council agrees.</p>
            )}
            <p className="lp-legend" aria-hidden="true">
              <span><VoteTri vote="approve" size={14} /> approves</span>
              <span><VoteTri vote="conditional" size={14} /> if fixed</span>
              <span><VoteTri vote="against" size={14} /> against</span>
            </p>
          </div>
        </div>
      </div>
      <span className="sr-only">{SEATS.map((id) => MEMBERS[id].title).join(", ")}</span>
    </div>
  );
}

function GaugeGhost() {
  return (
    <svg viewBox="0 0 220 200" className="gauge-svg" aria-hidden="true">
      <polygon points="110,10 212,190 8,190" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.22)" strokeWidth="3" strokeDasharray="6 8" strokeLinejoin="round" className="ghost-tri" />
    </svg>
  );
}
