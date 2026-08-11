import { mkdir, readdir, unlink, writeFile } from "fs/promises";
import path from "path";
import { PDFParse } from "pdf-parse";
import { syncProfileFromCvDir } from "./seedProfileFromCvs";

const CV_DIR = path.join(process.cwd(), "data", "cv-text");

const MAX_FILE_BYTES = 6 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

function sanitizeBaseName(name: string): string {
  const base = path.basename(name, path.extname(name));
  return base
    .replace(/[^a-zA-Z0-9._\-+ ]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 120) || "CV";
}

async function extractTextFromPdf(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return (result.text || "").trim();
  } finally {
    await parser.destroy();
  }
}

export type UploadedFileInput = {
  name: string;
  type: string;
  buffer: Buffer;
};

/**
 * Replaces all `*.txt` in data/cv-text with text extracted from uploaded .txt / .pdf files, then reloads the profile store.
 */
export async function replaceProfileFromUploads(files: UploadedFileInput[]): Promise<{
  saved: string[];
  labels: string[];
  count: number;
}> {
  if (!files.length) {
    throw new Error("No files uploaded.");
  }

  let total = 0;
  const prepared: { outName: string; text: string }[] = [];

  for (const f of files) {
    const lower = f.name.toLowerCase();
    const isPdf = lower.endsWith(".pdf") || f.type === "application/pdf";
    const isTxt = lower.endsWith(".txt") || f.type === "text/plain";

    if (!isPdf && !isTxt) {
      throw new Error(`Unsupported type for "${f.name}". Use .pdf or .txt only.`);
    }
    if (f.buffer.length > MAX_FILE_BYTES) {
      throw new Error(`File "${f.name}" exceeds ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
    }
    total += f.buffer.length;
    if (total > MAX_TOTAL_BYTES) {
      throw new Error(`Total upload exceeds ${MAX_TOTAL_BYTES / 1024 / 1024} MB.`);
    }

    let text: string;
    if (isPdf) {
      text = await extractTextFromPdf(f.buffer);
    } else {
      text = f.buffer.toString("utf8");
    }

    if (!text.trim()) {
      throw new Error(`No extractable text in "${f.name}".`);
    }

    const base = sanitizeBaseName(f.name);
    let outName = `${base}.txt`;
    let n = 1;
    while (prepared.some((p) => p.outName === outName)) {
      n++;
      outName = `${base}_${n}.txt`;
    }
    prepared.push({ outName, text: text.trim() });
  }

  await mkdir(CV_DIR, { recursive: true });

  const existing = await readdir(CV_DIR).catch(() => [] as string[]);
  for (const name of existing) {
    if (name.toLowerCase().endsWith(".txt")) {
      await unlink(path.join(CV_DIR, name));
    }
  }

  const saved: string[] = [];
  for (const { outName, text } of prepared) {
    const fp = path.join(CV_DIR, outName);
    await writeFile(fp, text, "utf8");
    saved.push(outName);
  }

  const { count, labels } = await syncProfileFromCvDir();
  return { saved, labels, count };
}
