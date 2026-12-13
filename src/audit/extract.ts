import { gunzipSync, unzipSync } from "fflate";

/**
 * Turns an upload into plain text files for review. Nothing is executed and
 * nothing is written to disk: archives are read in memory, inside limits.
 */

export interface TextFile {
  path: string;
  kind: "code" | "notebook" | "doc" | "config";
  text: string;
}

export interface Extraction {
  files: TextFile[];
  skipped: { path: string; reason: string }[];
}

export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionError";
  }
}

export const EXTRACT_LIMITS = {
  maxUploadBytes: 20 * 1024 * 1024,
  maxEntries: 5000,
  maxFiles: 400,
  maxFileBytes: 256 * 1024,
  maxTotalTextBytes: 3 * 1024 * 1024,
  maxUnpackedBytes: 120 * 1024 * 1024,
  maxOutputCharsPerCell: 2000,
};

const CODE = [".py", ".r", ".sql", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".java", ".scala", ".go", ".rb", ".cs", ".cpp", ".cc", ".c", ".h", ".hpp", ".rs", ".kt", ".swift", ".php", ".sh", ".ps1", ".m", ".jl", ".dockerfile"];
const DOCS = [".md", ".txt", ".rst", ".adoc"];
const CONFIG = [".json", ".yaml", ".yml", ".toml", ".cfg", ".ini", ".env", ".properties", ".conf", ".tf", ".xml", ".lock"];
const DATA = [".csv", ".tsv", ".parquet", ".feather", ".xlsx", ".xls", ".pkl", ".pickle", ".joblib", ".h5", ".hdf5", ".pt", ".pth", ".onnx", ".npy", ".npz", ".safetensors", ".bin", ".ckpt", ".db", ".sqlite"];
const SKIP_DIRS = ["node_modules/", ".git/", "__pycache__/", ".venv/", "venv/", "env/", "dist/", "build/", ".ipynb_checkpoints/", ".mypy_cache/", ".pytest_cache/", ".idea/", ".vscode/"];
const SPECIAL_NAMES: Record<string, TextFile["kind"]> = { dockerfile: "code", makefile: "code", requirements: "config", ".env": "config", license: "doc", readme: "doc" };

function ext(path: string): string {
  const name = path.toLowerCase().split("/").pop() ?? "";
  if (name.endsWith(".tar.gz")) return ".tar.gz";
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i) : name.startsWith(".") ? name : "";
}

function kindFor(path: string): TextFile["kind"] | null {
  const e = ext(path);
  const name = path.toLowerCase().split("/").pop() ?? "";
  if (e === ".ipynb") return "notebook";
  if (CODE.includes(e)) return "code";
  if (DOCS.includes(e)) return "doc";
  if (CONFIG.includes(e)) return "config";
  return SPECIAL_NAMES[name] ?? SPECIAL_NAMES[name.replace(/\.[^.]*$/, "")] ?? null;
}

/** Rejects absolute paths, parent traversal, drive letters and control characters. */
export function isUnsafePath(path: string): boolean {
  return (
    path.length === 0 ||
    path.length > 400 ||
    path.startsWith("/") ||
    path.startsWith("\\") ||
    /^[A-Za-z]:/.test(path) ||
    path.split(/[\\/]/).some((part) => part === "..") ||
    /[\u0000-\u001f]/.test(path)
  );
}

function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8192);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

const decoder = new TextDecoder("utf-8", { fatal: false });

export function notebookToText(json: string): string {
  let nb: { cells?: unknown };
  try {
    nb = JSON.parse(json) as { cells?: unknown };
  } catch {
    throw new ExtractionError("Notebook is not valid JSON.");
  }
  if (!Array.isArray(nb.cells)) throw new ExtractionError("Notebook has no cells.");
  const join = (v: unknown) => (Array.isArray(v) ? v.map(String).join("") : typeof v === "string" ? v : "");
  const parts: string[] = [];
  nb.cells.forEach((raw, i) => {
    const cell = raw as { cell_type?: string; source?: unknown; outputs?: unknown[] };
    const type = cell.cell_type === "markdown" ? "markdown" : cell.cell_type === "code" ? "code" : "raw";
    parts.push(`# %% [cell ${i + 1}: ${type}]\n${join(cell.source)}`);
    if (type === "code" && Array.isArray(cell.outputs)) {
      const out = cell.outputs
        .map((o) => {
          const output = o as { text?: unknown; data?: Record<string, unknown>; ename?: string; evalue?: string };
          if (output.text) return join(output.text);
          if (output.data?.["text/plain"]) return join(output.data["text/plain"]);
          if (output.ename) return `${output.ename}: ${output.evalue ?? ""}`;
          return "";
        })
        .join("\n")
        .trim();
      if (out) parts.push(`# [cell ${i + 1} output]\n${out.slice(0, EXTRACT_LIMITS.maxOutputCharsPerCell)}`);
    }
  });
  return parts.join("\n\n");
}

class Collector {
  readonly files: TextFile[] = [];
  readonly skipped: { path: string; reason: string }[] = [];
  private total = 0;

