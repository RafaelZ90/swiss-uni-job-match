import { keywordsForRoleFamilies, ROLE_FAMILY_FILTERS } from "./roleFamilies";

export type MatchBand = "A" | "B" | "C" | "D";
export type SeniorityId = "entry" | "mid" | "senior" | "lead" | "director" | "executive" | "unknown";
export type JobTriage = "active" | "new" | "shortlisted" | "hidden";

export const MIN_BAND_TO_VALUES: Record<"A" | "B" | "C", MatchBand[]> = {
  A: ["A"],
  B: ["A", "B"],
  C: ["A", "B", "C"],
};

export const SENIORITY_FILTERS: { id: SeniorityId; label: string }[] = [
  { id: "executive", label: "Executive" },
  { id: "director", label: "Director" },
  { id: "lead", label: "Lead" },
  { id: "senior", label: "Senior" },
  { id: "mid", label: "Mid" },
  { id: "entry", label: "Entry" },
  { id: "unknown", label: "Unspecified" },
];

export const MIN_SCORE_PRESETS = [
  { value: 0, label: "Any" },
  { value: 50, label: "50+" },
  { value: 70, label: "70+" },
  { value: 85, label: "85+" },
] as const;

export const SEEN_DAY_OPTIONS = [7, 30] as const;

const SENIORITY_IDS = new Set<string>(SENIORITY_FILTERS.map((s) => s.id));
const ROLE_FAMILY_IDS = new Set(ROLE_FAMILY_FILTERS.map((f) => f.id));

export type JobListFilters = {
  minScore: number;
  minBand: "" | "A" | "B" | "C";
  exactBand: MatchBand | "";
  employerId: string;
  jobStatus: string;
  includeHidden: boolean;
  onlyHidden: boolean;
  onlyShortlisted: boolean;
  onlyNew: boolean;
  /** Lower bound for firstSeenAt when onlyNew — typically the latest scan startedAt. */
  firstSeenSince: Date | null;
  triage: JobTriage;
  q: string;
  location: string;
  roleFamilies: string[];
  seniorities: SeniorityId[];
  seenDays: number | null;
  hasDescription: boolean;
};

function parseCsv(value: string | null): string[] {
  if (!value) return [];
  const parts = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.filter((part, i) => parts.indexOf(part) === i);
}

export function parseJobListParams(searchParams: URLSearchParams): JobListFilters {
  const minScoreRaw = Number(searchParams.get("minScore") || "0");
  const minScore = Number.isFinite(minScoreRaw) ? Math.max(0, Math.min(100, minScoreRaw)) : 0;

  const minBandRaw = (searchParams.get("minBand") || "").toUpperCase();
  const minBand = minBandRaw === "A" || minBandRaw === "B" || minBandRaw === "C" ? minBandRaw : "";

  const bandRaw = (searchParams.get("band") || "").toUpperCase();
  const exactBand =
    bandRaw === "A" || bandRaw === "B" || bandRaw === "C" || bandRaw === "D" ? (bandRaw as MatchBand) : "";

  const seenRaw = Number(searchParams.get("seenDays") || "");
  const seenDays = seenRaw === 7 || seenRaw === 30 ? seenRaw : null;

  const triageRaw = (searchParams.get("triage") || "").toLowerCase();
  let triage: JobTriage = "active";
  if (triageRaw === "new" || triageRaw === "shortlisted" || triageRaw === "hidden") {
    triage = triageRaw;
  }

  const onlyHidden = searchParams.get("onlyHidden") === "true" || triage === "hidden";
  const onlyShortlisted = searchParams.get("onlyShortlisted") === "true" || triage === "shortlisted";
  const onlyNew = searchParams.get("onlyNew") === "true" || triage === "new";

  if (onlyHidden) triage = "hidden";
  else if (onlyShortlisted) triage = "shortlisted";
  else if (onlyNew) triage = "new";

  const firstSeenRaw = searchParams.get("firstSeenSince");
  let firstSeenSince: Date | null = null;
  if (firstSeenRaw) {
    const parsed = new Date(firstSeenRaw);
    if (!Number.isNaN(parsed.getTime())) firstSeenSince = parsed;
  }

  return {
    minScore,
    minBand,
    exactBand,
    employerId: searchParams.get("employerId")?.trim() || "",
    jobStatus: searchParams.get("status") || "active",
    includeHidden: searchParams.get("includeHidden") === "true",
    onlyHidden,
    onlyShortlisted,
    onlyNew,
    firstSeenSince,
    triage,
    q: searchParams.get("q")?.trim() || "",
    location: searchParams.get("location")?.trim() || "",
    roleFamilies: parseCsv(searchParams.get("roleFamily")).filter((id) => ROLE_FAMILY_IDS.has(id)),
    seniorities: parseCsv(searchParams.get("seniority")).filter((id): id is SeniorityId => SENIORITY_IDS.has(id)),
    seenDays,
    hasDescription: searchParams.get("hasDescription") === "true",
  };
}

