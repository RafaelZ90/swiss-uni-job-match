import { apiError, withApiHandler } from "@/lib/zurich/apiHandler";
import { prisma } from "@/lib/zurich/db";
import { buildMatchWhere, parseJobListParams } from "@/lib/zurich/jobListFilters";
import { previewDescription } from "@/lib/zurich/jobText";
import { profileFromDb } from "@/lib/zurich/profile";
import { scoreExistingJobsForProfile } from "@/lib/zurich/matching/scoreExistingJobs";
import { classifyRoleFamily } from "@/lib/zurich/roleFamilies";
import type { JobStatus, Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

async function fetchGlobalStats(profileId: string) {
  const activeJob = { status: "active" as JobStatus };

  const [total, aTier, bTier, highFit, hiddenCount, shortlistedCount] = await Promise.all([
    prisma.job.count({
      where: {
        ...activeJob,
        matches: { some: { profileId } },
      },
    }),
    prisma.jobMatch.count({
      where: { profileId, matchBand: "A", job: activeJob },
    }),
    prisma.jobMatch.count({
      where: { profileId, matchBand: "B", job: activeJob },
    }),
    prisma.jobMatch.count({
      where: { profileId, finalScore: { gte: 70 }, job: activeJob },
    }),
    prisma.job.count({ where: { hidden: true, status: "active" } }),
    prisma.job.count({ where: { applicationStatus: "shortlisted", hidden: false, status: "active" } }),
  ]);

  return { total, aTier, bTier, highFit, hidden: hiddenCount, shortlisted: shortlistedCount };
}

export async function GET(req: Request) {
  return withApiHandler(async () => {
    const { searchParams } = new URL(req.url);
    const jobId = searchParams.get("id");
    if (jobId) {
      const job = await prisma.job.findUnique({
        where: { id: jobId },
        include: { employer: true },
      });
      if (!job) throw new Error("Job not found");
      return {
        job: {
          id: job.id,
          title: job.title,
          employer: job.employer.name,
          employerId: job.employerId,
          location: job.locationText,
          url: job.canonicalUrl,
          description: job.description,
          seniority: job.seniority,
          status: job.status,
          applicationStatus: job.applicationStatus,
          hidden: job.hidden,
          postedAt: job.postedAt,
          firstSeenAt: job.firstSeenAt,
          lastSeenAt: job.lastSeenAt,
        },
      };
    }

    let filters = parseJobListParams(searchParams);
    const profileSlug = searchParams.get("profile") || "general-executive";
    const ensureScored = searchParams.get("ensureScored") === "true";
    const limit = Math.min(Number(searchParams.get("limit") || "200"), 500);
    const offset = Math.max(Number(searchParams.get("offset") || "0"), 0);

    const profile = await prisma.candidateProfile.findFirst({ where: { slug: profileSlug } });
    if (!profile) {
      throw new Error("Profile not found. Upload a CV or run npm run db:seed");
    }

    const lastCompletedScan = await prisma.scan.findFirst({
      where: { status: "completed" },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true, jobsNew: true },
    });
    const newCutoff = lastCompletedScan?.startedAt ?? null;

    if (filters.onlyNew && !filters.firstSeenSince) {
      filters = {
        ...filters,
        firstSeenSince: newCutoff ?? new Date(Date.now() - 86_400_000),
      };
    }

    const jobStatus = filters.jobStatus as JobStatus;
    const universeJobCount = await prisma.job.count({ where: { status: jobStatus } });

    if (ensureScored && universeJobCount > 0) {
      const existingMatches = await prisma.jobMatch.count({ where: { profileId: profile.id } });
      if (existingMatches === 0) {
        await scoreExistingJobsForProfile(profile.id, profileFromDb(profile));
      }
    }

    const matchWhere = buildMatchWhere(profile.id, filters) as Prisma.JobMatchWhereInput;

    const [matches, totalMatching] = await Promise.all([
      prisma.jobMatch.findMany({
        where: matchWhere,
        orderBy: filters.onlyNew
          ? [{ job: { firstSeenAt: "desc" } }, { finalScore: "desc" }]
          : [{ finalScore: "desc" }, { job: { lastSeenAt: "desc" } }],
        skip: offset,
        take: limit,
        include: {
          job: { include: { employer: true } },
        },
      }),
      prisma.jobMatch.count({ where: matchWhere }),
    ]);

    const enriched = matches.map((match) => {
      const job = match.job;
      const isNew =
        Boolean(newCutoff) && job.firstSeenAt.getTime() >= (newCutoff as Date).getTime();
      return {
        id: job.id,
        title: job.title,
        employer: job.employer.name,
        employerId: job.employerId,
        employerPriority: job.employer.targetPriority,
        location: job.locationText,
        url: job.canonicalUrl,
        seniority: job.seniority,
        status: job.status,
        applicationStatus: job.applicationStatus,
        hidden: job.hidden,
        hiddenAt: job.hiddenAt,
        postedAt: job.postedAt,
        firstSeenAt: job.firstSeenAt,
        lastSeenAt: job.lastSeenAt,
        isNew,
        descriptionPreview: previewDescription(job.description || "", 220),
        hasDescription: (job.description || "").trim().length >= 80,
        roleFamilies: classifyRoleFamily(job.title, job.description || "").map((f) => f.family),
        matchScore: match.finalScore,
        matchBand: match.matchBand,
        evidence: match.evidence,
        gaps: match.gaps,
        roleFit: match.roleFit,
        domainFit: match.domainFit,
        seniorityFit: match.seniorityFit,
        locationFit: match.locationFit,
      };
    });

    const stats = await fetchGlobalStats(profile.id);

    return {
      jobs: enriched,
      stats,
      totalMatching,
      universeJobCount,
      newCutoff: newCutoff?.toISOString() ?? null,
      lastScanJobsNew: lastCompletedScan?.jobsNew ?? 0,
      limit,
      offset,
      profile: profile.slug,
    };
  }, "jobs.GET");
}

export async function PATCH(req: Request) {
  try {
    const body = (await req.json()) as {
      jobId?: string;
      applicationStatus?: string;
      hidden?: boolean;
    };

    if (!body.jobId) return apiError("jobId required", 400);

    const job = await prisma.job.update({
      where: { id: body.jobId },
      data: {
        ...(body.applicationStatus
          ? {
              applicationStatus: body.applicationStatus as
                | "new"
                | "review"
                | "shortlisted"
                | "applied"
                | "interview"
                | "offer"
                | "rejected"
                | "withdrawn"
                | "archived",
            }
          : {}),
        ...(typeof body.hidden === "boolean"
          ? {
              hidden: body.hidden,
              hiddenAt: body.hidden ? new Date() : null,
              ...(body.hidden ? { applicationStatus: "archived" as const } : {}),
            }
          : {}),
      },
    });

    return Response.json({ job });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return apiError(message, 500);
  }
}

/** Permanently delete a job (and its matches). May reappear on the next scan. */
export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    let jobId = searchParams.get("jobId");
    if (!jobId) {
      try {
        const body = (await req.json()) as { jobId?: string };
        jobId = body.jobId || null;
      } catch {
        /* no body */
      }
    }
    if (!jobId) return apiError("jobId required", 400);

    await prisma.job.delete({ where: { id: jobId } });
    return Response.json({ ok: true, deleted: jobId });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return apiError(message, 500);
  }
}
