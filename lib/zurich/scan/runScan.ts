import type { CandidateProfileData, ScanError, ScanSummary } from "../types";
import { getAdapterForUrl } from "../adapters";
import { prisma } from "../db";
import {
  buildMatchEvidence,
  buildMatchGaps,
  scoreDeterministic,
  scoreToBand,
} from "../matching/deterministic";
import { extractSeniority } from "../seniority";
import { normalizeTitle } from "../roleFamilies";
import { canonicalizeUrl, contentHash, jobDedupKey } from "../urlCanonicalize";
import { parsePostedAt } from "../adapters/shared";
import type { Employer, ScanStatus } from "@prisma/client";
import { profileFromDb } from "../profile";
import { mergeJobDescription } from "../jobText";
import { createEnrichBudget, enrichThinJobDescriptions, type EnrichBudget } from "./enrichDescriptions";

const DEFAULT_CONCURRENCY = 3;

function getConcurrency(): number {
  const n = Number(process.env.SCAN_CONCURRENCY);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_CONCURRENCY;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let idx = 0;

  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

export async function runEmployerScan(
  scanId: string,
  employer: Employer,
  profile: CandidateProfileData,
  profileId: string,
  enrichBudget: EnrichBudget = createEnrichBudget(),
): Promise<{
  jobsFound: number;
  jobsNew: number;
  jobsChanged: number;
  newJobIds: string[];
  error?: string;
  responseTimeMs: number;
}> {
  const start = Date.now();
  const adapter = getAdapterForUrl(employer.careersUrl, employer.sourceType);

  try {
    const rawJobs = await adapter.discover(employer.careersUrl, employer.name);
    let jobsNew = 0;
    let jobsChanged = 0;
    const newJobIds: string[] = [];

    const existingByKey = await prisma.job.findMany({
      where: { employerId: employer.id },
      select: { id: true, externalId: true, canonicalUrl: true, description: true },
    });
    const existingLookup = new Map<string, (typeof existingByKey)[number]>();
    for (const row of existingByKey) {
      if (row.externalId) existingLookup.set(`ext:${row.externalId}`, row);
      existingLookup.set(`url:${row.canonicalUrl}`, row);
    }

    await enrichThinJobDescriptions(adapter, rawJobs, {
      budget: enrichBudget,
      isNew: (job) => {
        const url = canonicalizeUrl(job.url);
        const ext = job.externalId?.trim();
        return !(ext && existingLookup.has(`ext:${ext}`)) && !existingLookup.has(`url:${url}`);
      },
      existingDescription: (job) => {
        const url = canonicalizeUrl(job.url);
        const ext = job.externalId?.trim();
        return (ext ? existingLookup.get(`ext:${ext}`)?.description : undefined) || existingLookup.get(`url:${url}`)?.description;
      },
    });

    for (const raw of rawJobs) {
      try {
      const url = canonicalizeUrl(raw.url);
      const hash = contentHash(raw.title, url, raw.description || "");
      const dedup = jobDedupKey(employer.id, raw.externalId, url);

      const externalId = raw.externalId?.trim() || undefined;
      const existing = await prisma.job.findFirst({
        where: externalId
          ? { employerId: employer.id, externalId }
          : { employerId: employer.id, canonicalUrl: url },
      });

      const now = new Date();
      const description = mergeJobDescription(raw.description, existing?.description, raw.title);
      const seniority = extractSeniority(raw.title, description);

      if (!existing) {
        const job = await prisma.job.create({
          data: {
            employerId: employer.id,
            externalId,
            canonicalUrl: url,
            title: raw.title,
            normalizedTitle: normalizeTitle(raw.title),
            description,
            requirements: raw.requirements,
            locationText: raw.locationText,
            remoteType: raw.remoteType || "unknown",
            employmentType: raw.employmentType || "unknown",
            department: raw.department,
            seniority,
            postedAt: parsePostedAt(raw.postedAt),
            contentHash: hash,
            sourceAdapter: adapter.name,
            status: "active",
          },
        });

        const breakdown = scoreDeterministic(
          raw.title,
          description,
          raw.locationText,
          profile,
          employer.subSectors,
        );
        await prisma.jobMatch.create({
          data: {
            jobId: job.id,
            profileId,
            deterministicScore: breakdown.total,
            finalScore: breakdown.total,
            matchBand: scoreToBand(breakdown.total),
            roleFit: breakdown.roleFit,
            domainFit: breakdown.domainFit,
            seniorityFit: breakdown.seniority,
            locationFit: breakdown.location,
            evidence: buildMatchEvidence(breakdown, raw.title),
            gaps: buildMatchGaps(breakdown, description),
            recommendation:
              breakdown.total >= 70 && breakdown.roleFit >= 15
                ? "apply"
                : breakdown.total >= 55 && breakdown.roleFit >= 12
                  ? "review"
                  : "skip",
            contentHash: hash,
          },
        });
        jobsNew++;
        newJobIds.push(job.id);
      } else {
        const changed = existing.contentHash !== hash || existing.description !== description;
        await prisma.job.update({
          where: { id: existing.id },
          data: {
            title: raw.title,
            normalizedTitle: normalizeTitle(raw.title),
            description,
            locationText: raw.locationText ?? existing.locationText,
            lastSeenAt: now,
            lastChangedAt: changed ? now : existing.lastChangedAt,
            contentHash: hash,
            status: "active",
            seniority,
            // Preserve soft-hide across re-scans
          },
        });

        if (changed && description && description !== existing.description) {
          await prisma.jobVersion.create({
            data: {
              jobId: existing.id,
              contentHash: hash,
              title: raw.title,
              description,
            },
          });
        }

        // Skip re-scoring noise for intentionally hidden roles (still update metadata above)
        if (existing.hidden) {
          continue;
        }

        if (changed) {
          jobsChanged++;
        }

        // Always re-score so matching algorithm improvements apply on every scan
        const breakdown = scoreDeterministic(
          raw.title,
          description,
          raw.locationText ?? existing.locationText ?? undefined,
          profile,
          employer.subSectors,
        );
        await prisma.jobMatch.upsert({
          where: {
            jobId_profileId: {
              jobId: existing.id,
              profileId,
            },
          },
          create: {
            jobId: existing.id,
            profileId,
            deterministicScore: breakdown.total,
            finalScore: breakdown.total,
            matchBand: scoreToBand(breakdown.total),
            roleFit: breakdown.roleFit,
            domainFit: breakdown.domainFit,
            seniorityFit: breakdown.seniority,
            locationFit: breakdown.location,
            evidence: buildMatchEvidence(breakdown, raw.title),
            gaps: buildMatchGaps(breakdown, description),
            recommendation:
              breakdown.total >= 70 && breakdown.roleFit >= 15
                ? "apply"
                : breakdown.total >= 55 && breakdown.roleFit >= 12
                  ? "review"
                  : "skip",
            contentHash: hash,
          },
          update: {
            deterministicScore: breakdown.total,
            finalScore: breakdown.total,
            matchBand: scoreToBand(breakdown.total),
            roleFit: breakdown.roleFit,
            domainFit: breakdown.domainFit,
            seniorityFit: breakdown.seniority,
            locationFit: breakdown.location,
            evidence: buildMatchEvidence(breakdown, raw.title),
            gaps: buildMatchGaps(breakdown, description),
            recommendation:
              breakdown.total >= 70 && breakdown.roleFit >= 15
                ? "apply"
                : breakdown.total >= 55 && breakdown.roleFit >= 12
                  ? "review"
                  : "skip",
            contentHash: hash,
            scoredAt: now,
          },
        });
      }

      void dedup;
      } catch (jobError) {
        console.error(`[scan] skip job for ${employer.name}:`, jobError instanceof Error ? jobError.message : jobError);
      }
    }

    await prisma.employer.update({
      where: { id: employer.id },
      data: { sourceHealth: "healthy", sourceVerifiedAt: new Date() },
    });

    await prisma.scanEmployerResult.create({
      data: {
        scanId,
        employerId: employer.id,
        success: true,
        jobsFound: rawJobs.length,
        jobsNew,
        responseTimeMs: Date.now() - start,
        sourceHealth: "healthy",
      },
    });

    return { jobsFound: rawJobs.length, jobsNew, jobsChanged, newJobIds, responseTimeMs: Date.now() - start };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const transient = isTransientScanError(msg);
    const existingJobs = await prisma.job.count({
      where: { employerId: employer.id, status: "active" },
    });
    // Keep prior jobs usable: transient 429/502 (or any failure while jobs exist) → warning, not broken
    const health = transient || existingJobs > 0 ? "warning" : "broken";
    await prisma.employer.update({
      where: { id: employer.id },
      data: { sourceHealth: health },
    });
    await prisma.scanEmployerResult.create({
      data: {
        scanId,
        employerId: employer.id,
        success: false,
        error: msg,
        responseTimeMs: Date.now() - start,
        sourceHealth: health,
      },
    });
    return { jobsFound: 0, jobsNew: 0, jobsChanged: 0, newJobIds: [], error: msg, responseTimeMs: Date.now() - start };
  }
}

function isTransientScanError(message: string): boolean {
  return /\b(429|502|503|504)\b|timed out|rate limit|ECONNRESET|fetch failed/i.test(message);
}

export async function runFullScan(options?: { employerIds?: string[]; profileSlug?: string }): Promise<ScanSummary> {
  const started = Date.now();
  const profileRow =
    (await prisma.candidateProfile.findFirst({
      where: { slug: options?.profileSlug || "general-executive" },
    })) ||
    (await prisma.candidateProfile.findFirst({ where: { isDefault: true } }));

  if (!profileRow) throw new Error("No candidate profile found. Run db:seed first.");

  const profile = profileFromDb(profileRow);

  const employers = await prisma.employer.findMany({
    where: {
      active: true,
      ignore: false,
      ...(options?.employerIds?.length ? { id: { in: options.employerIds } } : {}),
    },
    orderBy: { targetPriority: "asc" },
  });

  const scan = await prisma.scan.create({
    data: {
      status: "running" as ScanStatus,
      employerCount: employers.length,
    },
  });

  const errors: ScanError[] = [];
  let successful = 0;
  let failed = 0;
  let jobsFound = 0;
  let jobsNew = 0;
  let jobsChanged = 0;
  const newJobIds: string[] = [];

  const enrichBudget = createEnrichBudget();
  const results = await mapWithConcurrency(employers, getConcurrency(), async (employer) => {
    return runEmployerScan(scan.id, employer, profile, profileRow.id, enrichBudget);
  });

  for (let i = 0; i < employers.length; i++) {
    const r = results[i];
    const emp = employers[i];
    jobsFound += r.jobsFound;
    jobsNew += r.jobsNew;
    jobsChanged += r.jobsChanged;
    for (const id of r.newJobIds) {
      if (newJobIds.length < 200) newJobIds.push(id);
    }
    if (r.error) {
      failed++;
      errors.push({ employerId: emp.id, employerName: emp.name, error: r.error });
    } else {
      successful++;
    }
  }

  const matches = await prisma.jobMatch.findMany({
    where: { profileId: profileRow.id },
    include: { job: { include: { employer: true } } },
  });

  const aTier = matches.filter((m) => m.matchBand === "A").length;
  const bTier = matches.filter((m) => m.matchBand === "B").length;
  const highFit = matches.filter((m) => m.finalScore >= 70).length;

  const finishedAt = new Date();
  await prisma.scan.update({
    where: { id: scan.id },
    data: {
      status: "completed",
      finishedAt,
      successful,
      failed,
      jobsFound,
      jobsNew,
      jobsChanged,
      errors: errors as unknown as object,
    },
  });

  return {
    scanId: scan.id,
    employerCount: employers.length,
    successful,
    failed,
    jobsFound,
    jobsNew,
    jobsChanged,
    jobsClosed: 0,
    highFit,
    aTier,
    bTier,
    errors,
    durationMs: Date.now() - started,
    finishedAt,
    startedAt: scan.startedAt,
    newJobIds,
  };
}