export function buildJobWhere(filters: JobListFilters): Record<string, unknown> {
  const job: Record<string, unknown> = {
    status: filters.jobStatus,
  };

  if (filters.onlyHidden) {
    job.hidden = true;
  } else if (filters.onlyShortlisted) {
    job.hidden = false;
    job.applicationStatus = "shortlisted";
  } else if (filters.onlyNew) {
    // "New" = first seen in the latest scan window (not applicationStatus).
    job.hidden = false;
    if (filters.firstSeenSince) {
      job.firstSeenAt = { gte: filters.firstSeenSince };
    }
  } else if (!filters.includeHidden) {
    job.hidden = false;
  }

  if (filters.employerId) job.employerId = filters.employerId;
  if (filters.seniorities.length) job.seniority = { in: filters.seniorities };
  if (filters.seenDays) {
    job.lastSeenAt = { gte: new Date(Date.now() - filters.seenDays * 86_400_000) };
  }
  if (filters.hasDescription) {
    job.description = { not: "" };
  }

  const and: Record<string, unknown>[] = [];

  if (filters.q) {
    and.push({
      OR: [
        { title: { contains: filters.q, mode: "insensitive" } },
        { description: { contains: filters.q, mode: "insensitive" } },
        { locationText: { contains: filters.q, mode: "insensitive" } },
        { employer: { name: { contains: filters.q, mode: "insensitive" } } },
      ],
    });
  }

  const locationParts = parseCsv(filters.location);
  if (locationParts.length) {
    and.push({
      OR: locationParts.map((part) => ({
        locationText: { contains: part, mode: "insensitive" as const },
      })),
    });
  }

  const familyKeywords = keywordsForRoleFamilies(filters.roleFamilies);
  if (familyKeywords.length) {
    and.push({
      OR: familyKeywords.flatMap((keyword) => [
        { title: { contains: keyword, mode: "insensitive" as const } },
        { description: { contains: keyword, mode: "insensitive" as const } },
      ]),
    });
  }

  if (and.length === 1) Object.assign(job, and[0]);
  else if (and.length > 1) job.AND = and;

  return job;
}

export function buildMatchWhere(profileId: string, filters: JobListFilters): Record<string, unknown> {
  // New / shortlisted / hidden triage should show the full set for that bucket.
  const skipBand = filters.onlyHidden || filters.onlyShortlisted || filters.onlyNew;
  const match: Record<string, unknown> = {
    profileId,
    job: buildJobWhere(filters),
  };

  if (!skipBand) {
    if (filters.minBand) {
      match.matchBand = { in: MIN_BAND_TO_VALUES[filters.minBand] };
    } else if (filters.exactBand) {
      match.matchBand = filters.exactBand;
    }
  }

  if (filters.minScore > 0 && !skipBand) {
    match.finalScore = { gte: filters.minScore };
  }

  return match;
}

/** Count how many listing filters differ from dashboard defaults (A+B, all active). */
export function countActiveListingFilters(filters: {
  triage: JobTriage;
  minBand: "" | "A" | "B" | "C";
  minScore: number;
  q: string;
  location: string;
  employerId: string;
  roleFamilies: string[];
  seniorities: string[];
  seenDays: number | null;
  hasDescription: boolean;
}): number {
  let n = 0;
  if (filters.triage !== "active") n += 1;
  if (filters.minBand !== "B") n += 1;
  if (filters.minScore > 0) n += 1;
  if (filters.q) n += 1;
  if (filters.location) n += 1;
  if (filters.employerId) n += 1;
  if (filters.roleFamilies.length) n += 1;
  if (filters.seniorities.length) n += 1;
  if (filters.seenDays) n += 1;
  if (filters.hasDescription) n += 1;
  return n;
}

export { ROLE_FAMILY_FILTERS };
