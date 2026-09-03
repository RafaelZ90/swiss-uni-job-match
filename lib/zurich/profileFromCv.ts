import type { CandidateProfileData, Skill } from "./types";

const SKILL_LEXICON: { name: string; weight: number; category: string; patterns: RegExp[] }[] = [
  { name: "Programme Management", weight: 10, category: "leadership", patterns: [/programme management/i, /program management/i, /\bpmo\b/i] },
  { name: "Portfolio Operations", weight: 10, category: "leadership", patterns: [/portfolio operations/i, /portfolio management/i] },
  { name: "Governance", weight: 10, category: "governance", patterns: [/\bgovernance\b/i, /board reporting/i] },
  { name: "Transformation", weight: 10, category: "strategy", patterns: [/transformation/i, /change management/i] },
  { name: "Operations", weight: 9, category: "leadership", patterns: [/\boperations\b/i, /operating model/i] },
  { name: "Strategy", weight: 9, category: "strategy", patterns: [/\bstrateg(y|ic)\b/i] },
  { name: "Stakeholder Management", weight: 9, category: "leadership", patterns: [/stakeholder/i] },
  { name: "KYC/KYB", weight: 8, category: "compliance", patterns: [/\bkyc\b/i, /\bkyb\b/i] },
  { name: "Due Diligence", weight: 8, category: "compliance", patterns: [/due diligence/i] },
  { name: "Risk", weight: 7, category: "compliance", patterns: [/\brisk\b/i, /controls/i] },
  { name: "Regulatory", weight: 7, category: "compliance", patterns: [/regulator/i, /compliance/i] },
  { name: "Digital Assets", weight: 8, category: "domain", patterns: [/digital assets?/i, /\bweb3\b/i, /blockchain/i] },
  { name: "AI Governance", weight: 8, category: "governance", patterns: [/ai governance/i, /responsible ai/i] },
  { name: "Product", weight: 6, category: "leadership", patterns: [/\bproduct (lead|director|manager|owner)\b/i] },
  { name: "Engineering Leadership", weight: 6, category: "leadership", patterns: [/engineering manager/i, /head of engineering/i, /vp engineering/i] },
  { name: "Data & Analytics", weight: 5, category: "tools", patterns: [/\banalytic/i, /\bsql\b/i, /data platform/i] },
  { name: "Finance", weight: 6, category: "domain", patterns: [/\bfinance\b/i, /controlling/i, /fp&a/i] },
  { name: "People Leadership", weight: 6, category: "leadership", patterns: [/people (lead|partner|director)/i, /hr business/i, /talent/i] },
];

const INDUSTRY_LEXICON: { name: string; patterns: RegExp[] }[] = [
  { name: "banking", patterns: [/\bbank(ing)?\b/i, /wealth management/i] },
  { name: "insurance", patterns: [/insurance/i, /reinsurance/i] },
  { name: "fintech", patterns: [/fintech/i, /payments?/i] },
  { name: "blockchain", patterns: [/blockchain/i, /digital assets?/i, /\bweb3\b/i] },
  { name: "crypto", patterns: [/\bcrypto/i] },
  { name: "consulting", patterns: [/consulting/i, /\badvisory\b/i] },
  { name: "technology", patterns: [/\bsoftware\b/i, /saas/i, /\btechnology\b/i] },
  { name: "healthcare", patterns: [/health ?care/i, /\bpharma/i, /life sciences/i] },
  { name: "industrial", patterns: [/industrial/i, /manufactur/i] },
  { name: "research", patterns: [/\bresearch\b/i, /\bacademic\b/i] },
];

const ROLE_FAMILY_LEXICON: { family: string; patterns: RegExp[] }[] = [
  { family: "transformation", patterns: [/transformation/i, /change management/i] },
  { family: "operations", patterns: [/\boperations\b/i, /operating model/i, /\bcoo\b/i] },
  { family: "programme-management", patterns: [/programme/i, /program manager/i, /portfolio/i, /\bpmo\b/i] },
  { family: "governance", patterns: [/governance/i, /board/i] },
  { family: "strategy", patterns: [/\bstrategy\b/i, /strategic/i] },
  { family: "regulatory", patterns: [/regulator/i, /compliance/i, /\bkyc\b/i] },
  { family: "ai-governance", patterns: [/ai governance/i, /responsible ai/i] },
  { family: "blockchain-governance", patterns: [/blockchain/i, /web3/i, /digital assets?/i] },
  { family: "product", patterns: [/\bproduct\b/i] },
  { family: "engineering", patterns: [/software engineer/i, /engineering manager/i, /developer/i] },
];

