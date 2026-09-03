import * as cheerio from "cheerio";
import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

export class SalesforceRecruitAdapter implements JobSourceAdapter {
  readonly name = "salesforce-recruit";

  canHandle(url: string): boolean {
    return /salesforce-sites\.com\/recruit/i.test(url) || /fRecruit__ApplyJobList/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const res = await safeFetch(careersUrl);
    if (!res.ok) throw new Error(`Salesforce Recruit fetch ${res.status} for ${employerName}`);
    const html = await res.text();
    return this.parseListing(html, careersUrl);
  }

  parseListing(html: string, baseUrl: string): RawJob[] {
    const $ = cheerio.load(html);
    const out = new Map<string, RawJob>();

    $('a[href*="fRecruit__ApplyJob?vacancyNo="]').each((_, el) => {
      const href = String($(el).attr("href") || "").trim();
      const title = stripHtml($(el).text()).replace(/\s+/g, " ").trim();
      if (!href || title.length < 4) return;

      let url: string;
      try {
        url = canonicalizeUrl(new URL(href, baseUrl).toString());
      } catch {
        return;
      }

      const vacancyNo = url.match(/vacancyNo=([^&]+)/i)?.[1];
      if (!vacancyNo) return;

      const row = $(el).closest("tr");
      const cells = row.find("td.dataCell span span").map((__, c) => stripHtml($(c).text()).trim()).get();
      const locationText = cells.length >= 2 ? `${cells[1]}${cells[0] ? `, ${cells[0]}` : ""}` : undefined;

      out.set(vacancyNo, {
        externalId: vacancyNo,
        url,
        title,
        description: "",
        locationText,
      });
    });

    return Array.from(out.values());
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
