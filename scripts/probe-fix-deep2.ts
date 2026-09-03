import { safeFetch } from "../lib/zurich/adapters/shared";
import { getAdapterForUrl, HtmlAdapter } from "../lib/zurich/adapters";

async function tryA(label: string, url: string, st?: string) {
  const a = getAdapterForUrl(url, st);
  try {
    const jobs = await a.discover(url, label);
    console.log(`${label} [${a.name}] ${jobs.length}`);
    for (const j of jobs.slice(0, 4)) {
      console.log(`  ${j.title.slice(0, 70)} | ${j.locationText || ""} | ${j.url.slice(0, 100)}`);
    }
  } catch (e) {
    console.log(`${label} [${a.name}] ERR ${e instanceof Error ? e.message : e}`);
  }
}

async function findIn(url: string, patterns: RegExp[]) {
  try {
    const res = await safeFetch(url);
    const body = await res.text();
    console.log(`\nFIND ${url} status=${res.status} bytes=${body.length}`);
    for (const p of patterns) {
      const m = [...body.matchAll(p)].slice(0, 8).map((x) => x[0].slice(0, 140));
      if (m.length) console.log(`  ${p}:`, m);
    }
  } catch (e) {
    console.log(`FIND ERR ${url}: ${e instanceof Error ? e.message : e}`);
  }
}

