import { NextResponse } from "next/server";
import { getEffectiveJobSourcesConfig, replaceJobs } from "@/lib/store";
import { filterJobsByAcademicTitle, matchAcademicTitle } from "@/lib/academicTitleFilter";
import { dedupeJobInputsByTitleCompany } from "@/lib/jobDedupe";
import { dedupeJobsByUrl } from "@/lib/jobSources/careerBoards";
import {
  fetchSwissInstitutionJobs,
  SWISS_INSTITUTION_SOURCES,
} from "@/lib/jobSources/swissInstitutions";

export const runtime = "nodejs";

/**
 * Fetches vacancies from Swiss university / UAS / ETH Domain portals,
 * then keeps only academic-title matches (professor, lecturer, research staff, …).
 */
export async function POST() {
  const { config } = await getEffectiveJobSourcesConfig();
  const enabledIds = config.swissSourceIds?.length
    ? new Set(config.swissSourceIds)
    : new Set(SWISS_INSTITUTION_SOURCES.map((s) => s.id));

  const sources = SWISS_INSTITUTION_SOURCES.filter((s) => enabledIds.has(s.id));
  const swiss = await fetchSwissInstitutionJobs(sources);

  const withFamily = swiss.jobs.map((j) => {
    const m = matchAcademicTitle(j.title);
    return m.matched ? { ...j, titleFamily: m.family } : j;
  });

  const { kept, dropped, byFamily } = filterJobsByAcademicTitle(withFamily);
  const deduped = dedupeJobInputsByTitleCompany(dedupeJobsByUrl(kept));

  const errors = [...swiss.errors];
  const notes = [
    ...swiss.notes,
    `Title filter: kept ${kept.length}, dropped ${dropped} non-academic titles.`,
    `By family: ${JSON.stringify(byFamily)}`,
  ];

  if (deduped.length === 0) {
    return NextResponse.json(
      {
        error:
          "No academic-title jobs imported. Boards may be empty, JS-only, or titles did not match the filter.",
        errors: errors.length ? errors : undefined,
        notes,
        perSource: swiss.perSource,
        rawFetched: swiss.jobs.length,
        droppedByTitleFilter: dropped,
      },
      { status: 502 },
    );
  }

  await replaceJobs(deduped);

  return NextResponse.json({
    ok: true,
    imported: deduped.length,
    rawFetched: swiss.jobs.length,
    droppedByTitleFilter: dropped,
    byFamily,
    perSource: swiss.perSource,
    errors: errors.length ? errors : undefined,
    notes,
  });
}
