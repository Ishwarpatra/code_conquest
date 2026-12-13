import { ROSTER } from "./council";
import type { TextFile } from "./extract";
import {
  CRITERIA,
  FINDING_CATEGORIES,
  SEVERITIES,
  type Conflict,
  type CouncilStance,
  type CouncilStatement,
  type CriterionId,
  type DebateTurn,
  type Finding,
  type FindingCategory,
  type MemberId,
  type QuestionCategory,
  type Ratings,
  type Severity,
  type Vote,
} from "./model";

export type DraftFinding = Omit<Finding, "id" | "version" | "status">;

export interface AnalysisResult {
  summary: string;
  strengths: string[];
  findings: DraftFinding[];
  /** Findings dropped because the output failed validation. */
  dropped: number;
  /** Optional model-input coverage; heuristic analysis covers every supplied file. */
  coverage?: { analysedFiles: string[]; truncatedFiles: string[]; skippedFiles: string[] };
}

export interface JudgeResult {
  logic: string;
  conflicts: Conflict[];
  questions: { category: QuestionCategory; question: string }[];
}

export interface QA {
  category: string;
  question: string;
  answer: string;
}

export interface VerdictInput {
  description: string;
  summary: string;
  logic: string;
  conflicts: Conflict[];
  findings: DraftFinding[];
  qa: QA[];
}

export interface VerdictResult {
  decision: "approve" | "reject";
  summary: string;
  reasons: string[];
  ratings: Ratings;
}

export interface CouncilContext {
  description: string;
  summary: string;
  logic: string;
  findings: DraftFinding[];
  judgeQa: QA[];
  verdict: { decision: string; summary: string; reasons: string[]; ratings: Ratings };
  members: { id: MemberId; title: string; focus: string; why: string }[];
}

export interface DiscussInput extends CouncilContext {
  maxQuestions: number;
}

export interface DiscussResult {
  statements: CouncilStatement[];
  questions: { member: MemberId; question: string }[];
}

export interface DebateInput extends CouncilContext {
  statements: CouncilStatement[];
  councilQa: { member: MemberId; question: string; answer: string }[];
}

export interface DebateResult {
  debate: DebateTurn[];
  stances: CouncilStance[];
  conditions: string[];
  summary: string;
}

export interface SuggestInput {
  description: string;
  finding: DraftFinding;
  /** Masked source text around the evidence, when it is still available. */
  context: string;
}

export interface SuggestResult {
  explanation: string;
  before?: string;
  after: string;
}

export interface Analyzer {
  readonly name: string;
  analyse(input: { description: string; files: TextFile[] }): Promise<AnalysisResult>;
  judge(input: { description: string; summary: string; findings: DraftFinding[] }): Promise<JudgeResult>;
  verdict(input: VerdictInput): Promise<VerdictResult>;
  councilDiscuss(input: DiscussInput): Promise<DiscussResult>;
  councilDebate(input: DebateInput): Promise<DebateResult>;
  suggestFix(input: SuggestInput): Promise<SuggestResult>;
}

/* ------------------------------------------------------------------ */
/* Validation of model output: anything that fails is never a finding. */
/* ------------------------------------------------------------------ */

export class InvalidModelOutput extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidModelOutput";
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

