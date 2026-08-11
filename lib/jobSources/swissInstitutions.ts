/**
 * Fetch jobs from Swiss university & UAS institutional vacancy portals.
 * Primary strategies: HTML listing scrape + Prospective.ch career-center HTML.
 *
 * URLs verified Aug 2026 — prefer boards that SSR real vacancy anchors.
 */

import * as cheerio from "cheerio";
import type { JobInput } from "../types";
import { stripHtml } from "./fetchPublicFeeds";

const UA =
  "SwissUniJobMatch/1.0 (personal research aggregator; +https://github.com/; respects robots where applicable)";

export type SwissInstitutionSource = {
  id: string;
  name: string;
  /** Canton / region label for UI */
  region?: string;
  kind: "university" | "uas" | "eth-domain" | "teacher-education";
  /** How we extract */
  method: "html-listing" | "prospective-html" | "refline-html" | "json-api";
  url: string;
  /** Company/institution label written onto each job */
  company: string;
  /**
   * extractability hint for docs / UI:
   * - good: SSR job anchors / public JSON observed
   * - iframe: Prospective/umantis SPA shell (often empty via curl)
   * - weak: landing / JS-only / hub without listings
   */
  extractability?: "good" | "iframe" | "weak";
};

/**
 * Institutional vacancy boards (jobs AT the school).
 * Inventory informed by portal research (Prospective IDs, Refline, FFHS JSON, etc.).
 */
