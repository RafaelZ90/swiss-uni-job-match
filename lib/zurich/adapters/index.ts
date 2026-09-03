import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { AmazonJobsAdapter } from "./amazonJobs";
import { AshbyAdapter } from "./ashby";
import { OracleHcmAdapter } from "./oracleHcm";
import { PersonioAdapter } from "./personio";
import { PhenomAdapter } from "./phenom";
import { ProspectiveAdapter } from "./prospective";
import { RecruiteeAdapter } from "./recruitee";
import { ReflineAdapter } from "./refline";
import { SalesforceRecruitAdapter } from "./salesforceRecruit";
import { SmartRecruitersAdapter } from "./smartrecruiters";
import { SuccessFactorsAdapter } from "./successfactors";
import { Ti8mAdapter } from "./ti8m";
import { UnicAdapter } from "./unic";
import {
  fetchWorkdayJobs,
  filterSwitzerlandJobs,
  parsePostedAt,
  parseWorkdayHost,
  safeFetch,
  stripHtml,
} from "./shared";
import { TeamtailorAdapter } from "./teamtailor";
import { fetchHtmlJob } from "../htmlExtract";

export { safeFetch, stripHtml, parseWorkdayHost } from "./shared";

export class WorkdayAdapter implements JobSourceAdapter {
  readonly name = "workday";

  canHandle(url: string): boolean {
    return /myworkdayjobs\.com/i.test(url) || /workday/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const parsed = parseWorkdayHost(careersUrl);
    if (!parsed) return [];
    const jobs = await fetchWorkdayJobs(parsed, employerName);
    return filterSwitzerlandJobs(jobs, careersUrl);
  }

  async fetchJob(url: string): Promise<RawJob> {
    const parsed = parseWorkdayHost(url);
    if (!parsed) throw new Error("Not a Workday URL");
    const path = new URL(url).pathname.replace(/^\/[^/]+/, ""); // strip site prefix if present
    const apiUrl = `https://${parsed.host}/wday/cxs/${parsed.tenant}/${parsed.site}${path}`;
    const res = await safeFetch(apiUrl);
    if (!res.ok) throw new Error(`Workday job fetch ${res.status}`);
    const data = (await res.json()) as { jobPostingInfo?: { title?: string; jobDescription?: string; location?: string } };
    const info = data.jobPostingInfo || {};
    return {
      url: canonicalizeUrl(url),
      title: info.title || "Untitled",
      description: stripHtml(info.jobDescription || ""),
      locationText: info.location,
    };
  }

  async healthCheck(careersUrl: string): Promise<HealthCheckResult> {
    const start = Date.now();
    try {
      const jobs = await this.discover(careersUrl, "health-check");
      return { healthy: true, responseTimeMs: Date.now() - start, jobsFound: jobs.length, checkedAt: new Date() };
    } catch (e) {
      return {
        healthy: false,
        responseTimeMs: Date.now() - start,
        error: e instanceof Error ? e.message : String(e),
        checkedAt: new Date(),
      };
    }
  }
}

export class GreenhouseAdapter implements JobSourceAdapter {
  readonly name = "greenhouse";

