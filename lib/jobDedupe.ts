import type { JobRecord } from "./types";

function firstSeenAnchor(job: JobRecord): string {
  return job.firstSeenAt ?? job.addedAt;
}

/** Earlier of two first-seen timestamps (preserves when user first saw the listing). */
export function earliestFirstSeenAt(a: JobRecord, b: JobRecord): string {
  const ta = new Date(firstSeenAnchor(a)).getTime();
  const tb = new Date(firstSeenAnchor(b)).getTime();
  return ta <= tb ? firstSeenAnchor(a) : firstSeenAnchor(b);
}

/** If either row is marked applied, keep an ISO timestamp (earlier wins). */
export function mergeAppliedAt(w: JobRecord, j: JobRecord): string | undefined {
  const wa = w.appliedAt;
  const ja = j.appliedAt;
  if (!wa) return ja;
  if (!ja) return wa;
  return wa <= ja ? wa : ja;
}

/** Normalized key: same title + company (trimmed, case-insensitive) = duplicate. */
export function jobDedupKey(title: string, company: string): string {
  return `${title.trim().toLowerCase()}\0${company.trim().toLowerCase()}`;
}

/** First row wins; stable order follows first occurrence of each key. */
export function dedupeJobInputsByTitleCompany<T extends { title: string; company: string }>(jobs: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const j of jobs) {
    const k = jobDedupKey(j.title, j.company);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(j);
  }
  return out;
}

/**
 * Same title+company: keep the row with highest total fit, then newer `postedEpoch`.
 * Output order follows first occurrence of each key in the input list.
 */
export function dedupeJobRecordsByTitleCompanyPreferFit(jobs: JobRecord[]): JobRecord[] {
  const winners = new Map<string, JobRecord>();
  for (const j of jobs) {
    const k = jobDedupKey(j.title, j.company);
    const w = winners.get(k);
    if (!w) {
      winners.set(k, j);
      continue;
    }
    const jf = j.fitScore ?? 0;
    const wf = w.fitScore ?? 0;
    let next: JobRecord;
    if (jf > wf) next = j;
    else if (jf === wf && (j.postedEpoch ?? 0) > (w.postedEpoch ?? 0)) next = j;
    else next = w;
    winners.set(k, {
      ...next,
      firstSeenAt: earliestFirstSeenAt(w, j),
      appliedAt: mergeAppliedAt(w, j),
    });
  }
  const seen = new Set<string>();
  const out: JobRecord[] = [];
  for (const j of jobs) {
    const k = jobDedupKey(j.title, j.company);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(winners.get(k)!);
  }
  return out;
}
