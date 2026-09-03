import type { HealthCheckResult, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";

export const USER_AGENT =
  process.env.SCAN_USER_AGENT ||
  "ZurichJobTracker/1.0 (+local-first job discovery; contact: local-user)";

const FETCH_TIMEOUT_MS = 25_000;

export async function safeFetch(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json, text/html, */*",
        ...(init?.headers || {}),
      },
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error(`fetch timed out: ${url}`);
    }
    throw new Error(`fetch failed: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#?\w+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type WorkdayParsed = { host: string; tenant: string; site: string; searchText?: string };

const SWISS_LOCATION_RE =
  /switzerland|schweiz|suisse|svizzera|\bch\b|zurich|zürich|zuerich|basel|bern|geneva|genf|zug|winterthur|lausanne|lucerne|luzern|st\.?\s*gallen|stgallen|baden|schaffhausen|aarau|solothurn|thurgau|aargau|ticino|lugano|greifensee|st[äa]fa|kloten|opfikon|schlieren|baar|r[üu]schlikon|wallisellen|bussnang|emmen|luzern|fribourg|thun|biel|olten|sargans|chur|frauenfeld|w[äa]denswil|horgen|uster|d[üu]bendorf|dietikon|spreitenbach|rottkreuz|zug|baar|pf[äa]ffikon|ebikon|sursee|wil\b|rapperswil/i;

export function urlWantsSwitzerland(careersUrl: string): boolean {
  return /switzerland|schweiz|suisse|zurich|zürich|zuerich|basel|bern|zug|winterthur|greifensee|st[äa]fa/i.test(
    careersUrl,
  );
}

/** Keep unknown/empty locations; drop obvious other-country postings when we asked for Switzerland. */
export function isSwitzerlandRelevantLocation(text?: string | null): boolean {
  if (!text || !text.trim()) return true;
  const value = text.trim();
  if (/\d+\s+locations?/i.test(value)) return true;
  return SWISS_LOCATION_RE.test(value);
}

export function filterSwitzerlandJobs<T extends { locationText?: string }>(
  jobs: T[],
  careersUrl: string,
): T[] {
  if (!urlWantsSwitzerland(careersUrl)) return jobs;
  const kept = jobs.filter((job) => isSwitzerlandRelevantLocation(job.locationText));
  return kept.length > 0 ? kept : jobs.filter((job) => !job.locationText);
}

const WORKDAY_LOCALE_SEGMENT = /^(?:en|de|fr|it|es|pt|nl|pl|cs|sk|hu|ro|bg|el|tr|sv|da|fi|no|ja|ko|zh|th|vi|ar|he)(?:-[A-Za-z]{2})?$/i;

export function parseWorkdayHost(careersUrl: string): WorkdayParsed | null {
  try {
    const url = new URL(careersUrl);
    const match = url.hostname.match(/^([^.]+)\.(wd\d+)\.myworkdayjobs\.com$/i);
    if (!match) return null;
    const site = url.pathname.split("/").filter(Boolean).find((part) => !WORKDAY_LOCALE_SEGMENT.test(part));
    if (!site) return null;
    const searchText =
      url.searchParams.get("q") ||
      url.searchParams.get("searchText") ||
      url.searchParams.get("location") ||
      undefined;
    return { host: url.hostname, tenant: match[1], site, searchText: searchText || undefined };
  } catch {
    return null;
  }
}

export function parsePostedAt(value: string | number | Date | undefined | null): Date | undefined {
  if (value == null || value === "") return undefined;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
  if (typeof value === "number" && Number.isFinite(value)) {
    const d = new Date(value > 1e12 ? value : value * 1000);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }

  const text = String(value).trim();
  const iso = Date.parse(text);
  if (!Number.isNaN(iso)) return new Date(iso);

  const relative = text.match(/posted\s+(\d+)\s+(day|days|hour|hours|week|weeks|month|months)\s+ago/i);
  if (relative) {
    const n = Number(relative[1]);
    const unit = relative[2].toLowerCase();
    const ms =
      unit.startsWith("hour") ? n * 3600_000 :
      unit.startsWith("day") ? n * 86_400_000 :
      unit.startsWith("week") ? n * 7 * 86_400_000 :
      n * 30 * 86_400_000;
    return new Date(Date.now() - ms);
  }

  if (/posted\s+today|just posted|posted yesterday/i.test(text)) {
    const days = /yesterday/i.test(text) ? 1 : 0;
    return new Date(Date.now() - days * 86_400_000);
  }

  return undefined;
}

export type WorkdayJobPosting = {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
};

export async function fetchWorkdayJobs(
  parsed: WorkdayParsed,
  employerName: string,
  maxJobs = 200,
): Promise<RawJob[]> {
  const all: RawJob[] = [];
  const limit = 20;
  let offset = 0;
  let total = Infinity;

  while (offset < total && all.length < maxJobs) {
    const apiUrl = `https://${parsed.host}/wday/cxs/${parsed.tenant}/${parsed.site}/jobs`;
    const res = await safeFetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appliedFacets: {},
        limit,
        offset,
        searchText: parsed.searchText || "",
      }),
    });

    if (!res.ok) throw new Error(`Workday API ${res.status} for ${employerName}`);

    const data = (await res.json()) as { total?: number; jobPostings?: WorkdayJobPosting[] };
    total = data.total ?? 0;
    const batch = data.jobPostings || [];
    const base = `https://${parsed.host}`;

    for (const j of batch) {
      all.push({
        externalId: j.externalPath,
        url: canonicalizeUrl(`${base}${j.externalPath}`),
        title: j.title || "Untitled",
        description: (j.bulletFields || []).join("\n"),
        locationText: j.locationsText,
        postedAt: parsePostedAt(j.postedOn),
      });
    }

    if (batch.length < limit) break;
    offset += limit;
  }

  return all.slice(0, maxJobs);
}

export type HealthCheckResultLike = HealthCheckResult;
