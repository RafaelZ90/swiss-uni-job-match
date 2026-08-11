import { NextResponse } from "next/server";
import { syncProfileFromCvDir } from "@/lib/seedProfileFromCvs";

export const runtime = "nodejs";

/** Reload profile from data/cv-text/*.txt (your exported CVs). */
export async function POST() {
  try {
    const { count, labels } = await syncProfileFromCvDir();
    return NextResponse.json({ ok: true, count, labels });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Sync failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
