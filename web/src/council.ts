import type { Band, MemberId, Vote } from "./api/types";

/** Display names and colours for the council. The backend sends ids; the look lives here. */
export const MEMBERS: Record<MemberId, { title: string; short: string; hue: number; prop: string }> = {
  caio: { title: "Chief AI Officer", short: "AI Officer", hue: 262, prop: "a circuit chip" },
  legal: { title: "Legal and Compliance Counsel", short: "Legal", hue: 38, prop: "the scales of justice" },
  privacy: { title: "Data Privacy and Security Officer", short: "Privacy", hue: 172, prop: "a padlock" },
  ethics: { title: "Ethics and Risk Officer", short: "Ethics & Risk", hue: 350, prop: "a warning sign" },
  domain: { title: "Domain and Business Unit Owner", short: "Domain Owner", hue: 205, prop: "a briefcase" },
  advisor: { title: "External Advisory Officer", short: "Advisor", hue: 52, prop: "a lightbulb" },
  qa: { title: "Quality Assurance Officer", short: "QA", hue: 142, prop: "a magnifying glass" },
  security: { title: "Security Architect", short: "Security", hue: 218, prop: "a shield" },
  validator: { title: "ML Model Validator", short: "Validator", hue: 285, prop: "a lab flask" },
  data_quality: { title: "Data Quality Engineer", short: "Data Quality", hue: 190, prop: "a database" },
  finance: { title: "Finance and ROI Officer", short: "Finance", hue: 95, prop: "a coin" },
  oss_ip: { title: "Open-source and IP Officer", short: "Open-source & IP", hue: 320, prop: "a copyright badge" },
  mlops: { title: "MLOps and Reliability Officer", short: "MLOps", hue: 24, prop: "a gear" },
  sector: { title: "Sector Regulator Liaison", short: "Regulator", hue: 0, prop: "a bank building" },
};

export const memberTitle = (id: MemberId) => MEMBERS[id]?.title ?? id;
export const memberShort = (id: MemberId) => MEMBERS[id]?.short ?? id;

export const VOTE: Record<Vote, { label: string; tone: "good" | "warn" | "bad" }> = {
  approve: { label: "Approves", tone: "good" },
  conditional: { label: "Approves if fixed", tone: "warn" },
  against: { label: "Against", tone: "bad" },
};

/** The score reads as a colour, not as accepted or rejected. */
export function scoreTone(total: number): "good" | "warn" | "bad" {
  return total >= 75 ? "good" : total >= 50 ? "warn" : "bad";
}

export const SCORE_WORDS: Record<Band, { headline: string; line: string }> = {
  approved: { headline: "Goes through", line: "Most of the council backs it. Any small fixes are listed below." },
  conditional: { headline: "Goes through with fixes", line: "The council is split. The issues below can be fixed, and fixing them raises the score." },
  not_approved: { headline: "Needs more work", line: "The council has serious concerns. The issues below are what to fix first." },
};

/**
 * Seats on the perimeter of a triangle, as percentages of the stage.
 * Starts at the apex and goes clockwise; seats are spread evenly.
 */
export function seatPositions(n: number): { x: number; y: number }[] {
  const A = { x: 50, y: 7 };
  const B = { x: 94, y: 88 };
  const C = { x: 6, y: 88 };
  const sides = [
    [A, B],
    [B, C],
    [C, A],
  ] as const;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * 3;
    const side = Math.min(2, Math.floor(t));
    const f = t - side;
    const [from, to] = sides[side]!;
    out.push({ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f });
  }
  return out;
}