  canHandle(url: string): boolean {
    return /greenhouse\.io|boards\.greenhouse/i.test(url) || /greenhouse/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const token = this.extractToken(careersUrl);
    if (!token) throw new Error(`Cannot extract Greenhouse token for ${employerName}`);
    const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`;
    const res = await safeFetch(apiUrl);
    if (!res.ok) throw new Error(`Greenhouse API ${res.status}`);
    const data = (await res.json()) as {
      jobs?: {
        id: number;
        title: string;
        absolute_url: string;
        location?: { name?: string };
        content?: string;
        updated_at?: string;
      }[];
    };
    return (data.jobs || []).map((j) => ({
      externalId: String(j.id),
      url: canonicalizeUrl(j.absolute_url),
      title: j.title,
      description: stripHtml(j.content || ""),
      locationText: j.location?.name,
      postedAt: parsePostedAt(j.updated_at),
    }));
  }

  extractToken(url: string): string | null {
    const ghMatch = url.match(/boards\.greenhouse\.io\/([^/?#]+)/i);
    if (ghMatch) return ghMatch[1];
    const hostMatch = url.match(/([a-z0-9-]+)\.greenhouse\.io/i);
    if (hostMatch) return hostMatch[1];
    if (/dfinity/i.test(url)) return "dfinity";
    return null;
  }

  async fetchJob(url: string): Promise<RawJob> {
    const htmlJob = await fetchHtmlJob(url).catch(() => null);
    if (htmlJob && (htmlJob.description || "").length >= 120) return htmlJob;

    const jobs = await this.discover(url, "single");
    const found = jobs.find((j) => canonicalizeUrl(j.url) === canonicalizeUrl(url));
    if (found) return found;
    return htmlJob || { url: canonicalizeUrl(url), title: "Untitled", description: "" };
  }

  async healthCheck(careersUrl: string): Promise<HealthCheckResult> {
    const start = Date.now();
    try {
      const jobs = await this.discover(careersUrl, "health-check");
      return { healthy: true, responseTimeMs: Date.now() - start, jobsFound: jobs.length, checkedAt: new Date() };
    } catch (e) {
      return {
        healthy: false,
        responseTimeMs: Date.now() - start,
        error: e instanceof Error ? e.message : String(e),
        checkedAt: new Date(),
      };
    }
  }
}

export class LeverAdapter implements JobSourceAdapter {
  readonly name = "lever";

  canHandle(url: string): boolean {
    return /jobs\.lever\.co|lever\.co/i.test(url);
  }

  async discover(careersUrl: string, _employerName: string): Promise<RawJob[]> {
    const slug = careersUrl.match(/jobs\.lever\.co\/([^/?#]+)/i)?.[1];
    if (!slug) throw new Error("Cannot extract Lever company slug");
    const apiUrl = `https://api.lever.co/v0/postings/${slug}?mode=json`;
    const res = await safeFetch(apiUrl);
    if (!res.ok) throw new Error(`Lever API ${res.status}`);
    const data = (await res.json()) as {
      id?: string;
      text?: string;
      hostedUrl?: string;
      categories?: { location?: string; team?: string; commitment?: string };
      descriptionPlain?: string;
      createdAt?: number;
    }[];
    const jobs = (Array.isArray(data) ? data : []).map((j) => ({
      externalId: j.id,
      url: canonicalizeUrl(j.hostedUrl || ""),
      title: j.text || "Untitled",
      description: j.descriptionPlain || "",
      locationText: j.categories?.location,
      department: j.categories?.team,
      postedAt: parsePostedAt(j.createdAt),
    }));
    return filterSwitzerlandJobs(jobs, careersUrl);
  }

  async fetchJob(url: string): Promise<RawJob> {
    return fetchHtmlJob(url);
  }

  async healthCheck(careersUrl: string): Promise<HealthCheckResult> {
    const start = Date.now();
    try {
      const jobs = await this.discover(careersUrl, "health-check");
      return { healthy: true, responseTimeMs: Date.now() - start, jobsFound: jobs.length, checkedAt: new Date() };
    } catch (e) {
      return {
        healthy: false,
        responseTimeMs: Date.now() - start,
        error: e instanceof Error ? e.message : String(e),
        checkedAt: new Date(),
      };
    }
  }
}

export class HtmlAdapter implements JobSourceAdapter {
  readonly name = "html";

  canHandle(_url: string): boolean {
    return true;
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const res = await safeFetch(careersUrl);
    if (!res.ok) throw new Error(`HTML fetch ${res.status} for ${employerName}`);
    const html = await res.text();
    return this.parseListing(html, careersUrl);
  }

