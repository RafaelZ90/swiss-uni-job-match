import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

export class Ti8mAdapter implements JobSourceAdapter {
  readonly name = "ti8m";

  canHandle(url: string): boolean {
    return /ti8m\.com\/(?:en|de)\/(?:career|karriere)/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const res = await safeFetch(careersUrl, { headers: { Accept: "text/html" } });
    if (!res.ok) throw new Error(`ti&m career page ${res.status} for ${employerName}`);
    return this.parseListing(await res.text());
  }

  parseListing(html: string): RawJob[] {
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    const cardRe =
      /card__full-link[^>]*href="(https:\/\/career\.ti8m\.com\/offene-stellen\/[^"]+)"[\s\S]*?card__title">([^<]+)</gi;
    let match: RegExpExecArray | null;

    while ((match = cardRe.exec(html)) !== null) {
      const url = canonicalizeUrl(match[1]);
      if (seen.has(url)) continue;
      seen.add(url);

      const title = stripHtml(match[2]);
      if (!title) continue;

      jobs.push({
        url,
        title,
        description: "",
        locationText: "Zurich",
      });
    }

    return jobs;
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