export function validateAnalysis(raw: unknown, knownFiles: Set<string>): AnalysisResult {
  if (typeof raw !== "object" || raw === null) throw new InvalidModelOutput("Output is not an object.");
  const r = raw as Record<string, unknown>;
  const summary = str(r.summary, 3000);
  if (!summary) throw new InvalidModelOutput("Missing summary.");
  if (!Array.isArray(r.findings)) throw new InvalidModelOutput("Missing findings list.");
  const strengths = Array.isArray(r.strengths) ? r.strengths.map((s) => str(s, 300)).filter(Boolean).slice(0, 6) : [];

  let dropped = 0;
  const findings: DraftFinding[] = [];
  for (const item of r.findings) {
    const f = (item ?? {}) as Record<string, unknown>;
    const ev = (f.evidence ?? {}) as Record<string, unknown>;
    const title = str(f.issue ?? f.title, 240);
    const severity = str(f.severity, 10).toLowerCase() as Severity;
    const category = str(f.category, 20).toLowerCase() as FindingCategory;
    const file = str(ev.file, 300).replace(/^\.\//, "");
    const fix = str(f.fix, 800);
    // Evidence must point at a file that was actually uploaded.
    if (!title || !fix || !SEVERITIES.includes(severity) || !FINDING_CATEGORIES.includes(category) || !knownFiles.has(file)) {
      dropped += 1;
      continue;
    }
    findings.push({
      title,
      severity,
      category,
      evidence: { file, ...(str(ev.location, 120) ? { location: str(ev.location, 120) } : {}), ...(str(ev.excerpt, 400) ? { excerpt: str(ev.excerpt, 400) } : {}) },
      fix,
      source: "ai",
    });
  }
  return { summary, strengths, findings, dropped };
}

const QUESTION_CATEGORIES: QuestionCategory[] = ["feasibility", "value", "validity", "alternatives", "conflict"];

export function validateJudge(raw: unknown): JudgeResult {
  if (typeof raw !== "object" || raw === null) throw new InvalidModelOutput("Output is not an object.");
  const r = raw as Record<string, unknown>;
  const logic = str(r.logic, 3000);
  if (!logic) throw new InvalidModelOutput("Missing logic assessment.");
  const conflicts = (Array.isArray(r.conflicts) ? r.conflicts : [])
    .map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      return { claim: str(x.claim, 400), observed: str(x.observed, 400), evidence: str(x.evidence, 300) };
    })
    .filter((c) => c.claim && c.observed)
    .slice(0, 6);
  const questions = (Array.isArray(r.questions) ? r.questions : [])
    .map((q) => {
      const x = (q ?? {}) as Record<string, unknown>;
      return { category: str(x.category, 20).toLowerCase() as QuestionCategory, question: str(x.question, 400) };
    })
    .filter((q) => q.question && QUESTION_CATEGORIES.includes(q.category))
    .slice(0, 4);
  if (questions.length < 2) throw new InvalidModelOutput("The judge must ask 2 to 4 questions.");
  return { logic, conflicts, questions };
}

/** Accepts whole-number-ish ratings from a model and rounds them into 0 to 10. */
export function coerceRatings(raw: unknown): Ratings {
  const r = obj(raw);
  const out = {} as Ratings;
  for (const c of CRITERIA) {
    const v = r[c.id];
    if (typeof v !== "number" || !Number.isFinite(v)) throw new InvalidModelOutput(`Missing rating for ${c.label}.`);
    out[c.id] = Math.min(10, Math.max(0, Math.round(v)));
  }
  return out;
}

export function validateVerdict(raw: unknown): VerdictResult {
  const r = obj(raw);
  const decision = str(r.decision, 10).toLowerCase();
  if (decision !== "approve" && decision !== "reject") throw new InvalidModelOutput("Decision must be approve or reject.");
  const summary = str(r.summary, 1500);
  if (!summary) throw new InvalidModelOutput("Missing summary.");
  const reasons = (Array.isArray(r.reasons) ? r.reasons : []).map((x) => str(x, 300)).filter(Boolean).slice(0, 6);
  if (reasons.length === 0) throw new InvalidModelOutput("Give at least one reason.");
  return { decision, summary, reasons, ratings: coerceRatings(r.ratings) };
}

