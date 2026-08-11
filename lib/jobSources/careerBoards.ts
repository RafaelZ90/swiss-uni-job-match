import type { JobInput } from "../types";
import {
  hostnameLabelToDisplayName,
  normalizeAshbyLocation,
  normalizeGeoLocation,
  slugTokenToDisplayName,
} from "../jobFieldHelpers";
import {
  stripHtml,
  fetchArbeitnowPage,
  fetchGreenhouseBoards,
  fetchLeverCompanies,
} from "./fetchPublicFeeds";
import { scrapeJobsFromListingPage } from "./scrapeListingPages";
import type { JobSourcesConfigV1 } from "../types";

const UA = "JobMatchApp/1.0 (career board aggregator; personal use)";

type AshbyApiJob = {
  id?: string;
  title?: string;
  jobUrl?: string;
  location?: unknown;
  secondaryLocations?: unknown;
  isRemote?: boolean;
  workplaceType?: unknown;
  descriptionHtml?: string;
  isListed?: boolean;
};

type AshbyApiResponse = {
  jobs?: AshbyApiJob[];
};

async function fetchText(url: string, timeoutMs = 45_000): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

async function fetchJson<T>(url: string, timeoutMs = 45_000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

export async function fetchAshbyBoard(boardSlug: string): Promise<JobInput[]> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardSlug)}`;
  const data = await fetchJson<AshbyApiResponse>(url);
  const rows = data.jobs ?? [];
  const out: JobInput[] = [];
  for (const j of rows) {
    if (j.isListed === false) continue;
    const title = String(j.title ?? "").trim();
    const jobUrl = String(j.jobUrl ?? "").trim();
    const jid = j.id != null ? String(j.id).trim() : "";
    if (!title || !jobUrl) continue;
    out.push({
      title,
      company: slugTokenToDisplayName(boardSlug),
      url: jobUrl,
      description: stripHtml(String(j.descriptionHtml ?? "")).slice(0, 12_000),
      source: "ashby",
      externalId: jid ? `${boardSlug}:${jid}` : `${boardSlug}:${jobUrl}`,
      location: normalizeAshbyLocation(j),
    });
  }
  return out;
}

/** Job detail URLs embedded in __NEXT_DATA__ (Getro-style and common ATS paths). */
function looksLikeJobDetailUrl(link: string): boolean {
  if (!link.startsWith("http") || link.length >= 600) return false;
  if (link.includes("/jobs?")) return false;
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  const p = u.pathname;
  const pl = p.toLowerCase();

  if (host.includes("greenhouse.io") && /\/jobs\/\d/i.test(p)) return true;
  if (host.includes("lever.co") && pl.split("/").filter(Boolean).length >= 2) return true;
  if (host.includes("ashbyhq.com") && pl.includes("/jobs/")) return true;
  if (host.includes("myworkdayjobs.com") && pl.length > 12) return true;

  if (pl.includes("/jobs/") && !pl.endsWith("/jobs")) return true;
  if (/\/job\/[^/?#]+/i.test(p)) return true;
  if (/\/positions?\/[^/?#]+/i.test(p)) return true;
  if (/\/careers\/[^/?#]+\/[^/?#]+/i.test(p)) return true;
  if (/\/opportunities\/[^/?#]+/i.test(p)) return true;

  return false;
}

function walkNextDataForJobs(
  obj: unknown,
  origin: string,
  out: Map<string, { title: string; company?: string; location?: string }>,
  depth: number,
): void {
  if (depth > 28) return;
  if (obj === null || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    for (const el of obj) walkNextDataForJobs(el, origin, out, depth + 1);
    return;
  }
  const o = obj as Record<string, unknown>;
  const titleRaw = o.title ?? o.name;
  const title = typeof titleRaw === "string" ? titleRaw.trim() : "";
  const urlRaw = o.applyUrl ?? o.jobUrl ?? o.url ?? o.href ?? o.path ?? o.publicUrl;
  let link = typeof urlRaw === "string" ? urlRaw.trim() : "";
  if (title && title.length <= 320 && link) {
    if (link.startsWith("//")) link = `https:${link}`;
    else if (link.startsWith("/")) link = `${origin}${link}`;
    if (link.startsWith("http") && looksLikeJobDetailUrl(link)) {
      let company: string | undefined;
      const cn = o.companyName ?? o.company;
      if (typeof cn === "string") company = cn.trim();
      else if (cn && typeof cn === "object" && cn !== null && "name" in cn) {
        const n = (cn as { name?: unknown }).name;
        if (typeof n === "string") company = n.trim();
      }
      const locRaw = o.location ?? o.office ?? o.jobLocation ?? o.geo ?? o.workplace;
      const location =
        typeof locRaw === "string"
          ? locRaw.trim() || undefined
          : normalizeGeoLocation(locRaw) ?? undefined;
      const prev = out.get(link);
      if (
        !prev ||
        (company && !prev.company) ||
        (location && !prev.location) ||
        title.length > prev.title.length
      ) {
        out.set(link, {
          title,
          company: company || prev?.company,
          location: location || prev?.location,
        });
      }
    }
  }
  for (const v of Object.values(o)) walkNextDataForJobs(v, origin, out, depth + 1);
}

export async function fetchJobsFromNextDataPage(listUrl: string): Promise<JobInput[]> {
  const u = new URL(listUrl);
  const html = await fetchText(listUrl);
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/i);
  if (!m) return [];
  const json = JSON.parse(m[1]) as unknown;
  const found = new Map<string, { title: string; company?: string; location?: string }>();
  walkNextDataForJobs(json, u.origin, found, 0);
  const host = u.hostname.replace(/^www\./, "");
  return Array.from(found.entries()).map(([url, v]) => {
    let tail = "";
    try {
      const p = new URL(url).pathname;
      const parts = p.split("/").filter(Boolean);
      tail = parts.slice(-2).join("/") || p;
    } catch {
      tail = url;
    }
    return {
      title: v.title,
      company: v.company?.trim() || hostnameLabelToDisplayName(host),
      url,
      description: "",
      source: "getro-next",
      externalId: `${host}:${tail}`,
      location: v.location?.trim() || undefined,
    } satisfies JobInput;
  });
}

function decodeXmlEntities(s: string): string {
  const dq = String.fromCharCode(34);
  const sq = String.fromCharCode(39);
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, dq)
    .replace(/&#39;/g, sq)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function parseRssItems(xml: string, feedHost: string): JobInput[] {
  const items: JobInput[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null) {
    const block = m[1];
    const tM = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const lM = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const idM = block.match(/<guid\b[^>]*>([\s\S]*?)<\/guid>/i);
    const title = tM ? decodeXmlEntities(stripHtml(tM[1]).trim()) : "";
    const url = lM ? decodeXmlEntities(stripHtml(lM[1]).trim()) : "";
    const guid = idM ? decodeXmlEntities(stripHtml(idM[1]).trim()) : "";
    if (!title || !url) continue;
    items.push({
      title,
      company: hostnameLabelToDisplayName(feedHost),
      url,
      description: "",
      source: "rss",
      externalId: `${feedHost}:${guid || url}`,
    });
  }
  return items;
}

async function fetchRssFeed(feedUrl: string): Promise<JobInput[]> {
  const xml = await fetchText(feedUrl);
  const host = (() => {
    try {
      return new URL(feedUrl).hostname.replace(/^www\./, "");
    } catch {
      return "rss";
    }
  })();
  return parseRssItems(xml, host);
}

function personioCompanyLabel(feedUrl: string): string {
  try {
    const host = new URL(feedUrl).hostname.replace(/^www\./, "");
    const first = host.split(".")[0];
    return first ? first.charAt(0).toUpperCase() + first.slice(1) : "Personio";
  } catch {
    return "Personio";
  }
}

/** Personio public XML job feed (company-specific). */
function parsePersonioXml(xml: string, feedUrl: string): JobInput[] {
  const company = personioCompanyLabel(feedUrl);
  const idPrefix = company.toLowerCase().replace(/\s+/g, "-");
  const jobs: JobInput[] = [];
  const positionRe = /<position\b[^>]*>([\s\S]*?)<\/position>/gi;
  let m: RegExpExecArray | null;
  while ((m = positionRe.exec(xml)) !== null) {
    const block = m[1];
    const nameM = block.match(/<name>([\s\S]*?)<\/name>/i);
    const urlM = block.match(/<url(?:[^>]*)>([\s\S]*?)<\/url>/i);
    const officeM = block.match(/<office>([\s\S]*?)<\/office>/i);
    const title = nameM ? decodeXmlEntities(stripHtml(nameM[1]).trim()) : "";
    const url = urlM ? decodeXmlEntities(stripHtml(urlM[1]).trim()) : "";
    const office = officeM ? decodeXmlEntities(stripHtml(officeM[1]).trim()) : "";
    if (!title || !url) continue;
    let id = "";
    const idM = url.match(/(\d+)\/?$/);
    if (idM) id = idM[1];
    jobs.push({
      title,
      company,
      url,
      description: office ? `Office: ${office}` : "",
      source: "personio",
      externalId: id ? `${idPrefix}:${id}` : `${idPrefix}:${url}`,
      location: office || undefined,
    });
  }
  return jobs;
}

type SmartRecruitersContent = {
  id?: string;
  name?: string;
  postingUrl?: string;
  refNumber?: string;
  location?: { city?: string; country?: string; fullLocation?: string };
};

type SmartRecruitersResponse = {
  content?: SmartRecruitersContent[];
};

async function fetchSmartRecruitersPostings(companyApiName: string, displayName: string): Promise<JobInput[]> {
  const out: JobInput[] = [];
  const idPrefix = displayName.toLowerCase().replace(/\s+/g, "-");
  for (let page = 0; page < 15; page++) {
    const url = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companyApiName)}/postings?page=${page}&pageSize=100`;
    const data = await fetchJson<SmartRecruitersResponse>(url);
    const rows = data.content ?? [];
    for (const p of rows) {
      const title = String(p.name ?? "").trim();
      const jobUrl = String(p.postingUrl ?? "").trim();
      const pid = p.id != null ? String(p.id).trim() : "";
      if (!title || !jobUrl) continue;
      const loc = p.location?.fullLocation || [p.location?.city, p.location?.country].filter(Boolean).join(", ");
      out.push({
        title,
        company: displayName,
        url: jobUrl,
        description: loc ? `Location: ${loc}` : "",
        source: "smartrecruiters",
        externalId: pid ? `${idPrefix}:${pid}` : `${idPrefix}:${jobUrl}`,
        location: loc || undefined,
      });
    }
    if (rows.length < 100) break;
  }
  return out;
}

