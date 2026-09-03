import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { parsePostedAt, safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

type RecruiteeOffer = {
  id?: number;
  slug?: string;
  title?: string;
  careers_url?: string;
  city?: string;
  country?: string;
  location?: string;
  published_at?: string;
  translations?: Record<string, { description?: string; title?: string }>;
};

export class RecruiteeAdapter implements JobSourceAdapter {
  readonly name = "recruitee";

  canHandle(url: string): boolean {
    return /recruitee\.com/i.test(url) || /apply\.ergon\.ch/i.test(url);
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const origin = new URL(careersUrl).origin;
    const apiUrl = `${origin}/api/offers/`;
    const res = await safeFetch(apiUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Recruitee API ${res.status} for ${employerName}`);

    const data = (await res.json()) as { offers?: RecruiteeOffer[] };
    return (data.offers || []).map((offer) => {
      const translation = offer.translations?.de || offer.translations?.en;
      const description = stripHtml(translation?.description || "").slice(0, 8000);
      const locationText = [offer.city, offer.country].filter(Boolean).join(", ") || offer.location;

      return {
        externalId: offer.id ? String(offer.id) : offer.slug,
        url: canonicalizeUrl(
          offer.careers_url || (offer.slug ? `${origin}/o/${offer.slug}` : careersUrl),
        ),
        title: offer.title || translation?.title || "Untitled",
        description,
        locationText,
        postedAt: parsePostedAt(offer.published_at),
      };
    });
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
