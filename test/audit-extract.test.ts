import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { ExtractionError, extractUpload, isUnsafePath, notebookToText } from "../src/audit/extract";
import { scanFiles } from "../src/audit/scan";
import { sample, tarGz } from "./audit-helpers";

describe("safe extraction", () => {
  it("reads notebooks as cells, including short outputs", () => {
    const text = notebookToText(new TextDecoder().decode(sample("fixable-credit-scoring-v1.ipynb")));
    expect(text).toContain("# %% [cell 1: markdown]");
    expect(text).toContain("accuracy_score(y_train");
    expect(text).toContain("[cell 3 output]\nAccuracy: 0.94");
  });

  it("reads a .zip, skipping datasets, binaries, dependency folders and unsafe paths", () => {
    const zip = zipSync({
      "proj/train.py": strToU8("print('hi')"),
      "proj/README.md": strToU8("# Readme"),
      "proj/data/big.csv": strToU8("a,b\n1,2"),
      "proj/model.pkl": new Uint8Array([0, 1, 2]),
      "proj/node_modules/x/index.js": strToU8("x"),
      "../escape.py": strToU8("import os"),
      "proj/blob.py": new Uint8Array([1, 0, 2, 3]),
    });
    const out = extractUpload("project.zip", zip);
    expect(out.files.map((f) => f.path).sort()).toEqual(["proj/README.md", "proj/train.py"]);
    expect(out.skipped).toEqual(
      expect.arrayContaining([
        { path: "proj/data/big.csv", reason: "dataset or model file not analysed" },
        { path: "proj/model.pkl", reason: "dataset or model file not analysed" },
        { path: "../escape.py", reason: "unsafe path blocked" },
        { path: "proj/blob.py", reason: "binary content" },
      ]),
    );
  });

  it("reads a .tar.gz", () => {
    const out = extractUpload("p.tar.gz", tarGz([{ name: "src/app.py", data: "x = 1" }, { name: "notes.md", data: "# notes" }, { name: "../../etc/passwd", data: "root" }]));
    expect(out.files.map((f) => f.path)).toEqual(["src/app.py", "notes.md"]);
    expect(out.skipped).toContainEqual({ path: "../../etc/passwd", reason: "unsafe path blocked" });
  });

  it("rejects broken, empty, unsupported and oversized uploads with clear messages", () => {
    expect(() => extractUpload("p.zip", strToU8("not a zip"))).toThrow(ExtractionError);
    expect(() => extractUpload("p.tar.gz", strToU8("not gzip at all......"))).toThrow(/not gzip/);
    expect(() => extractUpload("p.exe", strToU8("MZ"))).toThrow(/Unsupported file type/);
    expect(() => extractUpload("p.zip", zipSync({ "a.csv": strToU8("1") }))).toThrow(/No readable code/);
    expect(() => extractUpload("a.py", new Uint8Array(21 * 1024 * 1024))).toThrow(/20 MB/);
    expect(() => extractUpload("bad.ipynb", strToU8("{oops"))).toThrow(/No readable/);
  });

  it("honors a configured extraction upload limit", () => {
    expect(() => extractUpload("a.py", new Uint8Array(1024 * 1024 + 1), 1024 * 1024)).toThrow(/larger than 1 MB/);
  });

  it("refuses archives whose declared size is too large (zip bomb guard)", () => {
    const files: Record<string, Uint8Array> = {};
    const chunk = new Uint8Array(250 * 1024).fill(65);
    for (let i = 0; i < 520; i++) files[`f${i}.py`] = chunk;
    expect(() => extractUpload("bomb.zip", zipSync(files, { level: 9 }))).toThrow(/size limit/);
  }, 20_000);

  it("flags unsafe archive paths", () => {
    for (const p of ["/etc/passwd", "..\\win.ini", "C:/x.py", "a/../../b.py", "ok\u0000.py"]) expect(isUnsafePath(p)).toBe(true);
    expect(isUnsafePath("src/app.py")).toBe(false);
  });
});

describe("secret and personal data scan", () => {
  it("masks secrets and personal data before the model sees them, and reports them", () => {
    const files = extractUpload("unsafe-resume-screener.ipynb", sample("unsafe-resume-screener.ipynb")).files;
    const out = scanFiles(files);
    const text = out.files[0]!.text;
    expect(text).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(text).not.toContain("wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY");
    expect(text).not.toContain("neha.kapoor@example.com");
    expect(text).toContain("[MASKED_AWS_KEY_ID]");
    expect(text).toContain("[MASKED_EMAIL]");
    expect(out.findings.map((f) => f.title)).toEqual(
      expect.arrayContaining(["AWS access key ID exposed in unsafe-resume-screener.ipynb", "AWS secret access key exposed in unsafe-resume-screener.ipynb", "Personal data in project files: 2 email addresses"]),
    );
    expect(out.findings.find((f) => f.title.startsWith("AWS access"))).toMatchObject({ severity: "high", source: "scanner", evidence: { location: "cell 2" } });
  });

  it("masks Indian identifiers and tokens", () => {
    const out = scanFiles([{ path: "a.py", kind: "code", text: 'pan = "ABCPE1234F"\naadhaar = "2345 6789 0123"\nkey = "sk-proj-abcdefghijklmnopqrstuvwx"\ndb = "postgres://app:hunter22@db:5432/x"' }]);
    expect(out.files[0]!.text).toBe('pan = "[MASKED_PAN]"\naadhaar = "[MASKED_AADHAAR]"\nkey = "[MASKED_TOKEN]"\ndb = "postgres://app:[MASKED_SECRET]@db:5432/x"');
  });

  it("leaves clean files alone", () => {
    const files = extractUpload("good-demand-forecast.ipynb", sample("good-demand-forecast.ipynb")).files;
    const out = scanFiles(files);
    expect(out.findings).toEqual([]);
    expect(out.files[0]!.text).toBe(files[0]!.text);
  });
});