async function main() {
  await tryA("Netcetera open", "https://www.netcetera.com/careers/open-positions", "html");
  await findIn("https://www.netcetera.com/careers/open-positions", [
    /personio[^"'<\s]*/gi,
    /smartrecruiters[^"'<\s]*/gi,
    /myworkdayjobs[^"'<\s]*/gi,
    /greenhouse[^"'<\s]*/gi,
    /href="(\/careers[^"]+|https?:[^"]+)"/gi,
  ]);

  for (const u of [
    "https://swisslife.wd3.myworkdayjobs.com/Swiss_Life_Switzerland",
    "https://swisslife.wd3.myworkdayjobs.com/en-US/Swiss_Life_Switzerland",
    "https://swisslife.wd3.myworkdayjobs.com/SwissLifeSwitzerland",
    "https://swisslife.wd3.myworkdayjobs.com/SL_CH",
    "https://swisslife.wd3.myworkdayjobs.com/en-US/Swiss_Life_Asset_Managers",
    "https://swisslife.wd3.myworkdayjobs.com/Swiss_Life_Asset_Managers",
    "https://jobsearch.createyourowncareer.com/SwissLife/search/",
  ]) {
    await tryA(u.slice(0, 70), u, /workday/i.test(u) ? "workday" : "html");
  }

  await findIn("https://www.metacareers.com/jobs?offices[0]=Zurich%2C%20Switzerland", [
    /\/jobs\/\d+/g,
    /"title":"[^"]{5,80}"/g,
    /Zurich/gi,
  ]);

  // Meta public API guess
  for (const u of [
    "https://www.metacareers.com/api/jobs?offices[0]=Zurich,%20Switzerland&results_per_page=25",
    "https://www.metacareers.com/jobs/api/search?offices=Zurich,%20Switzerland",
    "https://www.metacareers.com/graphql",
  ]) {
    try {
      const r = await safeFetch(u, {
        method: u.includes("graphql") ? "POST" : "GET",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: u.includes("graphql")
          ? JSON.stringify({
              query:
                "query { job_search(offices:[\"Zurich, Switzerland\"], first:10) { edges { node { id title absolute_url } } } }",
            })
          : undefined,
      });
      const t = await r.text();
      console.log(`MetaAPI ${r.status} ${u.slice(0, 80)} ${t.slice(0, 200).replace(/\s+/g, " ")}`);
    } catch (e) {
      console.log(`MetaAPI ERR ${e instanceof Error ? e.message : e}`);
    }
  }

  for (const u of [
    "https://jobs.ubs.com/TGnewUI/Search/ajax/Search?partnerid=25008&siteid=5012&keyword=&location=Zurich&rows=50",
    "https://ubs.wd3.myworkdayjobs.com/UBS",
    "https://jobsearch.createyourowncareer.com/UBS/search/?q=&locationsearch=Zurich",
    "https://jobs.ubs.com/TGnewUI/Search/AjaxSearchResults?partnerid=25008&siteid=5012",
  ]) {
    try {
      const r = await safeFetch(u, {
        method: u.includes("AjaxSearchResults") ? "POST" : "GET",
        headers: { Accept: "application/json, text/html", "Content-Type": "application/json" },
        body: u.includes("AjaxSearchResults")
          ? JSON.stringify({ keyword: "", location: "Zurich", rows: 25 })
          : undefined,
      });
      const t = await r.text();
      console.log(`UBS ${r.status} ${u.slice(0, 90)} bytes=${t.length} ${t.slice(0, 160).replace(/\s+/g, " ")}`);
    } catch (e) {
      console.log(`UBS ERR ${u.slice(0, 60)} ${e instanceof Error ? e.message : e}`);
    }
  }

  for (const u of [
    "https://careers.roche.com/api/pcsx/search?domain=roche.com&query=&location=Switzerland&start=0&count=20",
    "https://careers.roche.com/global/en/search-results?keywords=&location=Switzerland",
  ]) {
    try {
      const r = await safeFetch(u, { headers: { Accept: "application/json, text/html" } });
      const t = await r.text();
      console.log(`Roche ${r.status} ${u.slice(0, 90)} ${t.slice(0, 220).replace(/\s+/g, " ")}`);
    } catch (e) {
      console.log(`Roche ERR ${e instanceof Error ? e.message : e}`);
    }
  }

  // Roche widgets POST
  try {
    const r = await safeFetch("https://careers.roche.com/widgets", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        lang: "en_global",
        deviceType: "desktop",
        country: "global",
        pageName: "search-results",
        ddoKey: "refineSearch",
        from: 0,
        size: 20,
        data: { location: "Switzerland", query: "" },
      }),
    });
    const t = await r.text();
    console.log(`Roche widgets ${r.status} ${t.slice(0, 400).replace(/\s+/g, " ")}`);
  } catch (e) {
    console.log(`Roche widgets ERR ${e instanceof Error ? e.message : e}`);
  }

  await tryA("HSG jobs.unisg", "https://jobs.unisg.ch/", "html");
  await tryA("Unibas jobs.unibas", "https://jobs.unibas.ch/", "html");

  const html = new HtmlAdapter();
  for (const u of [
    "https://ohws.prospective.ch/public/v1/careercenter/1000674/?lang=en",
    "https://ohws.prospective.ch/public/v1/careercenter/1000613/?lang=en",
    "https://jobs.axpo.com/",
  ]) {
    const res = await safeFetch(u);
    const body = await res.text();
    const jobs = html.parseListing(body, u);
    console.log(`HTML parse ${u} => ${jobs.length}`);
    for (const j of jobs.slice(0, 5)) console.log(`  ${j.title.slice(0, 70)} | ${j.url.slice(0, 100)}`);
  }

  await tryA("HSLU", "https://ohws.prospective.ch/public/v1/careercenter/1005622/?lang=en", "custom_api");
  await tryA("PwC", "https://jobs.pwc.ch/?lang=en", "custom_api");
  await tryA("MT search CH", "https://jobs.mt.com/search/?q=&locationsearch=Switzerland", "successfactors");
  await tryA("Schindler search", "https://job.schindler.com/search/?q=&locationsearch=Switzerland", "successfactors");
  await tryA("Post search", "https://job.post.ch/search/?q=&locationsearch=Switzerland&locale=en_US", "successfactors");
  await tryA("Kistler search", "https://jobs.kistler.com/search/?q=&locationsearch=Switzerland", "successfactors");
  await tryA("Doodle", "https://careers.doodle.com/", "html");
  await tryA("ERNI tt", "https://www.betterask.erni/jobs", "html");
  await tryA("Siemens jobs", "https://jobs.siemens.com/en_US/externaljobs?keyword=&location=Switzerland", "html");
  await tryA("IBM", "https://www.ibm.com/careers/search?field_keyword_location_1=Zurich", "html");
  await tryA("Oracle", "https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/jobsearch/jobs?location=Switzerland", "custom_api");
  await tryA("HPE", "https://careers.hpe.com/us/en/search-results?keywords=&location=Switzerland", "custom_api");
  await tryA("KN", "https://jobs.kuehne-nagel.com/global/en/search-results?keywords=&location=Switzerland", "custom_api");
  await tryA("Siemens Health", "https://careers.siemens-healthineers.com/global/en/search-results?keywords=&location=Switzerland", "custom_api");
  await tryA("DHL", "https://careers.dhl.com/global/en/search-results?keywords=&location=Switzerland", "custom_api");
  await tryA("Sunrise", "https://careers.sunrise.ch/gb/en/search-results?keywords=&location=Switzerland", "custom_api");
  await tryA("LGT", "https://lgt.wd3.myworkdayjobs.com/en-US/lgtcurrentvacancies", "workday");
  await tryA("SwissLife Int", "https://swisslife.wd3.myworkdayjobs.com/en-US/Swiss_Life_International_Division_Career_Site", "workday");
  await tryA("ZKB", "https://apply.refline.ch/792841/search.html", "custom_api");
  await tryA("Bayer", "https://jobs.bayer.com/search/?q=&locationsearch=Switzerland", "successfactors");
  await tryA("KSB WD", "https://kantonsspitalbaden.wd3.myworkdayjobs.com/ksb-careers", "workday");
  await tryA("Ringier", "https://jobs.ringier.ch/", "custom_api");
  await tryA("Flughafen", "https://jobs.flughafen-zuerich.ch/", "html");
  await tryA("Coop", "https://jobs.coop.ch/", "html");
  await tryA("PostFinance", "https://jobs.postfinance.ch/", "html");
  await tryA("LUKB", "https://careers.lukb.ch/", "html");
  await tryA("Suva", "https://jobs.suva.ch/", "html");
  await tryA("Mobiliar", "https://jobs.mobiliar.ch/", "html");
  await tryA("EH", "https://careers.endress.com/", "html");
  await tryA("Generali", "https://www.generali.ch/en/career/vacancies", "html");
}

main();
