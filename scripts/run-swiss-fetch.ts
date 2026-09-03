import { mkdir } from "fs/promises";
import path from "path";
import { filterJobsByAcademicTitle, matchAcademicTitle } from "../lib/academicTitleFilter";
import { dedupeJobInputsByTitleCompany } from "../lib/jobDedupe";
import { dedupeJobsByUrl } from "../lib/jobSources/careerBoards";
import {
  fetchSwissInstitutionJobs,
  SWISS_INSTITUTION_SOURCES,
} from "../lib/jobSources/swissInstitutions";
import { replaceJobs } from "../lib/store";

async function main() {
  const res = await fetchSwissInstitutionJobs(SWISS_INSTITUTION_SOURCES);

  const withFamily = res.jobs.map((j) => {
    const m = matchAcademicTitle(j.title);
    return m.matched ? { ...j, titleFamily: m.family } : j;
  });
  const { kept, dropped, byFamily } = filterJobsByAcademicTitle(withFamily);
  const deduped = dedupeJobInputsByTitleCompany(dedupeJobsByUrl(kept));

  await mkdir(path.join(process.cwd(), "data"), { recursive: true });
  await replaceJobs(deduped);

  const worked = res.perSource.filter((p) => p.count > 0).sort((a, b) => b.count - a.count);
  const empty = res.perSource.filter((p) => p.count === 0);

  console.log("=== WORKED (jobs parsed before title filter) ===");
  for (const p of worked) {
    console.log(
      `${String(p.count).padStart(4)}  [${p.extractability || "?"}]  ${p.name}  (${p.id})`,
    );
  }
  console.log("\n=== NO JOBS PARSED ===");
  for (const p of empty) {
    const err = res.errors.find((e) => e.startsWith(p.name + ":"));
    console.log(
      `   0  [${p.extractability || "?"}]  ${p.name}  (${p.id})${err ? "  ERR: " + err.slice(p.name.length + 2) : ""}`,
    );
  }
  console.log("\n=== SUMMARY ===");
  console.log(
    JSON.stringify(
      {
        sources: res.perSource.length,
        withJobs: worked.length,
        empty: empty.length,
        rawFetched: res.jobs.length,
        afterTitleFilter: kept.length,
        afterDedupeStored: deduped.length,
        droppedByTitle: dropped,
        byFamily,
      },
      null,
      2,
    ),
  );
  console.log("\nSample kept:");
  for (const j of deduped.slice(0, 20)) {
    console.log(` - [${j.titleFamily || "?"}] ${j.company}: ${j.title.slice(0, 95)}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
