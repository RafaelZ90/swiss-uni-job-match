import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import {
  applyEnvJobSourceOverrides,
  getDefaultJobSourcesConfig,
} from "./jobSources/sourcesManifest";
import { dedupeJobInputsByTitleCompany, jobDedupKey } from "./jobDedupe";
import type { AppStore, JobInput, JobRecord, JobSourcesConfigV1, ProfilePart } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");

const emptyStore = (): AppStore => ({
  profileParts: [],
  jobs: [],
});

export async function loadStore(): Promise<AppStore> {
  try {
    const raw = await readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as AppStore & { lastRank?: unknown };
    if (!parsed.profileParts) parsed.profileParts = [];
    if (!parsed.jobs) parsed.jobs = [];
    delete (parsed as { lastRank?: unknown }).lastRank;
    if (parsed.jobSourcesConfig && typeof parsed.jobSourcesConfig !== "object") {
      delete parsed.jobSourcesConfig;
    }
    return parsed;
  } catch {
    return emptyStore();
  }
}

export async function saveStore(store: AppStore): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
}

export function mergedProfileText(parts: ProfilePart[]): string {
  return parts
    .map((p) => `### ${p.label}\n${p.text.trim()}`)
    .filter(Boolean)
    .join("\n\n---\n\n");
}

export async function addProfileText(label: string, text: string): Promise<ProfilePart> {
  const store = await loadStore();
  const part: ProfilePart = {
    id: randomUUID(),
    label: label.trim() || `CV ${store.profileParts.length + 1}`,
    text: text.trim(),
    addedAt: new Date().toISOString(),
  };
  store.profileParts.push(part);
  await saveStore(store);
  return part;
}

export async function clearProfile(): Promise<void> {
  const store = await loadStore();
  store.profileParts = [];
  await saveStore(store);
}

export async function replaceProfileParts(parts: ProfilePart[]): Promise<void> {
  const store = await loadStore();
  store.profileParts = parts;
  await saveStore(store);
}

export async function removeProfilePart(id: string): Promise<void> {
  const store = await loadStore();
  store.profileParts = store.profileParts.filter((p) => p.id !== id);
  await saveStore(store);
}

function mapInputToRecord(j: JobInput, now: string): JobRecord {
  const rec: JobRecord = {
    id: randomUUID(),
    title: j.title.trim(),
    company: j.company.trim(),
    url: j.url.trim(),
    description: (j.description || "").trim(),
    addedAt: now,
    source: j.source?.trim() || undefined,
    externalId: j.externalId?.trim() || undefined,
    country: j.country?.trim() || undefined,
    city: j.city?.trim() || undefined,
    location: j.location?.trim() || undefined,
    tags: j.tags?.trim() || undefined,
    postedAt: j.postedAt?.trim() || undefined,
    postedEpoch: j.postedEpoch,
    salary: j.salary?.trim() || undefined,
    firstSeenAt: j.firstSeenAt ?? now,
  };
  if (j.appliedAt?.trim()) rec.appliedAt = j.appliedAt.trim();
  return rec;
}

function firstSeenAnchor(job: JobRecord): string {
  return job.firstSeenAt ?? job.addedAt;
}

export async function replaceJobs(jobs: JobInput[]): Promise<number> {
  const store = await loadStore();
  const now = new Date().toISOString();
  const prevByUrl = new Map<string, string>();
  const appliedByUrl = new Map<string, string>();
  for (const j of store.jobs) {
    const key = j.url.trim().toLowerCase();
    if (!prevByUrl.has(key)) prevByUrl.set(key, firstSeenAnchor(j));
    if (j.appliedAt?.trim() && !appliedByUrl.has(key)) appliedByUrl.set(key, j.appliedAt.trim());
  }
  const unique = dedupeJobInputsByTitleCompany(jobs);
  store.jobs = unique.map((j) => {
    const urlKey = j.url.trim().toLowerCase();
    const preserved = prevByUrl.get(urlKey);
    const firstSeenAt = preserved ?? now;
    const preservedApplied = appliedByUrl.get(urlKey);
    return mapInputToRecord(
      preservedApplied ? { ...j, firstSeenAt, appliedAt: preservedApplied } : { ...j, firstSeenAt },
      now,
    );
  });
  await saveStore(store);
  return store.jobs.length;
}

export async function appendJobs(jobs: JobInput[]): Promise<number> {
  const store = await loadStore();
  const now = new Date().toISOString();
  const existingKeys = new Set(store.jobs.map((j) => jobDedupKey(j.title, j.company)));
  for (const j of jobs) {
    const k = jobDedupKey(j.title, j.company);
    if (existingKeys.has(k)) continue;
    existingKeys.add(k);
    store.jobs.push(mapInputToRecord(j, now));
  }
  await saveStore(store);
  return store.jobs.length;
}

export async function clearJobs(): Promise<void> {
  const store = await loadStore();
  store.jobs = [];
  await saveStore(store);
}

export async function setJobApplied(jobId: string, applied: boolean): Promise<boolean> {
  const store = await loadStore();
  const job = store.jobs.find((x) => x.id === jobId);
  if (!job) return false;
  if (applied) job.appliedAt = new Date().toISOString();
  else delete job.appliedAt;
  await saveStore(store);
  return true;
}

/** Lists used by fetch: saved config as-is, otherwise defaults + CAREER_* env. */
export async function getEffectiveJobSourcesConfig(): Promise<{
  config: JobSourcesConfigV1;
  customized: boolean;
}> {
  const store = await loadStore();
  if (store.jobSourcesConfig) {
    return { config: store.jobSourcesConfig, customized: true };
  }
  const merged = applyEnvJobSourceOverrides(getDefaultJobSourcesConfig());
  return { config: merged, customized: false };
}

export async function saveJobSourcesConfig(config: JobSourcesConfigV1): Promise<void> {
  const store = await loadStore();
  store.jobSourcesConfig = config;
  await saveStore(store);
}

export async function resetJobSourcesConfig(): Promise<void> {
  const store = await loadStore();
  delete store.jobSourcesConfig;
  await saveStore(store);
}