  add(path: string, bytes: Uint8Array): void {
    const normal = path.replace(/\\/g, "/").replace(/^\.\//, "");
    if (isUnsafePath(path)) return this.skip(path, "unsafe path blocked");
    if (SKIP_DIRS.some((d) => `/${normal}`.includes(`/${d}`))) return; // dependency and cache folders: ignored silently
    const e = ext(normal);
    if (DATA.includes(e)) return this.skip(normal, "dataset or model file not analysed");
    const kind = kindFor(normal);
    if (!kind) return this.skip(normal, "unsupported file type");
    if (bytes.length > EXTRACT_LIMITS.maxFileBytes) return this.skip(normal, "file larger than 256 KB");
    if (looksBinary(bytes)) return this.skip(normal, "binary content");
    if (this.files.length >= EXTRACT_LIMITS.maxFiles) return this.skip(normal, "file limit reached");
    if (this.total + bytes.length > EXTRACT_LIMITS.maxTotalTextBytes) return this.skip(normal, "total text limit reached");
    let text = decoder.decode(bytes);
    if (kind === "notebook") {
      try {
        text = notebookToText(text);
      } catch (error) {
        return this.skip(normal, (error as Error).message);
      }
    }
    this.total += bytes.length;
    this.files.push({ path: normal, kind, text });
  }

  skip(path: string, reason: string): void {
    if (this.skipped.length < 200) this.skipped.push({ path: path.slice(0, 200), reason });
  }
}

function readZip(bytes: Uint8Array, out: Collector): void {
  let entries = 0;
  let declared = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        entries += 1;
        if (entries > EXTRACT_LIMITS.maxEntries) throw new ExtractionError("Archive has too many entries.");
        if (f.name.endsWith("/")) return false;
        if (isUnsafePath(f.name)) {
          out.skip(f.name, "unsafe path blocked");
          return false;
        }
        const e = ext(f.name);
        if (DATA.includes(e) || !kindFor(f.name)) {
          out.add(f.name, new Uint8Array(0)); // records the skip reason without unpacking
          return false;
        }
        // Declared sizes guard against zip bombs before anything is inflated.
        if (f.originalSize > EXTRACT_LIMITS.maxFileBytes) {
          out.skip(f.name, "file larger than 256 KB");
          return false;
        }
        declared += f.originalSize;
        if (declared > EXTRACT_LIMITS.maxUnpackedBytes) throw new ExtractionError("Archive unpacks to more than the size limit.");
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError("The .zip file could not be read. It may be damaged.");
  }
  for (const [name, data] of Object.entries(files)) {
    if (data.length > EXTRACT_LIMITS.maxFileBytes) out.skip(name, "file larger than 256 KB");
    else out.add(name, data);
  }
}

function readTarGz(bytes: Uint8Array, out: Collector): void {
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new ExtractionError("The .tar.gz file is not gzip data.");
  // ISIZE trailer: uncompressed size mod 2^32. Checked before inflating.
  const isize = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 4, 4).getUint32(0, true);
  if (isize > EXTRACT_LIMITS.maxUnpackedBytes) throw new ExtractionError("Archive unpacks to more than the size limit.");
  let tar: Uint8Array;
  try {
    tar = gunzipSync(bytes);
  } catch {
    throw new ExtractionError("The .tar.gz file could not be read. It may be damaged.");
  }
  if (tar.length > EXTRACT_LIMITS.maxUnpackedBytes) throw new ExtractionError("Archive unpacks to more than the size limit.");

  const str = (start: number, len: number) => {
    const slice = tar.subarray(start, start + len);
    const end = slice.indexOf(0);
    return decoder.decode(end >= 0 ? slice.subarray(0, end) : slice);
  };
  let offset = 0;
  let entries = 0;
  let longName: string | null = null;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    entries += 1;
    if (entries > EXTRACT_LIMITS.maxEntries) throw new ExtractionError("Archive has too many entries.");
    const size = parseInt(str(offset + 124, 12).trim() || "0", 8);
    if (!Number.isFinite(size) || size < 0) throw new ExtractionError("The .tar.gz file is damaged.");
    const type = String.fromCharCode(header[156] ?? 0);
    const prefix = str(offset + 345, 155);
    let name = longName ?? (prefix ? `${prefix}/${str(offset, 100)}` : str(offset, 100));
    longName = null;
    const dataStart = offset + 512;
    const data = tar.subarray(dataStart, dataStart + size);
    if (type === "L") {
      longName = decoder.decode(data).replace(/\0+$/, "");
    } else if (type === "0" || type === "\0") {
      name = name.replace(/^\.\//, "");
      out.add(name, data);
    } else if (type === "1" || type === "2") {
      out.skip(name, "link not followed");
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
}

export function extractUpload(fileName: string, bytes: Uint8Array, maxUploadBytes = EXTRACT_LIMITS.maxUploadBytes): Extraction {
  if (bytes.length > maxUploadBytes) throw new ExtractionError(`The upload is larger than ${Math.round(maxUploadBytes / 1024 / 1024)} MB.`);
  if (bytes.length === 0) throw new ExtractionError("The upload is empty.");
  const out = new Collector();
  const e = ext(fileName);
  if (e === ".zip") readZip(bytes, out);
  else if (e === ".tar.gz" || e === ".tgz") readTarGz(bytes, out);
  else if (kindFor(fileName)) out.add(fileName, bytes);
  else throw new ExtractionError("Unsupported file type. Upload a .zip, .tar.gz, .ipynb or source file.");
  if (out.files.length === 0) {
    throw new ExtractionError("No readable code, notebooks or documents were found in the upload.");
  }
  return { files: out.files, skipped: out.skipped };
}
