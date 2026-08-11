"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ExcludedJobEntry, JobRecord, JobSourcesConfigV1 } from "@/lib/types";
import type { JobSourceMethod, JobSourceSection } from "@/lib/jobSources/sourcesManifest";

type ProfilePartInfo = { id: string; label: string; addedAt: string; charCount: number };

type JobsMeta = { stored: number; visible: number; excluded: number };

type FetchResult = {
  ok?: boolean;
  imported?: number;
  rawFetched?: number;
  droppedByTitleFilter?: number;
  byFamily?: Record<string, number>;
  perSource?: { id: string; name: string; count: number }[];
  errors?: string[];
  notes?: string[];
};

type SortKey =
  | "fitScore"
  | "title"
  | "company"
  | "location"
  | "firstFetchedAt"
  | "postedAt";

const JOB_TABLE_FILTER_KEYS = [
  "fitScore",
  "title",
  "company",
  "location",
  "url",
  "postedAt",
] as const;

type JobTableFilterKey = (typeof JOB_TABLE_FILTER_KEYS)[number];

const INITIAL_JOB_FILTERS = JOB_TABLE_FILTER_KEYS.reduce(
  (acc, k) => {
    acc[k] = "";
    return acc;
  },
  {} as Record<JobTableFilterKey, string>,
);

const JOB_FILTER_LABELS: Record<JobTableFilterKey, string> = {
  fitScore: "Fit (0–100)",
  title: "Title",
  company: "Company",
  location: "Location",
  url: "Apply URL",
  postedAt: "Posted",
};

/** Total extracted characters below this show a “low signal” readiness state. */
const PROFILE_WEAK_CHARS_THRESHOLD = 280;

const PROFILE_READINESS_COPY = {
  empty:
    "No CV loaded yet. Upload a PDF or TXT so the app has text to score jobs against your experience.",
  weak:
    "Low signal: very little text was extracted. Try another file or a plain-text export so fit scores are meaningful.",
  ready:
    "Ready for matching: enough CV text is loaded. Use the summary below to confirm the app “sees” you correctly.",
} as const;

type ProfileReadiness = keyof typeof PROFILE_READINESS_COPY;

/** Columns: Fit, Title, Company, Location, Apply, Actions, Fetched, Posted. */
const JOB_TABLE_COL_COUNT = 8;

const JOB_TABLE_COL_WIDTHS_KEY = "job-match-job-table-col-widths-px";

const JOB_TABLE_DEFAULT_COL_WIDTHS_PX: number[] = [56, 200, 128, 120, 68, 92, 96, 100];

const JOB_TABLE_COL_LABELS = [
  "Fit",
  "Title",
  "Company",
  "Location",
  "Apply",
  "Actions",
  "Fetched",
  "Posted",
] as const;

const JOB_COL_MIN_PX: number[] = [44, 100, 72, 72, 52, 72, 72, 72];

const JOB_COL_MAX_PX: number[] = [108, 480, 340, 280, 150, 160, 140, 200];

/** Show “New” for listings first seen within this window (after a fetch adds unseen URLs). */
const NEW_JOB_BADGE_MAX_MS = 72 * 60 * 60 * 1000;

function jobShowsNewBadge(j: JobRecord): boolean {
  const anchor = j.firstSeenAt ?? j.addedAt;
  const t = new Date(anchor).getTime();
  if (!Number.isFinite(t)) return false;
  return Date.now() - t < NEW_JOB_BADGE_MAX_MS;
}

function loadJobTableColWidths(): number[] {
  if (typeof window === "undefined") return [...JOB_TABLE_DEFAULT_COL_WIDTHS_PX];
  try {
    const raw = localStorage.getItem(JOB_TABLE_COL_WIDTHS_KEY);
    if (!raw) return [...JOB_TABLE_DEFAULT_COL_WIDTHS_PX];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== JOB_TABLE_COL_COUNT) {
      return [...JOB_TABLE_DEFAULT_COL_WIDTHS_PX];
    }
    const out: number[] = [];
    for (let i = 0; i < JOB_TABLE_COL_COUNT; i++) {
      const n = Number(parsed[i]);
      if (!Number.isFinite(n)) return [...JOB_TABLE_DEFAULT_COL_WIDTHS_PX];
      out.push(Math.min(JOB_COL_MAX_PX[i], Math.max(JOB_COL_MIN_PX[i], Math.round(n))));
    }
    return out;
  } catch {
    return [...JOB_TABLE_DEFAULT_COL_WIDTHS_PX];
  }
}

