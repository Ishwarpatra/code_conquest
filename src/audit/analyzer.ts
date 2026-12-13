import type { TextFile } from "./extract";
import {
  FINDING_CATEGORIES,
  SEVERITIES,
  type Conflict,
  type Finding,
  type FindingCategory,
  type QuestionCategory,
  type Severity,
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

export interface Analyzer {
  readonly name: string;
  analyse(input: { description: string; files: TextFile[] }): Promise<AnalysisResult>;
  judge(input: { description: string; summary: string; findings: DraftFinding[] }): Promise<JudgeResult>;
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

const QUESTION_CATEGORIES: QuestionCategory[] = ["feasibility", "value", "validity", "conflict"];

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
    .slice(0, 3);
  if (questions.length < 2) throw new InvalidModelOutput("The judge must ask 2 or 3 questions.");
  return { logic, conflicts, questions };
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

export class HeuristicAnalyzer implements Analyzer {
  readonly name = "heuristic rules (no model)";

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
    questions.push({ category: "feasibility", question: "Where will new data come from after launch, and who maintains the pipeline?" });
    questions.push({ category: "value", question: "Who saves time or money because of this, and how will you measure it?" });

    const high = findings.filter((f) => f.severity === "high").length;
    const logic =
      `Feasibility: ${findings.some((f) => f.category === "feasibility") ? "the launch plan is incomplete (no monitoring or switch-off described)" : "no blockers found in the code"}. ` +
      `Value: ${/save|reduce|increase|revenue|cost|time|hours|faster/i.test(description) ? "the description names an expected benefit; it still needs a measure" : "the business benefit is not stated in measurable terms"}. ` +
      `Real-world validity: ${validity ? "results are not yet supported by held-out evaluation" : "evaluation uses held-out data"}. ` +
      `${high} high-severity finding${high === 1 ? "" : "s"} in total.`;
    return { logic, conflicts, questions: questions.slice(0, 3) };
  }
}