export const SWISS_INSTITUTION_SOURCES: SwissInstitutionSource[] = [
  // ——— Universities ———
  {
    id: "ethz",
    name: "ETH Zürich",
    region: "ZH",
    kind: "university",
    method: "html-listing",
    url: "https://jobs.ethz.ch/",
    company: "ETH Zürich",
    extractability: "good",
  },
  {
    id: "epfl",
    name: "EPFL Careers",
    region: "VD",
    kind: "university",
    method: "html-listing",
    url: "https://careers.epfl.ch/",
    company: "EPFL",
    extractability: "weak",
  },
  {
    id: "uzh",
    name: "University of Zurich",
    region: "ZH",
    kind: "university",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v2/careercenter/1002007/?lang=de",
    company: "University of Zurich",
    extractability: "iframe",
  },
  {
    id: "unibe",
    name: "University of Bern",
    region: "BE",
    kind: "university",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v2/careercenter/1001892/?lang=de",
    company: "University of Bern",
    extractability: "iframe",
  },
  {
    id: "unibas",
    name: "University of Basel",
    region: "BS",
    kind: "university",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v1/careercenter/1000613/?lang=de",
    company: "University of Basel",
    extractability: "good",
  },
  {
    id: "hsg",
    name: "University of St. Gallen",
    region: "SG",
    kind: "university",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v1/careercenter/1000674/?lang=de",
    company: "University of St. Gallen",
    extractability: "good",
  },
  {
    id: "unige",
    name: "University of Geneva",
    region: "GE",
    kind: "university",
    method: "html-listing",
    url: "https://jobs.unige.ch/www/wd_portal.search_results?p_web_site_id=1&p_category_id=1&p_suppress_params_on_error=N&p_show_results=Y&p_form_type=CHECKBOX&p1=51&p1_val=Any&p2=46&p2_val=51&p_text=&p_save_search=N",
    company: "University of Geneva",
    extractability: "good",
  },
  {
    id: "unil",
    name: "University of Lausanne",
    region: "VD",
    kind: "university",
    method: "html-listing",
    url: "https://career5.successfactors.eu/career?company=universitdP&career_ns=job_listing_summary",
    company: "University of Lausanne",
    extractability: "weak",
  },
  {
    id: "unifr",
    name: "University of Fribourg",
    region: "FR",
    kind: "university",
    method: "html-listing",
    url: "https://www.unifr.ch/sp/de/offene-stellen.html",
    company: "University of Fribourg",
    extractability: "weak",
  },
  {
    id: "unine",
    name: "University of Neuchâtel",
    region: "NE",
    kind: "university",
    method: "html-listing",
    url: "https://recruitingapp-3040.umantis.com/Jobs/All",
    company: "University of Neuchâtel",
    extractability: "iframe",
  },
  {
    id: "unilu",
    name: "University of Lucerne",
    region: "LU",
    kind: "university",
    method: "html-listing",
    url: "https://www.unilu.ch/en/university/personnel/human-resources-department/vacancies/",
    company: "University of Lucerne",
    extractability: "weak",
  },
  {
    id: "usi",
    name: "Università della Svizzera italiana",
    region: "TI",
    kind: "university",
    method: "html-listing",
    url: "https://www.usi.ch/en/university/work-with-us/job-opportunities",
    company: "USI",
    extractability: "weak",
  },

  // ——— Universities of Applied Sciences ———
  {
    id: "zhaw",
    name: "ZHAW",
    region: "ZH",
    kind: "uas",
    method: "html-listing",
    url: "https://www.zhaw.ch/de/jobs/offene-stellen",
    company: "ZHAW",
    extractability: "good",
  },
  {
    id: "bfh",
    name: "Bern University of Applied Sciences",
    region: "BE",
    kind: "uas",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v1/careercenter/1002509/?lang=de",
    company: "BFH",
    extractability: "iframe",
  },
  {
    id: "hslu",
    name: "Lucerne University of Applied Sciences",
    region: "LU",
    kind: "uas",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v1/careercenter/1005622/?lang=de",
    company: "HSLU",
    extractability: "good",
  },
  {
    id: "fhnw",
    name: "FHNW",
    region: "NWCH",
    kind: "uas",
    method: "refline-html",
    url: "https://apply.refline.ch/655298/search.html?lang=de",
    company: "FHNW",
    extractability: "good",
  },
  {
    id: "hes-so",
    name: "HES-SO (school portals index)",
    region: "West CH",
    kind: "uas",
    method: "html-listing",
    url: "https://www.hes-so.ch/la-hes-so/carrieres/offres-demploi-dans-les-hautes-ecoles",
    company: "HES-SO",
    extractability: "weak",
  },
  {
    id: "ost",
    name: "OST – Eastern Switzerland UAS",
    region: "East CH",
    kind: "uas",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v2/careercenter/1007649/",
    company: "OST",
    extractability: "iframe",
  },
  {
    id: "fhgr",
    name: "FH Graubünden",
    region: "GR",
    kind: "uas",
    method: "html-listing",
    url: "https://jobs.fhgr.ch/",
    company: "FH Graubünden",
    extractability: "iframe",
  },
  {
    id: "supsi",
    name: "SUPSI",
    region: "TI",
    kind: "uas",
    method: "html-listing",
    url: "https://www.supsi.ch/lavora-con-noi",
    company: "SUPSI",
    extractability: "weak",
  },
  {
    id: "ffhs",
    name: "FFHS",
    region: "CH",
    kind: "uas",
    method: "json-api",
    url: "https://api.jobportal.abaservices.ch/api/extern/v1/job-portal/90ecc09f-255c-4df2-b514-6f8ce5e4b216/publications",
    company: "FFHS",
    extractability: "good",
  },

  // ——— Teacher education ———
  {
    id: "phbern",
    name: "PH Bern",
    region: "BE",
    kind: "teacher-education",
    method: "prospective-html",
    url: "https://ohws.prospective.ch/public/v1/careercenter/1007115/?lang=de",
    company: "PH Bern",
    extractability: "iframe",
  },
  {
    id: "phzh",
    name: "PH Zürich",
    region: "ZH",
    kind: "teacher-education",
    method: "refline-html",
    url: "https://apply.refline.ch/590724/search.html",
    company: "PH Zürich",
    extractability: "good",
  },

  // ——— ETH Domain (Refline) ———
  {
    id: "psi",
    name: "Paul Scherrer Institute",
    region: "AG",
    kind: "eth-domain",
    method: "refline-html",
    url: "https://apply.refline.ch/673278/search.html?lang=en",
    company: "PSI",
    extractability: "good",
  },
  {
    id: "empa",
    name: "Empa",
    region: "ZH",
    kind: "eth-domain",
    method: "refline-html",
    url: "https://apply.refline.ch/673276/search.html?lang=de",
    company: "Empa",
    extractability: "good",
  },
  {
    id: "eawag",
    name: "Eawag",
    region: "ZH",
    kind: "eth-domain",
    method: "refline-html",
    url: "https://apply.refline.ch/673277/search.html?lang=en",
    company: "Eawag",
    extractability: "good",
  },
  {
    id: "wsl",
    name: "WSL",
    region: "ZH",
    kind: "eth-domain",
    method: "refline-html",
    url: "https://apply.refline.ch/273855/search.html?all=1&target=overview",
    company: "WSL",
    extractability: "good",
  },
];

