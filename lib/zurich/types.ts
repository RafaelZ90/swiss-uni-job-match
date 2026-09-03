export type Location = {
  label: string;
  city?: string;
  canton?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
};

export type EmployerSeed = {
  rank: number;
  name: string;
  slug: string;
  website: string;
  careersUrl: string;
  city: string;
  country: string;
  sectors: string[];
  targetRoleFamilies: string[];
  fitScore: number;
  fitReasons: string[];
  geographicStatus: "confirmed" | "probable" | "needs_verification";
  sourceType:
    | "workday"
    | "greenhouse"
    | "lever"
    | "smartrecruiters"
    | "successfactors"
    | "custom_api"
    | "html"
    | "playwright"
    | "unknown";
  tier: number;
  active?: boolean;
};

export type Skill = {
  name: string;
  weight: number;
  category?: string;
};

export type Education = {
  degree: string;
  institution: string;
  field?: string;
  year?: number;
};

export type Language = {
  language: string;
  level: string;
};

export type CandidateProfileData = {
  slug: string;
  version: string;
  headline: string;
  yearsExperience: number;
  skills: Skill[];
  industries: string[];
  roleFamilies: string[];
  seniorityFloor: string;
  education: Education[];
  languages: Language[];
  locations: Location[];
  workAuthorisation: string[];
  exclusions: string[];
  preferredSectors: { sector: string; weight: number }[];
  preferredKeywords: { keyword: string; weight: number }[];
  isDefault?: boolean;
};

export type MatchReason = {
  category: string;
  text: string;
  weight: number;
};

export type JobSource = {
  adapter: string;
  url: string;
  fetchedAt: Date;
};

export type RawJob = {
  externalId?: string;
  url: string;
  title: string;
  description?: string;
  requirements?: string;
  locationText?: string;
  locations?: Location[];
  remoteType?: "onsite" | "hybrid" | "remote" | "unknown";
  employmentType?: "full_time" | "part_time" | "contract" | "temporary" | "unknown";
  department?: string;
  postedAt?: Date;
};

export type HealthCheckResult = {
  healthy: boolean;
  responseTimeMs: number;
  jobsFound?: number;
  error?: string;
  checkedAt: Date;
};

export interface JobSourceAdapter {
  readonly name: string;
  canHandle(url: string): boolean;
  discover(careersUrl: string, employerName: string): Promise<RawJob[]>;
  fetchJob(url: string): Promise<RawJob>;
  healthCheck(careersUrl: string): Promise<HealthCheckResult>;
}

export type DeterministicScoreBreakdown = {
  total: number;
  roleFit: number;
  seniority: number;
  domainFit: number;
  functionalFit: number;
  location: number;
  languageAuth: number;
  penalties: string[];
  bonuses: string[];
};

export type ScanError = {
  employerId: string;
  employerName: string;
  error: string;
  permanent?: boolean;
};

export type ScanSummary = {
  scanId: string;
  employerCount: number;
  successful: number;
  failed: number;
  jobsFound: number;
  jobsNew: number;
  jobsChanged: number;
  jobsClosed: number;
  highFit: number;
  aTier: number;
  bTier: number;
  errors: ScanError[];
  durationMs: number;
  finishedAt: Date;
  startedAt?: Date;
  /** Up to 200 ids created during this scan (for UI highlight). */
  newJobIds?: string[];
};
