import { describe, expect, it } from "vitest";
import { canonicalizeUrl, contentHash } from "../lib/zurich/urlCanonicalize";
import { extractSeniority, seniorityScore } from "../lib/zurich/seniority";
import { roleFitScore } from "../lib/zurich/roleFamilies";
import { scoreDeterministic, scoreToBand } from "../lib/zurich/matching/deterministic";
import { CANDIDATE_PROFILES } from "../data/candidateProfiles";
import { locationScore } from "../lib/zurich/geo";
import { parsePostedAt, parseWorkdayHost, isSwitzerlandRelevantLocation } from "../lib/zurich/adapters/shared";
import { HtmlAdapter } from "../lib/zurich/adapters";
import { isThinDescription, mergeJobDescription, previewDescription } from "../lib/zurich/jobText";
import { extractJobFromHtml } from "../lib/zurich/htmlExtract";
import { profileFromCvText } from "../lib/zurich/profileFromCv";
import {
  buildJobWhere,
  buildMatchWhere,
  countActiveListingFilters,
  parseJobListParams,
} from "../lib/zurich/jobListFilters";

describe("canonicalizeUrl", () => {
  it("strips UTM and tracking params", () => {
    const url = "https://jobs.example.com/role/123?utm_source=linkedin&ref=foo&keep=1";
    expect(canonicalizeUrl(url)).toBe("https://jobs.example.com/role/123?keep=1");
  });

  it("removes trailing slashes from path", () => {
    expect(canonicalizeUrl("https://jobs.example.com/careers/")).toBe("https://jobs.example.com/careers");
  });
});

describe("seniority", () => {
  it("detects director roles", () => {
    expect(extractSeniority("Director Transformation")).toBe("director");
  });

  it("penalizes junior roles", () => {
    expect(extractSeniority("Junior Project Coordinator")).toBe("entry");
    expect(seniorityScore("entry", "senior")).toBe(0);
  });
});

describe("roleFitScore", () => {
  it("scores transformation director highly", () => {
    const r = roleFitScore("Director Transformation Programme", "");
    expect(r.score).toBeGreaterThanOrEqual(25);
  });

  it("scores ML engineer low", () => {
    const r = roleFitScore("Senior ML Engineer — Python/PyTorch", "");
    expect(r.score).toBeLessThanOrEqual(10);
  });
});

describe("deterministic matching", () => {
  const profile = CANDIDATE_PROFILES[0];

  it("scores regulated transformation highly despite no bank employer", () => {
    const result = scoreDeterministic(
      "Head of Strategic Transformation",
      "Lead strategic transformation across a regulated financial institution. Governance, stakeholder management, portfolio operations, KYC controls.",
      "Zurich, Switzerland",
      profile,
      ["banking", "technology"],
    );
    expect(result.total).toBeGreaterThanOrEqual(70);
    expect(result.roleFit).toBeGreaterThanOrEqual(20);
  });

  it("scores ML engineer low despite AI governance research profile", () => {
    const aiProfile = CANDIDATE_PROFILES.find((p) => p.slug === "ai-digital-governance")!;
    const result = scoreDeterministic(
      "Senior ML Engineer — Python/PyTorch/LLMs",
      "Build and deploy production ML models. Deep learning, PyTorch, LLM fine-tuning required.",
      "Zurich",
      aiProfile,
    );
    expect(result.total).toBeLessThan(55);
  });

  it("penalises hard-mismatch support roles", () => {
    const result = scoreDeterministic(
      "Receptionist / Front Desk Professional",
      "Welcome visitors and manage front desk operations.",
      "Baar",
      profile,
    );
    expect(result.total).toBeLessThan(40);
    expect(result.penalties).toContain("hard-mismatch");
  });

  it("keeps generic project managers below apply threshold", () => {
    const result = scoreDeterministic(
      "Project Manager",
      "Coordinate delivery of software projects with engineering teams.",
      "Zurich",
      profile,
    );
    expect(result.total).toBeLessThan(70);
  });

  it("scores governance director highly with sector fit", () => {
    const result = scoreDeterministic(
      "Director Technology Governance",
      "Own AI governance, board reporting, and operating model design for a regulated bank.",
      "Zurich",
      profile,
      ["banking"],
    );
    expect(result.total).toBeGreaterThanOrEqual(75);
  });

  it("assigns correct bands", () => {
    expect(scoreToBand(90)).toBe("A");
    expect(scoreToBand(75)).toBe("B");
    expect(scoreToBand(60)).toBe("C");
    expect(scoreToBand(40)).toBe("D");
  });
});

describe("locationScore", () => {
  it("gives max score for Zurich", () => {
    expect(locationScore("Zurich, Switzerland")).toBe(10);
  });

  it("gives partial score for Swiss remote", () => {
    expect(locationScore("Remote — Switzerland")).toBe(6);
  });
});

describe("contentHash", () => {
  it("is stable for same content after URL canonicalization", () => {
    const a = contentHash("Director Ops", "https://x.com/1", "desc");
    const b = contentHash("Director Ops", "https://x.com/1?utm_source=linkedin", "desc");
    expect(a).toBe(b);
  });
});

