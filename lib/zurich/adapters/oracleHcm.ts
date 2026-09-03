import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { parsePostedAt, safeFetch } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

type OracleRequisition = {
  Id?: string | number;
  Title?: string;
  PostedDate?: string;
  PrimaryLocation?: string;
  PrimaryLocationCountry?: string;
  JobFamily?: string;
  ExternalQualUrl?: string;
};

export class OracleHcmAdapter implements JobSourceAdapter {
  readonly name = "oracle-hcm";

  canHandle(url: string): boolean {
    return /elca-careers\.com|fa\.[a-z0-9.-]+\.oraclecloud\.com|hcmUI\/CandidateExperience/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const { apiBase, siteNumber, careersOrigin } = await this.resolveEndpoints(careersUrl);
    const locationHint = this.extractLocationHint(careersUrl);
    const jobs: RawJob[] = [];
    const limit = 25;
    const maxScan = locationHint ? 1500 : 500;

    for (let offset = 0; offset < maxScan; offset += limit) {
      const finder = `findReqs;siteNumber=${siteNumber},limit=${limit},offset=${offset}`;
      const apiUrl = `${apiBase}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList&finder=${encodeURIComponent(finder)}`;
      const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`Oracle HCM API ${res.status} for ${employerName}`);

      const data = (await res.json()) as {
        items?: { TotalJobsCount?: number; requisitionList?: OracleRequisition[] }[];
      };
      const item = data.items?.[0];
      const batch = item?.requisitionList || [];
      if (batch.length === 0) break;

      for (const req of batch) {
        const title = String(req.Title || "").trim();
        const id = req.Id != null ? String(req.Id) : "";
        if (!title || !id) continue;
        const locationText = req.PrimaryLocation || req.PrimaryLocationCountry || undefined;
        if (locationHint && locationText && !this.locationMatches(locationText, locationHint)) {
          continue;
        }
        const detailPath = `/hcmUI/CandidateExperience/en/sites/${siteNumber}/job/${id}`;
        jobs.push({
          externalId: id,
          url: canonicalizeUrl(
            req.ExternalQualUrl || `${careersOrigin}${detailPath}`,
          ),
          title,
          description: [req.JobFamily, locationText].filter(Boolean).join(" · "),
          locationText,
          department: req.JobFamily,
          postedAt: parsePostedAt(req.PostedDate),
        });
      }

      if (batch.length < limit) break;
      if (item?.TotalJobsCount != null && offset + batch.length >= item.TotalJobsCount) break;
      if (jobs.length >= (locationHint ? 80 : 200)) break;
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

  private async resolveEndpoints(careersUrl: string): Promise<{
    apiBase: string;
    siteNumber: string;
    careersOrigin: string;
  }> {
    if (/hcmUI\/CandidateExperience/i.test(careersUrl) || /fa\.[a-z0-9.-]+\.oraclecloud\.com/i.test(careersUrl)) {
      const u = new URL(careersUrl);
      const site = careersUrl.match(/sites\/([^/?#]+)/i)?.[1] || "CX_1";
      return { apiBase: u.origin, siteNumber: site, careersOrigin: u.origin };
    }

    const res = await safeFetch(careersUrl, { headers: { Accept: "text/html" } });
    if (!res.ok) throw new Error(`Oracle HCM page ${res.status}`);
    const html = await res.text();
    const host =
      html.match(/https:\/\/([a-z0-9.-]+\.fa\.[a-z0-9.-]+\.oraclecloud\.com)/i)?.[1] ||
      html.match(/https:\/\/([a-z0-9.-]+\.fa\.ocs\.oraclecloud\.com)/i)?.[1];
    const site = html.match(/siteNumber=([A-Za-z0-9_]+)/i)?.[1] || "CX_1";
    if (!host) throw new Error("Cannot resolve Oracle HCM host");
    return {
      apiBase: `https://${host}`,
      siteNumber: site,
      careersOrigin: new URL(careersUrl).origin,
    };
  }

  private extractLocationHint(careersUrl: string): string | undefined {
    try {
      const loc = new URL(careersUrl).searchParams.get("location");
      return loc?.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  private locationMatches(locationText: string, hint: string): boolean {
    const loc = locationText.toLowerCase();
    if (/switzerland|schweiz/i.test(hint) && /\b(ch|switzerland|schweiz|suisse|svizzera)\b/i.test(loc)) {
      return true;
    }
    const parts = hint
      .toLowerCase()
      .split(/[,/]/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3);
    if (parts.length === 0) return true;
    // Match if any meaningful token appears (e.g. Zurich or Switzerland)
    return parts.some((p) => loc.includes(p));
  }
}
