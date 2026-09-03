import { prisma } from "../db";
import type { CandidateProfileData } from "../types";
import {
  buildMatchEvidence,
  buildMatchGaps,
  scoreDeterministic,
  scoreToBand,
} from "./deterministic";

const BATCH = 30;

export async function scoreExistingJobsForProfile(
  profileId: string,
  profile: CandidateProfileData,
): Promise<{ scored: number }> {
  const jobs = await prisma.job.findMany({
    where: { status: "active" },
    include: { employer: { select: { subSectors: true } } },
  });

  const now = new Date();

  for (let i = 0; i < jobs.length; i += BATCH) {
    const slice = jobs.slice(i, i + BATCH);
    await Promise.all(
      slice.map(async (job) => {
        const breakdown = scoreDeterministic(
          job.title,
          job.description || "",
          job.locationText ?? undefined,
          profile,
          job.employer.subSectors,
        );
        const payload = {
          deterministicScore: breakdown.total,
          finalScore: breakdown.total,
          matchBand: scoreToBand(breakdown.total),
          roleFit: breakdown.roleFit,
          domainFit: breakdown.domainFit,
          seniorityFit: breakdown.seniority,
          locationFit: breakdown.location,
          evidence: buildMatchEvidence(breakdown, job.title),
          gaps: buildMatchGaps(breakdown, job.description || ""),
          recommendation:
            breakdown.total >= 70 && breakdown.roleFit >= 15
              ? "apply"
              : breakdown.total >= 55 && breakdown.roleFit >= 12
                ? "review"
                : "skip",
          scoredAt: now,
        };
        await prisma.jobMatch.upsert({
          where: { jobId_profileId: { jobId: job.id, profileId } },
          create: { jobId: job.id, profileId, ...payload },
          update: payload,
        });
      }),
    );
  }

  return { scored: jobs.length };
}
