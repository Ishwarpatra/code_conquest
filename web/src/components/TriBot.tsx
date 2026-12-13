import { useId } from "react";
import type { MemberId, Vote } from "../api/types";
import { MEMBERS, scoreTone } from "../council";

export type BotMood = "idle" | "talk" | "think" | "listen";

/** One small prop per role, drawn in a 30 x 30 box. */
function Prop({ member }: { member: MemberId }) {
  switch (member) {
    case "caio":
      return (
        <g>
          <rect x="7" y="7" width="16" height="16" rx="2.5" />
          <rect x="12" y="12" width="6" height="6" rx="1" />
          <path d="M11 3v4M19 3v4M11 23v4M19 23v4M3 11h4M3 19h4M23 11h4M23 19h4" />
        </g>
      );
    case "legal":
      return <path d="M15 4v21M7 26h16M5 9h20M5 9l-3 8h6zM25 9l-3 8h6z" />;
    case "privacy":
      return (
        <g>
          <rect x="6" y="14" width="18" height="13" rx="2.5" />
          <path d="M10 14v-4a5 5 0 0 1 10 0v4" />
          <path d="M15 19v3" />
        </g>
      );
    case "ethics":
      return (
        <g>
          <path d="M15 4 27 25H3z" strokeLinejoin="round" />
          <path d="M15 12v6M15 21.5v.5" />
        </g>
      );
    case "domain":
      return (
        <g>
          <rect x="4" y="10" width="22" height="15" rx="2.5" />
          <path d="M11 10V6h8v4M4 17h22" />
        </g>
      );
    case "advisor":
      return (
        <g>
          <path d="M15 3a8 8 0 0 0-4.5 14.6V21h9v-3.4A8 8 0 0 0 15 3z" />
          <path d="M11.5 24.5h7M12.5 27.5h5" />
        </g>
      );
    case "qa":
      return (
        <g>
          <circle cx="13" cy="13" r="8" />
          <path d="M19 19l8 8M9.5 13l2.5 2.5 4.5-5" />
        </g>
      );
    case "security":
      return (
        <g>
          <path d="M15 3 25 7v8c0 6-4 10-10 12C9 25 5 21 5 15V7z" strokeLinejoin="round" />
          <path d="M10.5 15l3 3 6-6" />
        </g>
      );
    case "validator":
      return (
        <g>
          <path d="M11 4h8M12.5 4v8L6 24.5c-.7 1.3.2 2.5 1.6 2.5h14.8c1.4 0 2.3-1.2 1.6-2.5L17.5 12V4" strokeLinejoin="round" />
          <path d="M9 20h12" />
        </g>
      );
    case "data_quality":
      return (
        <g>
          <ellipse cx="15" cy="7" rx="9" ry="3.5" />
          <path d="M6 7v16c0 2 4 3.5 9 3.5s9-1.5 9-3.5V7M6 15c0 2 4 3.5 9 3.5s9-1.5 9-3.5" />
        </g>
      );
    case "finance":
      return (
        <g>
          <circle cx="15" cy="15" r="11" />
          <path d="M18.5 10.5c-1-1-6-1.4-6 1.6 0 3.4 6.5 1.6 6.5 5 0 3-5.5 2.8-6.6 1.2M15 8v14" />
        </g>
      );
    case "oss_ip":
      return (
        <g>
          <circle cx="15" cy="15" r="11" />
          <path d="M19.5 11.5a5 5 0 1 0 0 7" />
        </g>
      );
    case "mlops":
      return (
        <g>
          <circle cx="15" cy="15" r="9" strokeWidth="4.5" strokeDasharray="3.5 3.5" />
          <circle cx="15" cy="15" r="6" />
          <circle cx="15" cy="15" r="2.2" />
        </g>
      );
    case "sector":
      return <path d="M3 12 15 4l12 8zM6 15v9M11.5 15v9M18.5 15v9M24 15v9M3 27h24" strokeLinejoin="round" />;
  }
}

/** A triangle robot with the role prop of one council member. */
export function TriBot({ member, mood = "idle", size = 84 }: { member: MemberId; mood?: BotMood; size?: number }) {
  const { hue } = MEMBERS[member];
  const uid = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 100 112"
      width={size}
      height={size * 1.12}
      className={`tribot mood-${mood}`}
      aria-hidden="true"
      style={{ ["--h" as string]: hue }}
    >
      <defs>
        <linearGradient id={`g${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 85% 74%)`} />
          <stop offset="1" stopColor={`hsl(${hue} 70% 48%)`} />
        </linearGradient>
      </defs>
      <g className="tb-bob">
        <polygon points="30,64 70,64 82,104 18,104" fill={`hsl(${hue} 38% 18%)`} stroke={`hsl(${hue} 70% 62%)`} strokeOpacity="0.8" strokeWidth="2" strokeLinejoin="round" />
        <g className="tb-head">
          <line x1="50" y1="9" x2="50" y2="2" stroke={`hsl(${hue} 80% 75%)`} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="50" cy="3" r="2.6" fill="#f2c230" className="tb-ant" />
          <polygon points="50,8 80,64 20,64" fill={`url(#g${uid})`} stroke="rgba(255,255,255,0.45)" strokeWidth="1.6" strokeLinejoin="round" />
          <g className="tb-eyes">
            <circle cx="40" cy="46" r="5" fill="#fff" /><circle cx="60" cy="46" r="5" fill="#fff" />
            <circle className="tb-pupil" cx="40" cy="47" r="2.4" fill="#120f1e" /><circle className="tb-pupil" cx="60" cy="47" r="2.4" fill="#120f1e" />
          </g>
          <path className="tb-mouth" d="M43 55 Q50 59 57 55" fill="none" stroke="#120f1e" strokeWidth="2.2" strokeLinecap="round" />
        </g>
        <g transform="translate(55 66) scale(0.95)" className="tb-prop">
          <rect x="-3" y="-3" width="36" height="36" rx="10" fill="rgba(10,8,22,0.82)" stroke={`hsl(${hue} 70% 62%)`} strokeOpacity="0.6" />
          <g fill="none" stroke={`hsl(${hue} 90% 80%)`} strokeWidth="2" strokeLinecap="round">
            <Prop member={member} />
          </g>
        </g>
      </g>
    </svg>
  );
}