function ColResizeHandle({
  colIndex,
  label,
  onBegin,
}: {
  colIndex: number;
  label: string;
  onBegin: (e: React.MouseEvent, colIndex: number) => void;
}) {
  return (
    <span
      className="col-resize-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      onMouseDown={(e) => onBegin(e, colIndex)}
    />
  );
}

type SortDir = "asc" | "desc";

/** Display and heat-map class: scores are shown on a 0–100 fit scale. */
function fitScoreTo100(score: number | undefined): number {
  if (score == null || !Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round(score)));
}

function jobLocationDisplay(j: JobRecord): string {
  const loc = j.location?.trim();
  if (loc) return loc;
  const parts = [j.city, j.country].filter((p): p is string => Boolean(p?.trim()));
  return parts.length ? parts.join(", ") : "";
}

function jobLocationSortText(j: JobRecord): string {
  return jobLocationDisplay(j).toLowerCase();
}

/** When this URL first entered your pool (`firstSeenAt`, else legacy `addedAt`). */
function jobFirstFetchedMs(j: JobRecord): number {
  const raw = j.firstSeenAt ?? j.addedAt;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : 0;
}

function formatFirstFetchedCell(j: JobRecord): { label: string; title: string } {
  const raw = j.firstSeenAt ?? j.addedAt;
  const t = new Date(raw);
  if (!Number.isFinite(t.getTime())) return { label: "—", title: "" };
  return {
    label: t.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }),
    title: `First seen in your pool: ${raw}`,
  };
}

function fitClass(score: number | undefined): string {
  const s = fitScoreTo100(score);
  if (s >= 55) return "fit-high";
  if (s >= 22) return "fit-mid";
  return "fit-low";
}

function methodPillLabel(m: JobSourceMethod): string {
  switch (m) {
    case "json-api":
      return "API";
    case "rss":
      return "RSS";
    case "html-scrape":
      return "HTML scrape";
    case "prospective-html":
      return "Prospective";
    case "refline-html":
      return "Refline";
    default:
      return m;
  }
}

function sortValue(j: JobRecord, k: SortKey): string | number {
  switch (k) {
    case "fitScore":
      return j.fitScore ?? 0;
    case "title":
      return j.title.toLowerCase();
    case "company":
      return j.company.toLowerCase();
    case "location":
      return jobLocationSortText(j);
    case "firstFetchedAt":
      return jobFirstFetchedMs(j);
    case "postedAt":
      return (j.postedAt || "").toLowerCase();
    default:
      return "";
  }
}

function filterFieldText(j: JobRecord, key: JobTableFilterKey): string {
  switch (key) {
    case "fitScore":
      return String(j.fitScore ?? 0);
    case "title":
      return j.title;
    case "company":
      return j.company;
    case "location":
      return jobLocationDisplay(j);
    case "url":
      return j.url;
    case "postedAt":
      return j.postedAt || "";
    default:
      return "";
  }
}

function jobMatchesFilters(j: JobRecord, filters: Record<JobTableFilterKey, string>): boolean {
  const needle = (s: string) => s.trim().toLowerCase();
  for (const key of JOB_TABLE_FILTER_KEYS) {
    const q = needle(filters[key]);
    if (!q) continue;
    if (!needle(filterFieldText(j, key)).includes(q)) return false;
  }
  return true;
}