async function fetchText(url: string, timeoutMs = 45_000): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent": UA,
        "Accept-Language": "en-US,en;q=0.9,de;q=0.8,fr;q=0.7,it;q=0.6",
      },
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

function absUrl(href: string, base: string): string | null {
  try {
    return new URL(href, base).href;
  } catch {
    return null;
  }
}

function looksLikeJobPath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  if (p.length < 6) return false;
  if (/\/(job|jobs|stelle|stellen|vacanc|position|offerta|emploi|openings?|offene-stellen|stellenangebot|stelleninserat|show_job)s?\//i.test(p))
    return true;
  if (/\/job\/view\//i.test(p)) return true;
  if (/\/offene-stellen\//i.test(p)) return true;
  if (/\/stellenangebote?\//i.test(p)) return true;
  if (/wd_portal\.show_job/i.test(p)) return true;
  if (/\/jobs\/data\//i.test(p)) return true;
  // Refline detail paths: /655298/4551/pub/1/index.html
  if (/\/\d{5,}\/\d+\/pub\/\d+\//i.test(p)) return true;
  return false;
}

function cleanAnchorText(raw: string): string {
  return stripHtml(raw)
    .replace(/&ndash;/g, "–")
    .replace(/&amp;/g, "&")
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Generic listing parse: anchors that look like vacancy detail pages. */
function parseListingHtml(html: string, source: SwissInstitutionSource): JobInput[] {
  const $ = cheerio.load(html);
  const out = new Map<string, JobInput>();

  $("a[href]").each((_, el) => {
    const href = String($(el).attr("href") || "").trim();
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("javascript:")) return;
    const url = absUrl(href, source.url);
    if (!url) return;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return;
    }
    const host = u.hostname.toLowerCase();
    const pathAndQuery = (u.pathname + u.search).toLowerCase();
    const pathOk =
      looksLikeJobPath(u.pathname) ||
      /wd_portal\.show_job/i.test(pathAndQuery) ||
      /stelleninserat\/job\/detail\//i.test(u.pathname) ||
      /jobs\.ethz\.ch/i.test(host) ||
      /jobs\.unisg\.ch/i.test(host) ||
      /hslu-jobs\.ch/i.test(host) ||
      /jobs\.unibas\.ch/i.test(host) ||
      /jobs\.unige\.ch/i.test(host);

    if (!pathOk) return;

    let title = cleanAnchorText($(el).text());
    if (title.length < 8) {
      title = cleanAnchorText($(el).attr("title") || $(el).attr("aria-label") || "");
    }
    // ZHAW: title often sits in a nearby heading/card
    if (title.length < 12 || /detail\/\d+$/i.test(title)) {
      const card = $(el).closest("article, li, .job, .position, .item, .card, .teaser");
      const h = cleanAnchorText(card.find("h1,h2,h3,h4,strong").first().text());
      if (h.length >= 12) title = h;
    }
    if (title.length > 180) title = title.slice(0, 180).replace(/\s+\S*$/, "");
    if (title.length < 8 || title.length > 220) return;
    if (/^(jobs?|home|back|more|alle stellen|all jobs|vacancies|offene stellen|loading)/i.test(title)) return;

    const key = url.split("#")[0].toLowerCase();
    if (out.has(key)) return;
    out.set(key, {
      title,
      company: source.company,
      url: url.split("#")[0],
      description: "",
      source: `swiss:${source.id}`,
      externalId: `${source.id}:${key}`,
      location: source.region ? `Switzerland (${source.region})` : "Switzerland",
      country: "Switzerland",
    });
  });

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    if (!raw.trim()) return;
    try {
      const data = JSON.parse(raw) as unknown;
      const nodes = Array.isArray(data) ? data : [data];
      for (const node of nodes) collectJsonLdJobs(node, source, out);
    } catch {
      /* ignore */
    }
  });

  return Array.from(out.values());
}

function collectJsonLdJobs(
  node: unknown,
  source: SwissInstitutionSource,
  out: Map<string, JobInput>,
): void {
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  if (Array.isArray(obj["@graph"])) {
    for (const g of obj["@graph"] as unknown[]) collectJsonLdJobs(g, source, out);
  }
  const types = obj["@type"];
  const typeList = Array.isArray(types) ? types.map(String) : [String(types || "")];
  if (typeList.some((t) => /jobposting/i.test(t))) {
    const title = String(obj.title || "").trim();
    const url = String(obj.url || obj.sameAs || "").trim();
    if (title && url) {
      const key = url.split("#")[0].toLowerCase();
      if (!out.has(key)) {
        out.set(key, {
          title,
          company: source.company,
          url: url.split("#")[0],
          description: stripHtml(String(obj.description || "")).slice(0, 12_000),
          source: `swiss:${source.id}`,
          externalId: `${source.id}:${key}`,
          location: source.region ? `Switzerland (${source.region})` : "Switzerland",
          country: "Switzerland",
        });
      }
    }
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") collectJsonLdJobs(v, source, out);
  }
}

/** Prospective.ch career-center pages often SSR a first page of job anchors. */
function parseProspectiveHtml(html: string, source: SwissInstitutionSource): JobInput[] {
  const $ = cheerio.load(html);
  const out = new Map<string, JobInput>();

  $("a[href]").each((_, el) => {
    const href = String($(el).attr("href") || "").trim();
    const url = absUrl(href, source.url);
    if (!url) return;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return;
    }
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();
    const isJob =
      host.includes("prospective.ch") ||
      host.includes("unisg.ch") ||
      host.includes("uzh.ch") ||
      host.includes("zhaw.ch") ||
      host.includes("unibas.ch") ||
      host.includes("hslu-jobs.ch") ||
      host.includes("hslu.ch") ||
      /offene-stellen|stellenangebot|job|position|vacanc/.test(path);
    if (!isJob) return;
    if (/jobabo|login|portal|initiativ/.test(path)) return;

    let title = cleanAnchorText($(el).text());
    if (title.length < 12) {
      const h = $(el).closest("article, li, .job, .position, .item").find("h1,h2,h3,h4").first().text();
      title = cleanAnchorText(h) || title;
    }
    if (title.length < 12 || title.length > 220) return;
    if (/job subscription|never miss|initiativbewerbung|set up job|jobmail|job-abo/i.test(title)) return;

    const key = url.split("#")[0].toLowerCase();
    if (out.has(key)) return;
    out.set(key, {
      title,
      company: source.company,
      url: url.split("#")[0],
      description: "",
      source: `swiss:${source.id}`,
      externalId: `${source.id}:${key}`,
      location: source.region ? `Switzerland (${source.region})` : "Switzerland",
      country: "Switzerland",
    });
  });

  $("h1, h2, h3").each((_, el) => {
    const title = cleanAnchorText($(el).text());
    if (title.length < 12 || title.length > 220) return;
    const link =
      $(el).find("a[href]").first().attr("href") || $(el).parent().find("a[href]").first().attr("href");
    if (!link) return;
    const url = absUrl(link, source.url);
    if (!url) return;
    const key = url.split("#")[0].toLowerCase();
    if (out.has(key)) return;
    if (/never miss|job subscription|jobmail/i.test(title)) return;
    out.set(key, {
      title,
      company: source.company,
      url: url.split("#")[0],
      description: "",
      source: `swiss:${source.id}`,
      externalId: `${source.id}:${key}`,
      location: source.region ? `Switzerland (${source.region})` : "Switzerland",
      country: "Switzerland",
    });
  });

  return Array.from(out.values());
}

/** Refline apply.refline.ch/{boardId}/search.html — SSR title + detail links. */
function parseReflineHtml(html: string, source: SwissInstitutionSource): JobInput[] {
  const $ = cheerio.load(html);
  const out = new Map<string, JobInput>();

  $("a[href]").each((_, el) => {
    const href = String($(el).attr("href") || "").trim();
    const url = absUrl(href, source.url);
    if (!url) return;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return;
    }
    if (!/refline\.ch/i.test(u.hostname)) return;
    if (!/\/\d{5,}\/\d+\/pub\/\d+\//i.test(u.pathname) && !/\/Jobs?\//i.test(u.pathname)) return;

    const title = cleanAnchorText($(el).text());
    if (title.length < 12 || title.length > 220) return;
    if (/^(suche|search|home|login|weiter|more)$/i.test(title)) return;

    const key = url.split("#")[0].toLowerCase();
    if (out.has(key)) return;
    out.set(key, {
      title,
      company: source.company,
      url: url.split("#")[0],
      description: "",
      source: `swiss:${source.id}`,
      externalId: `${source.id}:${key}`,
      location: source.region ? `Switzerland (${source.region})` : "Switzerland",
      country: "Switzerland",
    });
  });

  return Array.from(out.values());
}

/** FFHS / ABA Services public publications JSON. */
async function fetchFfhsJsonApi(source: SwissInstitutionSource): Promise<JobInput[]> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const res = await fetch(source.url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as unknown;
    const rows = Array.isArray(data) ? data : [];
    const out: JobInput[] = [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const title = String(r.JobTitle || r.Designation01 || "").trim();
      const jobId = String(r.JobId || r.JobNumber || "").trim();
      const apply = String(r.ApplicationUrl || "").trim();
      const url =
        apply ||
        (jobId
          ? `https://www.ffhs.ch/de/karriere#${encodeURIComponent(jobId)}`
          : "");
      if (!title || !url) continue;
      const desc = stripHtml(
        [r.Tasks, r.Requirements, r.Profile, r.Closure].filter(Boolean).map(String).join("\n\n"),
      ).slice(0, 12_000);
      const loc = [r.CompanyCity, r.CompanyState, r.CompanyCountry].filter(Boolean).map(String).join(", ");
      out.push({
        title,
        company: String(r.CompanyName || source.company),
        url,
        description: desc,
        source: `swiss:${source.id}`,
        externalId: `${source.id}:${jobId || url}`,
        location: loc || (source.region ? `Switzerland (${source.region})` : "Switzerland"),
        country: "Switzerland",
        postedAt: r.JobStart ? String(r.JobStart) : undefined,
      });
    }
    return out;
  } finally {
    clearTimeout(t);
  }
}

