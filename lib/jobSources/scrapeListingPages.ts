import { createHash } from "crypto";
import { load } from "cheerio";
import { hostnameLabelToDisplayName, normalizeGeoLocation } from "../jobFieldHelpers";
import type { JobInput } from "../types";
import { stripHtml } from "./fetchPublicFeeds";

const UA = "JobMatchApp/1.0 (personal job search; HTML listing fetch)";

const MAX_ANCHOR_JOBS = 280;

const SKIP_TITLE = /^(view job|apply|read more|learn more|here|click here|home|menu|next|previous|\d+)$/i;

function hashUrl(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 18);
}

function absolutize(listUrl: URL, href: string): string | null {
  const h = href.trim();
  if (!h || h.startsWith("#") || h.toLowerCase().startsWith("javascript:") || h.toLowerCase().startsWith("mailto:")) {
    return null;
  }
  try {
    if (h.startsWith("//")) return `https:${h}`;
    return new URL(h, listUrl).href;
  } catch {
    return null;
  }
}

function flattenLdJson(node: unknown): Record<string, unknown>[] {
  if (node == null) return [];
  if (Array.isArray(node)) return node.flatMap(flattenLdJson);
  if (typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (Array.isArray(o["@graph"])) return flattenLdJson(o["@graph"]);
    return [o];
  }
  return [];
}

function typeMatchesJobPosting(t: unknown): boolean {
  if (t === "JobPosting") return true;
  if (Array.isArray(t)) return t.includes("JobPosting");
  return false;
}

function pickString(...vals: unknown[]): string {
  for (const v of vals) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function extractJsonLdJobs(html: string, listUrl: URL): JobInput[] {
  const $ = load(html);
  const out: JobInput[] = [];
  const seen = new Set<string>();

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    for (const item of flattenLdJson(parsed)) {
      if (!typeMatchesJobPosting(item["@type"])) continue;
      const title = pickString(item.title, item.name);
      let jobUrl = pickString(
        item.url,
        typeof item.mainEntityOfPage === "string" ? item.mainEntityOfPage : undefined,
        typeof item.mainEntityOfPage === "object" && item.mainEntityOfPage !== null
          ? (item.mainEntityOfPage as { "@id"?: string })["@id"]
          : undefined,
      );
      if (!jobUrl) jobUrl = listUrl.href;
      if (!title) continue;
      const org = item.hiringOrganization;
      let company = "";
      if (typeof org === "string") company = org;
      else if (org && typeof org === "object" && "name" in org) company = pickString((org as { name?: unknown }).name);

      const location = normalizeGeoLocation(item.jobLocation);

      if (seen.has(jobUrl)) continue;
      seen.add(jobUrl);
      const host = listUrl.hostname.replace(/^www\./, "");
      out.push({
        title,
        company: company.trim() ? company : hostnameLabelToDisplayName(host),
        url: jobUrl,
        description: typeof item.description === "string" ? stripHtml(item.description).slice(0, 8000) : "",
        source: "html-scrape",
        externalId: `${host}:ld:${hashUrl(jobUrl)}`,
        location,
      });
    }
  });

  return out;
}

function hostnameKey(host: string): string {
  return host.replace(/^www\./, "").toLowerCase();
}