  parseListing(html: string, baseUrl: string): RawJob[] {
    const jobs: RawJob[] = [];
    const seen = new Set<string>();

    const add = (href: string, title: string, locationText?: string) => {
      if (!title || title.length < 4) return;
      if (this.looksLikeNavTitle(title)) return;
      let url: string;
      try {
        url = canonicalizeUrl(new URL(href, baseUrl).toString());
      } catch {
        return;
      }
      if (this.looksLikeMarketingPath(url)) return;
      if (seen.has(url)) return;
      seen.add(url);
      jobs.push({
        url,
        title: title.trim(),
        description: "",
        locationText,
      });
    };

    this.extractJsonLdJobs(html, add);

    // ETH / university boards: aria-label + h3.job-ad__item__title
    const ethRe =
      /<a[^>]+href="(\/job\/view\/[^"]+)"[^>]*aria-label="([^"]+)"[^>]*>[\s\S]*?<h3[^>]*class="[^"]*job-ad__item__title[^"]*"[^>]*>([\s\S]*?)<\/h3>/gi;
    let m: RegExpExecArray | null;
    while ((m = ethRe.exec(html)) !== null) {
      add(m[1], stripHtml(m[3] || m[2]));
    }

    // Generic aria-label job links
    const ariaRe = /<a[^>]+href="([^"]+)"[^>]*aria-label="([^"]{8,140})"[^>]*>/gi;
    while ((m = ariaRe.exec(html)) !== null) {
      if (!this.looksLikeJobPath(m[1])) continue;
      add(m[1], m[2]);
    }

    // Prospective / FINMA-style job-title links
    const prospectiveRe = /<a[^>]+class="[^"]*job-title[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = prospectiveRe.exec(html)) !== null) {
      add(m[1], stripHtml(m[2]));
    }

    // SuccessFactors / J2W: /job/..., /ey/job/..., /en/job/{city}/{slug}/{org}/{id}
    const sfRe =
      /<a[^>]+href="((?:https?:\/\/[^"/]+)?(?:\/(?:ey|[a-z]{2}(?:-[a-z]{2})?))?\/job\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = sfRe.exec(html)) !== null) {
      const title = stripHtml(m[2]).replace(/\s+/g, " ").trim();
      if (title.length < 4 || title.length > 140) continue;
      add(m[1], title);
    }

    // Teamtailor /jobs/{numericId}-{slug}
    const ttRe = /<a[^>]+href="([^"]*\/jobs\/\d+-[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = ttRe.exec(html)) !== null) {
      add(m[1], stripHtml(m[2]));
    }

    // Google careers slug URLs embedded in page
    const googleRe = /jobs\/results\/(\d+-[a-z0-9-]+)\?location=/gi;
    while ((m = googleRe.exec(html)) !== null) {
      const slug = m[1].replace(/^\d+-/, "");
      const title = slug
        .split("-")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
      add(`https://careers.google.com/jobs/results/${m[1]}`, title);
    }

    // Anchors whose href is a real job path — never title keywords alone
    const linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = linkRe.exec(html)) !== null) {
      const href = m[1];
      const text = stripHtml(m[2]);
      if (!text || text.length < 8 || text.length > 140) continue;
      if (!this.looksLikeJobPath(href)) continue;
      add(href, text);
    }

    return jobs.slice(0, 200);
  }

  extractJsonLdJobs(html: string, add: (href: string, title: string, location?: string) => void) {
    const scriptRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m: RegExpExecArray | null;
    while ((m = scriptRe.exec(html)) !== null) {
      try {
        const parsed: unknown = JSON.parse(m[1].replace(/[\u0000-\u001f]/g, " "));
        this.walkJsonLd(parsed, (obj) => {
          const types = [obj["@type"]].flat().map((t) => String(t || "").toLowerCase());
          if (!types.some((t) => t.includes("jobposting"))) return;
          const title = String(obj.title || obj.name || "").trim();
          const url = String(obj.url || obj["@id"] || "").trim();
          if (!title || !url) return;
          const loc = obj.jobLocation as Record<string, unknown> | undefined;
          const address = loc?.address as Record<string, unknown> | undefined;
          const locationText = String(
            address?.addressLocality || address?.addressCountry || loc?.name || "",
          ).trim();
          add(url, title, locationText || undefined);
        });
      } catch {
        /* ignore malformed JSON-LD */
      }
    }
  }

  walkJsonLd(node: unknown, visit: (obj: Record<string, unknown>) => void) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) this.walkJsonLd(item, visit);
      return;
    }
    const obj = node as Record<string, unknown>;
    visit(obj);
    if (obj["@graph"]) this.walkJsonLd(obj["@graph"], visit);
    if (obj.itemListElement) this.walkJsonLd(obj.itemListElement, visit);
    if (obj.item) this.walkJsonLd(obj.item, visit);
  }

  looksLikeJobPath(href: string): boolean {
    if (this.looksLikeMarketingPath(href)) return false;
    return (
      /\/job\/view\//i.test(href) ||
      /\/job\/[^"'?]+\d{6,}/i.test(href) ||
      /\/jobs\/results\//i.test(href) ||
      /\/offene-stellen\/[a-z0-9-]+/i.test(href) ||
      /\/job-vacancies\/[a-z0-9-]+/i.test(href) ||
      /\/careers\/job\//i.test(href) ||
      /\/careers\/job[-/]/i.test(href) ||
      /\/jobs\/\d+-/i.test(href) ||
      /\/stellenangebote\/[a-z0-9-]+/i.test(href) ||
      /\/(?:de|en|fr|it)\/karriere\/[a-z0-9-]{12,}/i.test(href)
    );
  }

  looksLikeMarketingPath(href: string): boolean {
    return (
      /\.pdf($|\?)/i.test(href) ||
      /\/(about|about-us|investor|investors|sustainability|governance|corporate-governance|products?|services?|solutions?|insights?|news|media|legal|privacy|strategy|analyst-coverage|share-buyback|partners?)\b/i.test(
        href,
      ) ||
      /\/(working-at|our-culture|benefits|diversity|trainee-programme|our-business-functions)\b/i.test(href)
    );
  }

  looksLikeNavTitle(text: string): boolean {
    return /^(corporate )?governance$|^strategy$|^operations$|^careers?$|^jobs?$|^vacancies$|^about us$|^analyst coverage$|^privacy/i.test(
      text.trim(),
    );
  }

  parseLinks(html: string, baseUrl: string, _employerName: string): RawJob[] {
    return this.parseListing(html, baseUrl);
  }

  looksLikeJobTitle(text: string): boolean {
    const lower = text.toLowerCase();
    if (/privacy|cookie|imprint|contact|login|sign in|about us|newsletter|governance|strategy/i.test(lower)) {
      return false;
    }
    return (
      /\b(manager|director|lead|head|engineer|analyst|consultant|specialist|officer|coordinator|architect|developer)\b/i.test(
        text,
      ) || /\b(mitarbeiter|leiter|spezialist|berater)\b/i.test(text)
    );
  }

  async fetchJob(url: string): Promise<RawJob> {
    return fetchHtmlJob(url);
  }

  async healthCheck(careersUrl: string): Promise<HealthCheckResult> {
    const start = Date.now();
    try {
      const jobs = await this.discover(careersUrl, "health-check");
      return { healthy: true, responseTimeMs: Date.now() - start, jobsFound: jobs.length, checkedAt: new Date() };
    } catch (e) {
      return {
        healthy: false,
        responseTimeMs: Date.now() - start,
        error: e instanceof Error ? e.message : String(e),
        checkedAt: new Date(),
      };
    }
  }
}

