import { NextResponse } from "next/server";
import { addExcluded, exclusionKey, loadExcluded, removeExcluded } from "@/lib/exclusions";
import { loadStore } from "@/lib/store";

export const runtime = "nodejs";

/** Permanently hide a job from GET /api/jobs (by internal row id). */
export async function POST(request: Request) {
  const body = (await request.json()) as { jobId?: string };
  const jobId = body.jobId?.trim();
  if (!jobId) {
    return NextResponse.json({ error: "Provide jobId (internal id from the job row)." }, { status: 400 });
  }

  const store = await loadStore();
  const job = store.jobs.find((j) => j.id === jobId);
  if (!job) {
    return NextResponse.json({ error: "Job not found in pool." }, { status: 404 });
  }

  const key = exclusionKey(job);
  const existing = await loadExcluded();
  if (existing.some((e) => e.key === key)) {
    return NextResponse.json({ ok: true, key, already: true });
  }

  await addExcluded({
    key,
    title: job.title,
    company: job.company,
    url: job.url,
    excludedAt: new Date().toISOString(),
  });

  return NextResponse.json({ ok: true, key });
}

/** Restore a previously hidden job (use key from excluded list). */
export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key")?.trim();
  if (!key) {
    return NextResponse.json({ error: "Missing key query param." }, { status: 400 });
  }
  await removeExcluded(key);
  return NextResponse.json({ ok: true });
}
