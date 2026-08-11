import { NextResponse } from "next/server";
import { loadExcluded } from "@/lib/exclusions";

export const runtime = "nodejs";

export async function GET() {
  const excluded = await loadExcluded();
  return NextResponse.json({ excluded });
}
