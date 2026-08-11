import type { JobSourcesConfigV1 } from "../types";

function isNonEmptyString(s: unknown): s is string {
  return typeof s === "string" && s.trim().length > 0;
}

function assertUrl(line: string, field: string, errors: string[]): void {
  try {
    const u = new URL(line);
    if (!u.protocol.startsWith("http")) errors.push(`${field}: not http(s): ${line}`);
  } catch {
    errors.push(`${field}: invalid URL: ${line}`);
  }
}

/** Validate body shape for PUT /api/jobs/sources. */
export function parseJobSourcesConfigBody(
  body: unknown,
): { ok: true; config: JobSourcesConfigV1 } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!body || typeof body !== "object") {
    return { ok: false, errors: ["Body must be a JSON object."] };
  }
  const o = body as Record<string, unknown>;

  const strArrays: (keyof JobSourcesConfigV1)[] = [
    "ashbyBoards",
    "leverSlugs",
    "greenhouseTokens",
    "nextDataUrls",
    "rssFeeds",
    "personioXmlUrls",
    "scrapeUrls",
  ];

  const out: Partial<JobSourcesConfigV1> = {};

  for (const name of strArrays) {
    const raw = o[name];
    if (!Array.isArray(raw)) {
      errors.push(`"${name}" must be an array of strings.`);
      continue;
    }
    const lines: string[] = [];
    for (const item of raw) {
      if (!isNonEmptyString(item)) {
        errors.push(`"${name}" entries must be non-empty strings.`);
        continue;
      }
      lines.push(item.trim());
    }
    out[name] = lines as never;
  }

  if (typeof o.smartRecruitersRipple !== "boolean") {
    out.smartRecruitersRipple = false;
  } else {
    out.smartRecruitersRipple = o.smartRecruitersRipple;
  }

  if (o.swissSourceIds !== undefined) {
    if (!Array.isArray(o.swissSourceIds)) {
      errors.push('"swissSourceIds" must be an array of strings.');
    } else {
      out.swissSourceIds = o.swissSourceIds.filter(isNonEmptyString).map((s) => s.trim());
    }
  }

  if (errors.length) return { ok: false, errors };

  const config = out as JobSourcesConfigV1;

  for (const u of config.nextDataUrls) assertUrl(u, "nextDataUrls", errors);
  for (const u of config.rssFeeds) assertUrl(u, "rssFeeds", errors);
  for (const u of config.personioXmlUrls) assertUrl(u, "personioXmlUrls", errors);
  for (const u of config.scrapeUrls) assertUrl(u, "scrapeUrls", errors);

  if (errors.length) return { ok: false, errors };

  return { ok: true, config };
}