const LANGUAGE_LEXICON = [
  { language: "German", patterns: [/\bgerman\b/i, /\bdeutsch\b/i] },
  { language: "English", patterns: [/\benglish\b/i] },
  { language: "French", patterns: [/\bfrench\b/i, /\bfran[cç]ais\b/i] },
  { language: "Italian", patterns: [/\bitalian\b/i, /\bitaliano\b/i] },
  { language: "Spanish", patterns: [/\bspanish\b/i, /\bespa[nñ]ol\b/i] },
];

const TITLE_LINE =
  /\b(chief|ceo|coo|cfo|cto|cio|ciso|director|head of|vice president|\bvp\b|partner|principal|lead|manager|officer|founder|president)\b/i;

function unique<T>(items: T[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function extractYearsExperience(text: string): number {
  const values: number[] = [];
  const re = /(\d{1,2})\s*\+?\s*(?:years?|yrs\.?|Jahre)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const n = Number(match[1]);
    if (n >= 2 && n <= 45) values.push(n);
  }
  if (!values.length) return 8;
  return Math.min(40, Math.max(...values));
}

function extractHeadline(text: string, fileName?: string): string {
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 8 && l.length <= 120);

  const titled = lines.slice(0, 40).find((l) => TITLE_LINE.test(l) && !/curriculum|lebenslauf|resume|cv\b/i.test(l));
  if (titled) return titled;

  const fromFile = fileName
    ?.replace(/\.(pdf|txt)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (fromFile && fromFile.length > 3 && !/^cv\b/i.test(fromFile)) {
    return fromFile;
  }
  return "Custom profile from CV";
}

function extractSeniorityFloor(text: string): string {
  if (/\b(chief|ceo|coo|cfo|cto|managing director|vice president|\bvp\b|executive director)\b/i.test(text)) {
    return "executive";
  }
  if (/\b(director|head of|partner|principal)\b/i.test(text)) return "director";
  if (/\b(senior|lead)\b/i.test(text)) return "senior";
  return "mid";
}

function extractSkills(text: string): Skill[] {
  const found: Skill[] = [];
  for (const skill of SKILL_LEXICON) {
    if (skill.patterns.some((p) => p.test(text))) {
      found.push({ name: skill.name, weight: skill.weight, category: skill.category });
    }
  }
  if (found.length >= 4) return found;
  return [
    ...found,
    { name: "Stakeholder Management", weight: 8, category: "leadership" },
    { name: "Operations", weight: 8, category: "leadership" },
  ].slice(0, 12);
}

function extractPreferredKeywords(text: string, skills: Skill[]): { keyword: string; weight: number }[] {
  const keywords: { keyword: string; weight: number }[] = skills.slice(0, 8).map((s) => ({
    keyword: s.name.toLowerCase(),
    weight: Math.min(25, s.weight * 2),
  }));
  const extra = ["transformation", "governance", "operations", "strategy", "leadership", "product"];
  for (const keyword of extra) {
    if (new RegExp(`\\b${keyword}\\b`, "i").test(text) && !keywords.some((k) => k.keyword === keyword)) {
      keywords.push({ keyword, weight: 14 });
    }
  }
  return keywords.slice(0, 10);
}

export function profileFromCvText(
  text: string,
  options: { slug: string; fileName?: string },
): CandidateProfileData {
  const clean = text.replace(/\u0000/g, " ").replace(/[ \t]+/g, " ").trim();
  const skills = extractSkills(clean);
  const industries = INDUSTRY_LEXICON.filter((i) => i.patterns.some((p) => p.test(clean))).map((i) => i.name);
  const roleFamilies = ROLE_FAMILY_LEXICON.filter((r) => r.patterns.some((p) => p.test(clean))).map((r) => r.family);
  const languages = LANGUAGE_LEXICON.filter((l) => l.patterns.some((p) => p.test(clean))).map((l) => ({
    language: l.language,
    level: "professional",
  }));
  const preferredSectors = (industries.length ? industries : ["technology", "consulting"]).map((sector, i) => ({
    sector,
    weight: Math.max(10, 22 - i * 3),
  }));

  return {
    slug: options.slug,
    version: "1.0",
    headline: extractHeadline(clean, options.fileName),
    yearsExperience: extractYearsExperience(clean),
    skills,
    industries: industries.length ? industries : ["technology", "consulting"],
    roleFamilies: roleFamilies.length ? unique(roleFamilies) : ["operations", "strategy"],
    seniorityFloor: extractSeniorityFloor(clean),
    education: [],
    languages: languages.length ? languages : [{ language: "English", level: "fluent" }],
    locations: [{ label: "Zurich", city: "Zurich", canton: "ZH", country: "CH", latitude: 47.3769, longitude: 8.5417 }],
    workAuthorisation: ["EU/EFTA or Swiss work authorisation"],
    exclusions: ["internship", "graduate programme", "apprentice"],
    preferredSectors,
    preferredKeywords: extractPreferredKeywords(clean, skills),
  };
}

export function slugifyProfileHeadline(headline: string): string {
  const base = headline
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  return base || "profile";
}
