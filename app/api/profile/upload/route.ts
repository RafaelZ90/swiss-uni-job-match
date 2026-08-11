import { NextResponse } from "next/server";
import { replaceProfileFromUploads } from "@/lib/saveUploadedCvs";

export const runtime = "nodejs";

/**
 * multipart/form-data: field `files` — one or more .pdf / .txt.
 * Replaces everything under data/cv-text/*.txt and reloads the profile from disk.
 */
export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const raw = formData.getAll("files");
    const buffers: { name: string; type: string; buffer: Buffer }[] = [];

    for (const entry of raw) {
      if (entry instanceof File && entry.size > 0) {
        const ab = await entry.arrayBuffer();
        buffers.push({
          name: entry.name || "upload",
          type: entry.type || "",
          buffer: Buffer.from(ab),
        });
      }
    }

    const { saved, labels, count } = await replaceProfileFromUploads(buffers);
    return NextResponse.json({ ok: true, saved, labels, count });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
