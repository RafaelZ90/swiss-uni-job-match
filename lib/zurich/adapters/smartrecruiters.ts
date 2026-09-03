import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { parsePostedAt, safeFetch, stripHtml } from "./shared";

type SmartRecruitersPosting = {
  id?: string;
  uuid?: string;
  name?: string;
  refNumber?: string;
  releasedDate?: string;
  postingUrl?: string;
  location?: { city?: string; country?: string; fullLocation?: string };
};

export class SmartRecruitersAdapter implements JobSourceAdapter {
  readonly name = "smartrecruiters";

  canHandle(url: string): boolean {
    return /smartrecruiters\.com/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const company = this.extractCompany(careersUrl);
    if (!company) throw new Error(`Cannot extract SmartRecruiters company for ${employerName}`);

    const jobs: RawJob[] = [];
    for (let page = 0; page < 15; page++) {
      const apiUrl = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings?page=${page}&pageSize=100`;
      const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`SmartRecruiters API ${res.status} for ${employerName}`);

      const data = (await res.json()) as { content?: SmartRecruitersPosting[] };
      const batch = data.content || [];
      if (batch.length === 0) break;

      for (const posting of batch) {
        const title = String(posting.name || "").trim();
        if (!title) continue;

        const url = await this.resolvePostingUrl(company, posting);
        const locationText =
          posting.location?.fullLocation ||
          [posting.location?.city, posting.location?.country].filter(Boolean).join(", ");

        jobs.push({
          externalId: posting.refNumber || posting.uuid || posting.id,
          url: canonicalizeUrl(url),
          title,
          description: "",
          locationText: locationText || undefined,
          postedAt: parsePostedAt(posting.releasedDate),
        });
      }

      if (batch.length < 100) break;
    }

    return jobs;
  }

  async fetchJob(url: string): Promise<RawJob> {
    const company = this.extractCompany(url);
    const last = url.split("/").filter(Boolean).pop() || "";
    const uuid = last.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];

    if (company && uuid) {
      const apiUrl = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings/${encodeURIComponent(uuid)}`;
      const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const data = (await res.json()) as {
          name?: string;
          postingUrl?: string;
          location?: { fullLocation?: string };
          jobAd?: { sections?: Record<string, { text?: string }> };
        };
        const sections = data.jobAd?.sections || {};
        const description = stripHtml(
          [sections.jobDescription?.text, sections.qualifications?.text, sections.additionalInformation?.text]
            .filter(Boolean)
            .join("\n\n"),
        );
        if (description.length >= 80) {
          return {
            url: canonicalizeUrl(data.postingUrl || url),
            title: data.name || "Untitled",
            description: description.slice(0, 16_000),
            locationText: data.location?.fullLocation,
          };
        }
      }
    }

    const { fetchHtmlJob } = await import("../htmlExtract");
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

  extractCompany(careersUrl: string): string | null {
    const fromPath = careersUrl.match(/smartrecruiters\.com\/([^/?#]+)/i)?.[1];
    if (fromPath && fromPath.toLowerCase() !== "v1") return fromPath;
    return null;
  }

  private slugify(title: string): string {
    return title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  private async resolvePostingUrl(company: string, posting: SmartRecruitersPosting): Promise<string> {
    if (posting.postingUrl) return posting.postingUrl;
    if (posting.uuid) {
      const detailUrl = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings/${encodeURIComponent(posting.uuid)}`;
      const res = await safeFetch(detailUrl, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const detail = (await res.json()) as SmartRecruitersPosting;
        if (detail.postingUrl) return detail.postingUrl;
      }
    }
    const title = String(posting.name || "job");
    const id = posting.id || posting.uuid || this.slugify(title);
    return `https://jobs.smartrecruiters.com/${company}/${id}-${this.slugify(title)}`;
  }
}