export type SwissFetchResult = {
  jobs: JobInput[];
  errors: string[];
  notes: string[];
  perSource: { id: string; name: string; count: number; extractability?: string }[];
};

export async function fetchSwissInstitutionJobs(
  sources: SwissInstitutionSource[] = SWISS_INSTITUTION_SOURCES,
): Promise<SwissFetchResult> {
  const errors: string[] = [];
  const notes: string[] = [];
  const jobs: JobInput[] = [];
  const perSource: { id: string; name: string; count: number; extractability?: string }[] = [];

  for (const source of sources) {
    try {
      let batch: JobInput[] = [];
      if (source.method === "json-api") {
        batch = await fetchFfhsJsonApi(source);
      } else {
        const html = await fetchText(source.url);
        if (source.method === "prospective-html") batch = parseProspectiveHtml(html, source);
        else if (source.method === "refline-html") batch = parseReflineHtml(html, source);
        else batch = parseListingHtml(html, source);
      }
      jobs.push(...batch);
      perSource.push({
        id: source.id,
        name: source.name,
        count: batch.length,
        extractability: source.extractability,
      });
      if (batch.length === 0) {
        notes.push(
          `${source.name}: no jobs parsed (${source.extractability || "unknown"}). URL: ${source.url}`,
        );
      }
    } catch (e) {
      errors.push(`${source.name}: ${e instanceof Error ? e.message : String(e)}`);
      perSource.push({
        id: source.id,
        name: source.name,
        count: 0,
        extractability: source.extractability,
      });
    }
  }

  notes.push(
    "Prefer boards marked extractability=good (ETH, ZHAW, Basel/HSG/HSLU Prospective SSR, Refline, FFHS JSON). SPA Prospective shells (UZH/Bern/OST/BFH/PHBern) often need a browser or medium API.",
  );

  return { jobs, errors, notes, perSource };
}
