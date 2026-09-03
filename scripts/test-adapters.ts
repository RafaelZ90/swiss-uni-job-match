import { getAdapterForUrl } from "../lib/zurich/adapters";

const cases = [
  { name: "ZKB", url: "https://apply.refline.ch/792841/search.html", type: "custom_api" },
  { name: "Julius Baer", url: "https://juliusbaer.wd3.myworkdayjobs.com/External", type: "workday" },
  { name: "Sygnum", url: "https://sygnumpeopleportal.my.salesforce-sites.com/recruit/fRecruit__ApplyJobList", type: "custom_api" },
  { name: "PwC", url: "https://jobs.pwc.ch/?lang=en", type: "custom_api" },
  { name: "Zühlke", url: "https://zuehlke.wd3.myworkdayjobs.com/Zuhlke-Careers", type: "workday" },
  { name: "Ergon", url: "https://apply.ergon.ch/", type: "custom_api" },
  { name: "ti&m", url: "https://www.ti8m.com/en/career", type: "custom_api" },
  { name: "Unic", url: "https://www.unic.com/en/jobs", type: "custom_api" },
  { name: "Crealogix", url: "https://careers.smartrecruiters.com/CREALOGIX", type: "smartrecruiters" },
  { name: "Ethereum Foundation", url: "https://jobs.ashbyhq.com/ethereum-foundation", type: "custom_api" },
  { name: "Cardano Foundation", url: "https://cardano-foundation.jobs.personio.com/?language=en", type: "custom_api" },
  { name: "Crypto Finance", url: "https://crypto-finance.jobs.personio.com/?language=en", type: "custom_api" },
  { name: "Partners Group", url: "https://jobs.partnersgroup.com/search/", type: "successfactors" },
  { name: "Google", url: "https://careers.google.com/jobs/results/?location=Zurich%2C%20Switzerland", type: "custom_api" },
  { name: "Microsoft", url: "https://apply.careers.microsoft.com/careers?location=Zurich%2C%20Switzerland", type: "custom_api" },
  { name: "Swiss Re", url: "https://careers.swissre.com/search-jobs", type: "successfactors" },
  { name: "Zurich Insurance", url: "https://www.careers.zurich.com/search-jobs", type: "successfactors" },
  { name: "FINMA", url: "https://jobs.finma.ch/", type: "custom_api" },
  { name: "ETH", url: "https://jobs.ethz.ch/", type: "html" },
  { name: "AWS", url: "https://www.amazon.jobs/en/search?base_query=&loc_query=Zurich%2C%20Switzerland", type: "custom_api" },
];

async function main() {
  for (const c of cases) {
    const adapter = getAdapterForUrl(c.url, c.type);
    try {
      const jobs = await adapter.discover(c.url, c.name);
      console.log(`${c.name} [${adapter.name}]: ${jobs.length} jobs — e.g. ${jobs[0]?.title ?? "none"}`);
    } catch (e) {
      console.log(`${c.name} [${adapter.name}]: FAIL — ${e instanceof Error ? e.message : e}`);
    }
  }
}

main();
