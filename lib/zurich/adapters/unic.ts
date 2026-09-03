import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

const EXCLUDED_SLUGS = new Set([
  "our-culture",
  "unsere-kultur",
  "diversity-and-inclusion",
  "diversitaet-und-inklusion",
  "development-perspective",
  "entwicklungsperspektive",
  "work-life-balance",
  "vereinbarkeit-von-beruf-und-privatleben",
  "unsolicited-application",
  "initiativbewerbung",
]);

export class UnicAdapter implements JobSourceAdapter {
  readonly name = "unic";

  canHandle(url: string): boolean {
    return /unic\.com\/(?:en|de)\/jobs/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const locale = careersUrl.includes("/de/") ? "de" : "en";
    const sitemapUrl = `https://www.unic.com/sitemap.xml`;
    const res = await safeFetch(sitemapUrl);
    if (!res.ok) throw new Error(`Unic sitemap ${res.status} for ${employerName}`);

    const xml = await res.text();
    const slugRe = /https:\/\/www\.unic\.com\/(?:en|de)\/jobs\/([a-z0-9-]+)/gi;
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let match: RegExpExecArray | null;

    while ((match = slugRe.exec(xml)) !== null) {
      const slug = match[1];
      if (EXCLUDED_SLUGS.has(slug) || seen.has(slug)) continue;
      seen.add(slug);

      jobs.push({
        externalId: slug,
        url: canonicalizeUrl(`https://www.unic.com/${locale}/jobs/${slug}`),
        title: this.slugToTitle(slug),
        description: "",
        locationText: "Zurich",
      });
    }

    return jobs;
  }

  slugToTitle(slug: string): string {
    return slug
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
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