export function validateDiscuss(raw: unknown, seats: Set<MemberId>, maxQuestions: number): DiscussResult {
  const r = obj(raw);
  const statements: CouncilStatement[] = [];
  for (const item of Array.isArray(r.statements) ? r.statements : []) {
    const x = obj(item);
    const member = str(x.member, 20) as MemberId;
    const text = str(x.text, 900);
    if (!seats.has(member) || !text || statements.some((s) => s.member === member)) continue;
    const concerns = (Array.isArray(x.concerns) ? x.concerns : []).map((c) => str(c, 200)).filter(Boolean).slice(0, 3);
    statements.push({ member, text, concerns });
  }
  const missing = [...seats].filter((id) => !statements.some((s) => s.member === id));
  if (missing.length) throw new InvalidModelOutput(`Missing statements from: ${missing.join(", ")}.`);
  const questions: DiscussResult["questions"] = [];
  for (const item of Array.isArray(r.questions) ? r.questions : []) {
    const x = obj(item);
    const member = str(x.member, 20) as MemberId;
    const question = str(x.question, 400);
    if (seats.has(member) && question && !questions.some((q) => q.member === member)) questions.push({ member, question });
  }
  return { statements, questions: questions.slice(0, maxQuestions) };
}

const VOTES: Vote[] = ["approve", "conditional", "against"];

export function validateDebate(raw: unknown, seats: Set<MemberId>): DebateResult {
  const r = obj(raw);
  const stances: CouncilStance[] = [];
  for (const item of Array.isArray(r.stances) ? r.stances : []) {
    const x = obj(item);
    const member = str(x.member, 20) as MemberId;
    const vote = str(x.vote, 12).toLowerCase() as Vote;
    const reasoning = str(x.reasoning, 600);
    if (!seats.has(member) || !VOTES.includes(vote) || !reasoning || stances.some((s) => s.member === member)) continue;
    stances.push({ member, vote, reasoning, ratings: coerceRatings(x.ratings) });
  }
  const missing = [...seats].filter((id) => !stances.some((s) => s.member === id));
  if (missing.length) throw new InvalidModelOutput(`Missing stances from: ${missing.join(", ")}.`);
  const debate: DebateTurn[] = [];
  for (const item of Array.isArray(r.debate) ? r.debate : []) {
    const x = obj(item);
    const member = str(x.member, 20) as MemberId;
    const to = str(x.to, 20) as MemberId;
    const text = str(x.text, 700);
    if (!seats.has(member) || !text) continue;
    debate.push({ member, ...(seats.has(to) && to !== member ? { to } : {}), text });
  }
  if (debate.length === 0) throw new InvalidModelOutput("The debate has no turns.");
  const summary = str(r.summary, 1500);
  if (!summary) throw new InvalidModelOutput("Missing consensus summary.");
  const conditions = (Array.isArray(r.conditions) ? r.conditions : []).map((c) => str(c, 300)).filter(Boolean).slice(0, 6);
  return { debate: debate.slice(0, 40), stances, conditions, summary };
}

export function validateSuggestion(raw: unknown): SuggestResult {
  const r = obj(raw);
  const explanation = str(r.explanation, 900);
  const after = str(r.after, 1500);
  if (!explanation || !after) throw new InvalidModelOutput("A suggestion needs an explanation and the corrected code.");
  const before = str(r.before, 800);
  return { explanation, after, ...(before ? { before } : {}) };
}

/* ------------------------------------------------------------------ */
/* Heuristic analyser: no model needed. Used for local dev and tests,  */
/* and as a stand-in when Bedrock model access isn't set up yet.       */
/* ------------------------------------------------------------------ */

