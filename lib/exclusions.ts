import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import type { ExcludedJobEntry, JobRecord } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const EXCLUDED_PATH = path.join(DATA_DIR, "excluded-jobs.json");

export function exclusionKey(job: JobRecord): string {
  const ext = job.externalId?.trim();
  if (ext) {
    const src = (job.source || "").trim();
    const safeSrc = src.replace(/[^a-zA-Z0-9._-]+/g, "_") || "ext";
    return `${safeSrc}:${ext}`;
  }
  return `url:${job.url.trim()}`;
}

async function loadRaw(): Promise<ExcludedJobEntry[]> {
  try {
    const raw = await readFile(EXCLUDED_PATH, "utf8");
    const parsed = JSON.parse(raw) as { excluded?: ExcludedJobEntry[] };
    return Array.isArray(parsed.excluded) ? parsed.excluded : [];
  } catch {
    return [];
  }
}

export async function loadExcluded(): Promise<ExcludedJobEntry[]> {
  return loadRaw();
}

export async function saveExcluded(entries: ExcludedJobEntry[]): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(EXCLUDED_PATH, JSON.stringify({ excluded: entries }, null, 2), "utf8");
}

export async function addExcluded(entry: ExcludedJobEntry): Promise<void> {
  const list = await loadRaw();
  if (list.some((e) => e.key === entry.key)) return;
  list.push(entry);
  await saveExcluded(list);
}

export async function removeExcluded(key: string): Promise<void> {
  const list = (await loadRaw()).filter((e) => e.key !== key);
  await saveExcluded(list);
}

export function isExcluded(job: JobRecord, excluded: ExcludedJobEntry[]): boolean {
  const k = exclusionKey(job);
  return excluded.some((e) => e.key === k);
}