describe("parsePostedAt", () => {
  it("parses Workday relative strings", () => {
    const d = parsePostedAt("Posted 2 Days Ago");
    expect(d).toBeInstanceOf(Date);
    expect(Number.isNaN(d!.getTime())).toBe(false);
  });

  it("returns undefined for unparseable values", () => {
    expect(parsePostedAt("not a date")).toBeUndefined();
    expect(parsePostedAt(new Date("Invalid Date"))).toBeUndefined();
  });
});

describe("job descriptions", () => {
  it("treats title-only listings as thin", () => {
    expect(isThinDescription("Director Transformation", "Director Transformation")).toBe(true);
    expect(isThinDescription("Location: Zurich", "Any Role")).toBe(true);
    expect(isThinDescription("Acme — Director Transformation", "Director Transformation")).toBe(true);
  });

  it("keeps a substantial description", () => {
    const desc =
      "Lead enterprise transformation across operations, governance and programme delivery for a regulated institution in Greater Zurich. Own the operating model, stakeholder map and board reporting cadence.";
    expect(isThinDescription(desc, "Director Transformation")).toBe(false);
  });

  it("does not overwrite a full description with a thin listing stub", () => {
    const full =
      "Lead enterprise transformation across operations, governance and programme delivery for a regulated institution in Greater Zurich.";
    expect(mergeJobDescription("Director Transformation", full, "Director Transformation")).toBe(full);
  });

  it("previews with an ellipsis", () => {
    const preview = previewDescription("a ".repeat(200), 80);
    expect(preview.endsWith("…")).toBe(true);
    expect(preview.length).toBeLessThan(90);
  });
});

describe("extractJobFromHtml", () => {
  it("reads JSON-LD JobPosting description", () => {
    const html = `<html><head>
      <script type="application/ld+json">${JSON.stringify({
        "@type": "JobPosting",
        title: "Head of Operations",
        description: "<p>Own day-to-day operations, governance forums and transformation delivery across the Zurich office with a senior stakeholder group.</p>",
      })}</script>
    </head><body><h1>Ignore</h1></body></html>`;
    const extracted = extractJobFromHtml(html);
    expect(extracted.title).toBe("Head of Operations");
    expect(extracted.description).toMatch(/day-to-day operations/i);
  });
});

describe("job list filters", () => {
  it("maps minBand B to A and B for pagination", () => {
    const filters = parseJobListParams(new URLSearchParams("minBand=B"));
    const where = buildMatchWhere("profile-1", filters);
    expect(where.matchBand).toEqual({ in: ["A", "B"] });
  });

  it("keeps shortlisted results unfiltered by band", () => {
    const filters = parseJobListParams(new URLSearchParams("minBand=B&onlyShortlisted=true"));
    const where = buildMatchWhere("profile-1", filters) as {
      matchBand?: unknown;
      job: { applicationStatus?: string; hidden?: boolean };
    };
    expect(where.matchBand).toBeUndefined();
    expect(where.job.applicationStatus).toBe("shortlisted");
    expect(where.job.hidden).toBe(false);
  });

  it("filters New triage by firstSeenAt since scan window, not applicationStatus", () => {
    const since = new Date("2026-09-01T10:00:00.000Z");
    const filters = parseJobListParams(
      new URLSearchParams(`onlyNew=true&firstSeenSince=${encodeURIComponent(since.toISOString())}`),
    );
    expect(filters.onlyNew).toBe(true);
    expect(filters.triage).toBe("new");
    expect(filters.firstSeenSince?.toISOString()).toBe(since.toISOString());
    const where = buildMatchWhere("profile-1", filters) as {
      matchBand?: unknown;
      job: { applicationStatus?: string; hidden?: boolean; firstSeenAt?: { gte: Date } };
    };
    expect(where.matchBand).toBeUndefined();
    expect(where.job.applicationStatus).toBeUndefined();
    expect(where.job.hidden).toBe(false);
    expect(where.job.firstSeenAt?.gte.toISOString()).toBe(since.toISOString());
  });

  it("filters role families by title/description keywords", () => {
    const filters = parseJobListParams(new URLSearchParams("roleFamily=governance,bogus"));
    expect(filters.roleFamilies).toEqual(["governance"]);
    const job = buildJobWhere(filters) as { OR: { title?: { contains: string } }[] };
    expect(job.OR.some((clause) => clause.title?.contains === "governance")).toBe(true);
  });

  it("applies retrieved-date and has-description constraints", () => {
    const before = Date.now();
    const filters = parseJobListParams(new URLSearchParams("seenDays=7&hasDescription=true"));
    const job = buildJobWhere(filters) as {
      lastSeenAt: { gte: Date };
      description: { not: string };
    };
    expect(filters.seenDays).toBe(7);
    expect(job.description).toEqual({ not: "" });
    expect(before - job.lastSeenAt.gte.getTime()).toBeGreaterThan(6.5 * 86_400_000);
  });

  it("does not count default A+B as an active filter", () => {
    expect(
      countActiveListingFilters({
        triage: "active",
        minBand: "B",
        minScore: 0,
        q: "",
        location: "",
        employerId: "",
        roleFamilies: [],
        seniorities: [],
        seenDays: null,
        hasDescription: false,
      }),
    ).toBe(0);
  });
});

