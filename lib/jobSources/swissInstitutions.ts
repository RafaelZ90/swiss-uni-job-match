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
  /** Extra listing pages (e.g. HES-SO member-school portals). */
  extraUrls?: string[];
  /** Paginate a query param (SuccessFactors RMK `startrow`, etc.). */
  paginate?: { param: string; step: number; maxStart?: number };
  /** Prospective SPA boards: public JSON at /public/v1/medium/{id}/jobs. */
  prospectiveMediumId?: string;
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
    url: "https://careers.epfl.ch/search/?q=",
    paginate: { param: "startrow", step: 25, maxStart: 150 },
    company: "EPFL",
    extractability: "good",
  },
  {
    id: "uzh",
    name: "University of Zurich",
    region: "ZH",
    kind: "university",
    method: "prospective-html",
    url: "https://www.uzh.ch/en/explore/work/jobs.html",
    prospectiveMediumId: "1002007",
    company: "University of Zurich",
    extractability: "good",
  },
  {
    id: "unibe",
    name: "University of Bern",
    region: "BE",
    kind: "university",
    method: "prospective-html",
    url: "https://unibe.prospective.ch/?lang=en",
    prospectiveMediumId: "1001892",
    company: "University of Bern",
    extractability: "good",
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
    extractability: "good",
  },
  {
    id: "unine",
    name: "University of Neuchâtel",
    region: "NE",
    kind: "university",
    method: "html-listing",
    url: "https://recruitingapp-3040.umantis.com/Jobs/All",
    company: "University of Neuchâtel",
    extractability: "good",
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
    extractability: "good",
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
    url: "https://www.bfh.ch/en/about-bfh/careers/jobs/",
    prospectiveMediumId: "1002509",
    company: "BFH",
    extractability: "good",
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
    extraUrls: [
      "https://recrutement.hesge.ch/fr",
      "https://www.heia-fr.ch/fr/haute-ecole/emplois/",
      "https://heig-vd.ch/a-propos/emploi",
      "https://www.hevs.ch/fr/emplois/",
      "https://manufacture.ch/fr/4076/Offre-d-emploi",
      "https://www.heds-fr.ch/fr/ecole/emploi/",
    ],
    company: "HES-SO",
    extractability: "good",
  },
  {
    id: "ost",
    name: "OST – Eastern Switzerland UAS",
    region: "East CH",
    kind: "uas",
    method: "prospective-html",
    url: "https://jobs-ost.ch/",
    prospectiveMediumId: "1007649",
    company: "OST",
    extractability: "good",
  },
  {
    id: "fhgr",
    name: "FH Graubünden",
    region: "GR",
    kind: "uas",
    method: "html-listing",
    url: "https://recruitingapp-2865.umantis.com/Jobs/All",
    company: "FH Graubünden",
    extractability: "good",
  },
  {
    id: "supsi",
    name: "SUPSI",
    region: "TI",
    kind: "uas",
    method: "html-listing",
    url: "https://www.supsi.ch/lavora-con-noi",
    company: "SUPSI",
    extractability: "good",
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
    url: "https://jobs.phbern.ch/",
    prospectiveMediumId: "1007115",
    company: "PH Bern",
    extractability: "good",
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
    url: "https://apply.refline.ch/673276/search.html?all=1&lang=de",
    company: "Empa",
    extractability: "good",
  },
  {
    id: "eawag",
    name: "Eawag",
    region: "ZH",
    kind: "eth-domain",
    method: "refline-html",
    url: "https://apply.refline.ch/673277/search.html?all=1&lang=en",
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
  if (/\/job\/[^/]+\/\d+/i.test(p)) return true; // EPFL RMK /job/City-Title/id/
  if (/\/offene-stellen\//i.test(p)) return true;
  if (/\/stellenangebote?\//i.test(p)) return true;
  if (/wd_portal\.show_job/i.test(p)) return true;
  if (/\/jobs\/data\//i.test(p)) return true;
  if (/\/vacancies\/\d+\//i.test(p)) return true; // Umantis
  if (/\/nos-offres\//i.test(p)) return true; // HES-GE recrutement
  if (/\/bando[-_]?\d/i.test(p)) return true; // SUPSI
  if (/\/recruitee\//i.test(p)) return true; // HES-SO Valais
  if (/\/emplois\/[a-z0-9-]{8,}/i.test(p)) return true; // HEIA-FR detail slugs
  if (/\/emplois\/detail\//i.test(p)) return true; // Jobup
  // Refline detail paths: /655298/4551/pub/1/index.html
  if (/\/\d{5,}\/\d+\/pub\/\d+\//i.test(p)) return true;
  return false;
}

function companyForPage(source: SwissInstitutionSource, pageUrl: string): string {
  try {
    const host = new URL(pageUrl).hostname.toLowerCase();
    if (host.includes("hesge.ch")) return "HES-GE";
    if (host.includes("heia-fr.ch") || host.includes("hefr.ch")) return "HEIA-FR";
    if (host.includes("heig-vd.ch") || host.includes("jobup.ch")) return "HEIG-VD";
    if (host.includes("hevs.ch")) return "HES-SO Valais-Wallis";
    if (host.includes("manufacture.ch")) return "La Manufacture";
    if (host.includes("heds-fr.ch")) return "HEdS-FR";
    if (host.includes("he-arc.ch")) return "HE-Arc";
  } catch {
    /* ignore */
  }
  return source.company;
}

function jobFromParts(
  source: SwissInstitutionSource,
  title: string,
  url: string,
  pageUrl = source.url,
): JobInput | null {
  let t = title.replace(/\s+/g, " ").trim();
  if (t.length > 180) t = t.slice(0, 180).replace(/\s+\S*$/, "");
  if (t.length < 8 || t.length > 220) return null;
  if (/^(jobs?|home|back|more|alle stellen|all jobs|vacancies|offene stellen|loading)$/i.test(t)) return null;
  if (/^(bando|call)\s*(\(|$)/i.test(t)) return null;
  const cleanUrl = url.split("#")[0] || url;
  return {
    title: t,
    company: companyForPage(source, pageUrl),
    url: cleanUrl,
    description: "",
    source: `swiss:${source.id}`,
    externalId: `${source.id}:${cleanUrl.toLowerCase()}`,
    location: source.region ? `Switzerland (${source.region})` : "Switzerland",
    country: "Switzerland",
  };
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

    const headingInLink = cleanAnchorText($(el).find("h1,h2,h3,h4").first().text());
    let title =
      headingInLink ||
      cleanAnchorText($(el).text()) ||
      cleanAnchorText($(el).attr("title") || $(el).attr("aria-label") || "");
    // ZHAW / SUPSI / Umantis: title often sits in a nearby heading/card
    if (title.length < 12 || /detail\/\d+$/i.test(title) || title.length > 200) {
      const card = $(el).closest("article, li, .job, .position, .item, .card, .teaser, tr, h3, h4");
      const h = cleanAnchorText(card.find("h1,h2,h3,h4,strong").first().text());
      if (h.length >= 12 && h.length <= 200) title = h;
    }
    const job = jobFromParts(source, title, url.split("#")[0], source.url);
    if (!job) return;

    const key = job.url.toLowerCase();
    if (out.has(key)) return;
    out.set(key, job);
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

/** UniFR: titles live in `h4.name` list items; details load via ajax, not `<a href>`. */
function parseUnifrListing(html: string, source: SwissInstitutionSource): JobInput[] {
  const $ = cheerio.load(html);
  const out = new Map<string, JobInput>();
  $("li.list-group-item[id], li[id]").each((_, el) => {
    const id = String($(el).attr("id") || "").replace(/^open/i, "");
    if (!/^\d{3,6}$/.test(id)) return;
    const title = cleanAnchorText(
      $(el).find("h4.list-group-item-heading.name, h4.name, .list-group-item-heading").first().text(),
    );
    const url = `https://www.unifr.ch/sp/de/offene-stellen.html?id=${id}#${id}`;
    const job = jobFromParts(source, title, url, source.url);
    if (!job) return;
    out.set(`unifr:${id}`, { ...job, url });
  });
  return Array.from(out.values());
}

function humanizeSlug(slug: string): string {
  const withoutId = slug.replace(/-\d{4,}$/g, "").replace(/[_]+/g, "-");
  return withoutId
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bUas\b/g, "UAS")
    .replace(/\bHes\b/g, "HES")
    .replace(/\bPhd\b/gi, "PhD")
    .replace(/\bAi\b/g, "AI")
    .replace(/\bMl\b/g, "ML");
}

/** USI / Manufacture: vacancy title sits next to a PDF “Bando/Call” link. */
function parsePdfCallListings(html: string, source: SwissInstitutionSource): JobInput[] {
  const $ = cheerio.load(html);
  const out = new Map<string, JobInput>();

  $("a[href]").each((_, el) => {
    const href = String($(el).attr("href") || "").trim();
    if (!/\.pdf(?:\?|#|$)/i.test(href) && !/content\.usi\.ch/i.test(href)) return;
    const url = absUrl(href, source.url);
    if (!url) return;

    const $block = $(el).closest("p, li, article, div.section_item, .text_container");
    const clone = $block.clone();
    clone.find("a").remove();
    const blockText = cleanAnchorText(clone.text());
    const lines = blockText
      .split(/\n+|(?<=[.!?])\s+(?=[A-ZÀ-Ü])/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12 && s.length <= 200);

    const academicLine = [...lines].reverse().find((l) =>
      /docenz|lectur|postdoc|phd|professor|professur|ricerc|assist|call for|bando di concorso|position|enseignant|chercheur|ma[iî]tre/i.test(
        l,
      ),
    );
    let title = academicLine || "";
    if (!title || /^(bando|call)\s*\(?pdf/i.test(title)) {
      const file = decodeURIComponent((url.split("/").pop() || "").replace(/\.pdf$/i, ""));
      title = humanizeSlug(file.replace(/^(hru|ials|arc|imo|ior|icup|idep|idusi|usi|usistartup)-/i, ""));
    }
    if (/^(bando|call|pdf|download)\b/i.test(title)) return;
    const job = jobFromParts(source, title, url.split("#")[0], source.url);
    if (!job) return;
    out.set(job.url.toLowerCase(), job);
  });

  return Array.from(out.values());
}

/** HES-SO Valais embeds Recruitee offers in a Nuxt payload (not SSR anchors). */
function parseHevsRecruitee(html: string, source: SwissInstitutionSource): JobInput[] {
  const decoded = html
    .replace(/\\u002F/gi, "/")
    .replace(/\\u0026/gi, "&")
    .replace(/\\"/g, '"');
  const out = new Map<string, JobInput>();

  const titleBySlug = new Map<string, string>();
  const titleRe = /hashKey\s*:\s*"recruitee-[^"]+"[\s\S]{0,120}?title\s*:\s*"((?:\\.|[^"\\])+)"/gi;
  let tm: RegExpExecArray | null;
  while ((tm = titleRe.exec(decoded))) {
    const title = tm[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\n/g, " ");
    const window = decoded.slice(Math.max(0, tm.index - 500), tm.index + 80);
    const slugMatch = /\/recruitee\/([a-z0-9-]{8,180})/i.exec(window);
    if (slugMatch) titleBySlug.set(slugMatch[1].toLowerCase(), title);
  }

  const slugRe = /https?:\/\/www\.hevs\.ch\/([a-z]{2})\/recruitee\/([a-z0-9-]{8,180})/gi;
  let sm: RegExpExecArray | null;
  while ((sm = slugRe.exec(decoded))) {
    const lang = sm[1];
    const slug = sm[2].replace(/-+$/g, "");
    const url = `https://www.hevs.ch/${lang}/recruitee/${slug}`;
    const dedupeKey = slug.toLowerCase();
    if (Array.from(out.values()).some((j) => j.url.toLowerCase().includes(dedupeKey))) continue;
    const title = titleBySlug.get(dedupeKey) || humanizeSlug(slug);
    const job = jobFromParts(source, title, url, url);
    if (!job) continue;
    out.set(dedupeKey, job);
  }

  // Slug-only fallback when URLs were escaped differently
  if (out.size === 0) {
    const slugMatches = decoded.matchAll(/recruitee\/([a-z0-9-]*\d{5,}[a-z0-9-]*)/gi);
    for (const m of Array.from(slugMatches)) {
      const slug = m[1];
      const url = `https://www.hevs.ch/fr/recruitee/${slug}`;
      const job = jobFromParts(source, titleBySlug.get(slug.toLowerCase()) || humanizeSlug(slug), url, url);
      if (job) out.set(slug.toLowerCase(), job);
    }
  }

  return Array.from(out.values());
}

function jobDedupeKey(job: JobInput): string {
  try {
    const u = new URL(job.url);
    const id = u.searchParams.get("id");
    if (id && /^\d+$/.test(id)) return `${u.origin}${u.pathname}?id=${id}`;
    return `${u.origin}${u.pathname}${u.search}`.toLowerCase() || job.url.toLowerCase();
  } catch {
    return job.url.split("#")[0].toLowerCase() || job.url.toLowerCase();
  }
}

function parseAllHtml(html: string, source: SwissInstitutionSource): JobInput[] {
  const merged = new Map<string, JobInput>();
  const add = (jobs: JobInput[]) => {
    for (const j of jobs) {
      const key = jobDedupeKey(j);
      if (!merged.has(key)) merged.set(key, j);
    }
  };
  if (source.method === "prospective-html") add(parseProspectiveHtml(html, source));
  else if (source.method === "refline-html") add(parseReflineHtml(html, source));
  else add(parseListingHtml(html, source));

  add(parseUnifrListing(html, source));
  add(parsePdfCallListings(html, source));
  if (/hevs\.ch/i.test(source.url) || /recruitee/i.test(html)) add(parseHevsRecruitee(html, source));
  return Array.from(merged.values());
}

async function fetchHtmlSource(source: SwissInstitutionSource): Promise<{ jobs: JobInput[]; notes: string[] }> {
  const notes: string[] = [];
  const urls = [source.url, ...(source.extraUrls ?? [])];
  const merged = new Map<string, JobInput>();
  let anyOk = false;
  let lastError: string | null = null;

  for (const listingUrl of urls) {
    const pageSource: SwissInstitutionSource = { ...source, url: listingUrl };
    const starts = source.paginate && listingUrl === source.url
      ? (() => {
          const maxStart = source.paginate!.maxStart ?? 150;
          const out: number[] = [];
          for (let s = 0; s <= maxStart; s += source.paginate!.step) out.push(s);
          return out;
        })()
      : [null];

    for (const start of starts) {
      let pageUrl = listingUrl;
      if (start !== null && source.paginate) {
        const u = new URL(listingUrl);
        u.searchParams.set(source.paginate.param, String(start));
        pageUrl = u.href;
      }
      try {
        const html = await fetchText(pageUrl);
        anyOk = true;
        const batch = parseAllHtml(html, { ...pageSource, url: pageUrl });
        let added = 0;
        for (const j of batch) {
          const key = jobDedupeKey(j);
          if (!merged.has(key)) {
            merged.set(key, j);
            added++;
          }
        }
        if (source.paginate && listingUrl === source.url && added === 0) break;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        notes.push(`${source.name} (${pageUrl}): ${lastError}`);
        if (source.paginate && listingUrl === source.url) break;
      }
    }
  }

  if (!anyOk && lastError) {
    throw new Error(lastError);
  }
  return { jobs: Array.from(merged.values()), notes };
}

/** Prospective SPA career centers expose JSON at /public/v1/medium/{id}/jobs (HTML shell is empty). */
async function fetchProspectiveMediumJobs(source: SwissInstitutionSource): Promise<JobInput[]> {
  const mediumId = source.prospectiveMediumId;
  if (!mediumId) return [];

  const origin = (() => {
    try {
      return new URL(source.url).origin;
    } catch {
      return "https://ohws.prospective.ch";
    }
  })();

  const out = new Map<string, JobInput>();
  const limit = 100;
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;

  while (offset < total && offset < 500) {
    const apiUrl = `https://ohws.prospective.ch/public/v1/medium/${encodeURIComponent(mediumId)}/jobs?lang=de&offset=${offset}&limit=${limit}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45_000);
    try {
      const res = await fetch(apiUrl, {
        signal: ctrl.signal,
        headers: {
          Accept: "application/json, text/plain, */*",
          "User-Agent": UA,
          Referer: source.url,
          Origin: origin,
          "Accept-Language": "de,en;q=0.9,fr;q=0.8",
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        total?: number;
        jobs?: unknown[];
      };
      total = Number(data.total ?? 0);
      const rows = Array.isArray(data.jobs) ? data.jobs : [];
      if (rows.length === 0) break;

      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const r = row as Record<string, unknown>;
        const title = String(r.title || "").trim();
        const links = r.links && typeof r.links === "object" ? (r.links as Record<string, unknown>) : {};
        const url = String(links.directlink || links.url || "").trim();
        if (!title || !url) continue;
        const szas = r.szas && typeof r.szas === "object" ? (r.szas as Record<string, unknown>) : {};
        const desc = stripHtml(
          [szas.sza_tasks, szas.sza_requirements, szas.sza_profile, szas.sza_benefits]
            .filter(Boolean)
            .map(String)
            .join("\n\n"),
        ).slice(0, 12_000);
        const loc = [szas["sza_location.city"], szas["sza_location.region"], szas["sza_location.country"]]
          .filter(Boolean)
          .map(String)
          .join(", ");
        const job = jobFromParts(source, title, url, url);
        if (!job) continue;
        out.set(job.url.toLowerCase(), {
          ...job,
          description: desc,
          location: loc || job.location,
          postedAt: r.start_date ? String(r.start_date) : undefined,
          externalId: `${source.id}:${String(r.id || r.viewkey || url)}`,
        });
      }
      offset += rows.length;
      if (rows.length < limit) break;
    } finally {
      clearTimeout(timer);
    }
  }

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
      if (source.prospectiveMediumId) {
        batch = await fetchProspectiveMediumJobs(source);
      } else if (source.method === "json-api") {
        batch = await fetchFfhsJsonApi(source);
      } else {
        const fetched = await fetchHtmlSource(source);
        batch = fetched.jobs;
        notes.push(...fetched.notes);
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
    "Prospective SPA boards (UZH/Bern/BFH/OST/PHBern) are read via /public/v1/medium/{id}/jobs. UNIL SuccessFactors is still JS-only.",
  );

  return { jobs, errors, notes, perSource };
}
