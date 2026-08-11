import { NextResponse } from "next/server";
import { appendJobs, clearJobs, loadStore, mergedProfileText, replaceJobs, setJobApplied } from "@/lib/store";
import { isExcluded, loadExcluded } from "@/lib/exclusions";
import { parseJobsCsv, parseJobsJson } from "@/lib/parseJobs";
import { dedupeJobRecordsByTitleCompanyPreferFit } from "@/lib/jobDedupe";
import { buildProfileFitContext, computeJobFitScores } from "@/lib/jobFit";

export const runtime = "nodejs";

export async function GET() {
  const store = await loadStore();
  const excluded = await loadExcluded();
  const profileText = mergedProfileText(store.profileParts);
  const fitCtx = buildProfileFitContext(profileText);
  const scored = store.jobs
    .filter((j) => !isExcluded(j, excluded))
    .map((j) => {
      const scores = computeJobFitScores(fitCtx, j.title, j.tags, j.description);
      return {
        ...j,
        fitScore: scores.fitScore,
      };
    });
  const jobs = dedupeJobRecordsByTitleCompanyPreferFit(scored);
  return NextResponse.json({
    jobs,
    meta: {
      stored: store.jobs.length,
      visible: jobs.length,
      excluded: excluded.length,
    },
  });
}

export async function PUT(request: Request) {
  const body = (await request.json()) as {
    format?: "json" | "csv";
    raw: string;
    mode?: "replace" | "append";
  };
  if (!body?.raw?.trim()) {
    return NextResponse.json({ error: "Provide `raw` string and `format`." }, { status: 400 });
  }
  const format = body.format || "json";
  let count: number;
  try {
    const drafts = format === "csv" ? parseJobsCsv(body.raw) : parseJobsJson(body.raw);
    if (!drafts.length) {
      return NextResponse.json({ error: "No jobs parsed." }, { status: 400 });
    }
    count = body.mode === "append" ? await appendJobs(drafts) : await replaceJobs(drafts);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Parse error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  return NextResponse.json({ ok: true, count });
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as { jobId?: string; applied?: boolean };
  const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
  if (!jobId) {
    return NextResponse.json({ error: "Provide `jobId`." }, { status: 400 });
  }
  if (typeof body.applied !== "boolean") {
    return NextResponse.json({ error: "Provide boolean `applied` (true after applying, false to clear)." }, { status: 400 });
  }
  const ok = await setJobApplied(jobId, body.applied);
  if (!ok) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, applied: body.applied });
}

export async function DELETE() {
  await clearJobs();
  return NextResponse.json({ ok: true });
}