/** The project team's own triangle, for the council's questions. */
export function TeamBot({ size = 70 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 112" width={size} height={size * 1.12} className="tribot tribot-team mood-talk" aria-hidden="true">
      <g className="tb-bob">
        <polygon points="30,64 70,64 82,104 18,104" fill="#1b2a2a" stroke="#2ed3b7" strokeOpacity="0.8" strokeWidth="2" strokeLinejoin="round" />
        <g className="tb-head">
          <polygon points="50,8 80,64 20,64" fill="#2ed3b7" stroke="rgba(255,255,255,0.45)" strokeWidth="1.6" strokeLinejoin="round" />
          <circle cx="40" cy="46" r="5" fill="#fff" /><circle cx="60" cy="46" r="5" fill="#fff" />
          <circle cx="40" cy="47" r="2.4" fill="#120f1e" /><circle cx="60" cy="47" r="2.4" fill="#120f1e" />
          <path className="tb-mouth" d="M43 55 Q50 59 57 55" fill="none" stroke="#120f1e" strokeWidth="2.2" strokeLinecap="round" />
        </g>
        <path d="M40 84l6 6 14-14" fill="none" stroke="#2ed3b7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

const VOTE_LABEL: Record<Vote, string> = { approve: "Approves", conditional: "Approves if fixed", against: "Against" };

/** A vote as a triangle: filled up = approve, outlined up = approve if fixed, filled down = against. */
export function VoteTri({ vote, size = 22 }: { vote: Vote; size?: number }) {
  const tone = vote === "approve" ? "var(--teal)" : vote === "conditional" ? "var(--amber)" : "var(--danger)";
  const points = vote === "against" ? "11,21 1.5,3.5 20.5,3.5" : "11,1.5 20.5,19 1.5,19";
  return (
    <svg viewBox="0 0 22 22" width={size} height={size} role="img" aria-label={VOTE_LABEL[vote]} className={`vote-tri vote-${vote}`}>
      <title>{VOTE_LABEL[vote]}</title>
      <polygon points={points} fill={vote === "conditional" ? "none" : tone} stroke={tone} strokeWidth="2.2" strokeLinejoin="round" />
      {vote === "conditional" ? <circle cx="11" cy="13.2" r="1.7" fill={tone} /> : null}
    </svg>
  );
}

/** The approval score: a big triangle that fills from the bottom, in green, amber or red. */
export function ScoreGauge({ total, label }: { total: number; label: string }) {
  const id = useId().replace(/:/g, "");
  const tone = scoreTone(total);
  const colour = tone === "good" ? "var(--teal)" : tone === "warn" ? "var(--amber)" : "var(--danger)";
  // Triangle spans y = 10 (apex) to y = 190 (base) in the viewBox.
  const top = 190 - (180 * Math.max(0, Math.min(100, total))) / 100;
  return (
    <div className={`gauge gauge-${tone}`}>
      <svg viewBox="0 0 220 200" className="gauge-svg" role="img" aria-label={`${label}: ${total} out of 100`}>
        <defs>
          <clipPath id={`c${id}`}><polygon points="110,10 212,190 8,190" /></clipPath>
        </defs>
        <polygon points="110,10 212,190 8,190" fill="rgba(255,255,255,0.04)" />
        <g clipPath={`url(#c${id})`}>
          <rect className="gauge-fill" x="0" y={top} width="220" height={200 - top} fill={colour} opacity="0.88" style={{ ["--from" as string]: "190px" }} />
          <rect x="0" y={top} width="220" height="3" fill="#fff" opacity="0.5" className="gauge-line" />
          {[25, 50, 75].map((t) => (
            <line key={t} x1="0" x2="220" y1={190 - (180 * t) / 100} y2={190 - (180 * t) / 100} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 5" />
          ))}
        </g>
        <polygon points="110,10 212,190 8,190" fill="none" stroke={colour} strokeWidth="3.5" strokeLinejoin="round" />
        <text x="110" y="156" textAnchor="middle" className="gauge-num">{total}</text>
        <text x="110" y="178" textAnchor="middle" className="gauge-of">out of 100</text>
      </svg>
    </div>
  );
}
