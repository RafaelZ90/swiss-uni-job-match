import { NextResponse } from "next/server";
import { runFullScan } from "@/lib/zurich/scan/runScan";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      employerIds?: string[];
      profileSlug?: string;
    };

    const summary = await runFullScan({
      employerIds: body.employerIds,
      profileSlug: body.profileSlug,
    });

    return NextResponse.json({ ok: true, ...summary });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Scan failed";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function GET() {
  const { prisma } = await import("@/lib/zurich/db");
  const scans = await prisma.scan.findMany({
    orderBy: { startedAt: "desc" },
    take: 10,
    include: { results: { include: { employer: true } } },
  });
  return NextResponse.json({ scans });
}
