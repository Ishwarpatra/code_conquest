import { createHash } from "node:crypto";
import type { AnalysisResult, Analyzer, JudgeResult } from "./analyzer";
import { EXTRACT_LIMITS, ExtractionError, extractUpload, type Extraction, type TextFile } from "./extract";
import type { Finding } from "./model";
import { scanFiles } from "./scan";
import type { FileStorage } from "./storage";
import { parseUploadKey } from "./storage";
import { updateProject, type AuditStore } from "./store";
import { beginAnalysis, completeAnalysis, failAnalysis, setProgress } from "./workflow";

/**
 * The analysis pipeline: start → extract → scan → analyse → judge.
 * In AWS each step is a Step Functions task (retried, with a catch that
 * calls "fail"); locally `runPipeline` calls the same steps in order.
 * Large intermediate data lives in storage under work/, not in the state.
 */

export interface PipelineDeps {
  store: AuditStore;
  storage: FileStorage;
  analyzer: Analyzer;
  now: () => string;
  newId: () => string;
  maxUploadBytes?: number;
}

export interface StepState {
  key: string;
  size?: number;
  projectId?: string;
  version?: number;
  fileName?: string;
  skip?: boolean;
  error?: unknown;
}

const work = (s: StepState, name: string) => `work/${s.projectId}/v${s.version}/${name}.json`;

type ScanOutput = { files: TextFile[]; description: string; scannerFindings: Omit<Finding, "id" | "version" | "status">[]; skipped: Extraction["skipped"] };

async function progress(deps: PipelineDeps, s: StepState, value: number, label: string): Promise<boolean> {
  const saved = await updateProject(deps.store, s.projectId!, (p) => setProgress(p, s.version!, value, label));
  return saved !== null;
}

async function stop(deps: PipelineDeps, s: StepState, reason: string): Promise<StepState> {
  await updateProject(deps.store, s.projectId!, (p) => failAnalysis(p, s.version!, reason, deps.now()));
  return { ...s, skip: true };
}