export class GoogleCareersAdapter implements JobSourceAdapter {
  readonly name = "google-careers";

  canHandle(url: string): boolean {
    return /careers\.google\.com/i.test(url);
  }

  async discover(careersUrl: string, _employerName: string): Promise<RawJob[]> {
    const res = await safeFetch(careersUrl, { headers: { Accept: "text/html" } });
    if (!res.ok) throw new Error(`Google careers ${res.status}`);
    const html = await res.text();

    const jobs: RawJob[] = [];
    const seen = new Set<string>();

    // Modern careers.google.com embeds slugs in page HTML
    const slugRe = /jobs\/results\/(\d+-([a-z0-9-]+))\?location=/gi;
    let m: RegExpExecArray | null;
    while ((m = slugRe.exec(html)) !== null) {
      const fullSlug = m[1];
      const titleSlug = m[2];
      const title = titleSlug
        .split("-")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
      const url = canonicalizeUrl(`https://careers.google.com/jobs/results/${fullSlug}`);
      if (seen.has(url)) continue;
      seen.add(url);
      jobs.push({
        title,
        url,
        description: "",
        locationText: "Zurich, Switzerland",
      });
    }

    // Legacy embedded JSON fallback
    const re = /"title"\s*:\s*"([^"]+)"[\s\S]*?"applyUrl"\s*:\s*"([^"]+)"/g;
    while ((m = re.exec(html)) !== null) {
      const url = canonicalizeUrl(m[2].replace(/\\u0026/g, "&"));
      if (seen.has(url)) continue;
      seen.add(url);
      jobs.push({
        title: m[1].replace(/\\u0026/g, "&"),
        url,
        description: "",
        locationText: "Zurich, Switzerland",
      });
    }

    return jobs.slice(0, 100);
  }

  async fetchJob(url: string): Promise<RawJob> {
    return fetchHtmlJob(url);
  }

  async healthCheck(careersUrl: string): Promise<HealthCheckResult> {
    const start = Date.now();
    try {
      const jobs = await this.discover(careersUrl, "health-check");
      return { healthy: true, responseTimeMs: Date.now() - start, jobsFound: jobs.length, checkedAt: new Date() };
    } catch (e) {
      return {
        healthy: false,
        responseTimeMs: Date.now() - start,
        error: e instanceof Error ? e.message : String(e),
        checkedAt: new Date(),
      };
    }
  }
}