export default function HomePage() {
  const [parts, setParts] = useState<ProfilePartInfo[]>([]);
  const [totalProfileChars, setTotalProfileChars] = useState(0);
  const [profileMergedExcerpt, setProfileMergedExcerpt] = useState("");
  const cvFileInputRef = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [meta, setMeta] = useState<JobsMeta | null>(null);
  const [excluded, setExcluded] = useState<ExcludedJobEntry[]>([]);
  const [fetchInfo, setFetchInfo] = useState<FetchResult | null>(null);

  const [sortKey, setSortKey] = useState<SortKey>("fitScore");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [jobFilters, setJobFilters] = useState<Record<JobTableFilterKey, string>>(() => ({ ...INITIAL_JOB_FILTERS }));

  const [jobColWidths, setJobColWidths] = useState<number[]>(() => [...JOB_TABLE_DEFAULT_COL_WIDTHS_PX]);
  const jobColWidthsRef = useRef(jobColWidths);
  jobColWidthsRef.current = jobColWidths;

  useLayoutEffect(() => {
    setJobColWidths(loadJobTableColWidths());
  }, []);

  const beginColumnResize = useCallback((e: React.MouseEvent, colIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = jobColWidthsRef.current[colIndex];
    const min = JOB_COL_MIN_PX[colIndex];
    const max = JOB_COL_MAX_PX[colIndex];

    function onMove(moveEvent: MouseEvent) {
      const delta = moveEvent.clientX - startX;
      const next = Math.min(max, Math.max(min, Math.round(startW + delta)));
      setJobColWidths((prev) => {
        if (prev[colIndex] === next) return prev;
        const copy = [...prev];
        copy[colIndex] = next;
        jobColWidthsRef.current = copy;
        return copy;
      });
    }

    function onUp() {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      try {
        localStorage.setItem(JOB_TABLE_COL_WIDTHS_KEY, JSON.stringify(jobColWidthsRef.current));
      } catch {
        /* ignore */
      }
    }

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }, []);

  function resetJobTableColWidths() {
    const next = [...JOB_TABLE_DEFAULT_COL_WIDTHS_PX];
    setJobColWidths(next);
    jobColWidthsRef.current = next;
    try {
      localStorage.removeItem(JOB_TABLE_COL_WIDTHS_KEY);
    } catch {
      /* ignore */
    }
  }

  const jobTableStyle = useMemo(() => {
    const vars: Record<string, string> = {};
    jobColWidths.forEach((w, i) => {
      vars[`--jc${i}`] = `${w}px`;
    });
    return {
      ...vars,
      minWidth: `${jobColWidths.reduce((a, b) => a + b, 0)}px`,
    } as React.CSSProperties;
  }, [jobColWidths]);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [sourceSections, setSourceSections] = useState<JobSourceSection[] | null>(null);
  const [sourceTotalUrls, setSourceTotalUrls] = useState<number | null>(null);
  const [sourceFootnotes, setSourceFootnotes] = useState<string[]>([]);
  const [sourcesCustomized, setSourcesCustomized] = useState(false);
  const [sourcesConfig, setSourcesConfig] = useState<JobSourcesConfigV1 | null>(null);
  const [sourcesEditing, setSourcesEditing] = useState(false);
  const [draftConfig, setDraftConfig] = useState<JobSourcesConfigV1 | null>(null);

  const applySourcesPayload = useCallback((data: Record<string, unknown>) => {
    if (Array.isArray(data.sections)) setSourceSections(data.sections as JobSourceSection[]);
    if (typeof data.totalUrls === "number") setSourceTotalUrls(data.totalUrls);
    if (Array.isArray(data.footnotes)) setSourceFootnotes(data.footnotes as string[]);
    if (typeof data.customized === "boolean") setSourcesCustomized(data.customized);
    if (data.config && typeof data.config === "object") setSourcesConfig(data.config as JobSourcesConfigV1);
  }, []);

  const loadJobSources = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs/sources");
      const data = (await res.json()) as Record<string, unknown>;
      if (res.ok) applySourcesPayload(data);
    } catch {
      /* optional panel */
    }
  }, [applySourcesPayload]);

  const refresh = useCallback(async () => {
    const [pr, jr, xr, sum] = await Promise.all([
      fetch("/api/profile").then((r) => r.json()),
      fetch("/api/jobs").then((r) => r.json()),
      fetch("/api/jobs/excluded").then((r) => r.json()),
      fetch("/api/profile/summary").then((r) => r.json()),
    ]);
    setParts(pr.parts || []);
    setTotalProfileChars(pr.totalChars ?? 0);
    setProfileMergedExcerpt(typeof sum.mergedExcerpt === "string" ? sum.mergedExcerpt : "");
    setJobs(jr.jobs || []);
    setMeta(jr.meta || null);
    setExcluded(xr.excluded || []);
  }, []);

  useEffect(() => {
    void loadJobSources();
  }, [loadJobSources]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    function openDetailsFromHash() {
      const raw = window.location.hash.slice(1);
      if (raw === "job-sources") {
        const el = document.getElementById("job-sources");
        if (el instanceof HTMLDetailsElement) el.open = true;
      }
      if (raw === "hidden-jobs") {
        const el = document.getElementById("hidden-jobs");
        if (el instanceof HTMLDetailsElement) el.open = true;
      }
    }
    openDetailsFromHash();
    window.addEventListener("hashchange", openDetailsFromHash);
    return () => window.removeEventListener("hashchange", openDetailsFromHash);
  }, []);

  useEffect(() => {
    void (async () => {
      setErr(null);
      try {
        const res = await fetch("/api/profile/sync-cvs", { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || res.statusText);
        await refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "CV sync failed");
      }
    })();
  }, [refresh]);

  const displayedJobs = useMemo(() => {
    const out = jobs.filter((j) => jobMatchesFilters(j, jobFilters));
    out.sort((a, b) => {
      const va = sortValue(a, sortKey);
      const vb = sortValue(b, sortKey);
      let c = 0;
      if (typeof va === "number" && typeof vb === "number") {
        c = va - vb;
      } else {
        c = String(va).localeCompare(String(vb), undefined, { sensitivity: "base" });
      }
      const primary = sortDir === "asc" ? c : -c;
      if (primary !== 0) return primary;
      const pa = a.postedEpoch ?? 0;
      const pb = b.postedEpoch ?? 0;
      return pb - pa;
    });
    return out;
  }, [jobs, jobFilters, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(
        key === "fitScore" || key === "postedAt" || key === "firstFetchedAt" ? "desc" : "asc",
      );
    }
  }

  async function fetchJobs() {
    setErr(null);
    setFetchInfo(null);
    setBusy(true);
    try {
      const res = await fetch("/api/jobs/fetch", { method: "POST" });
      const data = (await res.json()) as FetchResult & { error?: string };
      if (!res.ok) throw new Error(data.error || res.statusText);
      setFetchInfo(data);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setBusy(false);
    }
  }

  function safeMultipartFileName(file: File): string {
    const name = file.name.trim();
    const lower = name.toLowerCase();
    let ext = "";
    if (lower.endsWith(".pdf")) ext = ".pdf";
    else if (lower.endsWith(".txt")) ext = ".txt";
    const stemSource = ext ? name.slice(0, -ext.length) : name;
    const stem =
      stemSource
        .replace(/[/\\]/g, "_")
        .replace(/[^\w.\-()+@ ]/g, "_")
        .replace(/\s+/g, " ")
        .trim() || "cv";
    if (!ext) {
      ext = file.type === "text/plain" ? ".txt" : ".pdf";
    }
    return `${stem.slice(0, 180)}${ext}`;
  }

  async function uploadCvs(fileList: FileList | null) {
    if (!fileList?.length) return;
    setErr(null);
    setBusy(true);
    try {
      const fd = new FormData();
      for (const f of Array.from(fileList)) {
        /** Third arg sets a safe Content-Disposition filename (unicode / odd names can break some stacks). */
        fd.append("files", f, safeMultipartFileName(f));
      }
      const res = await fetch("/api/profile/upload", { method: "POST", body: fd });
      const raw = await res.text();
      let data: { error?: string; saved?: string[] };
      try {
        data = JSON.parse(raw) as { error?: string; saved?: string[] };
      } catch {
        throw new Error(res.ok ? "Invalid response from server." : `Upload failed (HTTP ${res.status}).`);
      }
      if (!res.ok) throw new Error(data.error || res.statusText);
      const n = data.saved?.length ?? 0;
      setToast(n ? `Profile updated · ${n} file${n === 1 ? "" : "s"} saved` : "Profile updated");
      await refresh();
    } catch (e) {
      const msg =
        e instanceof DOMException
          ? e.message
          : e instanceof Error
            ? e.message
            : "CV upload failed";
      setErr(msg);
    } finally {
      setBusy(false);
      if (cvFileInputRef.current) cvFileInputRef.current.value = "";
    }
  }

  async function removeCvPart(id: string, label: string) {
    if (!confirm(`Remove “${label}” from your profile? Fit scores will update after this file is gone.`)) return;
    setErr(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/profile?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || res.statusText);
      setToast("CV removed from profile");
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not remove CV");
    } finally {
      setBusy(false);
    }
  }

  async function clearJobs() {
    if (!confirm("Clear all jobs from the pool? Hidden-job list is kept.")) return;
    await fetch("/api/jobs", { method: "DELETE" });
    setFetchInfo(null);
    await refresh();
  }

  function beginSourcesEdit() {
    if (!sourcesConfig) return;
    setDraftConfig(structuredClone(sourcesConfig));
    setSourcesEditing(true);
  }

  function cancelSourcesEdit() {
    setSourcesEditing(false);
    setDraftConfig(null);
  }

  async function saveJobSourcesDraft() {
    if (!draftConfig) return;
    setErr(null);
    setBusy(true);
    try {
      const res = await fetch("/api/jobs/sources", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draftConfig),
      });
      const data = (await res.json()) as { error?: string; errors?: string[] };
      if (!res.ok) {
        const msg = Array.isArray(data.errors) ? data.errors.join(" ") : data.error || res.statusText;
        throw new Error(msg);
      }
      applySourcesPayload(data as Record<string, unknown>);
      setSourcesEditing(false);
      setDraftConfig(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save sources");
    } finally {
      setBusy(false);
    }
  }

  async function resetJobSources() {
    if (!confirm("Discard saved lists and use built-in defaults plus CAREER_* environment variables again?")) return;
    setErr(null);
    setBusy(true);
    try {
      const res = await fetch("/api/jobs/sources", { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || res.statusText);
      applySourcesPayload(data as Record<string, unknown>);
      setSourcesEditing(false);
      setDraftConfig(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not reset sources");
    } finally {
      setBusy(false);
    }
  }

  async function hideJob(jobId: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/jobs/exclude", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not hide job");
    } finally {
      setBusy(false);
    }
  }

  async function setJobAppliedFlag(jobId: string, applied: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, applied }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || res.statusText);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not update applied status");
    } finally {
      setBusy(false);
    }
  }

  async function restoreJob(key: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/jobs/exclude?key=${encodeURIComponent(key)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not restore");
    } finally {
      setBusy(false);
    }
  }

  function SortTh({
    k,
    children,
    className,
    colIndex,
  }: {
    k: SortKey;
    children: React.ReactNode;
    className?: string;
    colIndex: number;
  }) {
    const active = sortKey === k;
    const colLabel = JOB_TABLE_COL_LABELS[colIndex] ?? `Column ${colIndex + 1}`;
    return (
      <th
        className={["sortable", "th-resizable", className].filter(Boolean).join(" ")}
        onClick={() => toggleSort(k)}
        scope="col"
      >
        {children}
        {active ? <span className="sort-ind">{sortDir === "asc" ? "▲" : "▼"}</span> : null}
        <ColResizeHandle colIndex={colIndex} label={colLabel} onBegin={beginColumnResize} />
      </th>
    );
  }

  const profileReadiness: ProfileReadiness =
    parts.length === 0 ? "empty" : totalProfileChars < PROFILE_WEAK_CHARS_THRESHOLD ? "weak" : "ready";

  return (
    <div className="page-stack">
      <header className="page-hero">
        <span className="eyebrow">Self-hosted · local-first</span>
        <h1>Swiss Uni Job Match</h1>
        <p className="sub tagline">
          Pull academic vacancies from Swiss universities and UAS boards, upload your CV, apply a title filter for
          professor / lecturer / research staff roles, and sort by a single <strong>fit</strong> score. Listings and
          profile text stay in this project—no third-party “talent platform” required.
        </p>
        <details className="hero-details">
          <summary>Sources, configuration &amp; etiquette</summary>
          <div className="hero-details-body">
            <p>
              Fetches from Swiss institutional career boards (ETH Domain, cantonal universities, UAS, and related
              portals). A title filter keeps professor, lecturer, and research-staff style roles. Extra HTML scrape URLs
              via <code>CAREER_SCRAPE_URLS</code>; limit institutions with <code>SWISS_SOURCE_IDS</code>. Use{" "}
              <strong>Configured job sources</strong> below to edit lists. Toggle scrapes with{" "}
              <code>CAREER_SCRAPE_ENABLE=false</code>. Follow each provider&apos;s terms and linking rules.
            </p>
            <p>
              <strong>Fit</strong> (0–100) is local keyword overlap against your uploaded CV (role title/tags and
              description)—not machine learning or semantic search. Default sort is fit descending, then newer posts.
            </p>
          </div>
        </details>
      </header>

      <nav className="page-nav" aria-label="Jump to section">
        <a href="#profile">Profile</a>
        <a href="#jobs">Job list</a>
        <a href="#job-sources">Sources</a>
        <a href="#hidden-jobs">Hidden</a>
      </nav>

      {toast ? (
        <div className="toast toast-success" role="status">
          <span>{toast}</span>
          <button type="button" className="toast-dismiss" aria-label="Dismiss notification" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      ) : null}

      {err ? (
        <div className="error-banner" role="alert">
          <p className="error-banner-text">{err}</p>
          <button type="button" className="secondary error-dismiss" onClick={() => setErr(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <section className="card" id="profile">
        <h2>Profile</h2>
        <p className={`profile-status profile-status--${profileReadiness}`} role="status">
          {PROFILE_READINESS_COPY[profileReadiness]}
        </p>
        {profileMergedExcerpt ? (
          <div className="profile-summary-primary">
            <p className="profile-summary-lede">
              Combined CV summary (all uploaded files merged in document order—the same text used for fit scoring). Skim
              this to see if your background reads correctly.
            </p>
            <article className="profile-excerpt profile-excerpt--merged">
              <p className="excerpt-text">{profileMergedExcerpt}</p>
            </article>
          </div>
        ) : parts.length === 0 ? (
          <p className="hint profile-summary-empty-hint">
            After you upload, a single preview of your merged CV text will show here so you can sanity-check it before
            trusting fit scores.
          </p>
        ) : null}
        <div className="toolbar profile-upload-row">
          <input
            ref={cvFileInputRef}
            type="file"
            accept="application/pdf, text/plain"
            multiple
            className="visually-hidden"
            aria-label="Choose CV files"
            onChange={(e) => void uploadCvs(e.target.files)}
          />
          <button type="button" disabled={busy} onClick={() => cvFileInputRef.current?.click()}>
            Upload CVs (PDF or TXT)
          </button>
          <span className="hint inline-hint">Files are stored in this project; add more to build up your profile text.</span>
        </div>
        {parts.length ? (
          <details className="disclosure profile-cv-sources">
            <summary>
              Uploaded CVs ({parts.length})
              <span className="disclosure-sub">— {totalProfileChars.toLocaleString()} characters · remove if wrong</span>
            </summary>
            <ul className="parts-list profile-cv-list">
              {parts.map((p) => (
                <li key={p.id}>
                  <span>
                    <strong>{p.label}</strong>
                    <span className="pill" style={{ marginLeft: "0.5rem" }}>
                      {p.charCount.toLocaleString()} chars
                    </span>
                  </span>
                  <button
                    type="button"
                    className="secondary btn-ghost"
                    disabled={busy}
                    aria-label={`Remove ${p.label} from profile`}
                    onClick={() => void removeCvPart(p.id, p.label)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="card card-jobs" id="jobs">
        <div className="card-heading-row">
          <h2 className="card-heading-title">Jobs</h2>
          {meta ? (
            <div className="card-heading-meta" role="status">
              <span className="meta-pill">
                <strong>{meta.visible}</strong> visible
              </span>
              <span className="meta-pill meta-pill--muted">
                <strong>{meta.stored}</strong> stored
              </span>
              <span className="meta-pill meta-pill--muted">
                <strong>{meta.excluded}</strong> hidden
              </span>
            </div>
          ) : null}
        </div>
        <div className="toolbar toolbar-jobs">
          <button type="button" disabled={busy} onClick={fetchJobs}>
            {busy ? "Working…" : "Fetch / refresh jobs"}
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={clearJobs}>
            Clear job pool
          </button>
          <a href="#profile" className="toolbar-anchor">
            Upload CV →
          </a>
        </div>
        {fetchInfo?.imported != null ? (
          <p className="hint">
            Last fetch: <strong>{fetchInfo.imported}</strong> jobs stored after URL de-duplication
            {fetchInfo.rawFetched != null ? (
              <>
                {" "}
                · raw fetched: <strong>{fetchInfo.rawFetched}</strong>
              </>
            ) : null}
            {fetchInfo.droppedByTitleFilter != null ? (
              <>
                {" "}
                · dropped by title filter: <strong>{fetchInfo.droppedByTitleFilter}</strong>
              </>
            ) : null}
            {fetchInfo.byFamily && Object.keys(fetchInfo.byFamily).length > 0 ? (
              <>
                {" "}
                · by family:{" "}
                {Object.entries(fetchInfo.byFamily)
                  .map(([k, v]) => `${k} ${v}`)
                  .join(", ")}
              </>
            ) : null}
          </p>
        ) : null}
        {fetchInfo?.errors?.length ? (
          <div className="hint">
            <strong>Fetch warnings</strong>
            <ul className="callout-list">
              {fetchInfo.errors.slice(0, 8).map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {fetchInfo?.notes?.length ? (
          <div className="hint">
            <strong>Notes</strong>
            <ul className="callout-list">
              {fetchInfo.notes.slice(0, 4).map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {sourceSections?.length ? (
          <details className="sources-panel disclosure" id="job-sources">
            <summary>
              Configured job sources
              {sourceTotalUrls != null ? (
                <>
                  {" "}
                  (<strong>{sourceTotalUrls}</strong> URLs in <strong>{sourceSections.length}</strong> categories)
                </>
              ) : null}
              {sourcesCustomized ? (
                <>
                  {" "}
                  <span className="pill source-custom-pill">saved list</span>
                </>
              ) : null}{" "}
              — expand to view or edit
            </summary>
            <div className="sources-body">
              <div className="sources-toolbar">
                {!sourcesEditing ? (
                  <button type="button" disabled={busy || !sourcesConfig} onClick={beginSourcesEdit}>
                    Edit fetch lists
                  </button>
                ) : (
                  <>
                    <button type="button" disabled={busy} onClick={() => void saveJobSourcesDraft()}>
                      Save lists
                    </button>
                    <button type="button" className="secondary" disabled={busy} onClick={cancelSourcesEdit}>
                      Cancel
                    </button>
                  </>
                )}
                {sourcesCustomized ? (
                  <button type="button" className="secondary" disabled={busy} onClick={() => void resetJobSources()}>
                    Reset to defaults + env
                  </button>
                ) : null}
              </div>
              <p className="hint source-editor-hint">
                Built-in Swiss institution boards are included by default. Edit source ids and optional scrape URLs
                below; leave ids empty to use all built-in institutions. Env: <code>SWISS_SOURCE_IDS</code>,{" "}
                <code>CAREER_SCRAPE_URLS</code>.
              </p>
              {sourcesEditing && draftConfig ? (
                <div className="sources-editor">
                  <label className="field-block">
                    <span className="field-label">Swiss source ids (one id per line)</span>
                    <textarea
                      rows={10}
                      value={(draftConfig.swissSourceIds ?? []).join("\n")}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          swissSourceIds: e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
                        })
                      }
                    />
                  </label>
                  <label className="field-block">
                    <span className="field-label">Extra HTML scrape listing URLs (one per line; respect site terms)</span>
                    <textarea
                      rows={8}
                      value={draftConfig.scrapeUrls.join("\n")}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          scrapeUrls: e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
                        })
                      }
                    />
                  </label>
                </div>
              ) : (
                <>
                  {sourceSections.map((sec) => (
                    <div key={sec.id} className="source-section">
                      <h3>
                        {sec.title}
                        <span className="method-pill">{methodPillLabel(sec.method)}</span>
                      </h3>
                      {sec.description ? <p className="source-desc">{sec.description}</p> : null}
                      <ul className="source-urls">
                        {sec.items.length ? (
                          sec.items.map((row) => (
                            <li key={row.url}>
                              <span className="src-label">{row.label}</span>
                              {" · "}
                              <a href={row.url} target="_blank" rel="noopener noreferrer">
                                {row.url}
                              </a>
                            </li>
                          ))
                        ) : (
                          <li className="source-empty">— none (disabled or empty list)</li>
                        )}
                      </ul>
                    </div>
                  ))}
                </>
              )}
              {sourceFootnotes.length ? (
                <ul className="source-footnotes">
                  {sourceFootnotes.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          </details>
        ) : null}

        <div className="job-filters">
          <div className="job-filters-header">
            <strong className="job-filters-title">Filter listings</strong>
            <span className="job-filters-meta">
              Showing <strong>{displayedJobs.length}</strong> of {jobs.length} job{jobs.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={!JOB_TABLE_FILTER_KEYS.some((k) => jobFilters[k].trim())}
              onClick={() => setJobFilters({ ...INITIAL_JOB_FILTERS })}
            >
              Clear filters
            </button>
          </div>
          <div className="job-filters-grid">
            {JOB_TABLE_FILTER_KEYS.map((key) => (
              <div key={key} className="job-filter-field">
                <label htmlFor={`job-filter-${key}`}>{JOB_FILTER_LABELS[key]}</label>
                <input
                  id={`job-filter-${key}`}
                  type="search"
                  autoComplete="off"
                  placeholder="Contains…"
                  value={jobFilters[key]}
                  onChange={(e) => setJobFilters((prev) => ({ ...prev, [key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
        </div>

        <p className="table-scroll-hint">
          <span className="table-scroll-hint-main">
            <strong>Tip:</strong> Drag a column header’s right edge to resize. Through Location and Apply stay pinned when
            you scroll sideways.
          </span>
          <button type="button" className="secondary table-col-reset" onClick={resetJobTableColWidths}>
            Reset column widths
          </button>
        </p>
        <div className="table-shell" role="region" aria-label="Job listings">
          <table
            className="data-table data-table--sticky-primary data-table--job-col-vars"
            style={jobTableStyle}
          >
            <colgroup>
              {jobColWidths.map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
            </colgroup>
            <caption className="visually-hidden">
              Jobs sorted by {sortKey}. Use column headers to change sort.
            </caption>
            <thead>
              <tr>
                <SortTh k="fitScore" colIndex={0}>
                  <abbr title="Overall fit on a 0–100 scale">Fit</abbr>
                </SortTh>
                <SortTh k="title" colIndex={1}>
                  Title
                </SortTh>
                <SortTh k="company" colIndex={2}>
                  Company
                </SortTh>
                <SortTh k="location" colIndex={3}>
                  Location
                </SortTh>
                <th scope="col" className="th-resizable">
                  Apply
                  <ColResizeHandle
                    colIndex={4}
                    label={JOB_TABLE_COL_LABELS[4]}
                    onBegin={beginColumnResize}
                  />
                </th>
                <th scope="col" className="th-resizable">
                  Actions
                  <ColResizeHandle
                    colIndex={5}
                    label={JOB_TABLE_COL_LABELS[5]}
                    onBegin={beginColumnResize}
                  />
                </th>
                <SortTh k="firstFetchedAt" colIndex={6}>
                  <abbr title="When this apply URL first appeared in your pool (newest fetch additions sort first on desc)">
                    Fetched
                  </abbr>
                </SortTh>
                <SortTh k="postedAt" colIndex={7}>
                  Posted
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {displayedJobs.map((j) => (
                <tr key={j.id} className={j.appliedAt ? "job-row-applied" : undefined}>
                  <td className={`fit-cell sticky-col sticky-col--0 ${fitClass(j.fitScore)}`}>
                    <span className="fit-cell-num">{fitScoreTo100(j.fitScore)}</span>
                    <span className="fit-cell-denom" aria-hidden>
                      {" "}
                      /100
                    </span>
                  </td>
                  <td className={`cell-title sticky-col sticky-col--1`}>
                    <span className="cell-title-inner">
                      <strong>{j.title}</strong>
                      {j.titleFamily ? (
                        <span className="pill" title="Matched academic title family">
                          {j.titleFamily}
                        </span>
                      ) : null}
                      {jobShowsNewBadge(j) ? (
                        <span className="pill pill--new" title="First seen in the last few days">
                          New
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="sticky-col sticky-col--2">{j.company}</td>
                  <td className="sticky-col sticky-col--3 cell-location">{jobLocationDisplay(j) || "—"}</td>
                  <td className="cell-apply sticky-col sticky-col--4">
                    <a className="link-apply" href={j.url} target="_blank" rel="follow noopener noreferrer">
                      Apply
                    </a>
                  </td>
                  <td className="cell-actions">
                    <div className="job-actions-stack">
                      <button
                        type="button"
                        className={
                          j.appliedAt
                            ? "secondary job-action-btn job-action-btn--applied"
                            : "secondary job-action-btn"
                        }
                        disabled={busy}
                        aria-pressed={Boolean(j.appliedAt)}
                        title={
                          j.appliedAt
                            ? "Clear applied (you did not apply or re-opened the listing)"
                            : "Mark that you submitted an application"
                        }
                        onClick={() => setJobAppliedFlag(j.id, !j.appliedAt)}
                      >
                        {j.appliedAt ? "Applied" : "Mark applied"}
                      </button>
                      <button
                        type="button"
                        className="secondary job-action-btn job-action-btn--muted"
                        disabled={busy}
                        onClick={() => hideJob(j.id)}
                      >
                        Hide
                      </button>
                    </div>
                  </td>
                  <td className="cell-fetched">
                    {(() => {
                      const { label, title } = formatFirstFetchedCell(j);
                      return title ? (
                        <time dateTime={j.firstSeenAt ?? j.addedAt} title={title}>
                          {label}
                        </time>
                      ) : (
                        label
                      );
                    })()}
                  </td>
                  <td>{j.postedAt || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {jobs.length === 0 ? (
          <div className="empty-state" aria-live="polite">
            <p className="empty-state-title">No jobs in the pool</p>
            <p className="hint empty-state-hint">
              Upload a CV, then run <strong>Fetch / refresh jobs</strong> to pull Swiss university and UAS academic
              vacancies. Restore hidden rows from the panel below if you hid everything.
            </p>
          </div>
        ) : displayedJobs.length === 0 ? (
          <div className="empty-state" aria-live="polite">
            <p className="empty-state-title">No jobs match your filters</p>
            <p className="hint empty-state-hint">Clear or loosen the filter fields above to see listings again.</p>
            <button type="button" className="secondary" onClick={() => setJobFilters({ ...INITIAL_JOB_FILTERS })}>
              Clear all filters
            </button>
          </div>
        ) : null}

        <details className="excluded-panel disclosure" id="hidden-jobs">
          <summary>
            Hidden jobs ({excluded.length})
            <span className="disclosure-sub">— restore any time</span>
          </summary>
          {excluded.length ? (
            <ul className="parts-list">
              {excluded.map((e) => (
                <li key={e.key}>
                  <span>
                    <strong>{e.title}</strong>
                    <span className="pill" style={{ marginLeft: "0.5rem" }}>
                      {e.company}
                    </span>
                    <br />
                    <a href={e.url} target="_blank" rel="follow noopener noreferrer" className="link-apply">
                      Open apply link
                    </a>
                  </span>
                  <button type="button" className="secondary" disabled={busy} onClick={() => restoreJob(e.key)}>
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">None hidden.</p>
          )}
        </details>
      </section>

      <footer className="page-footer">
        <p>
          MIT licensed · Fit scores are a local keyword heuristic (not ML or hiring advice) · See <code>README.md</code>{" "}
          for setup
          and responsible use of scraped/API sources.
        </p>
      </footer>
    </div>
  );
}
