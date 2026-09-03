import { NextResponse } from "next/server";

export function apiError(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status });
}

export async function withApiHandler<T>(fn: () => Promise<T>, label: string): Promise<Response> {
  try {
    const result = await fn();
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[${label}]`, e);
    if (/Can't reach database|ECONNREFUSED|connect/i.test(message)) {
      return apiError(
        "Database unavailable. Run: npm run db:up && npm run db:push && npm run db:seed",
        503,
      );
    }
    return apiError(message, 500);
  }
}
