import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { parsePostedAt, safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

type TeamtailorFeedItem = {
  id?: string;
  title?: string;
  url?: string;
  content_html?: string;
  content_text?: string;
  date_published?: string;
  location?: { name?: string } | string;
};

export class TeamtailorAdapter implements JobSourceAdapter {
  readonly name = "teamtailor";

  canHandle(url: string): boolean {
    return /teamtailor\.com|careers\.doodle\.com|jobs\.tx\.group/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const origin = new URL(careersUrl).origin;
    const feedUrl = `${origin}/jobs.json`;
    const res = await safeFetch(feedUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Teamtailor feed ${res.status} for ${employerName}`);

    const data = (await res.json()) as { items?: TeamtailorFeedItem[] };
    return (data.items || [])
      .map((item) => {
        const title = String(item.title || "").trim();
        const url = String(item.url || "").trim();
        if (!title || !url) return null;
        const location =
          typeof item.location === "string" ? item.location : item.location?.name;
        return {
          externalId: item.id || url,
          url: canonicalizeUrl(url),
          title,
          description: stripHtml(item.content_html || item.content_text || "").slice(0, 8000),
          locationText: location || undefined,
          postedAt: parsePostedAt(item.date_published),
        } satisfies RawJob;
      })
      .filter((job): job is NonNullable<typeof job> => job !== null);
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
