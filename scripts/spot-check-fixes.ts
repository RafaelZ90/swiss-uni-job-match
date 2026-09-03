import { getAdapterForUrl } from "../lib/zurich/adapters";
import { SuccessFactorsAdapter } from "../lib/zurich/adapters/successfactors";
import { ProspectiveAdapter } from "../lib/zurich/adapters/prospective";
import { safeFetch } from "../lib/zurich/adapters/shared";
import { EMPLOYERS } from "../data/employers";

async function tryA(label: string, url: string, st?: string) {
  const a = getAdapterForUrl(url, st);
  try {
    const jobs = await a.discover(url, label);
    console.log(`OK  ${String(jobs.length).padStart(3)}  ${label.padEnd(28)} [${a.name}]`);
    return jobs.length;
  } catch (e) {
    console.log(`ERR   0  ${label.padEnd(28)} [${a.name}] ${e instanceof Error ? e.message : e}`);
    return 0;
  }
}

async function main() {
  const targets = [
    "ubs",
    "zkb",
    "netcetera",
    "lgt",
    "sensirion",
    "swiss-life",
    "csl-vifor",
    "bayer",
    "logitech",
    "hsg",
    "unibas",
    "ksb",
    "mettler-toledo",
    "kistler",
    "doodle",
    "roche",
    "sunrise",
    "schindler",
    "swiss-post",
    "axpo",
    "ringier",
    "inselspital",
    "baloise",
    "ibm",
    "meta",
  ];

  let ok = 0;
  let zero = 0;
  let failed = 0;
  for (const slug of targets) {
    const emp = EMPLOYERS.find((e) => e.slug === slug);
    if (!emp) {
      console.log(`MISSING ${slug}`);
      continue;
    }
    const n = await tryA(emp.name, emp.careersUrl, emp.sourceType);
    if (n > 0) ok++;
    else failed++; // includes zero without throw — recount below
  }

  // recount properly
  ok = 0;
  zero = 0;
  failed = 0;
  for (const slug of targets) {
    const emp = EMPLOYERS.find((e) => e.slug === slug)!;
    const a = getAdapterForUrl(emp.careersUrl, emp.sourceType);
    try {
      const jobs = await a.discover(emp.careersUrl, emp.name);
      if (jobs.length > 0) ok++;
      else zero++;
    } catch {
      failed++;
    }
  }
  console.log(`\nspot-check: ${ok} with jobs, ${zero} zero, ${failed} failed (of ${targets.length})`);

  const sf = new SuccessFactorsAdapter();
  const mt = await safeFetch("https://jobs.mt.com/en/search-jobs");
  console.log("MT parseSearchPage", sf.parseSearchPage(await mt.text(), "https://jobs.mt.com").length);

  const p = new ProspectiveAdapter();
  console.log(
    "HSG prospective fallback",
    (await p.discover("https://ohws.prospective.ch/public/v1/careercenter/1000674/?lang=en", "HSG")).length,
  );
}

main();
