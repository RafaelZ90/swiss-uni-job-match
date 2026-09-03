import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

export class SuccessFactorsAdapter implements JobSourceAdapter {
  readonly name = "successfactors";

  canHandle(url: string): boolean {
    return (
      /jobs\.partnersgroup\.com|careers\.(swissre|zurich)\.com|careers\.ey\.com|careers\.stadlerrail\.com|jobs\.mt\.com|jobs\.sonova\.com|jobs\.kistler\.com|jobs\.sap\.com|job\.schindler\.com|job\.post\.ch|jobs\.siemens\.com|jobs\.coop\.ch|jobs\.postfinance\.ch|jobs\.suva\.ch|jobs\.mobiliar\.ch|careers\.lukb\.ch|careers\.endress\.com|successfactors\.(eu|com)/i.test(
        url,
      ) || /\/search-jobs/i.test(url)
    );
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const origin = this.extractOrigin(careersUrl);
    const candidates = this.candidateSearchUrls(careersUrl, origin);
    let lastError: Error | undefined;

    for (const searchUrl of candidates) {
      try {
        const jobs = await this.paginateSearch(searchUrl, origin, employerName);
        if (jobs.length > 0) return jobs;
      } catch (e) {
        lastError = e instanceof Error ? e : new Error(String(e));
      }
    }

    if (lastError && candidates.length === 1) throw lastError;
    return [];
  }

  private async paginateSearch(searchUrl: string, origin: string, employerName: string): Promise<RawJob[]> {
    const jobs: RawJob[] = [];
    const seen = new Set<string>();

    for (let startRow = 0; startRow < 500; startRow += 25) {
      const pageUrl = `${searchUrl}${searchUrl.includes("?") ? "&" : "?"}startrow=${startRow}`;
      const res = await safeFetch(pageUrl, { headers: { Accept: "text/html" } });
      if (!res.ok) throw new Error(`SuccessFactors search ${res.status} for ${employerName}`);

      const batch = this.parseSearchPage(await res.text(), origin);
      if (batch.length === 0) break;

      let added = 0;
      for (const job of batch) {
        if (seen.has(job.url)) continue;
        seen.add(job.url);
        jobs.push(job);
        added++;
      }
      if (added === 0) break;
    }

    return jobs;
  }

  parseSearchPage(html: string, origin: string): RawJob[] {
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    // Classic J2W: /job/{Location-Title}/{id}
    // Locale / EY / MT variants: /en/job/..., /ey/job/..., /en/job/{city}/{slug}/{org}/{id}
    const linkRe =
      /<a[^>]+href="((?:https?:\/\/[^"/]+)?(?:\/(?:ey|[a-z]{2}(?:-[a-z]{2})?))?\/job\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;

    while ((match = linkRe.exec(html)) !== null) {
      const rawHref = match[1];
      const title = stripHtml(match[2]).replace(/\s+/g, " ").trim();
      if (!title || title.length < 4) continue;

      let url: string;
      try {
        url = canonicalizeUrl(new URL(rawHref, origin).toString());
      } catch {
        continue;
      }
      if (seen.has(url)) continue;
      seen.add(url);

      const parts = new URL(url).pathname.split("/").filter(Boolean);
      // /job/{Location-Title}/{numericId}/ or /en/job/{city}/{slug}/{org}/{id}
      const numericId = [...parts].reverse().find((p) => /^\d{6,}$/.test(p));
      const jobIdx = parts.findIndex((p) => p.toLowerCase() === "job");
      const locationFromPath = decodeURIComponent(parts[jobIdx + 1] || "").replace(/-/g, " ");
      jobs.push({
        externalId: numericId || parts[parts.length - 1] || undefined,
        url,
        title,
        description: "",
        locationText: locationFromPath.split(" ")[0] || undefined,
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

  extractOrigin(careersUrl: string): string {
    return new URL(careersUrl).origin;
  }

  buildSearchUrl(careersUrl: string, origin: string): string {
    if (/\/search/i.test(careersUrl)) return careersUrl;
    if (/search-jobs/i.test(careersUrl)) return careersUrl;
    return `${origin}/search/?q=&locationsearch=&sortColumn=referencedate&sortDirection=desc`;
  }

  candidateSearchUrls(careersUrl: string, origin: string): string[] {
    const location = this.extractLocationHint(careersUrl) || "Switzerland";
    const encoded = encodeURIComponent(location);
    const urls = [careersUrl];
    urls.push(`${origin}/search/?q=&locationsearch=${encoded}&sortColumn=referencedate&sortDirection=desc`);
    if (/search-jobs/i.test(careersUrl) || /jobs\.mt\.com|job\.schindler\.com|job\.post\.ch|jobs\.kistler\.com/i.test(origin)) {
      urls.push(`${origin}/en/search-jobs/in/switzerland`);
      urls.push(`${origin}/en/search-jobs?keywords=&location=${encoded}`);
      urls.push(`${origin}/search-jobs/in/switzerland`);
    }
    return [...new Set(urls)];
  }

  extractLocationHint(careersUrl: string): string | undefined {
    try {
      const url = new URL(careersUrl);
      return (
        url.searchParams.get("locationsearch") ||
        url.searchParams.get("location") ||
        url.searchParams.get("q") ||
        undefined
      );
    } catch {
      return undefined;
    }
  }
}
