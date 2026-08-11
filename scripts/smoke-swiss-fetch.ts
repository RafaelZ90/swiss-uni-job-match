import { filterJobsByAcademicTitle } from "../lib/academicTitleFilter";
import { fetchSwissInstitutionJobs, SWISS_INSTITUTION_SOURCES } from "../lib/jobSources/swissInstitutions";

async function main() {
  const subset = SWISS_INSTITUTION_SOURCES.filter((s) => ["ethz", "hsg", "zhaw", "epfl"].includes(s.id));
  const res = await fetchSwissInstitutionJobs(subset);
  console.log("perSource", res.perSource);
  console.log("errors", res.errors.slice(0, 8));
  console.log("raw", res.jobs.length);
  const { kept, dropped, byFamily } = filterJobsByAcademicTitle(res.jobs);
  console.log("kept", kept.length, "dropped", dropped, "byFamily", byFamily);
  console.log("sample kept:");
  for (const j of kept.slice(0, 15)) {
    console.log(" -", j.company, "|", j.title.slice(0, 100));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
