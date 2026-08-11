export type ProfilePart = {
  id: string;
  label: string;
  text: string;
  addedAt: string;
};

export type JobRecord = {
  id: string;
  title: string;
  company: string;
  url: string;
  description: string;
  addedAt: string;
  /** First time this apply URL entered the pool; preserved across fetch/replace. */
  firstSeenAt?: string;
  /** Set when you mark the listing as applied; preserved across fetch/replace (by URL). */
  appliedAt?: string;
  source?: string;
  /** Stable id from the source board — used for permanent hide */
  externalId?: string;
  country?: string;
  city?: string;
  location?: string;
  tags?: string;
  postedAt?: string;
  postedEpoch?: number;
  salary?: string;
  /** 0–100 lexical fit vs uploaded CV; GET /api/jobs only. */
  fitScore?: number;
  /** Which academic-title family matched the filter (professor, dozent_lecturer, …). */
  titleFamily?: string;
};

/** Payload when importing jobs (server assigns id, addedAt). */
export type JobInput = Omit<JobRecord, "id" | "addedAt">;

export type ExcludedJobEntry = {
  key: string;
  title: string;
  company: string;
  url: string;
  excludedAt: string;
};

/** Career-board fetch lists (saved from UI overrides env-assembled defaults). */
export type JobSourcesConfigV1 = {
  ashbyBoards: string[];
  leverSlugs: string[];
  greenhouseTokens: string[];
  nextDataUrls: string[];
  rssFeeds: string[];
  personioXmlUrls: string[];
  scrapeUrls: string[];
  smartRecruitersRipple: boolean;
  /** Enabled Swiss institution source ids (see SWISS_INSTITUTION_SOURCES). */
  swissSourceIds?: string[];
};

export type AppStore = {
  profileParts: ProfilePart[];
  jobs: JobRecord[];
  /** When set, fetch uses this exactly (ignores CAREER_* env for these lists). */
  jobSourcesConfig?: JobSourcesConfigV1;
};
