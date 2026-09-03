import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

type AmazonJob = {
  id?: string;
  title?: string;
  job_path?: string;
  city?: string;
  country_code?: string;
  location?: string;
  description?: string;
  business_category?: string;
};

export class AmazonJobsAdapter implements JobSourceAdapter {
  readonly name = "amazon-jobs";

  canHandle(url: string): boolean {
    return /amazon\.jobs/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const url = new URL(careersUrl);
    const locQuery = url.searchParams.get("loc_query") || "Zurich, Switzerland";
    const baseQuery = url.searchParams.get("base_query") || "";
    const city = /zurich|zürich/i.test(locQuery) ? "Zurich" : (url.searchParams.get("city") || "Zurich");
    const country = /switzerland|schweiz|che/i.test(locQuery) ? "CHE" : (url.searchParams.get("country") || "CHE");
    const jobs: RawJob[] = [];

    for (let offset = 0; offset < 500; offset += 100) {
      const params = new URLSearchParams({
        base_query: baseQuery,
        city,
        country,
        offset: String(offset),
        result_limit: "100",
      });
      const apiUrl = `https://www.amazon.jobs/en/search.json?${params}`;
      const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`Amazon Jobs API ${res.status} for ${employerName}`);

      const data = (await res.json()) as { jobs?: AmazonJob[]; hits?: number };
      const batch = data.jobs || [];
      if (batch.length === 0) break;

      for (const job of batch) {
        const title = String(job.title || "").trim();
        const path = String(job.job_path || "").trim();
        if (!title || !path) continue;
        jobs.push({
          externalId: job.id,
          url: canonicalizeUrl(`https://www.amazon.jobs${path}`),
          title,
          description: stripHtml(String(job.description || "")).slice(0, 8000),
          locationText: [job.city, job.country_code].filter(Boolean).join(", ") || job.location,
          department: job.business_category,
        });
      }

      if (batch.length < 100) break;
    }

    return jobs;
  }

  async fetchJob(url: string): Promise<RawJob> {
    if (url) {
      try {
        return await fetchHtmlJob(url);
      } catch {
        /* listing already has description */
      }
    }
    return { url: canonicalizeUrl(url), title: "Untitled", description: "" };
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