export async function runStep(step: string, state: StepState, deps: PipelineDeps): Promise<StepState> {
  if (state.skip && step !== "fail") return state;

  switch (step) {
    case "start": {
      const parsed = parseUploadKey(state.key);
      if (!parsed) return { ...state, skip: true };
      const s: StepState = { ...state, ...parsed };
      const started = await updateProject(deps.store, parsed.projectId, (p) =>
        beginAnalysis(p, { key: state.key, name: parsed.fileName, size: state.size ?? 0 }, deps.now()),
      );
      if (!started) return { ...s, skip: true }; // stale or unexpected upload: ignore
      const max = deps.maxUploadBytes ?? EXTRACT_LIMITS.maxUploadBytes;
      if ((state.size ?? 0) > max) return stop(deps, s, `The upload is larger than ${Math.round(max / 1024 / 1024)} MB.`);
      return s;
    }

    case "extract": {
      if (!(await progress(deps, state, 15, "Extracting files"))) return { ...state, skip: true };
      const bytes = await deps.storage.getBytes(state.key);
      let extraction: Extraction;
      try {
        extraction = extractUpload(state.fileName!, bytes, deps.maxUploadBytes ?? EXTRACT_LIMITS.maxUploadBytes);
      } catch (error) {
        // Unreadable uploads are rejected with a clear message, not retried.
        if (error instanceof ExtractionError) return stop(deps, state, error.message);
        throw error;
      }
      await deps.storage.putJson(work(state, "extracted"), extraction);
      await progress(deps, state, 30, `Read ${extraction.files.length} file${extraction.files.length === 1 ? "" : "s"}`);
      return state;
    }

    case "scan": {
      if (!(await progress(deps, state, 40, "Masking secrets and personal data"))) return { ...state, skip: true };
      const extractedKey = work(state, "extracted");
      try {
        const [extraction, project] = await Promise.all([
          deps.storage.getJson<Extraction>(extractedKey),
          deps.store.getProject(state.projectId!),
        ]);
        if (!project) return { ...state, skip: true };
        const scan = scanFiles(extraction.files);
        const descriptionScan = scanFiles([{ path: "project-description.txt", kind: "doc", text: project.description }]);
        scan.findings.push(...descriptionScan.findings);
        const skippedUnsafe = extraction.skipped.filter((s) => s.reason === "unsafe path blocked");
        if (skippedUnsafe.length) {
          scan.findings.push({
            title: `Archive contained ${skippedUnsafe.length} unsafe path${skippedUnsafe.length === 1 ? "" : "s"} (blocked)`,
            severity: "medium",
            category: "quality",
            evidence: { file: state.fileName!, excerpt: skippedUnsafe.slice(0, 3).map((s) => s.path).join(", ") },
            fix: "Rebuild the archive from the project folder so it has only relative paths without '..'.",
            source: "scanner",
          });
        }
        const out: ScanOutput = {
          files: scan.files,
          description: descriptionScan.files[0]!.text,
          scannerFindings: scan.findings,
          skipped: extraction.skipped,
        };
        await deps.storage.putJson(work(state, "scanned"), out);
        return state;
      } finally {
        // Raw extracted source is needed only between these adjacent pipeline steps.
        await deps.storage.deleteObject(extractedKey);
      }
    }

    case "analyse": {
      const project = await deps.store.getProject(state.projectId!);
      if (!project || !(await progress(deps, state, 55, "AI Insights: analysing files"))) return { ...state, skip: true };
      const scanned = await deps.storage.getJson<ScanOutput>(work(state, "scanned"));
      // Cost control: identical files + description + analyser reuse the cached result.
      const hash = createHash("sha256")
        .update(deps.analyzer.name)
        .update(scanned.description)
        .update(JSON.stringify(scanned.files))
        .digest("hex");
      const cacheKey = `cache/${hash}.json`;
      let analysis: AnalysisResult;
      let cacheMiss = false;
      try {
        analysis = await deps.storage.getJson<AnalysisResult>(cacheKey);
      } catch {
        analysis = await deps.analyzer.analyse({ description: scanned.description, files: scanned.files });
        cacheMiss = true;
      }
      const coverage = analysis.coverage;
      if (coverage) {
        const analyzed = new Set(coverage.analysedFiles);
        const missing = scanned.files.some((file) => !analyzed.has(file.path));
        if (missing || coverage.truncatedFiles.length > 0 || coverage.skippedFiles.length > 0) {
          throw new Error("Analysis did not cover every extracted text file. The report was not completed.");
        }
      }
      if (cacheMiss) await deps.storage.putJson(cacheKey, analysis);
      await deps.storage.putJson(work(state, "analysis"), analysis);
      await progress(deps, state, 80, "AI Insights ready");
      return state;
    }

    case "judge": {
      const project = await deps.store.getProject(state.projectId!);
      if (!project || !(await progress(deps, state, 85, "AI Judge: checking claims against code"))) return { ...state, skip: true };
      const scanned = await deps.storage.getJson<ScanOutput>(work(state, "scanned"));
      const analysis = await deps.storage.getJson<AnalysisResult>(work(state, "analysis"));
      const findings = [...scanned.scannerFindings, ...analysis.findings];
      const judgement: JudgeResult = await deps.analyzer.judge({ description: scanned.description, summary: analysis.summary, findings });
      const coverage = analysis.coverage ?? { analysedFiles: scanned.files.map((f) => f.path), truncatedFiles: [], skippedFiles: [] };
      const filesSkipped = [
        ...scanned.skipped,
        ...coverage.truncatedFiles.map((path) => ({ path, reason: "Only the first 60,000 characters were sent to the analyzer." })),
        ...coverage.skippedFiles.map((path) => ({ path, reason: "Not analyzed because the Bedrock batch limit was reached." })),
      ];
      await updateProject(deps.store, state.projectId!, (p) =>
        completeAnalysis(
          p,
          state.version!,
          {
            insights: {
              summary: analysis.summary,
              strengths: analysis.strengths,
              logic: judgement.logic,
              conflicts: judgement.conflicts,
              filesAnalysed: coverage.analysedFiles,
              filesSkipped,
              analyser: deps.analyzer.name,
              analysedAt: deps.now(),
              droppedFindings: analysis.dropped,
            },
            findings,
            questions: judgement.questions,
          },
          deps.now(),
          deps.newId,
        ),
      );
      return state;
    }

    case "fail": {
      const parsed = state.projectId ? state : { ...state, ...parseUploadKey(state.key) };
      if (!parsed.projectId) return state;
      const cause = describeError(state.error);
      await deps.storage.deleteObject(work(parsed, "extracted")).catch(() => undefined);
      await updateProject(deps.store, parsed.projectId, (p) =>
        failAnalysis(p, parsed.version!, `Analysis failed after retries: ${cause}. Upload again, or ask an admin to check the logs.`, deps.now()),
      );
      return { ...parsed, skip: true };
    }

    default:
      throw new Error(`Unknown pipeline step ${step}`);
  }
}

function describeError(error: unknown): string {
  if (!error) return "unknown error";
  if (typeof error === "string") return error.slice(0, 200);
  const e = error as { Error?: string; Cause?: string; message?: string };
  if (e.Cause) {
    try {
      const parsed = JSON.parse(e.Cause) as { errorMessage?: string; errorType?: string };
      return (parsed.errorMessage ?? parsed.errorType ?? e.Error ?? "error").slice(0, 200);
    } catch {
      return e.Cause.slice(0, 200);
    }
  }
  return (e.message ?? e.Error ?? "error").slice(0, 200);
}

export const STEPS = ["start", "extract", "scan", "analyse", "judge"] as const;

/** Runs the whole pipeline in-process (local dev server and tests). */
export async function runPipeline(deps: PipelineDeps, key: string, size: number, pauseMs = 0): Promise<void> {
  let state: StepState = { key, size };
  for (const step of STEPS) {
    try {
      state = await runStep(step, state, deps);
    } catch (error) {
      await runStep("fail", { ...state, error: { message: (error as Error).message } }, deps);
      return;
    }
    if (state.skip) return;
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
}
