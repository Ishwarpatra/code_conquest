import { useId, type ReactNode } from "react";
import { useCycle } from "../hooks/useCycle";

export type JudgeMood = "typing" | "searching" | "thinking" | "asking" | "approve" | "reject" | "idle";

/** What the judge does while the model works: type, search, think, and raise an eyebrow at a question. */
export const WORK_STEPS: { mood: JudgeMood; text: string }[] = [
  { mood: "typing", text: "…" },
  { mood: "typing", text: "Reading the answers…" },
  { mood: "searching", text: "Searching the code…" },
  { mood: "thinking", text: "hmm" },
  { mood: "searching", text: "Does this already exist?" },
  { mood: "thinking", text: "Thinking…" },
  { mood: "asking", text: "Can it really be built?" },
  { mood: "typing", text: "…" },
  { mood: "asking", text: "Is it worth the investment?" },
  { mood: "thinking", text: "Weighing it up…" },
];

/**
 * The robot judge at its desk. Triangle head, a laptop, a book, a holographic screen and a gavel.
 * `mood` drives all of the motion in CSS (see ai.css).
 */
export function JudgeScene({
  mood,
  say,
  thought,
  working = false,
  caption,
}: {
  mood: JudgeMood;
  /** What the judge says out loud, in a speech bubble. */
  say?: ReactNode;
  /** A thinking bubble ("…", "hmm") for scripted scenes, shown when nothing is said out loud. */
  thought?: string;
  /** When true the judge cycles through typing, searching and thinking by itself. */
  working?: boolean;
  caption?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const step = useCycle(WORK_STEPS.length, 2600, working);
  const current = working ? WORK_STEPS[step]! : null;
  const m: JudgeMood = current ? current.mood : mood;
  const bubble = say ?? thought ?? current?.text;
  const thinking = !say && (Boolean(thought) || (Boolean(current) && (m === "thinking" || m === "typing" || m === "searching")));

  return (
    <figure className={`judge-scene mood-${m}`} data-mood={m}>
      <div className="judge-stage">
        <div className="bubble-slot">
          {bubble ? (
            <div className={`bubble ${thinking ? "bubble-think" : "bubble-say"}`} key={thinking ? `t${step}${thought ?? ""}` : String(say)} aria-hidden={thinking ? true : undefined}>
              {bubble}
              {thinking && bubble !== "…" ? <span className="bubble-dots" aria-hidden="true"><i /><i /><i /></span> : null}
            </div>
          ) : null}
        </div>
        <svg viewBox="0 0 360 280" className="judge-svg" role="img" aria-label={caption ?? "A triangle-headed robot judge sitting at a desk"}>
          <defs>
            <linearGradient id={`jr-head-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#b79bff" />
              <stop offset="1" stopColor="#7c4dff" />
            </linearGradient>
            <linearGradient id={`jr-beam-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#9672ff" stopOpacity="0.28" />
              <stop offset="1" stopColor="#9672ff" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`jr-holo-${uid}`}><rect x="262" y="66" width="82" height="96" rx="6" /></clipPath>
          </defs>

          {/* spotlight */}
          <polygon points="180,0 330,215 30,215" fill={`url(#jr-beam-${uid})`} />

          {/* hologram screen */}
          <g className="jr-holo">
            <rect x="262" y="66" width="82" height="96" rx="6" fill="rgba(46,211,183,0.07)" stroke="#2ed3b7" strokeOpacity="0.55" />
            <g clipPath={`url(#jr-holo-${uid})`}>
              <g className="jr-code">
                {Array.from({ length: 16 }, (_, i) => (
                  <rect key={i} x={272 + [0, 6, 12, 6][i % 4]!} y={74 + i * 9} width={[48, 30, 56, 38][i % 4]!} height="3.5" rx="1.7" fill="#2ed3b7" opacity={[0.8, 0.6, 0.75, 0.55][i % 4]} />
                ))}
              </g>
              <g className="jr-magnifier">
                <circle cx="0" cy="0" r="11" fill="rgba(242,194,48,0.12)" stroke="#f2c230" strokeWidth="2.4" />
                <line x1="8" y1="8" x2="17" y2="17" stroke="#f2c230" strokeWidth="3" strokeLinecap="round" />
              </g>
              <g className="jr-stamp jr-stamp-ok">
                <polygon points="303,86 331,138 275,138" fill="rgba(46,211,183,0.18)" stroke="#2ed3b7" strokeWidth="3" strokeLinejoin="round" />
                <path d="M292 120l8 8 15-17" fill="none" stroke="#2ed3b7" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
              </g>
              <g className="jr-stamp jr-stamp-no">
                <polygon points="303,138 331,86 275,86" fill="rgba(255,107,129,0.18)" stroke="#ff6b81" strokeWidth="3" strokeLinejoin="round" />
                <path d="M293 98l20 20M313 98l-20 20" fill="none" stroke="#ff6b81" strokeWidth="5" strokeLinecap="round" />
              </g>
            </g>
          </g>

          {/* the robot */}
          <g className="jr-robot">
            <g className="jr-body">
              <polygon points="132,150 228,150 246,222 114,222" fill="#241d3f" stroke="#9672ff" strokeOpacity="0.7" strokeWidth="2" strokeLinejoin="round" />
              <polygon points="166,150 194,150 180,186" fill="#f4f2fa" />
              <polygon points="180,160 187,172 173,172" fill="#7c4dff" />
            </g>

            <g className="jr-arm jr-arm-l"><path d="M138 160 L130 204" stroke="#9672ff" strokeWidth="9" strokeLinecap="round" /><circle cx="130" cy="206" r="7" fill="#b79bff" /></g>
            <g className="jr-arm jr-arm-r"><path d="M222 160 L230 204" stroke="#9672ff" strokeWidth="9" strokeLinecap="round" /><circle cx="230" cy="206" r="7" fill="#b79bff" /></g>

            <g className="jr-head">
              <line x1="180" y1="38" x2="180" y2="20" stroke="#b79bff" strokeWidth="3" strokeLinecap="round" />
              <circle className="jr-antenna" cx="180" cy="17" r="5" fill="#f2c230" />
              <polygon points="180,36 246,148 114,148" fill={`url(#jr-head-${uid})`} stroke="#d8ccff" strokeOpacity="0.55" strokeWidth="2" strokeLinejoin="round" />
              {/* judge's wig curls */}
              <g fill="#f4f2fa" opacity="0.95">
                <circle cx="132" cy="122" r="8" /><circle cx="125" cy="136" r="8" /><circle cx="228" cy="122" r="8" /><circle cx="235" cy="136" r="8" />
              </g>
              <g className="jr-face">
                <g className="jr-eye jr-eye-l"><ellipse cx="158" cy="108" rx="10" ry="11" fill="#fff" /><circle className="jr-pupil" cx="158" cy="109" r="5" fill="#120f1e" /></g>
                <g className="jr-eye jr-eye-r"><ellipse cx="202" cy="108" rx="10" ry="11" fill="#fff" /><circle className="jr-pupil" cx="202" cy="109" r="5" fill="#120f1e" /></g>
                <rect className="jr-brow jr-brow-l" x="148" y="90" width="20" height="4.5" rx="2.2" fill="#120f1e" />
                <rect className="jr-brow jr-brow-r" x="192" y="90" width="20" height="4.5" rx="2.2" fill="#120f1e" />
                <path className="jr-mouth jr-mouth-flat" d="M168 130 H192" fill="none" stroke="#120f1e" strokeWidth="3.5" strokeLinecap="round" />
                <path className="jr-mouth jr-mouth-smile" d="M164 126 Q180 140 196 126" fill="none" stroke="#120f1e" strokeWidth="3.5" strokeLinecap="round" />
                <path className="jr-mouth jr-mouth-frown" d="M166 136 Q180 124 194 136" fill="none" stroke="#120f1e" strokeWidth="3.5" strokeLinecap="round" />
                <ellipse className="jr-mouth jr-mouth-o" cx="180" cy="131" rx="5" ry="6" fill="#120f1e" />
              </g>
            </g>
          </g>

          {/* desk, laptop, book, gavel */}
          <g className="jr-laptop">
            <path d="M138 214 L152 176 H208 L222 214 Z" fill="#1b1630" stroke="#9672ff" strokeOpacity="0.6" strokeWidth="2" strokeLinejoin="round" />
            <polygon points="180,188 188,203 172,203" fill="#2ed3b7" className="jr-logo" />
          </g>
          <rect x="30" y="214" width="300" height="12" rx="4" fill="#2a2248" stroke="#9672ff" strokeOpacity="0.55" />
          <path d="M44 226 H316 L304 266 H56 Z" fill="#15112a" stroke="#9672ff" strokeOpacity="0.35" strokeWidth="1.5" strokeLinejoin="round" />
          <polygon points="180,232 196,258 164,258" fill="none" stroke="#9672ff" strokeOpacity="0.55" strokeWidth="2" strokeLinejoin="round" />

          <g className="jr-book">
            <path d="M52 214 L88 204 L124 214 Z" fill="#f4f2fa" opacity="0.92" />
            <path className="jr-page" d="M88 204 L88 214 L124 214 Z" fill="#d8ccff" />
            <line x1="88" y1="204" x2="88" y2="214" stroke="#7c4dff" strokeWidth="2" />
          </g>
          <g className="jr-gavel">
            <rect x="258" y="196" width="34" height="10" rx="3" fill="#f2c230" />
            <rect x="272" y="204" width="5" height="22" rx="2" fill="#c89b1d" transform="rotate(-18 274 206)" />
          </g>
        </svg>
      </div>
      {caption ? <figcaption className="judge-caption">{caption}</figcaption> : null}
    </figure>
  );
}
