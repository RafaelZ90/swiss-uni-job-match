/**
 * Default Swiss HE job-source lists + catalog for the UI.
 */

import type { JobSourcesConfigV1 } from "../types";
import { parseEnvList } from "./parseEnvList";
import { SWISS_INSTITUTION_SOURCES } from "./swissInstitutions";

export type JobSourceMethod = "html-scrape" | "prospective-html" | "refline-html" | "json-api" | "rss";

export type JobSourceRow = {
  label: string;
  url: string;
};

export type JobSourceSection = {
  id: string;
  title: string;
  method: JobSourceMethod;
  description?: string;
  items: JobSourceRow[];
};

/** Extra listing URLs (beyond the built-in Swiss institution table). */
export function getDefaultJobSourcesConfig(): JobSourcesConfigV1 {
  return {
    ashbyBoards: [],
    leverSlugs: [],
    greenhouseTokens: [],
    nextDataUrls: [],
    rssFeeds: [],
    personioXmlUrls: [],
    scrapeUrls: SWISS_INSTITUTION_SOURCES.filter((s) =>
      s.method === "html-listing" || s.method === "refline-html",
    ).map((s) => s.url),
    smartRecruitersRipple: false,
    swissSourceIds: SWISS_INSTITUTION_SOURCES.map((s) => s.id),
  };
}

export function applyEnvJobSourceOverrides(cfg: JobSourcesConfigV1): JobSourcesConfigV1 {
  const extraScrape = parseEnvList(process.env.CAREER_SCRAPE_URLS);
  const scrapeUrls = Array.from(new Set([...cfg.scrapeUrls, ...extraScrape]));

  const idOverride = parseEnvList(process.env.SWISS_SOURCE_IDS);
  const swissSourceIds = idOverride.length ? idOverride : [...(cfg.swissSourceIds || [])];

  return {
    ...cfg,
    scrapeUrls,
    swissSourceIds,
    smartRecruitersRipple: false,
  };
}

export function getJobSourcesCatalog(cfg: JobSourcesConfigV1): JobSourceSection[] {
  const enabled = new Set(cfg.swissSourceIds?.length ? cfg.swissSourceIds : SWISS_INSTITUTION_SOURCES.map((s) => s.id));
  const byKind: Record<string, JobSourceRow[]> = {
    university: [],
    uas: [],
    "eth-domain": [],
    "teacher-education": [],
  };
  for (const s of SWISS_INSTITUTION_SOURCES) {
    if (!enabled.has(s.id) && cfg.swissSourceIds?.length) continue;
    byKind[s.kind].push({ label: `${s.name}${s.region ? ` (${s.region})` : ""}`, url: s.url });
  }

  const sections: JobSourceSection[] = [
    {
      id: "swiss-universities",
      title: "Swiss universities",
      method: "html-scrape",
      description: "Institutional vacancy boards (ETH, EPFL, cantonal universities, HSG, USI).",
      items: byKind.university,
    },
    {
      id: "swiss-uas",
      title: "Universities of Applied Sciences (FH / HES)",
      method: "html-scrape",
      description: "ZHAW, FHNW (Refline), BFH/HSLU (Prospective), HES-SO member portals, FFHS JSON API, and others.",
      items: byKind.uas,
    },
    {
      id: "eth-domain",
      title: "ETH Domain institutes",
      method: "refline-html",
      description: "PSI, Empa, Eawag, WSL via apply.refline.ch (list-all where required).",
      items: byKind["eth-domain"],
    },
    {
      id: "teacher-education",
      title: "Teacher education",
      method: "html-scrape",
      description: "PH Bern (Prospective) and PH Zürich (Refline).",
      items: byKind["teacher-education"],
    },
    {
      id: "extra-scrape",
      title: "Extra scrape URLs",
      method: "html-scrape",
      description: "Additional listing pages from saved config / CAREER_SCRAPE_URLS.",
      items: cfg.scrapeUrls.map((url) => ({ label: url, url })),
    },
  ];
  return sections.filter((s) => s.items.length > 0);
}

export function countCatalogUrls(cfg: JobSourcesConfigV1): number {
  return getJobSourcesCatalog(cfg).reduce((n, s) => n + s.items.length, 0);
}

export function getSourcesEnvFootnotes(customized: boolean): string[] {
  const base = [
    "Fetch uses Swiss institutional vacancy boards and keeps academic-style titles only.",
    "CAREER_SCRAPE_ENABLE=false is reserved for extra HTML scrape URLs; built-in Swiss sources still run.",
    "SWISS_SOURCE_IDS=ethz,epfl,uzh,zhaw limits which built-in institutions are fetched.",
  ];
  if (customized) {
    base.push(
      "You have a saved source list: env extras no longer merge until you reset sources in the editor.",
    );
  } else {
    base.push("Without a saved list, CAREER_SCRAPE_URLS and SWISS_SOURCE_IDS merge into the defaults.");
  }
  return base;
}
