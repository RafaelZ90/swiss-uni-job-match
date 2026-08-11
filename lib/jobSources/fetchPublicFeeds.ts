import { normalizeGeoLocation, slugTokenToDisplayName } from "../jobFieldHelpers";
import type { JobRecord } from "../types";

export type JobDraft = Omit<JobRecord, "id" | "addedAt">;

const UA = "JobMatchApp/1.0 (personal job search; +https://example.invalid)";

async function fetchJson<T>(url: string, timeoutMs = 25_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type RemotiveResp = {
  jobs?: {
    id?: number;
    url?: string;
    title?: string;
    company_name?: string;
    description?: string;
  }[];
};

export async function fetchRemotiveSearches(searches: string[]): Promise<{ drafts: JobDraft[]; errors: string[] }> {
  const drafts: JobDraft[] = [];
  const errors: string[] = [];
  for (const q of searches) {
    const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(q)}`;
    try {
      const data = await fetchJson<RemotiveResp>(url);
      const jobs = data.jobs ?? [];
      for (const j of jobs.slice(0, 45)) {
        if (!j?.title || !j?.url) continue;
        drafts.push({
          title: String(j.title),
          company: String(j.company_name || "—"),
          url: String(j.url),
          description: stripHtml(String(j.description || "")).slice(0, 12_000),
          source: `remotive:${q}`,
        });
      }
    } catch (e) {
      errors.push(`remotive "${q}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { drafts, errors };
}

type ArbeitnowResp = {
  data?: {
    title?: string;
    company_name?: string;
    description?: string;
    url?: string;
    slug?: string;
    remote?: boolean;
    tags?: string[];
  }[];
};

export async function fetchArbeitnowPage(): Promise<{ drafts: JobDraft[]; errors: string[] }> {
  const errors: string[] = [];
  try {
    const data = await fetchJson<ArbeitnowResp>("https://api.arbeitnow.com/api/job-board-api");
    const rows = data.data ?? [];
    const drafts: JobDraft[] = [];
    for (const j of rows.slice(0, 80)) {
      const title = String(j.title || "").trim();
      const url = String(j.url || "").trim();
      if (!title || !url) continue;
      const tags = Array.isArray(j.tags) ? j.tags.join(", ") : "";
      const desc = [String(j.description || "").trim(), j.remote ? "Remote: yes" : "", tags ? `Tags: ${tags}` : ""]
        .filter(Boolean)
        .join("\n\n");
      drafts.push({
        title,
        company: String(j.company_name || "—"),
        url,
        description: desc.slice(0, 12_000),
        source: "arbeitnow",
      });
    }
    return { drafts, errors };
  } catch (e) {
    errors.push(`arbeitnow: ${e instanceof Error ? e.message : String(e)}`);
    return { drafts: [], errors };
  }
}

type GreenhouseResp = {
  jobs?: {
    id?: number;
    title?: string;
    absolute_url?: string;
    content?: string;
    location?: unknown;
  }[];
};

export async function fetchGreenhouseBoards(tokens: string[]): Promise<{ drafts: JobDraft[]; errors: string[] }> {
  const drafts: JobDraft[] = [];
  const errors: string[] = [];
  for (const token of tokens) {
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`;
    try {
      const data = await fetchJson<GreenhouseResp>(url);
      const jobs = data.jobs ?? [];
      for (const j of jobs) {
        if (!j?.title || !j?.absolute_url) continue;
        const jid = j.id != null ? String(j.id) : "";
        const loc = normalizeGeoLocation(j.location);
        drafts.push({
          title: String(j.title),
          company: slugTokenToDisplayName(token),
          url: String(j.absolute_url),
          description: stripHtml(String(j.content || "")).slice(0, 12_000),
          source: "greenhouse",
          externalId: jid ? `${token}:${jid}` : undefined,
          location: loc,
        });
      }
    } catch (e) {
      errors.push(`greenhouse "${token}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { drafts, errors };
}

type LeverPosting = {
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  categories?: { team?: string; location?: string; commitment?: string };
};

export async function fetchLeverCompanies(slugs: string[]): Promise<{ drafts: JobDraft[]; errors: string[] }> {
  const drafts: JobDraft[] = [];
  const errors: string[] = [];
  for (const slug of slugs) {
    const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
    try {
      /** Large boards (e.g. ecosystem companies) can exceed the default 25s JSON timeout. */
      const data = await fetchJson<LeverPosting[]>(url, 75_000);
      if (!Array.isArray(data)) throw new Error("unexpected shape");
      for (const p of data) {
        const title = String(p.text || "").trim();
        const jobUrl = String(p.hostedUrl || p.applyUrl || "").trim();
        if (!title || !jobUrl) continue;
        const cat = p.categories || {};
        const bits = [
          String(p.descriptionPlain || "").trim(),
          cat.team ? `Team: ${cat.team}` : "",
          cat.location ? `Location: ${cat.location}` : "",
          cat.commitment ? `Commitment: ${cat.commitment}` : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        const lid = p.id != null ? String(p.id) : "";
        drafts.push({
          title,
          company: slugTokenToDisplayName(slug),
          url: jobUrl,
          description: bits.slice(0, 12_000),
          source: "lever",
          externalId: lid ? `${slug}:${lid}` : undefined,
          location: cat.location?.trim() || undefined,
        });
      }
    } catch (e) {
      errors.push(`lever "${slug}": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { drafts, errors };
}

export function dedupeDraftsByUrl(drafts: JobDraft[]): JobDraft[] {
  const seen = new Set<string>();
  const out: JobDraft[] = [];
  for (const d of drafts) {
    const u = d.url.trim().toLowerCase();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(d);
  }
  return out;
}
