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
  method: "html-listing" | "prospective-html";
  url: string;
  /** Company/institution label written onto each job */
  company: string;
  /**
   * extractability hint for docs / UI:
   * - good: SSR job anchors observed
   * - iframe: Prospective/umantis embed (may need direct CC URL)
   * - weak: landing / JS-only / hub without listings
   */
  extractability?: "good" | "iframe" | "weak";
};

/**
 * Institutional vacancy boards (jobs AT the school).
 * Prefer Prospective career-center URLs and dedicated job hosts over marketing landing pages.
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
    name: "EPFL (job openings hub)",
    region: "VD",
    kind: "university",
    method: "html-listing",
    url: "https://www.epfl.ch/about/working/working-at-epfl/job-openings/",
    company: "EPFL",
    extractability: "weak",
  },
  {
    id: "epfl-professors",
    name: "EPFL Professors",
    region: "VD",
    kind: "university",
    method: "html-listing",
    url: "https://www.epfl.ch/about/working/professors/",
    company: "EPFL",
    extractability: "weak",
  },
  {
    id: "uzh",
    name: "University of Zurich",
    region: "ZH",
    kind: "university",
    method: "prospective-html",
    // Hub https://jobs.uzh.ch/ embeds this iframe
    url: "https://ohws.prospective.ch/public/v1/careercenter/1002007/?lang=de",
    company: "University of Zurich",
    extractability: "iframe",
  },
  {
    id: "unibe",
    name: "University of Bern",
    region: "BE",
    kind: "university",
    method: "prospective-html",
    // https://jobs.unibe.ch/ → karriere.unibe.ch embeds this
    url: "https://ohws.prospective.ch/public/v1/careercenter/1001892/?lang=de",
    company: "University of Bern",
    extractability: "iframe",
  },
  {
    id: "unibas",
    name: "University of Basel",
    region: "BS",
    kind: "university",
    method: "prospective-html",
    // User URL 404s; real board is jobs.unibas.ch / CC 1000613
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
    id: "hsg-professorships",
    name: "HSG — Open professorships",
    region: "SG",
    kind: "university",
    method: "html-listing",
    url: "https://www.unisg.ch/de/forschung/offene-professuren/",
    company: "University of St. Gallen",
    extractability: "weak",
  },
  {
    id: "unige",
    name: "University of Geneva",
    region: "GE",
    kind: "university",
    method: "html-listing",
    // User path 404s; Oracle portal hosts listings
    url: "https://jobs.unige.ch/www/wd_portal.search_results?p_web_site_id=1&p_category_id=1&p_suppress_params_on_error=N&p_show_results=Y&p_form_type=CHECKBOX&p1=51&p1_val=Any&p2=46&p2_val=51&p_text=&p_save_search=N",
    company: "University of Geneva",
    extractability: "good",
  },
  {
    id: "unifr",
    name: "University of Fribourg",
    region: "FR",
    kind: "university",
    method: "html-listing",
    url: "https://www.unifr.ch/home/de/jobs/",
    company: "University of Fribourg",
    extractability: "weak",
  },
  {
    id: "unine",
    name: "University of Neuchâtel",
    region: "NE",
    kind: "university",
    method: "html-listing",
    // Hub embeds umantis; Jobs/All is the list surface
    url: "https://recruitingapp-3040.umantis.com/Jobs/All",
    company: "University of Neuchâtel",
    extractability: "iframe",
  },
  {
    id: "unine-hub",
    name: "University of Neuchâtel (hub)",
    region: "NE",
    kind: "university",
    method: "html-listing",
    url: "https://www.unine.ch/emploi/",
    company: "University of Neuchâtel",
    extractability: "weak",
  },
  {
    id: "usi",
    name: "Università della Svizzera italiana",
    region: "TI",
    kind: "university",
    method: "html-listing",
    url: "https://www.usi.ch/en/university/work-with-us",
    company: "USI",
    extractability: "weak",
  },
  {
    id: "usi-positions",
    name: "USI open positions",
    region: "TI",
    kind: "university",
    method: "html-listing",
    url: "https://www.usi.ch/en/university/info/human-resources/open-positions",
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
    method: "html-listing",
    url: "https://www.bfh.ch/de/ueber-die-bfh/karriere/jobs/",
    company: "BFH",
    extractability: "weak",
  },
  {
    id: "hslu",
    name: "Lucerne University of Applied Sciences",
    region: "LU",
    kind: "uas",
    method: "prospective-html",
    // https://hslu-jobs.ch/ / hub links here
    url: "https://ohws.prospective.ch/public/v1/careercenter/1005622/?lang=de",
    company: "HSLU",
    extractability: "good",
  },
  {
    id: "fhnw",
    name: "FHNW",
    region: "NWCH",
    kind: "uas",
    method: "html-listing",
    url: "https://www.fhnw.ch/de/die-fhnw/karriere",
    company: "FHNW",
    extractability: "weak",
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
    method: "html-listing",
    // User path 404s; keep hub for now
    url: "https://www.ost.ch/de/ueber-uns/jobs",
    company: "OST",
    extractability: "weak",
  },
  {
    id: "fhgr",
    name: "FH Graubünden",
    region: "GR",
    kind: "uas",
    method: "html-listing",
    url: "https://www.fhgr.ch/ueber-uns/arbeiten-an-der-fhgr/",
    company: "FH Graubünden",
    extractability: "weak",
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
    method: "html-listing",
    url: "https://www.ffhs.ch/de/ueber-uns/jobs",
    company: "FFHS",
    extractability: "weak",
  },
  {
    id: "hwz",
    name: "HWZ",
    region: "ZH",
    kind: "uas",
    method: "html-listing",
    url: "https://fh-hwz.ch/ueber-uns/karriere",
    company: "HWZ",
    extractability: "weak",
  },
  {
    id: "kalaidos",
    name: "Kalaidos FH",
    region: "ZH",
    kind: "uas",
    method: "html-listing",
    url: "https://www.kalaidos-fh.ch/de-CH/ueber-uns/karriere",
    company: "Kalaidos FH",
    extractability: "weak",
  },
  {
    id: "zhdk",
    name: "ZHdK",
    region: "ZH",
    kind: "uas",
    method: "html-listing",
    url: "https://www.zhdk.ch/hochschule/arbeiten-an-der-zhdk-1890",
    company: "ZHdK",
    extractability: "weak",
  },

  // ——— Teacher education ———
  {
    id: "phbern",
    name: "PH Bern",
    region: "BE",
    kind: "teacher-education",
    method: "html-listing",
    url: "https://www.phbern.ch/ueber-die-phbern/arbeiten-an-der-phbern/offene-stellen",
    company: "PH Bern",
    extractability: "weak",
  },
  {
    id: "phzh",
    name: "PH Zürich",
    region: "ZH",
    kind: "teacher-education",
    method: "html-listing",
    url: "https://phzh.ch/ueber-uns/arbeiten-an-der-phzh/",
    company: "PH Zürich",
    extractability: "weak",
  },
  {
    id: "phlu",
    name: "PH Luzern",
    region: "LU",
    kind: "teacher-education",
    method: "html-listing",
    url: "https://www.phlu.ch/ueber-uns/arbeiten-an-der-phlu.html",
    company: "PH Luzern",
    extractability: "weak",
  },
  {
    id: "phsg",
    name: "PH St. Gallen",
    region: "SG",
    kind: "teacher-education",
    method: "html-listing",
    url: "https://www.phsg.ch/de/ueber-uns/arbeiten-phsg",
    company: "PH St. Gallen",
    extractability: "weak",
  },
  {
    id: "phgr",
    name: "PH Graubünden",
    region: "GR",
    kind: "teacher-education",
    method: "html-listing",
    url: "https://www.phgr.ch/hochschule/arbeiten-an-der-phgr/",
    company: "PH Graubünden",
    extractability: "weak",
  },
  {
    id: "phtg",
    name: "PH Thurgau",
    region: "TG",
    kind: "teacher-education",
    method: "html-listing",
    url: "https://www.phtg.ch/hochschule/arbeiten-an-der-phtg/offene-stellen",
    company: "PH Thurgau",
    extractability: "weak",
  },

  // ——— ETH Domain ———
  {
    id: "psi",
    name: "Paul Scherrer Institute",
    region: "AG",
    kind: "eth-domain",
    method: "html-listing",
    url: "https://www.psi.ch/en/pa/job-opportunities",
    company: "PSI",
    extractability: "good",
  },
  {
    id: "empa",
    name: "Empa",
    region: "ZH",
    kind: "eth-domain",
    method: "html-listing",
    url: "https://www.empa.ch/web/empa/job-opportunities",
    company: "Empa",
    extractability: "weak",
  },
  {
    id: "eawag",
    name: "Eawag",
    region: "ZH",
    kind: "eth-domain",
    method: "html-listing",
    url: "https://www.eawag.ch/en/aboutus/working/jobs/",
    company: "Eawag",
    extractability: "weak",
  },
  {
    id: "wsl",
    name: "WSL",
    region: "ZH",
    kind: "eth-domain",
    method: "html-listing",
    url: "https://www.wsl.ch/en/about-wsl/working-at-the-wsl/open-positions/",
    company: "WSL",
    extractability: "weak",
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
      const html = await fetchText(source.url);
      const batch =
        source.method === "prospective-html"
          ? parseProspectiveHtml(html, source)
          : parseListingHtml(html, source);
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
    "Prefer boards marked extractability=good. Many PH/FH hubs 404 or are JS-only; Prospective career-center URLs work best when the public page only embeds an iframe.",
  );

  return { jobs, errors, notes, perSource };
}
