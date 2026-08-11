import { NextResponse } from "next/server";
import {
  countCatalogUrls,
  getJobSourcesCatalog,
  getSourcesEnvFootnotes,
} from "@/lib/jobSources/sourcesManifest";
import { parseJobSourcesConfigBody } from "@/lib/jobSources/validateJobSourcesConfig";
import {
  getEffectiveJobSourcesConfig,
  resetJobSourcesConfig,
  saveJobSourcesConfig,
} from "@/lib/store";

export const runtime = "nodejs";

/** Lists job sources for the UI + effective fetch config. */
export async function GET() {
  const { config, customized } = await getEffectiveJobSourcesConfig();
  return NextResponse.json({
    sections: getJobSourcesCatalog(config),
    totalUrls: countCatalogUrls(config),
    footnotes: getSourcesEnvFootnotes(customized),
    customized,
    config,
  });
}

/** Save edited source lists (replaces CAREER_* merging until reset). */
export async function PUT(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = parseJobSourcesConfigBody(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: "Validation failed", errors: parsed.errors }, { status: 400 });
    }
    await saveJobSourcesConfig(parsed.config);
    const { config, customized } = await getEffectiveJobSourcesConfig();
    return NextResponse.json({
      ok: true,
      sections: getJobSourcesCatalog(config),
      totalUrls: countCatalogUrls(config),
      footnotes: getSourcesEnvFootnotes(customized),
      customized,
      config,
    });
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
}

/** Clear saved lists; next fetch uses defaults + CAREER_* env again. */
export async function DELETE() {
  await resetJobSourcesConfig();
  const { config, customized } = await getEffectiveJobSourcesConfig();
  return NextResponse.json({
    ok: true,
    sections: getJobSourcesCatalog(config),
    totalUrls: countCatalogUrls(config),
    footnotes: getSourcesEnvFootnotes(customized),
    customized,
    config,
  });
}
