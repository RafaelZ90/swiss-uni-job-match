import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";
import * as cheerio from "cheerio";

type PersonioJob = {
  id?: number;
  name?: string;
  office?: string;
  offices?: string[];
  schedule?: string;
  department?: string;
  employment_type?: string;
};

export class PersonioAdapter implements JobSourceAdapter {
  readonly name = "personio";

  canHandle(url: string): boolean {
    return /\.jobs\.personio\.(com|de)/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const base = this.extractBaseUrl(careersUrl);
    if (!base) throw new Error(`Cannot extract Personio host for ${employerName}`);

    const lang = careersUrl.includes("language=de") ? "de" : "en";
    const xmlJobs = await this.discoverXml(base, lang, employerName);
    if (xmlJobs.length) return xmlJobs;

    const apiUrl = `${base}/search.json`;
    const res = await this.fetchPersonioJson(apiUrl, employerName);

    const rows = (await res.json()) as PersonioJob[];
    return (Array.isArray(rows) ? rows : []).map((job) => {
      const title = String(job.name || "").trim();
      const id = job.id;
      const locationText = job.office || (job.offices || []).join(", ") || undefined;
      return {
        externalId: id ? String(id) : title,
        url: canonicalizeUrl(id ? `${base}/job/${id}?language=${lang}` : careersUrl),
        title: title || "Untitled",
        description: [job.department, job.employment_type, job.schedule].filter(Boolean).join(" · "),
        locationText,
        employmentType: /part-time/i.test(String(job.schedule))
          ? ("part_time" as const)
          : /full-time/i.test(String(job.schedule))
            ? ("full_time" as const)
            : undefined,
      };
    });
  }

  async fetchJob(url: string): Promise<RawJob> {
    return fetchHtmlJob(url);
  }

  private async discoverXml(base: string, lang: string, employerName: string): Promise<RawJob[]> {
    const xmlUrl = `${base}/xml?language=${lang}`;
    try {
      const res = await safeFetch(xmlUrl, { headers: { Accept: "application/xml, text/xml, */*" } });
      if (!res.ok) return [];
      const xml = await res.text();
      const $ = cheerio.load(xml, { xml: true });
      const jobs: RawJob[] = [];
      $("position").each((_, el) => {
        const id = $(el).find("id").first().text().trim();
        const title = $(el).find("name").first().text().trim();
        if (!title) return;
        const office = $(el).find("office").first().text().trim();
        const parts: string[] = [];
        $(el)
          .find("jobDescription")
          .each((__, d) => {
            const heading = $(d).find("name").first().text().trim();
            const value = stripHtml($(d).find("value").first().text());
            if (value) parts.push(heading ? `${heading}\n${value}` : value);
          });
        jobs.push({
          externalId: id || title,
          url: canonicalizeUrl(id ? `${base}/job/${id}?language=${lang}` : `${base}`),
          title,
          description: parts.join("\n\n").slice(0, 16_000),
          locationText: office || undefined,
        });
      });
      return jobs;
    } catch (e) {
      console.warn(`[personio] XML listing failed for ${employerName}:`, e instanceof Error ? e.message : e);
      return [];
    }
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

  private async fetchPersonioJson(apiUrl: string, employerName: string): Promise<Response> {
    const maxAttempts = 4;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
      if (res.status !== 429 || attempt === maxAttempts - 1) {
        if (!res.ok) throw new Error(`Personio API ${res.status} for ${employerName}`);
        return res;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
    throw new Error(`Personio API failed for ${employerName}`);
  }

  extractBaseUrl(careersUrl: string): string | null {
    try {
      const url = new URL(careersUrl);
      if (!/\.jobs\.personio\.(com|de)$/i.test(url.hostname)) return null;
      return `${url.protocol}//${url.hostname}`;
    } catch {
      return null;
    }
  }
}
