import { NextResponse } from "next/server";
import { clearProfile, loadStore, removeProfilePart } from "@/lib/store";

export const runtime = "nodejs";

export async function GET() {
  const store = await loadStore();
  return NextResponse.json({
    parts: store.profileParts.map((p) => ({
      id: p.id,
      label: p.label,
      addedAt: p.addedAt,
      charCount: p.text.length,
    })),
    totalChars: store.profileParts.reduce((n, p) => n + p.text.length, 0),
  });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (id) {
    await removeProfilePart(id);
    return NextResponse.json({ ok: true });
  }
  await clearProfile();
  return NextResponse.json({ ok: true });
}
