"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  countActiveListingFilters,
  MIN_SCORE_PRESETS,
  SENIORITY_FILTERS,
  type JobTriage,
  type SeniorityId,
} from "@/lib/zurich/jobListFilters";
import { formatRoleFamily, ROLE_FAMILY_FILTERS } from "@/lib/zurich/roleFamilies";

type JobRow = {
  id: string;
  title: string;
  employer: string;
  employerId: string;
  employerPriority: number;
  location?: string;
  url: string;
  matchScore: number;
  matchBand: "A" | "B" | "C" | "D";
  evidence: string[];
  gaps: string[];
  applicationStatus: string;
  hidden?: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  isNew?: boolean;
  descriptionPreview?: string;
  hasDescription?: boolean;
  description?: string;
  seniority?: string;
  roleFamilies?: string[];
  roleFit?: number;
  domainFit?: number;
  seniorityFit?: number;
  locationFit?: number;
};

type ScanSummary = {
  ok?: boolean;
  scanId?: string;
  employerCount?: number;
  successful?: number;
  failed?: number;
  jobsFound?: number;
  jobsNew?: number;
  jobsChanged?: number;
  highFit?: number;
  aTier?: number;
  bTier?: number;
  errors?: { employerName: string; error: string }[];
  durationMs?: number;
  finishedAt?: string;
  startedAt?: string;
  newJobIds?: string[];
  error?: string;
};

type LastScan = {
  finishedAt?: string;
  startedAt?: string;
  status?: string;
  successful?: number;
  failed?: number;
  employerCount?: number;
  jobsNew?: number;
};

type Profile = {
  slug: string;
  headline: string;
  isDefault: boolean;
  yearsExperience?: number;
  roleFamilies?: string[];
  origin?: string;
  sourceFileName?: string;
};

type EmployerRow = {
  id: string;
  name: string;
  targetPriority: number;
  sourceType: string;
  sourceHealth: string;
  active: boolean;
  headquarters?: string | null;
  locations?: { city?: string | null; canton?: string | null; country?: string }[];
  _count: { jobs: number };
};

type Toast = { id: number; type: "success" | "error"; message: string };

const JOB_PAGE_SIZE = 200;
const PROFILE_SLUG_KEY = "zjt.profileSlug";
const CLIENT_KEY = "zjt.clientKey";

function bandClass(band: string): string {
  switch (band) {
    case "A":
      return "band-a";
    case "B":
      return "band-b";
    case "C":
      return "band-c";
    default:
      return "band-d";
  }
}