const adapters: JobSourceAdapter[] = [
  new ReflineAdapter(),
  new SalesforceRecruitAdapter(),
  new ProspectiveAdapter(),
  new RecruiteeAdapter(),
  new SmartRecruitersAdapter(),
  new AshbyAdapter(),
  new PersonioAdapter(),
  new PhenomAdapter(),
  new AmazonJobsAdapter(),
  new OracleHcmAdapter(),
  new SuccessFactorsAdapter(),
  new Ti8mAdapter(),
  new UnicAdapter(),
  new TeamtailorAdapter(),
  new WorkdayAdapter(),
  new GreenhouseAdapter(),
  new LeverAdapter(),
  new GoogleCareersAdapter(),
  new HtmlAdapter(),
];

export function getAdapterForUrl(careersUrl: string, sourceType?: string): JobSourceAdapter {
  if (/apply\.refline\.ch/i.test(careersUrl)) return adapters.find((a) => a.name === "refline")!;
  if (/salesforce-sites\.com\/recruit/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "salesforce-recruit")!;
  }
  if (
    /jobs\.pwc\.ch|prospective\.ch|careercenter\/\d+|jobs\.raiffeisen\.ch|jobs\.helvetia\.com|jobs\.uzh\.ch|zhaw\.ch\/(?:en|de)\/jobs/i.test(
      careersUrl,
    )
  ) {
    return adapters.find((a) => a.name === "prospective")!;
  }
  if (/recruitee\.com|apply\.ergon\.ch/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "recruitee")!;
  }
  if (
    /apply\.careers\.microsoft\.com|phenompeople\.com|careers\.roche\.com|careers\.cisco\.com|careers\.hpe\.com|careers\.sunrise\.ch|jobs\.kuehne-nagel\.com|careers\.siemens-healthineers\.com|careers\.dhl\.com|careers\.gevernova\.com/i.test(
      careersUrl,
    )
  ) {
    return adapters.find((a) => a.name === "phenom")!;
  }
  if (/amazon\.jobs/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "amazon-jobs")!;
  }
  if (
    /elca-careers\.com|fa\.[a-z0-9.-]+\.oraclecloud\.com|hcmUI\/CandidateExperience|enterpriseplatform\.dell\.com/i.test(
      careersUrl,
    )
  ) {
    return adapters.find((a) => a.name === "oracle-hcm")!;
  }
  if (/teamtailor\.com|careers\.doodle\.com|jobs\.tx\.group/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "teamtailor")!;
  }
  if (/smartrecruiters\.com/i.test(careersUrl) || sourceType === "smartrecruiters") {
    return adapters.find((a) => a.name === "smartrecruiters")!;
  }
  if (/ashbyhq\.com/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "ashby")!;
  }
  if (/\.jobs\.personio\.(com|de)/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "personio")!;
  }
  if (
    /jobs\.partnersgroup\.com|careers\.(swissre|zurich)\.com|careers\.ey\.com|careers\.stadlerrail\.com|jobs\.mt\.com|jobs\.sonova\.com|jobs\.kistler\.com|jobs\.sap\.com|job\.schindler\.com|job\.post\.ch|jobs\.siemens\.com|jobs\.coop\.ch|jobs\.postfinance\.ch|jobs\.suva\.ch|jobs\.mobiliar\.ch|careers\.lukb\.ch|careers\.endress\.com|jobs\.bayer\.com|jobsearch\.createyourowncareer\.com|successfactors\.(eu|com)/i.test(
      careersUrl,
    ) ||
    /\/search-jobs/i.test(careersUrl) ||
    sourceType === "successfactors"
  ) {
    return adapters.find((a) => a.name === "successfactors")!;
  }
  if (/ti8m\.com\/(?:en|de)\/(?:career|karriere)/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "ti8m")!;
  }
  if (/unic\.com\/(?:en|de)\/jobs/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "unic")!;
  }
  if (sourceType === "workday") return adapters.find((a) => a.name === "workday")!;
  if (sourceType === "greenhouse") return adapters.find((a) => a.name === "greenhouse")!;
  if (sourceType === "lever") return adapters.find((a) => a.name === "lever")!;
  if (sourceType === "custom_api" && /careers\.google/i.test(careersUrl)) {
    return adapters.find((a) => a.name === "google-careers")!;
  }

  for (const adapter of adapters) {
    if (adapter.name !== "html" && adapter.canHandle(careersUrl)) return adapter;
  }
  return adapters.find((a) => a.name === "html")!;
}

export { adapters };
