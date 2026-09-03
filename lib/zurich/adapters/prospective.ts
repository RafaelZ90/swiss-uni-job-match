import type { HealthCheckResult, JobSourceAdapter, RawJob } from "../types";
import { canonicalizeUrl } from "../urlCanonicalize";
import { parsePostedAt, safeFetch, stripHtml } from "./shared";
import { fetchHtmlJob } from "../htmlExtract";

const PROSPECTIVE_API = "https://ohws.prospective.ch/public/v1/medium";

export class ProspectiveAdapter implements JobSourceAdapter {
  readonly name = "prospective";

  canHandle(url: string): boolean {
    return (
      /prospective\.ch/i.test(url) ||
      /jobs\.pwc\.ch/i.test(url) ||
      /jobs\.raiffeisen\.ch/i.test(url) ||
      /jobs\.helvetia\.com/i.test(url) ||
      /jobs\.uzh\.ch/i.test(url) ||
      /zhaw\.ch\/(?:en|de)\/jobs/i.test(url) ||
      /careercenter\/\d+/i.test(url)
    );
  }

  async discover(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const mediumId = await this.resolveMediumId(careersUrl);
    if (mediumId) {
      try {
        const fromApi = await this.discoverViaMediumApi(careersUrl, employerName, mediumId);
        if (fromApi.length > 0) return fromApi;
      } catch {
        /* careercenter IDs are not always valid medium IDs — fall back to HTML */
      }
    }

    const fromHtml = await this.discoverViaHtml(careersUrl, employerName);
    if (fromHtml.length > 0) return fromHtml;

    // Empty listing is not a hard failure — caller may still mark healthy with 0 jobs
    return [];
  }

  private async discoverViaMediumApi(
    careersUrl: string,
    employerName: string,
    mediumId: string,
  ): Promise<RawJob[]> {
    const origin = (() => {
      try {
        return new URL(careersUrl).origin;
      } catch {
        return "https://jobs.pwc.ch";
      }
    })();

    const jobs: RawJob[] = [];
    const limit = 100;
    let offset = 0;
    let total = Infinity;

    while (offset < total && jobs.length < 500) {
      const apiUrl = `${PROSPECTIVE_API}/${encodeURIComponent(mediumId)}/jobs?lang=en&offset=${offset}&limit=${limit}`;
      const res = await safeFetch(apiUrl, {
        headers: {
          Accept: "application/json",
          Referer: careersUrl,
          Origin: origin,
        },
      });
      if (!res.ok) throw new Error(`Prospective API ${res.status} for ${employerName}`);

      const data = (await res.json()) as { total?: number; jobs?: Record<string, unknown>[] };
      total = data.total ?? 0;
      const batch = data.jobs || [];
      if (batch.length === 0) break;

      for (const row of batch) {
        const title = String(row.title || "").trim();
        const links =
          row.links && typeof row.links === "object" ? (row.links as Record<string, unknown>) : {};
        const url = String(links.directlink || links.url || "").trim();
        if (!title || !url) continue;

        const szas =
          row.szas && typeof row.szas === "object" ? (row.szas as Record<string, unknown>) : {};
        const description = stripHtml(
          [szas.sza_tasks, szas.sza_requirements, szas.sza_profile, szas.sza_introduction]
            .filter(Boolean)
            .map(String)
            .join("\n\n"),
        ).slice(0, 8000);
        const locationText = [szas["sza_location.city"], szas["sza_location.country"]]
          .filter(Boolean)
          .map(String)
          .join(", ");

        jobs.push({
          externalId: String(row.id || row.viewkey || url),
          url: canonicalizeUrl(url),
          title,
          description,
          locationText: locationText || undefined,
          postedAt: parsePostedAt(row.start_date as string | undefined),
        });
      }

      offset += batch.length;
      if (batch.length < limit) break;
    }

    return jobs;
  }

  private async discoverViaHtml(careersUrl: string, employerName: string): Promise<RawJob[]> {
    const res = await safeFetch(careersUrl, { headers: { Accept: "text/html" } });
    if (!res.ok) throw new Error(`Prospective HTML fetch ${res.status} for ${employerName}`);
    const html = await res.text();
    const jobs: RawJob[] = [];
    const seen = new Set<string>();

    const linkRe =
      /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(html)) !== null) {
      const href = m[1];
      if (!/\/(?:offene-stellen|job-vacancies)\/[a-z0-9-]+/i.test(href)) continue;
      const title = stripHtml(m[2]).replace(/\s+/g, " ").trim();
      if (!title || title.length < 8 || title.length > 220) continue;
      let url: string;
      try {
        url = canonicalizeUrl(new URL(href, careersUrl).toString());
      } catch {
        continue;
      }
      if (seen.has(url)) continue;
      seen.add(url);
      jobs.push({
        url,
        title,
        description: "",
        locationText: "Switzerland",
      });
    }

    return jobs;
  }

  async fetchJob(url: string): Promise<RawJob> {
    if (url) {
      try {
        return await fetchHtmlJob(url);
      } catch {
        /* listing payload often already includes description */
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

  private async resolveMediumId(careersUrl: string): Promise<string | null> {
    const fromUrl = careersUrl.match(/(?:careercenter|medium)\/(\d+)/i)?.[1];
    if (fromUrl) return fromUrl;

    const res = await safeFetch(careersUrl, { headers: { Accept: "text/html" } });
    if (!res.ok) return null;
    const html = await res.text();
    return html.match(/careercenter\/(\d+)/i)?.[1] ?? null;
  }
}