describe("profileFromCvText", () => {
  it("derives role families and seniority from CV text", () => {
    const cv = `
      Jane Example
      Director of Transformation
      14 years leading programme management, operations and governance in banking and consulting.
      German and English. Experience with KYC, stakeholder management and operating model design.
    `;
    const profile = profileFromCvText(cv, { slug: "cv-test", fileName: "cv.txt" });
    expect(profile.headline.toLowerCase()).toContain("transformation");
    expect(profile.yearsExperience).toBeGreaterThanOrEqual(12);
    expect(profile.roleFamilies).toEqual(expect.arrayContaining(["transformation"]));
    expect(profile.seniorityFloor).toMatch(/director|executive|senior/);
    expect(profile.skills.some((s) => /governance|operations|transformation/i.test(s.name))).toBe(true);
  });
});

describe("Switzerland location filter", () => {
  it("keeps Zurich and multi-location Workday labels", () => {
    expect(isSwitzerlandRelevantLocation("Zurich, Switzerland")).toBe(true);
    expect(isSwitzerlandRelevantLocation("2 Locations")).toBe(true);
    expect(isSwitzerlandRelevantLocation("")).toBe(true);
  });

  it("drops other-country Lever locations", () => {
    expect(isSwitzerlandRelevantLocation("Washington, D.C.")).toBe(false);
    expect(isSwitzerlandRelevantLocation("India, Bengaluru")).toBe(false);
  });
});

describe("parseWorkdayHost", () => {
  it("skips locale prefixes in the site path", () => {
    const parsed = parseWorkdayHost("https://lgt.wd3.myworkdayjobs.com/en-US/lgtcurrentvacancies");
    expect(parsed?.tenant).toBe("lgt");
    expect(parsed?.site).toBe("lgtcurrentvacancies");
  });

  it("reads q= as searchText", () => {
    const parsed = parseWorkdayHost(
      "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite?q=Switzerland",
    );
    expect(parsed?.site).toBe("NVIDIAExternalCareerSite");
    expect(parsed?.searchText).toBe("Switzerland");
  });
});

describe("HtmlAdapter listing parser", () => {
  const adapter = new HtmlAdapter();

  it("keeps SuccessFactors job links", () => {
    const html = `<a href="/job/Zurich-Director-Transformation/1405135733">Director Transformation (80-100%)</a>`;
    const jobs = adapter.parseListing(html, "https://www.six-group.com/en/careers/jobs.html");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toMatch(/Director Transformation/i);
    expect(jobs[0].url).toContain("/job/Zurich-Director-Transformation/1405135733");
  });

  it("keeps locale-prefixed Mettler-style /en/job/ links", () => {
    const html = `<a href="/en/job/greifensee/software-engineer/36870/100106963216">Software Engineer</a>`;
    const jobs = adapter.parseListing(html, "https://jobs.mt.com/en/search-jobs");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toMatch(/Software Engineer/i);
    expect(jobs[0].url).toContain("/en/job/greifensee/");
  });

  it("keeps Prospective offene-stellen links", () => {
    const html = `<a href="https://jobs.unisg.ch/offene-stellen/office-manager-m-w-d/aa9f19d5-1c8b-4e1e-9ce6-71d7b6ba7151">Office Manager Administration</a>`;
    const jobs = adapter.parseListing(html, "https://ohws.prospective.ch/public/v1/careercenter/1000674/?lang=en");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].url).toContain("/offene-stellen/");
  });

  it("does not treat corporate governance / strategy nav as jobs", () => {
    const html = `
      <a href="/en/about-us/corporate-governance">Corporate governance</a>
      <a href="/en/investors/strategy">Group Strategy</a>
      <a href="/en/services/banking-operations">Banking Operations Streamline your back-office operations with automation</a>
      <a href="/careers">Careers</a>
    `;
    const jobs = adapter.parseListing(html, "https://www.example.com/careers");
    expect(jobs).toHaveLength(0);
  });

  it("extracts JSON-LD JobPosting listings", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@type": "JobPosting",
      title: "Programme Director",
      url: "https://jobs.example.com/job/123",
      jobLocation: { address: { addressLocality: "Zurich" } },
    })}</script>`;
    const jobs = adapter.parseListing(html, "https://jobs.example.com/careers");
    expect(jobs.some((j) => j.title === "Programme Director")).toBe(true);
  });
});

describe("SuccessFactorsAdapter parseSearchPage", () => {
  it("parses /en/job/{city}/{slug}/{org}/{id} paths", async () => {
    const { SuccessFactorsAdapter } = await import("../lib/zurich/adapters/successfactors");
    const adapter = new SuccessFactorsAdapter();
    const html = `<a href="/en/job/greifensee/software-engineer/36870/100106963216">Software Engineer</a>`;
    const jobs = adapter.parseSearchPage(html, "https://jobs.mt.com");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].externalId).toBe("100106963216");
    expect(jobs[0].locationText?.toLowerCase()).toContain("greifensee");
  });
});

