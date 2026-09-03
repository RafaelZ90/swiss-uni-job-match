import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

type AshbyJob = {
  id?: string;
  title?: string;
  jobUrl?: string;
  location?: string;
  isRemote?: boolean;
  workplaceType?: string;
  descriptionHtml?: string;
  isListed?: boolean;
};

export class AshbyAdapter implements JobSourceAdapter {
  readonly name = "ashby";

  canHandle(url: string): boolean {
    return /ashbyhq\.com/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const board = this.extractBoardSlug(careersUrl);
    if (!board) throw new Error(`Cannot extract Ashby board slug for ${employerName}`);

    const apiUrl = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}`;
    const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Ashby API ${res.status} for ${employerName}`);

    const data = (await res.json()) as { jobs?: AshbyJob[] };
    return (data.jobs || [])
      .filter((job) => job.isListed !== false)
      .map((job) => ({
        externalId: job.id,
        url: canonicalizeUrl(String(job.jobUrl || "")),
        title: String(job.title || "Untitled").trim(),
        description: stripHtml(String(job.descriptionHtml || "")).slice(0, 8000),
        locationText: String(job.location || "").trim() || undefined,
        remoteType: job.isRemote ? ("remote" as const) : undefined,
      }))
      .filter((job) => job.url && job.title);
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

  extractBoardSlug(careersUrl: string): string | null {
    const fromHost = careersUrl.match(/jobs\.ashbyhq\.com\/([^/?#]+)/i)?.[1];
    if (fromHost) return fromHost;
    const fromApi = careersUrl.match(/job-board\/([^/?#]+)/i)?.[1];
    return fromApi || null;
  }
}