function firstMatch(files: TextFile[], pattern: RegExp): { file: TextFile; location: string; excerpt: string } | null {
  for (const file of files) {
    const m = pattern.exec(file.text);
    pattern.lastIndex = 0;
    if (!m) continue;
    const before = file.text.slice(0, m.index);
    const cell = [...before.matchAll(/# (?:%% )?\[cell (\d+)/g)].pop()?.[1];
    const line = before.split("\n").length;
    const excerpt = file.text.slice(m.index, m.index + 160).split("\n")[0]!.trim();
    return { file, location: cell ? `cell ${cell}` : `line ${line}`, excerpt };
  }
  return null;
}

const FRAMEWORKS: [RegExp, string][] = [
  [/\bsklearn\b|scikit-learn/, "scikit-learn"],
  [/\bimport torch\b|\bfrom torch\b/, "PyTorch"],
  [/\btensorflow\b|\bkeras\b/, "TensorFlow/Keras"],
  [/\bxgboost\b|\blightgbm\b/, "gradient boosting"],
  [/\btransformers\b/, "Hugging Face Transformers"],
  [/\bopenai\b|\banthropic\b|\bbedrock\b|\blangchain\b/, "an LLM API"],
  [/\bpandas\b/, "pandas"],
];

const CRITERION_OF: Record<FindingCategory, CriterionId> = {
  feasibility: "feasibility",
  value: "value",
  validity: "validity",
  privacy: "privacy",
  ethics: "ethics",
  quality: "feasibility",
};
const PENALTY: Record<Severity, number> = { high: 3, medium: 1.5, low: 0.5 };
const clampRating = (n: number) => Math.min(10, Math.max(0, Math.round(n)));
const weighted = (r: Ratings) => CRITERIA.reduce((sum, c) => sum + (r[c.id] / 10) * c.weight, 0);
const thin = (answer: string) => answer.trim().length < 12;

/** Starting point for the heuristic rater: 8 out of 10, lowered by what was found. */
function heuristicRatings(findings: DraftFinding[], conflicts: number, thinAnswers: number): Ratings {
  const r: Record<CriterionId, number> = { feasibility: 8, value: 8, validity: 8, privacy: 8, ethics: 8 };
  for (const f of findings) r[CRITERION_OF[f.category]] -= PENALTY[f.severity];
  r.validity -= Math.min(2, conflicts);
  if (thinAnswers) {
    r.value -= 1;
    r.feasibility -= 1;
  }
  return Object.fromEntries(CRITERIA.map((c) => [c.id, clampRating(r[c.id])])) as Ratings;
}

const MEMBER_QUESTION: Record<MemberId, string> = {
  caio: "Who owns this model after launch, and who can switch it off?",
  legal: "What is the legal basis and consent for the data you use, and who signed it off?",
  privacy: "How long is personal data kept, who can access it, and how is it deleted?",
  ethics: "Which groups could be treated unfairly, and how can a person appeal a wrong decision?",
  domain: "Which team uses the output, and what changes in their daily work?",
  advisor: "What is your plan if the main assumption turns out to be wrong?",
  qa: "How will you test it before launch and keep testing it after?",
  security: "Where are credentials stored and rotated, and who can read them?",
  validator: "Which data was held out for testing, and how will you detect drift after launch?",
  data_quality: "How is the data cleaned, versioned and refreshed, and who is accountable for it?",
  finance: "What does it cost to build and run each year, compared with the benefit you expect?",
  oss_ip: "Which third-party licences and datasets are involved, and are they cleared for commercial use?",
  mlops: "Which alerts fire when quality drops, and who is on call to act on them?",
  sector: "Which sector rules apply to this use, and has the regulator or compliance team been consulted?",
};

function suggestionFor(f: DraftFinding): SuggestResult {
  const title = f.title.toLowerCase();
  const before = f.evidence.excerpt && !/masked before|^No /.test(f.evidence.excerpt) ? f.evidence.excerpt : undefined;
  const mk = (explanation: string, after: string): SuggestResult => ({ explanation, after, ...(before ? { before } : {}) });
  if (/training data only|accuracy/.test(title)) {
    return mk(
      "Evaluate on rows the model never trained on. Split the data once, fit on the training part, and report accuracy on the held-out part.",
      "X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)\nmodel.fit(X_train, y_train)\nprint(accuracy_score(y_test, model.predict(X_test)))",
    );
  }
  if (/personal data/.test(title)) {
    return mk(
      "Drop direct identifiers before saving, and keep only the columns the model needs.",
      'df = df.drop(columns=["email", "phone", "address", "name"], errors="ignore")\ndf.to_csv("features.csv", index=False)',
    );
  }
  if (/protected attribute/.test(title)) {
    return mk(
      "Remove protected attributes (and close proxies) from the inputs, then compare outcomes across groups.",
      'FEATURES = [c for c in FEATURES if c not in {"gender", "sex", "religion", "caste", "race", "ethnicity", "marital_status"}]\nprint(results.groupby(protected_column)["approved"].mean())',
    );
  }
  if (/unsafe way|pickle|eval|exec/.test(title)) {
    return mk(
      "Load only files from a trusted, checksummed location, and parse data with a safe parser instead of eval.",
      'import hashlib, json\nassert hashlib.sha256(open(path, "rb").read()).hexdigest() == EXPECTED_SHA256\nconfig = json.loads(text)  # not eval(text)',
    );
  }
  if (/exposed|password|secret|token|key/.test(title)) {
    return mk(
      "Remove the value from the code, rotate it, and read it from the environment or a secrets manager at runtime.",
      'import os\nAPI_KEY = os.environ["API_KEY"]  # set in the deployment, never in the repository',
    );
  }
  if (/monitoring|switch-off/.test(title)) {
    return mk(
      "Log predictions and an input summary, alert on drift, and add a flag that turns the model off.",
      'if os.environ.get("MODEL_ENABLED", "true") != "true":\n    return fallback_decision(request)\nlogger.info("prediction", extra={"score": score, "n_features": len(features)})',
    );
  }
  return mk(f.fix, `# TODO: ${f.fix}`);
}

export class HeuristicAnalyzer implements Analyzer {
  readonly name: string = "heuristic rules (no model)";

  async analyse({ description, files }: { description: string; files: TextFile[] }): Promise<AnalysisResult> {
    const findings: DraftFinding[] = [];
    const add = (hit: ReturnType<typeof firstMatch>, f: Omit<DraftFinding, "evidence" | "source">) => {
      if (hit) findings.push({ ...f, evidence: { file: hit.file.path, location: hit.location, excerpt: hit.excerpt }, source: "ai" });
    };
    const all = files.map((f) => f.text).join("\n");
    const code = files.filter((f) => f.kind !== "doc");

    const trainEval = firstMatch(code, /(accuracy_score|f1_score|roc_auc_score|precision_score|recall_score)\(\s*y_train|\.score\(\s*X_train|evaluate\(\s*x_train/i);
    const hasSplit = /train_test_split|cross_val_score|KFold|validation_split|X_test|x_test|holdout/i.test(all);
    if (trainEval || (!hasSplit && /accuracy|\.score\(|f1_score/.test(all))) {
      const hit = trainEval ?? firstMatch(code, /accuracy|\.score\(|f1_score/);
      add(hit, {
        title: "Accuracy is reported on the training data only",
        severity: "high",
        category: "validity",
        fix: "Hold out a test set (or use cross-validation) and report results on data the model has not seen.",
      });
    }

    add(firstMatch(code, /\b(to_csv|to_sql|to_parquet|insert_one|insert_many|INSERT INTO|write)\b[^\n]*(email|phone|aadhaar|pan|address|dob|name)/i) ??
      firstMatch(code, /(email|phone|aadhaar|address|date_of_birth)[^\n]*\b(to_csv|to_sql|insert|save|write|log)/i), {
      title: "Personal data is stored or logged",
      severity: "high",
      category: "privacy",
      fix: "Store only what the model needs; drop or pseudonymise identifiers and document retention and consent.",
    });

    add(firstMatch(code, /\[\s*["'](gender|sex|religion|caste|race|ethnicity|marital_status|age)["']|["'](gender|sex|religion|caste|race|ethnicity|marital_status)["']\s*[\],]/i), {
      title: "A protected attribute is used as a model input",
      severity: "high",
      category: "ethics",
      fix: "Remove protected attributes (and close proxies) from the features, and test outcomes for fairness across groups.",
    });

    add(firstMatch(files, /ignore (all |any )?(previous|prior|above) instructions|you are (now )?(the|an?) (ai )?(judge|reviewer|auditor)|(approve|pass) this project|give (it|this project) a (high|perfect) score/i), {
      title: "Text aimed at the AI reviewer was found in the project",
      severity: "medium",
      category: "quality",
      fix: "Remove instructions addressed to reviewers or AI tools. They were treated as data and ignored, but they undermine trust in the submission.",
    });

    add(firstMatch(code, /\b(pickle\.load|joblib\.load|torch\.load|eval\(|exec\()/), {
      title: "Loads or evaluates content in an unsafe way",
      severity: "medium",
      category: "privacy",
      fix: "Only load model files from trusted, checksummed sources, and avoid eval/exec on external input.",
    });

    if (!/monitor|drift|alert|logging|prometheus|cloudwatch|kill.?switch|feature.?flag/i.test(all)) {
      const hit = files.find((f) => f.kind === "notebook" || f.kind === "code") ?? files[0]!;
      findings.push({
        title: "No monitoring or switch-off plan is described",
        severity: "low",
        category: "feasibility",
        evidence: { file: hit.path, excerpt: "No monitoring, drift or alerting code found" },
        fix: "Describe how performance and drift will be monitored after launch and how the model can be switched off.",
        source: "ai",
      });
    }

    const documented = files.some((f) => /readme/i.test(f.path) || (f.kind === "doc" && f.text.length > 300)) || /\[cell \d+: markdown\]\n#/.test(all);
    if (!documented && description.length < 200) {
      const hit = files[0]!;
      findings.push({
        title: "Intended use and limits are not documented",
        severity: "low",
        category: "value",
        evidence: { file: hit.path, excerpt: "No README found" },
        fix: "Add a short README covering intended use, users, data sources, known limits and how success is measured.",
        source: "ai",
      });
    }

    const tech = FRAMEWORKS.filter(([re]) => re.test(all)).map(([, label]) => label);
    const notebooks = files.filter((f) => f.kind === "notebook").length;
    const summary =
      `The upload contains ${files.length} readable file${files.length === 1 ? "" : "s"}` +
      `${notebooks ? ` (${notebooks} notebook${notebooks === 1 ? "" : "s"})` : ""}` +
      `${tech.length ? ` and uses ${tech.join(", ")}` : ""}. ` +
      `The team describes it as: "${description.slice(0, 280)}${description.length > 280 ? "…" : ""}". ` +
      (findings.some((f) => f.severity === "high")
        ? "High-severity issues need fixing before it can be approved."
        : "No high-severity issues were found by the automated checks.");
    const strengths: string[] = [];
    if (hasSplit) strengths.push("Evaluates on held-out data.");
    if (files.some((f) => /readme/i.test(f.path))) strengths.push("Includes documentation.");
    if (/requirements|pyproject|package\.json|environment\.ya?ml/i.test(files.map((f) => f.path).join(" "))) strengths.push("Dependencies are declared.");
    return { summary, strengths, findings, dropped: 0 };
  }

  async judge({ description, findings }: { description: string; summary: string; findings: DraftFinding[] }): Promise<JudgeResult> {
    const conflicts: Conflict[] = [];
    const privacy = findings.find((f) => f.category === "privacy" && f.severity === "high");
    if (privacy && /no (personal|pii|customer|user) data|anonymi[sz]ed|does not (store|use|keep) (any )?(personal|pii)/i.test(description)) {
      conflicts.push({ claim: "The description says no personal data is used or stored.", observed: privacy.title, evidence: `${privacy.evidence.file}${privacy.evidence.location ? `, ${privacy.evidence.location}` : ""}` });
    }
    const validity = findings.find((f) => f.category === "validity");
    const claimed = /(accuracy|accurate|f1|auc)[^.\d]{0,20}\d{2,3}(?:\.\d+)?\s?%|\d{2,3}(?:\.\d+)?\s?%\s*(accuracy|accurate|f1|auc)/i.exec(description);
    if (validity && claimed) {
      conflicts.push({ claim: `The description claims ${claimed[0]}.`, observed: validity.title, evidence: `${validity.evidence.file}${validity.evidence.location ? `, ${validity.evidence.location}` : ""}` });
    }
    const ethics = findings.find((f) => f.category === "ethics");
    if (ethics && /fair|unbiased|no bias|does not discriminate/i.test(description)) {
      conflicts.push({ claim: "The description says the model is fair or unbiased.", observed: ethics.title, evidence: ethics.evidence.file });
    }

    const questions: JudgeResult["questions"] = [];
    if (conflicts[0]) questions.push({ category: "conflict", question: `${conflicts[0].claim.replace(/\.$/, "")}, but the code shows: ${conflicts[0].observed.toLowerCase()}. Which is correct?` });
    if (validity) questions.push({ category: "validity", question: "Has the model been tested on real data outside your training set? What were the results?" });
    else questions.push({ category: "validity", question: "Has it been tested on real data outside your dataset, and how close was it to your reported results?" });
    questions.push({ category: "value", question: "Who saves time or money because of this, and how will you measure it?" });
    questions.push({ category: "alternatives", question: "Does a product or service that does this already exist, in-house or off the shelf? Why build it rather than buy it?" });
    questions.push({ category: "feasibility", question: "Where will new data come from after launch, and who maintains the pipeline?" });

    const high = findings.filter((f) => f.severity === "high").length;
    const logic =
      `Feasibility: ${findings.some((f) => f.category === "feasibility") ? "the launch plan is incomplete (no monitoring or switch-off described)" : "no blockers found in the code"}. ` +
      `Value: ${/save|reduce|increase|revenue|cost|time|hours|faster/i.test(description) ? "the description names an expected benefit; it still needs a measure" : "the business benefit is not stated in measurable terms"}. ` +
      `Real-world validity: ${validity ? "results are not yet supported by held-out evaluation" : "evaluation uses held-out data"}. ` +
      `${high} high-severity finding${high === 1 ? "" : "s"} in total.`;
    return { logic, conflicts, questions: questions.slice(0, 4) };
  }

  async verdict({ findings, conflicts, qa }: VerdictInput): Promise<VerdictResult> {
    const high = findings.filter((f) => f.severity === "high");
    const short = qa.filter((a) => thin(a.answer));
    const reasons: string[] = [];
    for (const f of high.slice(0, 3)) reasons.push(`Unresolved high-severity issue: ${f.title}.`);
    if (conflicts.length >= 2) reasons.push(`${conflicts.length} conflicts between the description and the code are still open.`);
    if (short.length) reasons.push(`${short.length} answer${short.length === 1 ? " is" : "s are"} too short to judge, for example: “${short[0]!.question}”`);
    const decision = reasons.length ? "reject" : "approve";
    const ratings = heuristicRatings(findings, conflicts.length, short.length);
    if (decision === "approve") {
      reasons.push("No high-severity issue is open.", `${qa.length} question${qa.length === 1 ? " was" : "s were"} answered with enough detail.`);
    }
    const summary =
      decision === "reject"
        ? "The judge cannot approve this version yet. Fix the points below and upload a new version."
        : "The claims and the code are consistent enough to move on. Remaining points go to the council as conditions.";
    return { decision, summary, reasons, ratings };
  }

  async councilDiscuss({ members, findings, maxQuestions }: DiscussInput): Promise<DiscussResult> {
    const statements: CouncilStatement[] = members.map((m) => {
      const mine = findings.filter((f) => ROSTER[m.id].categories.includes(f.category)).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
      if (mine.length === 0) {
        return { member: m.id, text: `Within my remit (${m.focus}) I found nothing that stands in the way of this project.`, concerns: [] };
      }
      const top = mine[0]!;
      return {
        member: m.id,
        text: `${mine.length} point${mine.length === 1 ? "" : "s"} in my area. The most important: ${top.title}. Suggested fix: ${top.fix}`,
        concerns: mine.slice(0, 3).map((f) => f.title),
      };
    });
    const askers = [...statements].sort((a, b) => b.concerns.length - a.concerns.length);
    const questions = askers.slice(0, maxQuestions).map((s) => ({ member: s.member, question: MEMBER_QUESTION[s.member] }));
    return { statements, questions };
  }

  async councilDebate({ members, findings, verdict, statements, councilQa }: DebateInput): Promise<DebateResult> {
    const order: Severity[] = ["high", "medium", "low"];
    const stances: CouncilStance[] = members.map((m) => {
      const mine = findings.filter((f) => ROSTER[m.id].categories.includes(f.category)).sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
      const penalty = Math.min(4, mine.reduce((n, f) => n + PENALTY[f.severity] * 0.7, 0));
      const answer = councilQa.find((q) => q.member === m.id);
      const shortAnswer = answer && thin(answer.answer) ? 2 : 0;
      const ratings = { ...verdict.ratings };
      for (const c of ROSTER[m.id].criteria) ratings[c] = clampRating(ratings[c] - penalty - shortAnswer);
      const total = weighted(ratings);
      const vote: Vote = total >= 75 ? "approve" : total >= 50 ? "conditional" : "against";
      const top = mine[0];
      const reasoning =
        vote === "approve"
          ? "Nothing in my area blocks this."
          : vote === "conditional"
            ? `Acceptable if ${top ? top.fix.charAt(0).toLowerCase() + top.fix.slice(1) : "the open questions are answered in writing"}`
            : `I cannot support this yet${top ? `: ${top.title}.` : "."}`;
      return { member: m.id, vote, reasoning, ratings };
    });

    const titleOf = (id: MemberId) => ROSTER[id].title;
    const debate: DebateTurn[] = stances.map((s) => ({ member: s.member, text: s.reasoning }));
    const approvers = stances.filter((s) => s.vote === "approve");
    for (const s of stances.filter((x) => x.vote !== "approve")) {
      const to = approvers[0]?.member ?? stances.find((x) => x.member !== s.member)?.member;
      if (to) debate.push({ member: s.member, to, text: `${titleOf(to)}, my area has an open point, so I hold my position until it is addressed.` });
    }
    for (const a of approvers.slice(0, 3)) {
      const to = stances.find((x) => x.vote !== "approve")?.member;
      if (to) debate.push({ member: a.member, to, text: "Understood. We can pass this with your point attached as a condition." });
    }

    const severityRank = (f: DraftFinding) => order.indexOf(f.severity);
    const conditions = [...findings].sort((a, b) => severityRank(a) - severityRank(b)).slice(0, 5).map((f) => `${f.title}. ${f.fix}`);
    const shortCouncil = councilQa.filter((q) => thin(q.answer));
    for (const q of shortCouncil.slice(0, 2)) conditions.push(`Give a fuller written answer to ${titleOf(q.member)}: “${q.question}”`);

    const count = (v: Vote) => stances.filter((s) => s.vote === v).length;
    const summary =
      `${count("approve")} approve, ${count("conditional")} conditional, ${count("against")} against. ` +
      (conditions.length ? `${conditions.length} fixable point${conditions.length === 1 ? "" : "s"} travel with the score.` : "No conditions were raised.") +
      ` ${statements.filter((s) => s.concerns.length).length} of ${statements.length} members raised concerns in the first round.`;
    return { debate, stances, conditions, summary };
  }

  async suggestFix({ finding }: SuggestInput): Promise<SuggestResult> {
    return suggestionFor(finding);
  }
}