export type CareerBoardsResult = {
  jobs: JobInput[];
  errors: string[];
  notes: string[];
};

/**
 * Fetches roles from Ashby public boards, Lever, Greenhouse, Getro-style Next.js pages,
 * RSS feeds, Personio XML, and SmartRecruiters (Ripple). Lists come from `config`
 * (assembled from defaults + env or from saved UI config).
 */
export async function fetchCareerSiteJobs(config: JobSourcesConfigV1): Promise<CareerBoardsResult> {
  const errors: string[] = [];
  const notes: string[] = [];
  const jobs: JobInput[] = [];

  const { ashbyBoards, leverSlugs, greenhouseTokens, nextDataUrls, rssFeeds, personioXmlUrls } = config;

  for (const board of ashbyBoards) {
    try {
      const batch = await fetchAshbyBoard(board);
      jobs.push(...batch);
    } catch (e) {
      errors.push(`ashby "${board}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  try {
    const { drafts, errors: ghErr } = await fetchGreenhouseBoards(greenhouseTokens);
    jobs.push(...drafts);
    errors.push(...ghErr);
  } catch (e) {
    errors.push(`greenhouse: ${e instanceof Error ? e.message : String(e)}`);
  }

  try {
    const { drafts, errors: anErr } = await fetchArbeitnowPage();
    jobs.push(...drafts);
    errors.push(...anErr);
  } catch (e) {
    errors.push(`arbeitnow: ${e instanceof Error ? e.message : String(e)}`);
  }

  try {
    const { drafts, errors: lvErr } = await fetchLeverCompanies(leverSlugs);
    jobs.push(...drafts);
    errors.push(...lvErr);
  } catch (e) {
    errors.push(`lever: ${e instanceof Error ? e.message : String(e)}`);
  }

  for (const page of nextDataUrls) {
    try {
      const batch = await fetchJobsFromNextDataPage(page);
      if (batch.length === 0) notes.push(`next-data: no jobs parsed from ${page} (missing __NEXT_DATA__ or different shape).`);
      jobs.push(...batch);
    } catch (e) {
      errors.push(`next-data ${page}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  for (const feed of rssFeeds) {
    try {
      const batch = await fetchRssFeed(feed);
      if (batch.length === 0) notes.push(`rss: no items from ${feed}.`);
      jobs.push(...batch);
    } catch (e) {
      errors.push(`rss ${feed}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  for (const px of personioXmlUrls) {
    try {
      const xml = await fetchText(px);
      const batch = parsePersonioXml(xml, px);
      if (batch.length === 0) notes.push(`personio: no <position> entries in ${px}.`);
      jobs.push(...batch);
    } catch (e) {
      errors.push(`personio ${px}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (config.smartRecruitersRipple) {
    try {
      const sr = await fetchSmartRecruitersPostings("Ripple", "Ripple");
      jobs.push(...sr);
    } catch (e) {
      errors.push(`smartrecruiters Ripple: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const scrapeEnabled = process.env.CAREER_SCRAPE_ENABLE !== "false";
  if (scrapeEnabled) {
    const scrapeTargets = config.scrapeUrls;
    let emptyScrapePages = 0;
    for (const pageUrl of scrapeTargets) {
      try {
        const batch = await scrapeJobsFromListingPage(pageUrl);
        if (batch.length === 0) emptyScrapePages++;
        jobs.push(...batch);
      } catch (e) {
        errors.push(`html-scrape ${pageUrl}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (emptyScrapePages > 0) {
      notes.push(
        `html-scrape: ${emptyScrapePages} listing URL(s) returned no rows (common when jobs load only in a real browser).`,
      );
    }
  }

  notes.push(
    "HTML scrape uses server-side GET + cheerio (no visible browser). Respect site terms; for APIs/RSS use the other sources. Disable with CAREER_SCRAPE_ENABLE=false or trim CAREER_SCRAPE_URLS.",
  );

  return { jobs, errors, notes };
}

export function dedupeJobsByUrl(jobs: JobInput[]): JobInput[] {
  const seen = new Set<string>();
  const out: JobInput[] = [];
  for (const j of jobs) {
    const u = j.url.trim().toLowerCase();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(j);
  }
  return out;
}
