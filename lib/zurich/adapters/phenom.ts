import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { parsePostedAt, safeFetch, filterSwitzerlandJobs } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

type PhenomPosition = {
  id?: number | string;
  name?: string;
  displayJobId?: string;
  locations?: string[];
  standardizedLocations?: string[];
  department?: string;
  positionUrl?: string;
  postedTs?: number;
  creationTs?: number;
};

export class PhenomAdapter implements JobSourceAdapter {
  readonly name = "phenom";

  canHandle(url: string): boolean {
    return (
      /apply\.careers\.microsoft\.com|\.phenompeople\.com/i.test(url) ||
      /careers\.roche\.com|careers\.cisco\.com|careers\.hpe\.com|careers\.sunrise\.ch|jobs\.kuehne-nagel\.com|careers\.siemens-healthineers\.com|careers\.dhl\.com|careers\.gevernova\.com/i.test(
        url,
      )
    );
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const { origin, domain, location } = this.parseCareersUrl(careersUrl);

    const fromPcsx = await this.discoverPcsx(origin, domain, location, employerName);
    if (fromPcsx.length > 0) return filterSwitzerlandJobs(fromPcsx, careersUrl);

    const fromWidgets = await this.discoverWidgets(origin, location);
    if (fromWidgets.length > 0) return filterSwitzerlandJobs(fromWidgets, careersUrl);

    return filterSwitzerlandJobs(await this.discoverFromHtml(careersUrl, origin), careersUrl);
  }

  private async discoverPcsx(
    origin: string,
    domain: string,
    location: string,
    employerName: string,
  ): Promise<RawJob[]> {
    const jobs: RawJob[] = [];
    for (let start = 0; start < 500; start += 50) {
      const params = new URLSearchParams({
        domain,
        query: "",
        location: location || "",
        start: String(start),
        count: "50",
      });
      const apiUrl = `${origin}/api/pcsx/search?${params}`;
      const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) {
        if (start === 0) return [];
        throw new Error(`Phenom API ${res.status} for ${employerName}`);
      }

      const data = (await res.json()) as {
        data?: { positions?: PhenomPosition[] };
        errorMsg?: string;
      };
      if (data.errorMsg && /tenant not identified/i.test(data.errorMsg)) return [];

      const batch = data.data?.positions || [];
      if (batch.length === 0) break;

      for (const pos of batch) {
        const title = String(pos.name || "").trim();
        if (!title) continue;
        const path = String(pos.positionUrl || "").trim();
        const url = path.startsWith("http") ? path : `${origin}${path}`;
        const locationText = (pos.locations || pos.standardizedLocations || []).join("; ");

        jobs.push({
          externalId: pos.displayJobId || String(pos.id || ""),
          url: canonicalizeUrl(url),
          title,
          description: [pos.department, locationText].filter(Boolean).join(" · "),
          locationText: locationText || undefined,
          department: pos.department,
          postedAt: parsePostedAt(pos.postedTs || pos.creationTs),
        });
      }

      if (batch.length < 50) break;
    }
    return jobs;
  }

  private async discoverWidgets(origin: string, location: string): Promise<RawJob[]> {
    const filterVariants: Record<string, string[]>[] = [];
    if (location) {
      filterVariants.push({ location: [location] });
      // Phenom tenants often key country separately from free-text location
      if (/switzerland|schweiz/i.test(location)) {
        filterVariants.push({ country: ["Switzerland"] });
        filterVariants.push({ country: ["CH"] });
      }
    }
    filterVariants.push({});

    for (const selectedFilters of filterVariants) {
      const jobs = await this.discoverWidgetsWithFilters(origin, selectedFilters);
      if (jobs.length > 0) return jobs;
    }
    return [];
  }

  private async discoverWidgetsWithFilters(
    origin: string,
    selectedFilters: Record<string, string[]>,
  ): Promise<RawJob[]> {
    const jobs: RawJob[] = [];
    for (let from = 0; from < 500; from += 50) {
      const res = await safeFetch(`${origin}/widgets`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          ddoKey: "refineSearch",
          from,
          size: 50,
          sortBy: "",
          selectedFilters,
        }),
      });
      if (!res.ok) return jobs;

      const data = (await res.json()) as {
        refineSearch?: { data?: { jobs?: Record<string, unknown>[] }; hits?: number };
      };
      const batch = data.refineSearch?.data?.jobs || [];
      if (batch.length === 0) break;

      for (const row of batch) {
        const title = String(row.title || row.jobTitle || "").trim();
        if (!title) continue;
        const jobId = String(row.jobId || row.jobSeqNo || row.reqId || title);
        const path = String(row.jobUrl || row.applyUrl || row.structuredDataUrl || "").trim();
        const url = path
          ? path.startsWith("http")
            ? path
            : `${origin}${path.startsWith("/") ? "" : "/"}${path}`
          : `${origin}/job/${jobId}`;
        const locationText = String(row.location || row.jobLocation || row.cityStateCountry || "").trim();
        jobs.push({
          externalId: jobId,
          url: canonicalizeUrl(url),
          title,
          description: locationText || title,
          locationText: locationText || undefined,
          postedAt: parsePostedAt(row.postedDate as string | undefined),
        });
      }

      if (batch.length < 50) break;
    }
    return jobs;
  }

  private async discoverFromHtml(careersUrl: string, origin: string): Promise<RawJob[]> {
    const res = await safeFetch(careersUrl, { headers: { Accept: "text/html" } });
    if (!res.ok) return [];
    const html = await res.text();
    const ddo = this.extractPhAppDdo(html);
    const jobsRaw =
      (ddo?.eagerLoadRefineSearch as { data?: { jobs?: Record<string, unknown>[] } } | undefined)?.data
        ?.jobs || [];
    return jobsRaw
      .map((row) => {
        const title = String(row.title || row.jobTitle || "").trim();
        const jobId = String(row.jobId || row.jobSeqNo || title);
        const path = String(row.jobUrl || row.applyUrl || "").trim();
        const url = path
          ? path.startsWith("http")
            ? path
            : `${origin}${path.startsWith("/") ? "" : "/"}${path}`
          : `${origin}/job/${jobId}`;
        const locationText = String(row.location || row.jobLocation || "").trim();
        return {
          externalId: jobId,
          url: canonicalizeUrl(url),
          title: title || "Untitled",
          description: locationText || title,
          locationText: locationText || undefined,
        } satisfies RawJob;
      })
      .filter((j) => j.title.length >= 4);
  }

  private extractPhAppDdo(html: string): Record<string, unknown> | null {
    const marker = html.match(/phApp\.ddo\s*=\s*/);
    if (!marker || marker.index == null) return null;
    let i = marker.index + marker[0].length;
    while (i < html.length && html[i] !== "{") i += 1;
    let depth = 0;
    for (let j = i; j < html.length; j += 1) {
      if (html[j] === "{") depth += 1;
      else if (html[j] === "}") {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(i, j + 1)) as Record<string, unknown>;
          } catch {
            return null;
          }
        }
      }
    }
    return null;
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

  private parseCareersUrl(careersUrl: string): { origin: string; domain: string; location: string } {
    const url = new URL(careersUrl);
    const origin = url.origin;
    const domain = url.searchParams.get("domain") || url.hostname.replace(/^apply\.careers\./, "").replace(/^www\./, "");
    const location = url.searchParams.get("location") || "Zurich, Switzerland";
    return { origin, domain, location };
  }
}