function formatDuration(ms?: number): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return "never";
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatAbsolute(iso?: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function scoreHint(job: JobRow): string {
  const parts: string[] = [];
  if (job.evidence.length) parts.push(`Strengths: ${job.evidence.slice(0, 3).join("; ")}`);
  if (job.gaps.length) parts.push(`Gaps: ${job.gaps.slice(0, 2).join("; ")}`);
  if (job.roleFit != null) parts.push(`Role ${job.roleFit} · Domain ${job.domainFit ?? "—"} · Seniority ${job.seniorityFit ?? "—"}`);
  return parts.join(" · ") || "Open the role for the full match breakdown";
}

function getOrCreateClientKey(): string {
  try {
    const existing = localStorage.getItem(CLIENT_KEY);
    if (existing && existing.length >= 8) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem(CLIENT_KEY, created);
    return created;
  } catch {
    return "local-anonymous-session";
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    throw new Error(
      res.ok
        ? `Invalid JSON from ${url}`
        : `Request failed (${res.status}): ${text.slice(0, 180) || res.statusText}`,
    );
  }
  if (!res.ok) {
    const err = (data as { error?: string })?.error || res.statusText;
    throw new Error(err);
  }
  return data;
}

function DashboardSkeleton() {
  return (
    <div className="skeleton-stack" aria-hidden="true">
      <div className="skeleton skeleton-cards" />
      <div className="skeleton skeleton-panel" />
      <div className="skeleton skeleton-table" />
    </div>
  );
}

export default function ZurichDashboard() {
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [stats, setStats] = useState({ total: 0, aTier: 0, bTier: 0, highFit: 0, hidden: 0, shortlisted: 0 });
  const [totalMatching, setTotalMatching] = useState(0);
  const [universeJobCount, setUniverseJobCount] = useState(0);
  const [jobLimit, setJobLimit] = useState(JOB_PAGE_SIZE);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [employers, setEmployers] = useState<EmployerRow[]>([]);
  const [profileSlug, setProfileSlug] = useState("general-executive");
  const [clientKey, setClientKey] = useState("");
  const [minBand, setMinBand] = useState<"" | "A" | "B" | "C">("B");
  const [minScore, setMinScore] = useState(0);
  const [locationFilter, setLocationFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [debouncedLocation, setDebouncedLocation] = useState("");
  const [triage, setTriage] = useState<JobTriage>("active");
  const [employerId, setEmployerId] = useState("");
  const [employerPicker, setEmployerPicker] = useState("");
  const [roleFamilies, setRoleFamilies] = useState<string[]>([]);
  const [seniorities, setSeniorities] = useState<SeniorityId[]>([]);
  const [seenDays, setSeenDays] = useState<number | null>(null);
  const [hasDescription, setHasDescription] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [scanResult, setScanResult] = useState<ScanSummary | null>(null);
  const [lastScan, setLastScan] = useState<LastScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanElapsed, setScanElapsed] = useState(0);
  const [highlightedNewIds, setHighlightedNewIds] = useState<Set<string>>(new Set());
  const [newCutoffIso, setNewCutoffIso] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteHeadline, setPasteHeadline] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [selectedJob, setSelectedJob] = useState<JobRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [employersOpen, setEmployersOpen] = useState(false);
  const [employerSearch, setEmployerSearch] = useState("");
  const [employerHealthFilter, setEmployerHealthFilter] = useState<"" | "broken" | "healthy" | "unknown">("");
  const [showBrokenOnly, setShowBrokenOnly] = useState(false);
  const toastId = useRef(0);
  const scanTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const showHidden = triage === "hidden";
  const showShortlisted = triage === "shortlisted";
  const showNewOnly = triage === "new";
  const activeProfile = profiles.find((p) => p.slug === profileSlug);
  const presetProfiles = profiles.filter((p) => p.origin !== "custom");
  const customProfiles = profiles.filter((p) => p.origin === "custom");
  const busy = scanning || actionBusy || uploading;
  const activeFilterCount = countActiveListingFilters({
    triage,
    minBand,
    minScore,
    q: debouncedQ,
    location: debouncedLocation,
    employerId,
    roleFamilies,
    seniorities,
    seenDays,
    hasDescription,
  });
  const extraFilterCount =
    (debouncedLocation ? 1 : 0) +
    (employerId ? 1 : 0) +
    (roleFamilies.length ? 1 : 0) +
    (seniorities.length ? 1 : 0) +
    (seenDays ? 1 : 0) +
    (hasDescription ? 1 : 0) +
    (minScore > 0 ? 1 : 0);

  const pushToast = useCallback((type: Toast["type"], message: string) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  useEffect(() => {
    const key = getOrCreateClientKey();
    setClientKey(key);
    try {
      const saved = localStorage.getItem(PROFILE_SLUG_KEY);
      if (saved) setProfileSlug(saved);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_SLUG_KEY, profileSlug);
    } catch {
      /* ignore */
    }
  }, [profileSlug]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(searchQuery.trim());
      setDebouncedLocation(locationFilter.trim());
    }, 280);
    return () => window.clearTimeout(t);
  }, [searchQuery, locationFilter]);

  const refresh = useCallback(async (overrides?: { triage?: JobTriage; firstSeenSince?: string }) => {
    try {
      setErr(null);
      const activeTriage = overrides?.triage ?? triage;
      const sinceIso = overrides?.firstSeenSince ?? newCutoffIso;
      const jobsParams = new URLSearchParams({
        profile: profileSlug,
        minScore: String(minScore),
        limit: String(jobLimit),
        ensureScored: "true",
      });
      if (minBand) jobsParams.set("minBand", minBand);
      if (activeTriage === "hidden") jobsParams.set("onlyHidden", "true");
      if (activeTriage === "shortlisted") jobsParams.set("onlyShortlisted", "true");
      if (activeTriage === "new") {
        jobsParams.set("onlyNew", "true");
        if (sinceIso) jobsParams.set("firstSeenSince", sinceIso);
      }
      if (debouncedQ) jobsParams.set("q", debouncedQ);
      if (debouncedLocation) jobsParams.set("location", debouncedLocation);
      if (employerId) jobsParams.set("employerId", employerId);
      if (roleFamilies.length) jobsParams.set("roleFamily", roleFamilies.join(","));
      if (seniorities.length) jobsParams.set("seniority", seniorities.join(","));
      if (seenDays) jobsParams.set("seenDays", String(seenDays));
      if (hasDescription) jobsParams.set("hasDescription", "true");
      const keyQs = clientKey ? `?clientKey=${encodeURIComponent(clientKey)}` : "";
      const [jobsRes, profRes, empRes, scanRes] = await Promise.all([
        fetchJson<{
          jobs?: JobRow[];
          stats?: typeof stats;
          totalMatching?: number;
          universeJobCount?: number;
          newCutoff?: string | null;
        }>(`/api/zurich/jobs?${jobsParams.toString()}`),
        fetchJson<{ profiles?: Profile[] }>(`/api/zurich/profiles${keyQs}`),
        fetchJson<{ employers?: EmployerRow[] }>("/api/employers"),
        fetchJson<{ scans?: LastScan[] }>("/api/scan").catch(() => ({ scans: [] })),
      ]);
      setJobs(jobsRes.jobs || []);
      setStats(jobsRes.stats || { total: 0, aTier: 0, bTier: 0, highFit: 0, hidden: 0, shortlisted: 0 });
      setTotalMatching(jobsRes.totalMatching ?? jobsRes.jobs?.length ?? 0);
      setUniverseJobCount(jobsRes.universeJobCount ?? 0);
      if (jobsRes.newCutoff) setNewCutoffIso(jobsRes.newCutoff);
      setProfiles(profRes.profiles || []);
      setEmployers(empRes.employers || []);
      const latest = scanRes.scans?.[0];
      if (latest) setLastScan(latest);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load dashboard data");
    } finally {
      setLoading(false);
    }
  }, [
    profileSlug,
    triage,
    minBand,
    minScore,
    jobLimit,
    clientKey,
    debouncedQ,
    debouncedLocation,
    employerId,
    roleFamilies,
    seniorities,
    seenDays,
    hasDescription,
    newCutoffIso,
  ]);

  useEffect(() => {
    if (!clientKey) return;
    void refresh();
  }, [refresh, clientKey]);

  useEffect(() => {
    setJobLimit(JOB_PAGE_SIZE);
  }, [
    profileSlug,
    triage,
    minBand,
    minScore,
    debouncedQ,
    debouncedLocation,
    employerId,
    roleFamilies,
    seniorities,
    seenDays,
    hasDescription,
  ]);

  useEffect(() => {
    if (!profiles.length) return;
    if (!profiles.some((p) => p.slug === profileSlug)) {
      const fallback = profiles.find((p) => p.isDefault) || profiles[0];
      if (fallback) setProfileSlug(fallback.slug);
    }
  }, [profiles, profileSlug]);

  useEffect(() => {
    if (!scanning) {
      if (scanTimer.current) clearInterval(scanTimer.current);
      setScanElapsed(0);
      return;
    }
    const start = Date.now();
    scanTimer.current = setInterval(() => setScanElapsed(Date.now() - start), 500);
    return () => {
      if (scanTimer.current) clearInterval(scanTimer.current);
    };
  }, [scanning]);

  useEffect(() => {
    if (!selectedJob) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedJob(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedJob]);

  const displayedJobs = jobs;

  const employerDatalist = useMemo(
    () => [...employers].sort((a, b) => a.name.localeCompare(b.name)),
    [employers],
  );

  const filteredEmployers = useMemo(() => {
    const q = employerSearch.trim().toLowerCase();
    return employers.filter((e) => {
      if (showBrokenOnly && e.sourceHealth !== "broken") return false;
      if (employerHealthFilter && e.sourceHealth !== employerHealthFilter) return false;
      if (!q) return true;
      const region = [e.headquarters, ...(e.locations?.map((l) => l.city || l.canton) || [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return e.name.toLowerCase().includes(q) || region.includes(q);
    });
  }, [employers, employerSearch, employerHealthFilter, showBrokenOnly]);

  const brokenEmployers = useMemo(() => employers.filter((e) => e.sourceHealth === "broken"), [employers]);

  const hasMoreJobs = totalMatching > jobs.length;
  const hiddenByFilters =
    universeJobCount > 0 && displayedJobs.length === 0 && activeFilterCount > 0 && !showHidden && !showShortlisted && !showNewOnly;

  function isJobNewlyAdded(job: JobRow): boolean {
    if (job.isNew) return true;
    if (highlightedNewIds.has(job.id)) return true;
    const cutoff = newCutoffIso || lastScan?.startedAt || scanResult?.startedAt;
    if (!cutoff) return false;
    return new Date(job.firstSeenAt).getTime() >= new Date(cutoff).getTime();
  }

  function viewNewJobs() {
    setTriage("new");
    document.getElementById("jobs-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function setTriageFilter(next: JobTriage) {
    if (next !== "new") setHighlightedNewIds(new Set());
    setTriage(next);
  }

  async function runScan() {
    if (scanning) return;
    setScanning(true);
    setErr(null);
    setScanResult(null);
    try {
      const data = await fetchJson<ScanSummary>("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileSlug }),
      });
      setScanResult(data);
      const startedAt =
        typeof data.startedAt === "string"
          ? data.startedAt
          : data.startedAt
            ? new Date(data.startedAt).toISOString()
            : new Date().toISOString();
      setLastScan({
        finishedAt: data.finishedAt || new Date().toISOString(),
        startedAt,
        status: "completed",
        successful: data.successful,
        failed: data.failed,
        employerCount: data.employerCount,
        jobsNew: data.jobsNew,
      });
      setNewCutoffIso(startedAt);
      const newCount = data.jobsNew ?? 0;
      if (data.newJobIds?.length) {
        setHighlightedNewIds(new Set(data.newJobIds));
      }
      if (newCount > 0) {
        setTriage("new");
        pushToast("success", `View ${newCount} new job${newCount === 1 ? "" : "s"}`);
        await refresh({ triage: "new", firstSeenSince: startedAt });
        document.getElementById("jobs-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        pushToast("success", "Scan complete — no new jobs found");
        await refresh();
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Scan failed";
      setErr(msg);
      pushToast("error", msg);
    } finally {
      setScanning(false);
    }
  }

  async function updateStatus(jobId: string, applicationStatus: string) {
    const prev = jobs;
    setJobs((j) => j.map((row) => (row.id === jobId ? { ...row, applicationStatus } : row)));
    setSelectedJob((s) => (s?.id === jobId ? { ...s, applicationStatus } : s));
    setActionBusy(true);
    try {
      await fetchJson("/api/zurich/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, applicationStatus }),
      });
      pushToast("success", applicationStatus === "shortlisted" ? "Added to shortlist" : "Status updated");
    } catch (e) {
      setJobs(prev);
      const msg = e instanceof Error ? e.message : "Failed to update status";
      setErr(msg);
      pushToast("error", msg);
    } finally {
      setActionBusy(false);
    }
  }

  async function hideJob(jobId: string, hidden = true) {
    const prev = jobs;
    setJobs((j) => j.map((row) => (row.id === jobId ? { ...row, hidden } : row)));
    if (selectedJob?.id === jobId && hidden) setSelectedJob(null);
    setActionBusy(true);
    try {
      await fetchJson("/api/zurich/jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, hidden }),
      });
      pushToast("success", hidden ? "Job hidden" : "Job restored");
      await refresh();
    } catch (e) {
      setJobs(prev);
      const msg = e instanceof Error ? e.message : "Failed to hide job";
      setErr(msg);
      pushToast("error", msg);
    } finally {
      setActionBusy(false);
    }
  }

  async function openJob(job: JobRow) {
    setSelectedJob(job);
    setDetailLoading(true);
    try {
      const data = await fetchJson<{ job: Partial<JobRow> & { description?: string } }>(
        `/api/zurich/jobs?id=${encodeURIComponent(job.id)}`,
      );
      setSelectedJob((prev) =>
        prev && prev.id === job.id
          ? {
              ...prev,
              description: data.job.description || prev.descriptionPreview || "",
              firstSeenAt: data.job.firstSeenAt || prev.firstSeenAt,
              lastSeenAt: data.job.lastSeenAt || prev.lastSeenAt,
              hasDescription: Boolean((data.job.description || "").trim()),
            }
          : prev,
      );
    } catch {
      /* preview still shown */
    } finally {
      setDetailLoading(false);
    }
  }

  async function uploadCv(file: File) {
    setUploading(true);
    setErr(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("clientKey", clientKey || getOrCreateClientKey());
      const data = await fetchJson<{ profile: Profile; scored: number }>("/api/zurich/profiles", {
        method: "POST",
        body: form,
      });
      setProfileSlug(data.profile.slug);
      pushToast("success", `Profile created and scored against ${data.scored} jobs`);
      await refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "CV upload failed";
      setErr(msg);
      pushToast("error", msg);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function submitPastedProfile() {
    setUploading(true);
    setErr(null);
    try {
      const data = await fetchJson<{ profile: Profile; scored: number }>("/api/zurich/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientKey: clientKey || getOrCreateClientKey(),
          headline: pasteHeadline,
          text: pasteText,
        }),
      });
      setProfileSlug(data.profile.slug);
      setPasteOpen(false);
      setPasteText("");
      setPasteHeadline("");
      pushToast("success", `Custom profile scored against ${data.scored} jobs`);
      await refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not create profile";
      setErr(msg);
      pushToast("error", msg);
    } finally {
      setUploading(false);
    }
  }

  async function deleteCustomProfile(slug: string) {
    if (!window.confirm("Remove this custom profile from this browser?")) return;
    setActionBusy(true);
    try {
      await fetchJson(`/api/zurich/profiles?slug=${encodeURIComponent(slug)}&clientKey=${encodeURIComponent(clientKey)}`, {
        method: "DELETE",
      });
      if (profileSlug === slug) setProfileSlug("general-executive");
      pushToast("success", "Custom profile removed");
      await refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not delete profile";
      setErr(msg);
      pushToast("error", msg);
    } finally {
      setActionBusy(false);
    }
  }

  function resetListingFilters(overrides?: {
    triage?: JobTriage;
    minBand?: "" | "A" | "B" | "C";
    minScore?: number;
  }) {
    const nextTriage = overrides?.triage ?? "active";
    if (nextTriage !== "new") setHighlightedNewIds(new Set());
    setTriage(nextTriage);
    setMinBand(overrides && "minBand" in overrides ? overrides.minBand ?? "" : "B");
    setMinScore(overrides?.minScore ?? 0);
    setLocationFilter("");
    setSearchQuery("");
    setEmployerId("");
    setEmployerPicker("");
    setRoleFamilies([]);
    setSeniorities([]);
    setSeenDays(null);
    setHasDescription(false);
  }

  function toggleRoleFamily(id: string) {
    setRoleFamilies((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSeniority(id: SeniorityId) {
    setSeniorities((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function onEmployerPickerChange(value: string) {
    setEmployerPicker(value);
    const match = employers.find((e) => e.name.toLowerCase() === value.trim().toLowerCase());
    setEmployerId(match?.id || "");
  }

  function filterByBand(band: "" | "A" | "B" | "C") {
    resetListingFilters({ minBand: band });
    document.getElementById("jobs-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function scrollToBrokenEmployers() {
    setEmployersOpen(true);
    setShowBrokenOnly(true);
    document.getElementById("employers-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const activeEmployers = employers.filter((e) => e.active).length;

  return (
    <div className="page-stack zurich-dashboard">
      <nav className="page-nav" aria-label="Sections">
        <a href="#scan-section">Scan</a>
        <a href="#jobs-section">Jobs</a>
        <a href="#profile-section">Profile</a>
        <a href="#employers-section">Employers</a>
      </nav>

      <header className="page-hero">
        <div className="brand-lockup" aria-hidden="true">
          <svg className="brand-mark" viewBox="0 0 32 32" width="36" height="36">
            <path
              d="M4 22 L16 8 L28 22"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path d="M10 22 L16 14 L22 22" fill="currentColor" opacity="0.18" />
          </svg>
        </div>
        <h1>Zurich Job Tracker</h1>
        <p className="sub tagline">
          Newly posted senior roles at curated Greater Zurich employers, scored against the profile you choose.
        </p>
        <div className="hero-cta">
          <button
            type="button"
            disabled={scanning}
            onClick={() => void runScan()}
            className="scan-primary-btn"
            aria-busy={scanning}
          >
            {scanning ? `Scanning… ${formatDuration(scanElapsed)}` : "Scan careers pages"}
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => fileInput.current?.click()}>
            {uploading ? "Reading CV…" : "Upload CV"}
          </button>
        </div>
      </header>

      {toasts.length > 0 ? (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast-${t.type}`} role="status">
              <span>{t.message}</span>
              <button
                type="button"
                className="toast-dismiss"
                aria-label="Dismiss notification"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {err ? (
        <div className="error-banner" role="alert">
          <p className="error-banner-text">{err}</p>
          <div className="error-banner-actions">
            <button type="button" className="secondary" onClick={() => void refresh()}>
              Retry
            </button>
            <button type="button" className="secondary error-dismiss" onClick={() => setErr(null)}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          <section className="dashboard-cards" aria-label="Match statistics">
            <button
              type="button"
              className="dash-card dash-card--clickable dash-card--accent-a"
              onClick={() => filterByBand("A")}
              aria-label={`Filter to A-tier matches (${stats.aTier})`}
            >
              <span className="dash-label">A matches</span>
              <strong className="dash-value band-a">{stats.aTier}</strong>
            </button>
            <button
              type="button"
              className="dash-card dash-card--clickable dash-card--accent-b"
              onClick={() => filterByBand("B")}
              aria-label={`Filter to A and B-tier matches (${stats.bTier} B-tier)`}
            >
              <span className="dash-label">B matches</span>
              <strong className="dash-value band-b">{stats.bTier}</strong>
            </button>
            <button
              type="button"
              className="dash-card dash-card--clickable dash-card--accent-fit"
              onClick={() => {
                resetListingFilters({ minBand: "", minScore: 70 });
                document.getElementById("jobs-section")?.scrollIntoView({ behavior: "smooth" });
              }}
              aria-label={`Show all high-fit matches (${stats.highFit})`}
            >
              <span className="dash-label">High fit (70+)</span>
              <strong className="dash-value">{stats.highFit}</strong>
            </button>
            <div className="dash-card">
              <span className="dash-label">Active employers</span>
              <strong className="dash-value">{activeEmployers}</strong>
            </div>
            <button
              type="button"
              className="dash-card dash-card--clickable"
              onClick={() => {
                resetListingFilters({ triage: "hidden", minBand: "" });
                document.getElementById("jobs-section")?.scrollIntoView({ behavior: "smooth" });
              }}
              aria-label={`Show hidden jobs (${stats.hidden})`}
            >
              <span className="dash-label">Jobs tracked</span>
              <strong className="dash-value">{stats.total}</strong>
              {stats.hidden > 0 ? <span className="dash-sublabel">{stats.hidden} hidden</span> : null}
            </button>
          </section>

          <section className="scan-panel" id="scan-section">
            <h2>Scan &amp; profile</h2>
            <p className="hint scan-hint">
              Last scan: <strong>{formatRelativeTime(lastScan?.finishedAt || lastScan?.startedAt)}</strong>
              {lastScan?.employerCount != null ? (
                <>
                  {" "}
                  · {lastScan.successful}/{lastScan.employerCount} employers OK
                  {(lastScan.failed ?? 0) > 0 ? ` · ${lastScan.failed} failed` : ""}
                </>
              ) : null}
            </p>
            <div className="toolbar toolbar-scan">
              <button
                type="button"
                disabled={scanning}
                onClick={() => void runScan()}
                className="scan-primary-btn"
                aria-busy={scanning}
              >
                {scanning ? `Scanning… ${formatDuration(scanElapsed)}` : "Scan all target employers"}
              </button>
            </div>
            {scanning ? (
              <div className="scan-progress" role="status" aria-live="polite">
                <div className="scan-progress-bar" />
                <p className="hint">
                  Fetching roles and descriptions from {activeEmployers} employers — this may take a few minutes. Keep
                  this tab open.
                </p>
              </div>
            ) : null}

            <div className="scan-profile-block">
              <label className="profile-select">
                Scoring profile
                <select
                  value={profileSlug}
                  onChange={(e) => setProfileSlug(e.target.value)}
                  disabled={busy}
                  aria-describedby="profile-impact-hint"
                >
                  {presetProfiles.length ? (
                    <optgroup label="Example presets">
                      {presetProfiles.map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.headline}
                          {p.isDefault ? " (default)" : ""}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {customProfiles.length ? (
                    <optgroup label="Your profiles">
                      {customProfiles.map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.headline}
                          {p.sourceFileName ? ` · ${p.sourceFileName}` : ""}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </label>
              {activeProfile ? (
                <p id="profile-impact-hint" className="profile-impact-hint">
                  Scoring for <strong>{activeProfile.headline}</strong>
                  {activeProfile.origin === "custom" ? " (yours, this browser)" : " (shared example preset)"}
                  {activeProfile.roleFamilies?.length
                    ? ` — targets ${activeProfile.roleFamilies.slice(0, 3).join(", ")}`
                    : ""}
                  {activeProfile.yearsExperience ? ` · ${activeProfile.yearsExperience}+ yrs experience floor` : ""}
                </p>
              ) : null}
            </div>

            {scanResult?.employerCount != null ? (
              <div className="scan-summary" role="status">
                <strong>Scan complete</strong>
                <div className="scan-summary-grid">
                  <span className="scan-stat scan-stat--ok">{scanResult.successful} succeeded</span>
                  {(scanResult.failed ?? 0) > 0 ? (
                    <button type="button" className="scan-stat scan-stat--fail" onClick={scrollToBrokenEmployers}>
                      {scanResult.failed} failed — view employers
                    </button>
                  ) : (
                    <span className="scan-stat">0 failures</span>
                  )}
                  <span className="scan-stat">{scanResult.jobsFound} jobs found</span>
                  {(scanResult.jobsNew ?? 0) > 0 ? (
                    <button
                      type="button"
                      className="scan-stat scan-stat--new"
                      onClick={viewNewJobs}
                      aria-label={`View ${scanResult.jobsNew} new jobs`}
                    >
                      {scanResult.jobsNew} new — view
                    </button>
                  ) : (
                    <span className="scan-stat">0 new</span>
                  )}
                  <span className="scan-stat">{scanResult.aTier} A-tier</span>
                  <span className="scan-stat">{scanResult.bTier} B-tier</span>
                  <span className="scan-stat">{formatDuration(scanResult.durationMs)}</span>
                </div>
                {scanResult.errors?.length ? (
                  <ul className="callout-list">
                    {scanResult.errors.slice(0, 5).map((e, i) => (
                      <li key={i}>
                        <strong>{e.employerName}</strong>: {e.error}
                      </li>
                    ))}
                    {(scanResult.errors.length ?? 0) > 5 ? (
                      <li>…and {scanResult.errors.length - 5} more</li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="scan-panel" id="profile-section">
            <h2>Your profile</h2>
            <p className="hint">
              Matching uses the selected profile — not a single hardcoded executive. Presets are generic examples.
              Uploaded CVs stay attached to this browser only.
            </p>
            <input
              ref={fileInput}
              className="visually-hidden"
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadCv(file);
              }}
            />
            <div className="toolbar profile-upload-row">
              <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>
                {uploading ? "Reading CV…" : "Upload CV (PDF or text)"}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => setPasteOpen((v) => !v)}>
                Paste a profile
              </button>
              {activeProfile?.origin === "custom" ? (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => void deleteCustomProfile(activeProfile.slug)}
                >
                  Remove this profile
                </button>
              ) : null}
            </div>
            {pasteOpen ? (
              <div className="paste-profile">
                <label>
                  Headline
                  <input
                    type="text"
                    value={pasteHeadline}
                    onChange={(e) => setPasteHeadline(e.target.value)}
                    placeholder="e.g. Head of Operations"
                  />
                </label>
                <label>
                  CV or profile text
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="Paste a CV, LinkedIn About section, or skills summary…"
                    rows={8}
                  />
                </label>
                <button type="button" disabled={busy || pasteText.trim().length < 80} onClick={() => void submitPastedProfile()}>
                  Create profile &amp; score jobs
                </button>
              </div>
            ) : null}
          </section>

          <section className="jobs-panel" id="jobs-section">
            <div className="card-heading-row">
              <h2>
                {showHidden
                  ? "Hidden jobs"
                  : showShortlisted
                    ? "Shortlisted jobs"
                    : showNewOnly
                      ? "New jobs"
                      : "Matched jobs"}
              </h2>
              <span className="meta-pill">
                Showing <strong>{displayedJobs.length}</strong>
                {hasMoreJobs ? ` of ${totalMatching} loaded` : ""}
                {showNewOnly ? " · from latest scan" : ""}
                {locationFilter.trim() ? ` in "${locationFilter.trim()}"` : ""}
                {debouncedQ ? ` · “${debouncedQ}”` : ""}
                {!showHidden && stats.hidden ? ` · ${stats.hidden} hidden` : ""}
                {!showShortlisted && stats.shortlisted ? ` · ${stats.shortlisted} shortlisted` : ""}
              </span>
            </div>

            {showNewOnly ? (
              <p className="hint new-jobs-hint">
                Roles first retrieved in the latest scan.{" "}
                <button type="button" className="linkish" onClick={() => setTriageFilter("active")}>
                  Show all jobs
                </button>
              </p>
            ) : null}

            <div className="jobs-filters">
              <div className="jobs-filters-primary">
                <div className="filter-group">
                  <span className="filter-label" id="triage-label">
                    Status
                  </span>
                  <div className="segmented-control" role="group" aria-labelledby="triage-label">
                    {(
                      [
                        { value: "active" as const, label: "All active" },
                        { value: "new" as const, label: "New" },
                        { value: "shortlisted" as const, label: `Shortlisted${stats.shortlisted ? ` (${stats.shortlisted})` : ""}` },
                        { value: "hidden" as const, label: `Hidden${stats.hidden ? ` (${stats.hidden})` : ""}` },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={triage === opt.value ? "segmented-active" : undefined}
                        onClick={() => setTriageFilter(opt.value)}
                        disabled={busy}
                        aria-pressed={triage === opt.value}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="filter-group">
                  <span className="filter-label" id="min-band-label">
                    Min band
                  </span>
                  <div className="segmented-control" role="group" aria-labelledby="min-band-label">
                    {(
                      [
                        { value: "" as const, label: "All" },
                        { value: "A" as const, label: "A only" },
                        { value: "B" as const, label: "A + B" },
                        { value: "C" as const, label: "A + B + C" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value || "all"}
                        type="button"
                        className={minBand === opt.value ? "segmented-active" : undefined}
                        onClick={() => setMinBand(opt.value)}
                        disabled={busy}
                        aria-pressed={minBand === opt.value}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="profile-select jobs-search-field">
                  Search
                  <input
                    type="search"
                    className="location-filter-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Title, employer, or description"
                    aria-label="Search jobs by title, employer, or description"
                  />
                </label>
                <div className="jobs-filters-actions">
                  {activeFilterCount > 0 ? (
                    <span className="filter-count-pill">{activeFilterCount} active</span>
                  ) : null}
                  <button
                    type="button"
                    className="secondary more-filters-toggle"
                    aria-expanded={moreFiltersOpen}
                    onClick={() => setMoreFiltersOpen((open) => !open)}
                  >
                    More filters{extraFilterCount ? ` (${extraFilterCount})` : ""}
                  </button>
                  {activeFilterCount > 0 ? (
                    <button type="button" className="secondary" onClick={() => resetListingFilters()}>
                      Clear all
                    </button>
                  ) : null}
                </div>
              </div>

              {moreFiltersOpen ? (
                <div className="jobs-filters-extra">
                  <label className="profile-select">
                    Location
                    <input
                      type="search"
                      className="location-filter-input"
                      value={locationFilter}
                      onChange={(e) => setLocationFilter(e.target.value)}
                      placeholder="e.g. Zurich, Zug"
                      title="Filter by location substring (comma-separated OR)."
                      aria-label="Filter jobs by location"
                    />
                  </label>
                  <label className="profile-select">
                    Employer
                    <input
                      type="search"
                      className="location-filter-input"
                      list="job-employer-list"
                      value={employerPicker}
                      onChange={(e) => onEmployerPickerChange(e.target.value)}
                      placeholder="All employers"
                      aria-label="Filter by employer"
                      autoComplete="off"
                    />
                    <datalist id="job-employer-list">
                      {employerDatalist.map((e) => (
                        <option key={e.id} value={e.name} />
                      ))}
                    </datalist>
                  </label>
                  <div className="filter-group">
                    <span className="filter-label" id="retrieved-label">
                      Retrieved
                    </span>
                    <div className="segmented-control" role="group" aria-labelledby="retrieved-label">
                      {(
                        [
                          { value: null, label: "All time" },
                          { value: 7, label: "Last 7 days" },
                          { value: 30, label: "Last 30 days" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          className={seenDays === opt.value ? "segmented-active" : undefined}
                          onClick={() => setSeenDays(opt.value)}
                          disabled={busy}
                          aria-pressed={seenDays === opt.value}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="filter-group">
                    <span className="filter-label" id="min-score-label">
                      Min score
                    </span>
                    <div className="segmented-control" role="group" aria-labelledby="min-score-label">
                      {MIN_SCORE_PRESETS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={minScore === opt.value ? "segmented-active" : undefined}
                          onClick={() => setMinScore(opt.value)}
                          disabled={busy}
                          aria-pressed={minScore === opt.value}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="profile-select checkbox-inline">
                    <input
                      type="checkbox"
                      checked={hasDescription}
                      onChange={(e) => setHasDescription(e.target.checked)}
                      disabled={busy}
                    />
                    Has description
                  </label>
                  <div className="filter-chip-block">
                    <span className="filter-label" id="role-family-label">
                      Role family
                    </span>
                    <div className="filter-chips" role="group" aria-labelledby="role-family-label">
                      {ROLE_FAMILY_FILTERS.map((family) => {
                        const active = roleFamilies.includes(family.id);
                        return (
                          <button
                            key={family.id}
                            type="button"
                            className={active ? "filter-chip filter-chip--active" : "filter-chip"}
                            aria-pressed={active}
                            disabled={busy}
                            onClick={() => toggleRoleFamily(family.id)}
                          >
                            {family.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="filter-chip-block">
                    <span className="filter-label" id="seniority-label">
                      Seniority
                    </span>
                    <div className="filter-chips" role="group" aria-labelledby="seniority-label">
                      {SENIORITY_FILTERS.map((level) => {
                        const active = seniorities.includes(level.id);
                        return (
                          <button
                            key={level.id}
                            type="button"
                            className={active ? "filter-chip filter-chip--active" : "filter-chip"}
                            aria-pressed={active}
                            disabled={busy}
                            onClick={() => toggleSeniority(level.id)}
                          >
                            {level.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {hasMoreJobs ? (
              <p className="load-more-hint" role="status">
                Showing top {jobs.length} of <strong>{totalMatching}</strong> matches by score. Load more to see
                additional roles.
              </p>
            ) : null}

            <div className="table-shell">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Score</th>
                    <th>Band</th>
                    <th>Employer</th>
                    <th>Role</th>
                    <th>Location</th>
                    <th>Retrieved</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedJobs.map((j) => {
                    const newlyAdded = isJobNewlyAdded(j);
                    return (
                    <tr
                      key={j.id}
                      className={[
                        j.matchBand === "A" ? "row-highlight" : "",
                        newlyAdded ? "row-new" : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined}
                      data-band={j.matchBand}
                      data-new={newlyAdded ? "true" : undefined}
                    >
                      <td
                        className={`fit-cell ${bandClass(j.matchBand)}`}
                        title={scoreHint(j)}
                        tabIndex={0}
                        aria-label={`Score ${j.matchScore}, ${j.matchBand} tier. ${scoreHint(j)}`}
                      >
                        {j.matchScore}
                      </td>
                      <td>
                        <span className={`pill pill-band ${bandClass(j.matchBand)}`}>{j.matchBand}</span>
                      </td>
                      <td>
                        <span className="employer-priority">#{j.employerPriority}</span> {j.employer}
                      </td>
                      <td className="cell-title">
                        <div className="cell-title-inner">
                          <button
                            type="button"
                            className="linkish"
                            onClick={() => void openJob(j)}
                            aria-label={`View details for ${j.title} at ${j.employer}`}
                          >
                            {j.title}
                          </button>
                          {newlyAdded ? <span className="job-new-badge">New</span> : null}
                          {j.applicationStatus === "shortlisted" ? (
                            <span className="job-status-mark">Shortlisted</span>
                          ) : null}
                          {j.seniority && j.seniority !== "unknown" ? (
                            <span className="job-seniority-mark">{j.seniority}</span>
                          ) : null}
                          {j.roleFamilies?.[0] ? (
                            <span className="job-family-mark">{formatRoleFamily(j.roleFamilies[0])}</span>
                          ) : null}
                        </div>
                        {j.descriptionPreview ? (
                          <p className="job-excerpt">
                            {j.descriptionPreview}{" "}
                            <button type="button" className="linkish" onClick={() => void openJob(j)}>
                              View
                            </button>
                          </p>
                        ) : (
                          <p className="job-excerpt job-excerpt--empty">No description stored yet — open to check after the next scan.</p>
                        )}
                      </td>
                      <td>{j.location || "—"}</td>
                      <td className="cell-fetched">
                        <time dateTime={j.lastSeenAt} title={`First retrieved ${formatAbsolute(j.firstSeenAt)}`}>
                          {formatRelativeTime(j.lastSeenAt)}
                        </time>
                      </td>
                      <td className="cell-actions">
                        <div className="row-actions">
                          <a
                            href={j.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="link-apply"
                            aria-label={`Open ${j.title} posting`}
                          >
                            Open
                          </a>
                          {!j.hidden ? (
                            <>
                              <button
                                type="button"
                                className="secondary job-action-btn"
                                disabled={busy || j.applicationStatus === "shortlisted"}
                                onClick={() => void updateStatus(j.id, "shortlisted")}
                                aria-label={
                                  j.applicationStatus === "shortlisted"
                                    ? `${j.title} is shortlisted`
                                    : `Shortlist ${j.title}`
                                }
                              >
                                {j.applicationStatus === "shortlisted" ? "Shortlisted" : "Shortlist"}
                              </button>
                              <button
                                type="button"
                                className="secondary job-action-btn job-action-btn--muted"
                                disabled={busy}
                                onClick={() => void hideJob(j.id, true)}
                                title="Hide from the matched list (survives re-scan)"
                                aria-label={`Hide ${j.title}`}
                              >
                                Hide
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="secondary job-action-btn"
                              disabled={busy}
                              onClick={() => void hideJob(j.id, false)}
                              aria-label={`Unhide ${j.title}`}
                            >
                              Unhide
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {hasMoreJobs ? (
              <div className="load-more-row">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => setJobLimit((n) => n + JOB_PAGE_SIZE)}
                >
                  Load {Math.min(JOB_PAGE_SIZE, totalMatching - jobs.length)} more jobs
                </button>
              </div>
            ) : null}

            {displayedJobs.length === 0 ? (
              <div className="empty-state">
                {showHidden ? (
                  <>
                    <p className="empty-state-title">No hidden jobs</p>
                    <p className="hint empty-state-hint">
                      Jobs you hide will appear here. Switch status back to <strong>All active</strong> to return to
                      matches.
                    </p>
                  </>
                ) : showShortlisted ? (
                  <>
                    <p className="empty-state-title">No shortlisted jobs</p>
                    <p className="hint empty-state-hint">
                      Use <strong>Shortlist</strong> on a role to save it here. Switch status back to{" "}
                      <strong>All active</strong> to return to matches.
                    </p>
                  </>
                ) : triage === "new" ? (
                  <>
                    <p className="empty-state-title">No new jobs from the latest scan</p>
                    <p className="hint empty-state-hint">
                      New means roles first retrieved in the most recent scan.{" "}
                      <button type="button" className="linkish" onClick={() => setTriageFilter("active")}>
                        Show all jobs
                      </button>
                    </p>
                  </>
                ) : hiddenByFilters ? (
                  <>
                    <p className="empty-state-title">No jobs match your filters</p>
                    <p className="hint empty-state-hint">
                      Try lowering the min band or clearing search.{" "}
                      <button type="button" className="linkish" onClick={() => resetListingFilters()}>
                        Reset filters
                      </button>
                    </p>
                  </>
                ) : universeJobCount === 0 ? (
                  <>
                    <p className="empty-state-title">No jobs yet</p>
                    <p className="hint empty-state-hint">
                      Scan official careers pages, then upload a CV so matching uses your background.
                    </p>
                    <div className="empty-state-actions">
                      <button type="button" onClick={() => void runScan()} disabled={scanning}>
                        Scan employers
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="empty-state-title">No matches for this profile yet</p>
                    <p className="hint empty-state-hint">
                      Try another profile, upload a CV, or run a fresh scan. {universeJobCount} jobs are already stored.
                    </p>
                  </>
                )}
              </div>
            ) : null}
          </section>

          <section className="scan-panel" id="employers-section">
            <details
              className="employers-disclosure"
              open={employersOpen}
              onToggle={(e) => setEmployersOpen((e.target as HTMLDetailsElement).open)}
            >
              <summary className="employers-summary">
                <h2>Employer universe</h2>
                <span className="meta-pill meta-pill--muted">
                  {employers.length} employers · {activeEmployers} active
                  {brokenEmployers.length > 0 ? (
                    <span className="broken-badge"> · {brokenEmployers.length} broken</span>
                  ) : null}
                </span>
              </summary>
              <p className="hint">
                Secondary reference — most people focus on matched jobs above. Broken sources need adapter fixes.
              </p>
              <div className="employer-filters">
                <label className="profile-select">
                  Search
                  <input
                    type="search"
                    value={employerSearch}
                    onChange={(e) => setEmployerSearch(e.target.value)}
                    placeholder="Name or region…"
                    aria-label="Search employers"
                  />
                </label>
                <label className="profile-select">
                  Health
                  <select
                    value={employerHealthFilter}
                    onChange={(e) => setEmployerHealthFilter(e.target.value as typeof employerHealthFilter)}
                    aria-label="Filter by source health"
                  >
                    <option value="">All</option>
                    <option value="healthy">Healthy</option>
                    <option value="broken">Broken</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </label>
                <label className="profile-select checkbox-inline">
                  <input
                    type="checkbox"
                    checked={showBrokenOnly}
                    onChange={(e) => setShowBrokenOnly(e.target.checked)}
                  />
                  Broken only
                </label>
              </div>
              <div className="table-shell table-shell--employers">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Priority</th>
                      <th>Employer</th>
                      <th>Source</th>
                      <th>Health</th>
                      <th>Jobs</th>
                      <th>Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEmployers.map((e) => (
                      <tr key={e.id} className={e.sourceHealth === "broken" ? "row-broken" : undefined}>
                        <td>{e.targetPriority}</td>
                        <td>
                          {e.name}
                          {e.headquarters ? <span className="employer-region"> · {e.headquarters}</span> : null}
                        </td>
                        <td>{e.sourceType}</td>
                        <td>
                          <span
                            className={`health-chip health-${e.sourceHealth.toLowerCase()}`}
                            title={e.sourceHealth === "broken" ? "Source adapter needs fix" : undefined}
                          >
                            {e.sourceHealth}
                          </span>
                        </td>
                        <td>{e._count.jobs}</td>
                        <td>
                          <span className={e.active ? "status-chip status-active" : "status-chip status-inactive"}>
                            {e.active ? "Active" : "Inactive"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredEmployers.length === 0 ? <p className="hint">No employers match your search.</p> : null}
            </details>
          </section>
        </>
      )}

      {selectedJob ? (
        <div
          className="job-detail-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="job-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedJob(null);
          }}
        >
          <div className="job-detail-panel">
            <div className="card-heading-row">
              <p className="job-detail-kicker">{selectedJob.employer}</p>
              <button type="button" className="secondary" onClick={() => setSelectedJob(null)} aria-label="Close job details">
                Close
              </button>
            </div>
            <h2 id="job-detail-title">
              {selectedJob.title}
              {isJobNewlyAdded(selectedJob) ? <span className="job-new-badge job-new-badge--detail">New</span> : null}
            </h2>
            <p className="job-detail-meta">
              {selectedJob.location || "Location unknown"}
              <span className="job-detail-sep">·</span>
              Last retrieved {formatAbsolute(selectedJob.lastSeenAt)}
              <span className="job-detail-sep">·</span>
              First retrieved {formatAbsolute(selectedJob.firstSeenAt)}
            </p>
            <div className="match-breakdown">
              <p className={`match-headline ${bandClass(selectedJob.matchBand)}`}>
                {selectedJob.matchScore} / 100 — {selectedJob.matchBand}-tier match
              </p>
              <div className="match-scores">
                {selectedJob.roleFit != null ? <span>Role: {selectedJob.roleFit}</span> : null}
                {selectedJob.domainFit != null ? <span>Domain: {selectedJob.domainFit}</span> : null}
                {selectedJob.seniorityFit != null ? <span>Seniority: {selectedJob.seniorityFit}</span> : null}
                {selectedJob.locationFit != null ? <span>Location: {selectedJob.locationFit}</span> : null}
              </div>
              {selectedJob.evidence.length ? (
                <div>
                  <strong>Why it matches</strong>
                  <ul>
                    {selectedJob.evidence.map((x) => (
                      <li key={x}>✓ {x}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {selectedJob.gaps.length ? (
                <div>
                  <strong>Potential gaps</strong>
                  <ul>
                    {selectedJob.gaps.map((x) => (
                      <li key={x}>△ {x}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
            <article className="job-article">
              <h3>Description</h3>
              {detailLoading && !selectedJob.description ? (
                <p className="hint">Loading full description…</p>
              ) : selectedJob.description ? (
                <p>{selectedJob.description}</p>
              ) : (
                <p className="hint">
                  No full description stored yet. Open the official posting, or run a scan to fetch detail pages for
                  new roles.
                </p>
              )}
            </article>
            <a href={selectedJob.url} target="_blank" rel="noopener noreferrer" className="link-apply">
              Open official posting
            </a>
            <div className="job-actions-stack job-detail-actions">
              {!selectedJob.hidden ? (
                <>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || selectedJob.applicationStatus === "shortlisted"}
                    onClick={() => void updateStatus(selectedJob.id, "shortlisted")}
                  >
                    {selectedJob.applicationStatus === "shortlisted" ? "Shortlisted" : "Add to shortlist"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => void hideJob(selectedJob.id, true)}
                  >
                    Hide job
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => void hideJob(selectedJob.id, false)}
                >
                  Unhide job
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <footer className="page-footer">
        <p>
          Zurich Job Tracker · Official employer sources only · Profiles you upload stay on this browser · See README to
          run a shared instance
        </p>
      </footer>
    </div>
  );
}
