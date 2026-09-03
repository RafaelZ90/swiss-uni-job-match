import type { JobSourceAdapter, RawJob } from "../types";
import { isThinDescription } from "../jobText";

export type EnrichBudget = { remaining: number };

function getPerEmployerLimit(): number {
  const n = Number(process.env.SCAN_DETAIL_FETCH_LIMIT);
  return Number.isFinite(n) && n >= 0 ? n : 6;
}

function getGlobalLimit(): number {
  const n = Number(process.env.SCAN_DETAIL_FETCH_GLOBAL);
  return Number.isFinite(n) && n >= 0 ? n : 200;
}

export function createEnrichBudget(): EnrichBudget {
  return { remaining: getGlobalLimit() };
}

async function mapWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

/**
 * Fetch full descriptions for listings that only have titles/stubs.
 * Rate-limited: a few jobs per employer and a global scan budget.
 * Prefers jobs that are new or currently empty in our records.
 */
export async function enrichThinJobDescriptions(
  adapter: JobSourceAdapter,
  jobs: RawJob[],
  options: {
    budget: EnrichBudget;
    isNew: (job: RawJob) => boolean;
    existingDescription?: (job: RawJob) => string | undefined;
  },
): Promise<number> {
  const perEmployer = getPerEmployerLimit();
  if (perEmployer === 0 || options.budget.remaining <= 0) return 0;

  const candidates = jobs.filter((job) => {
    const existing = options.existingDescription?.(job) || "";
    const listingThin = isThinDescription(job.description, job.title);
    const existingThin = isThinDescription(existing, job.title);
    return listingThin && existingThin;
  });

  candidates.sort((a, b) => Number(options.isNew(b)) - Number(options.isNew(a)));

  const toFetch = candidates.slice(0, Math.min(perEmployer, options.budget.remaining));
  if (!toFetch.length) return 0;

  let fetched = 0;
  await mapWithConcurrency(toFetch, 2, async (job) => {
    try {
      const detailed = await adapter.fetchJob(job.url);
      if (!isThinDescription(detailed.description, detailed.title || job.title)) {
        job.description = detailed.description;
        if (detailed.locationText && !job.locationText) job.locationText = detailed.locationText;
        if (detailed.requirements && !job.requirements) job.requirements = detailed.requirements;
        if (detailed.title && detailed.title !== "Untitled") job.title = job.title || detailed.title;
      }
    } catch {
      /* keep listing text */
    } finally {
      fetched += 1;
    }
  });

  options.budget.remaining = Math.max(0, options.budget.remaining - fetched);
  return fetched;
}
