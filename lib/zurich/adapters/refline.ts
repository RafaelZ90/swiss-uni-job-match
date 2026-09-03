import * as cheerio from "cheerio";
import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

export class ReflineAdapter implements JobSourceAdapter {
  readonly name = "refline";

  canHandle(url: string): boolean {
    return /apply\.refline\.ch/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const res = await safeFetch(careersUrl);
    if (!res.ok) throw new Error(`Refline fetch ${res.status} for ${employerName}`);
    const html = await res.text();
    return this.parseListing(html, careersUrl);
  }

  parseListing(html: string, baseUrl: string): RawJob[] {
    const $ = cheerio.load(html);
    const out = new Map<string, RawJob>();

    $("a[href]").each((_, el) => {
      const href = String($(el).attr("href") || "").trim();
      if (!href) return;

      let url: string;
      try {
        url = canonicalizeUrl(new URL(href, baseUrl).toString());
      } catch {
        return;
      }

      if (!/apply\.refline\.ch/i.test(url)) return;
      if (!/\/\d{5,}\/\d+\/pub\/\d+/i.test(url)) return;

      const title = stripHtml($(el).text()).replace(/\s+/g, " ").trim();
      if (title.length < 8 || title.length > 220) return;
      if (/^(suche|search|home|login|weiter|more)$/i.test(title)) return;

      const key = url.split("#")[0].toLowerCase();
      if (out.has(key)) return;

      out.set(key, {
        externalId: key.match(/\/(\d+)\/pub\//)?.[1],
        url: url.split("#")[0],
        title,
        description: "",
        locationText: "Switzerland",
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