/** Heuristic: does this URL look like a single job detail page (not a category or search)? */
function anchorLooksLikeJobUrl(absUrl: string, listingUrl: URL): boolean {
  let u: URL;
  try {
    u = new URL(absUrl);
  } catch {
    return false;
  }
  const path = u.pathname;
  const pathLower = path.toLowerCase();
  const hn = hostnameKey(u.hostname);
  const listHn = hostnameKey(listingUrl.hostname);

  if (hn.includes("jobstreet")) {
    return /\/job\//.test(path) || /\/job\?/.test(path);
  }
  if (hn.includes("workingnomads")) {
    return /\/remote-jobs\//.test(path);
  }
  if (hn.includes("wellfound") || hn.includes("angel.co")) {
    return /\/jobs\//.test(path) || /\/role\//.test(path) || /\/l\/jobs\//.test(path);
  }
  if (hn.includes("indeed.")) {
    return /\/(rc\/clk|viewjob)/.test(path) || /\/jobs\/view/.test(path);
  }
  if (listHn.includes("nus.edu.sg") || listHn.includes("suss.edu.sg")) {
    return hn === listHn && /^\/job\//.test(path);
  }
  if (listHn.includes("berachain.com") || hn.includes("berachain.com")) {
    return (hn.includes("berachain") && /\/(jobs?|careers|o)\b/i.test(path + u.search)) || /^\/job\//.test(path);
  }
  if (/wd\d*\.myworkdayjobs\.com$/i.test(u.hostname) || /\.myworkdayjobs\.com$/i.test(u.hostname)) {
    return /\/job\//.test(path);
  }
  if (hn.includes("interfolio.com")) {
    return /\/apply\//.test(path) && /\/positions\//.test(path);
  }
  if (hn.includes("recruiterpal.com")) {
    return /\/job\//.test(path) || /\/jobs\//.test(path);
  }
  /** THE UniJobs (Madgex): detail pages are /unijobs/listing/{id}/slug/ — not plural /listings/ browse URLs. */
  if (hn.includes("timeshighereducation.com")) {
    return /\/unijobs\/listing\/\d+/i.test(path);
  }

  if (u.origin !== listingUrl.origin) {
    return false;
  }

  if (/^\/job\/[^/]+\/\d+/i.test(path)) return true;
  if (/^\/jobs?\/[^/]+\/[^/?]+/i.test(path)) return true;
  if (/\/position(s)?\/[^/]+/i.test(path)) return true;
  if (/^\/o\/[^/]+/i.test(path)) return true;
  if (/^\/careers\/[^/]+\/[^/]+/i.test(path)) return true;

  return false;
}

function cleanTitleText(s: string): string {
  return stripHtml(s).replace(/\s+/g, " ").trim();
}

function extractAnchorJobs(html: string, listUrl: URL): JobInput[] {
  const $ = load(html);
  const seen = new Set<string>();
  const out: JobInput[] = [];
  const host = listUrl.hostname.replace(/^www\./, "");

  $("a[href]").each((_, el) => {
    if (out.length >= MAX_ANCHOR_JOBS) return false;
    const href = $(el).attr("href");
    if (!href) return;
    const abs = absolutize(listUrl, href);
    if (!abs || seen.has(abs)) return;
    if (!anchorLooksLikeJobUrl(abs, listUrl)) return;

    let title = cleanTitleText($(el).text());
    if (title.length < 4 || title.length > 220 || SKIP_TITLE.test(title)) {
      const aria = ($(el).attr("title") || $(el).attr("aria-label") || "").trim();
      title = cleanTitleText(aria);
    }
    if (title.length < 4 || title.length > 220 || SKIP_TITLE.test(title)) {
      const row = $(el).closest("tr, li, article, [class*='job'], [class*='card'], [data-job]");
      title = cleanTitleText(row.find("h1, h2, h3, h4, [class*='title']").first().text()) || title;
    }
    if (title.length < 4 || SKIP_TITLE.test(title)) return;

    seen.add(abs);
    let company = hostnameLabelToDisplayName(host);
    try {
      company = hostnameLabelToDisplayName(hostnameKey(new URL(abs).hostname));
    } catch {
      /* keep */
    }

    out.push({
      title,
      company,
      url: abs,
      description: "",
      source: "html-scrape",
      externalId: `${host}:a:${hashUrl(abs)}`,
    });
  });

  return out;
}

/**
 * Fetches a listing page with a normal HTTP GET and extracts jobs from JSON-LD JobPosting blocks
 * and job-like anchor hrefs. JS-only sites return few or no rows until you use a headless browser.
 */
export async function scrapeJobsFromListingPage(pageUrl: string): Promise<JobInput[]> {
  const listUrl = new URL(pageUrl);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 55_000);
  let html: string;
  try {
    const res = await fetch(pageUrl, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent": UA,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = await res.text();
  } finally {
    clearTimeout(t);
  }

  const fromLd = extractJsonLdJobs(html, listUrl);
  const fromAnchors = extractAnchorJobs(html, listUrl);
  const byUrl = new Map<string, JobInput>();
  for (const j of fromLd) {
    byUrl.set(j.url.trim().toLowerCase(), j);
  }
  for (const j of fromAnchors) {
    const k = j.url.trim().toLowerCase();
    if (!byUrl.has(k)) byUrl.set(k, j);
  }
  return Array.from(byUrl.values());
}
