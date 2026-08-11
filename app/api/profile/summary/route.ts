import { NextResponse } from "next/server";
import { buildProfileSummary } from "@/lib/profileSummary";
import { loadStore } from "@/lib/store";

export const runtime = "nodejs";

/** Merged excerpt over all profile parts (no full text). */
export async function GET() {
  const store = await loadStore();
  return NextResponse.json(buildProfileSummary(store.profileParts));
}
