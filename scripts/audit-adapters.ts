import { EMPLOYERS } from "../data/employers";
import { getAdapterForUrl } from "../lib/zurich/adapters";

async function main() {
  const results: { name: string; slug: string; adapter: string; count: number; error?: string }[] = [];

  for (const emp of EMPLOYERS) {
    const adapter = getAdapterForUrl(emp.careersUrl, emp.sourceType);
    try {
      const jobs = await adapter.discover(emp.careersUrl, emp.name);
      results.push({ name: emp.name, slug: emp.slug, adapter: adapter.name, count: jobs.length });
    } catch (e) {
      results.push({
        name: emp.name,
        slug: emp.slug,
        adapter: adapter.name,
        count: 0,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  const zero = results.filter((r) => r.count === 0 && !r.error);
  const failed = results.filter((r) => r.error);
  const ok = results.filter((r) => r.count > 0);

  console.log(`\n=== SUMMARY: ${ok.length} with jobs, ${zero.length} zero (healthy), ${failed.length} failed ===\n`);

  console.log("--- ZERO JOBS (no error) ---");
  for (const r of zero) console.log(`${r.name} [${r.adapter}] ${r.slug}`);

  console.log("\n--- FAILURES ---");
  for (const r of failed) console.log(`${r.name} [${r.adapter}]: ${r.error}`);

  console.log("\n--- TOP JOB COUNTS ---");
  for (const r of ok.sort((a, b) => b.count - a.count).slice(0, 15)) {
    console.log(`${r.count}\t${r.name} [${r.adapter}]`);
  }
}

main();
