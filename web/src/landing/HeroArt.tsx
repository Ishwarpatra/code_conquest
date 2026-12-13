import type { MemberId } from "../api/types";
import { ScoreGauge, TriBot, type BotMood } from "../components/TriBot";
import { useInView, useScript } from "../hooks/useInView";

const SCORES = [84, 62, 38] as const;
const DURATIONS = [3600, 3600, 3600] as const;
const BOTS: { id: MemberId; style: { left: string; top: string }; delay: string }[] = [
  { id: "caio", style: { left: "50%", top: "-4%" }, delay: "0s" },
  { id: "legal", style: { left: "6%", top: "78%" }, delay: "-1.4s" },
  { id: "privacy", style: { left: "94%", top: "78%" }, delay: "-2.8s" },
];

/** The hero picture: a big triangle score gauge that cycles green, amber, red, guarded by three triangle robots. */
export function HeroArt() {
  const [ref, inView] = useInView<HTMLDivElement>();
  const [i] = useScript(DURATIONS, inView, 0);
  const mood = (n: number): BotMood => (n === i % 3 ? "talk" : "think");
  return (
    <div className="hero-art" ref={ref} aria-hidden="true">
      <div className="hero-ring hero-ring-a" />
      <div className="hero-ring hero-ring-b" />
      <div className="hero-gauge" key={i}>
        <ScoreGauge total={SCORES[i % 3]!} label="Example score" />
      </div>
      {BOTS.map((b, n) => (
        <div key={b.id} className="hero-bot" style={{ ...b.style, ["--d" as string]: b.delay }}>
          <TriBot member={b.id} mood={mood(n)} size={78} />
        </div>
      ))}
      <span className="hero-chip hero-chip-a">Does the code match the claims?</span>
      <span className="hero-chip hero-chip-b">Council of 7</span>
    </div>
  );
}
