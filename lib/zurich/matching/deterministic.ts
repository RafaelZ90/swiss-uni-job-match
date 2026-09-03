import type { CandidateProfileData, DeterministicScoreBreakdown, Skill } from "../types";
import { locationScore } from "../geo";
import { roleFitScore } from "../roleFamilies";
import { extractSeniority, isJuniorRole, seniorityScore } from "../seniority";

const DOMAIN_KEYWORDS: { keyword: string; weight: number }[] = [
  { keyword: "banking", weight: 4 },
  { keyword: "bank", weight: 3 },
  { keyword: "fintech", weight: 4 },
  { keyword: "insurance", weight: 4 },
  { keyword: "blockchain", weight: 4 },
  { keyword: "digital assets", weight: 4 },
  { keyword: "web3", weight: 4 },
  { keyword: "crypto", weight: 3 },
  { keyword: "artificial intelligence", weight: 3 },
  { keyword: " ai ", weight: 2 },
  { keyword: "enterprise technology", weight: 3 },
  { keyword: "consulting", weight: 3 },
  { keyword: "regulated", weight: 3 },
  { keyword: "financial services", weight: 3 },
  { keyword: "wealth management", weight: 3 },
  { keyword: "asset management", weight: 3 },
  { keyword: "reinsurance", weight: 3 },
  { keyword: "foundation", weight: 2 },
  { keyword: "tokenisation", weight: 3 },
  { keyword: "tokenization", weight: 3 },
];

const FUNCTIONAL_KEYWORDS: { keyword: string; weight: number }[] = [
  { keyword: "transformation", weight: 3 },
  { keyword: "strategy", weight: 2.5 },
  { keyword: "operations", weight: 2.5 },
  { keyword: "programme", weight: 2.5 },
  { keyword: "program", weight: 2 },
  { keyword: "portfolio", weight: 2.5 },
  { keyword: "governance", weight: 3 },
  { keyword: "pmo", weight: 2 },
  { keyword: "operating model", weight: 2.5 },
  { keyword: "change management", weight: 2 },
  { keyword: "change", weight: 1.5 },
  { keyword: "risk", weight: 2 },
  { keyword: "controls", weight: 2 },
  { keyword: "regulatory", weight: 2.5 },
  { keyword: "digitalisation", weight: 2 },
  { keyword: "digitalization", weight: 2 },
  { keyword: "process management", weight: 2 },
  { keyword: "ai governance", weight: 3 },
  { keyword: "technology governance", weight: 2.5 },
  { keyword: "stakeholder", weight: 2 },
  { keyword: "kyc", weight: 2 },
  { keyword: "kyb", weight: 2 },
  { keyword: "due diligence", weight: 2 },
  { keyword: "board reporting", weight: 2 },
  { keyword: "milestone", weight: 1.5 },
  { keyword: "ecosystem", weight: 2 },
  { keyword: "chief of staff", weight: 3 },
  { keyword: "operating officer", weight: 2.5 },
];

const HARD_MISMATCH_PATTERNS = [
  /\breceptionist\b/i,
  /\bfront desk\b/i,
  /\bhousekeeping\b/i,
  /\bseo marketing\b/i,
  /\bsocial media\b/i,
  /\bworking student\b/i,
  /\bapprentice\b/i,
  /\bintern\b/i,
  /\bcleaning\b/i,
  /\bsecurity guard\b/i,
];

function keywordScore(text: string, keywords: { keyword: string; weight: number }[], max: number): number {
  const lower = ` ${text.toLowerCase()} `;
  let total = 0;
  for (const { keyword, weight } of keywords) {
    if (lower.includes(keyword.toLowerCase())) total += weight;
  }
  return Math.min(max, total);
}

function skillScore(title: string, description: string, skills: Skill[]): number {
  const titleLower = title.toLowerCase();
  const descLower = description.toLowerCase();
  let score = 0;
  for (const skill of skills) {
    const name = skill.name.toLowerCase();
    if (titleLower.includes(name)) score += skill.weight * 0.35;
    else if (descLower.includes(name)) score += skill.weight * 0.15;
  }
  return Math.min(10, score);
}

function employerSectorScore(employerSectors: string[] | undefined, profile: CandidateProfileData): number {
  if (!employerSectors?.length) return 0;
  let score = 0;
  for (const sector of employerSectors) {
    if (profile.industries.some((i) => i.toLowerCase() === sector.toLowerCase())) score += 2;
    const pref = profile.preferredSectors.find((p) => p.sector.toLowerCase() === sector.toLowerCase());
    if (pref) score += pref.weight * 0.08;
  }
  return Math.min(8, score);
}

function applyProfileBoosts(
  title: string,
  description: string,
  profile: CandidateProfileData,
  baseDomain: number,
  baseFunctional: number,
): { domain: number; functional: number; bonuses: string[] } {
  const bonuses: string[] = [];
  let domain = baseDomain;
  let functional = baseFunctional;
  const text = `${title}\n${description}`.toLowerCase();

  for (const { sector, weight } of profile.preferredSectors) {
    if (text.includes(sector.toLowerCase())) {
      domain += weight * 0.05;
      bonuses.push(`sector:${sector}`);
    }
  }

  for (const { keyword, weight } of profile.preferredKeywords) {
    if (text.includes(keyword.toLowerCase())) {
      functional += weight * 0.04;
      bonuses.push(`keyword:${keyword}`);
    }
  }

  return {
    domain: Math.min(20, domain),
    functional: Math.min(20, functional),
    bonuses,
  };
}

function languageAuthScore(text: string, profile: CandidateProfileData): number {
  let score = 3;
  const lower = text.toLowerCase();
  const langs = profile.languages.map((l) => l.language.toLowerCase());

  if (langs.includes("german") && (/german|deutsch|muttersprache/i.test(lower) || !/english only/i.test(lower))) {
    score += 1;
  }
  if (langs.includes("english")) score += 0.5;
  if (profile.workAuthorisation.some((w) => /c-permit|swiss|switzerland/i.test(w))) {
    if (/switzerland|schweiz|swiss work permit|c-permit|b-permit/i.test(lower) || !/visa sponsorship required/i.test(lower)) {
      score += 0.5;
    }
  }
  return Math.min(5, score);
}

export function scoreDeterministic(
  title: string,
  description: string,
  locationText: string | undefined,
  profile: CandidateProfileData,
  employerSectors?: string[],
): DeterministicScoreBreakdown {
  const titleText = title;
  const descText = description || "";
  const fullText = `${titleText}\n${descText}`;
  const penalties: string[] = [];
  const bonuses: string[] = [];

  const role = roleFitScore(titleText, descText);
  penalties.push(...role.penalties);

  if (isJuniorRole(titleText, descText)) penalties.push("junior-role");

  for (const excl of profile.exclusions) {
    if (fullText.toLowerCase().includes(excl.toLowerCase())) {
      penalties.push(`exclusion:${excl}`);
    }
  }

  for (const pattern of HARD_MISMATCH_PATTERNS) {
    if (pattern.test(titleText)) {
      penalties.push("hard-mismatch");
      break;
    }
  }

  const seniority = extractSeniority(titleText, descText);
  const seniorityPts = seniorityScore(seniority, profile.seniorityFloor);

  // Title weighted 2x for domain/functional signals
  const baseDomain =
    keywordScore(titleText, DOMAIN_KEYWORDS, 20) * 0.65 + keywordScore(descText, DOMAIN_KEYWORDS, 20) * 0.35;
  const baseFunctional =
    keywordScore(titleText, FUNCTIONAL_KEYWORDS, 20) * 0.7 + keywordScore(descText, FUNCTIONAL_KEYWORDS, 20) * 0.3;
  const boosted = applyProfileBoosts(titleText, descText, profile, baseDomain, baseFunctional);
  bonuses.push(...boosted.bonuses);

  const locPts = locationScore(locationText);
  const langPts = languageAuthScore(fullText, profile);
  const skillsPts = skillScore(titleText, descText, profile.skills);
  const sectorPts = employerSectorScore(employerSectors, profile);
  if (sectorPts >= 4) bonuses.push("employer-sector-fit");

  let penaltyDeduction = 0;
  if (penalties.includes("pure-engineering")) penaltyDeduction += 18;
  if (penalties.includes("sales")) penaltyDeduction += 12;
  if (penalties.includes("junior") || penalties.includes("junior-role")) penaltyDeduction += 25;
  if (penalties.includes("hard-mismatch")) penaltyDeduction += 35;
  if (penalties.some((p) => p.startsWith("exclusion:"))) penaltyDeduction += 25;

  let total = Math.max(
    0,
    Math.round(
      role.score +
        seniorityPts +
        boosted.domain +
        boosted.functional +
        locPts +
        langPts +
        skillsPts +
        sectorPts -
        penaltyDeduction,
    ),
  );

  // Precision gate: weak role fit cannot score high even with keyword overlap
  if (role.score < 12) total = Math.min(total, 52);
  if (role.score < 8) total = Math.min(total, 42);
  if (penalties.includes("hard-mismatch")) total = Math.min(total, 35);
  if (seniorityPts <= 3 && profile.seniorityFloor === "senior") total = Math.min(total, 48);

  total = Math.min(100, total);

  return {
    total,
    roleFit: role.score,
    seniority: seniorityPts,
    domainFit: boosted.domain,
    functionalFit: boosted.functional,
    location: locPts,
    languageAuth: langPts + skillsPts * 0.2 + sectorPts * 0.2,
    penalties,
    bonuses,
  };
}

export function scoreToBand(score: number): "A" | "B" | "C" | "D" {
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  return "D";
}

export function buildMatchEvidence(breakdown: DeterministicScoreBreakdown, title: string): string[] {
  const evidence: string[] = [];
  if (breakdown.roleFit >= 25) evidence.push("Strong role-family alignment");
  else if (breakdown.roleFit >= 18) evidence.push("Moderate role-family alignment");
  if (breakdown.domainFit >= 12) evidence.push("Domain fit (finance/regulated/tech)");
  if (breakdown.functionalFit >= 12) evidence.push("Transformation/governance/operations keywords");
  if (breakdown.seniority >= 12) evidence.push("Appropriate seniority level");
  if (breakdown.location >= 8) evidence.push("Greater Zurich location fit");
  if (breakdown.bonuses.some((b) => b.startsWith("keyword:"))) evidence.push("Profile keyword overlap");
  if (breakdown.bonuses.includes("employer-sector-fit")) evidence.push("Employer sector matches profile");
  if (/governance|kyc|kyb|portfolio|programme|transformation/i.test(title)) {
    evidence.push("Transferable executive experience signals");
  }
  return evidence.slice(0, 6);
}

export function buildMatchGaps(breakdown: DeterministicScoreBreakdown, description: string): string[] {
  const gaps: string[] = [];
  if (breakdown.roleFit < 15) gaps.push("Role title does not match target families");
  if (breakdown.domainFit < 8) gaps.push("Limited domain overlap");
  if (breakdown.penalties.includes("pure-engineering")) gaps.push("Primarily engineering/ML role");
  if (breakdown.penalties.includes("hard-mismatch")) gaps.push("Role category outside executive target scope");
  if (/banking product|core banking|specific platform/i.test(description) && breakdown.domainFit < 15) {
    gaps.push("May require specific banking product experience");
  }
  return gaps.slice(0, 4);
}
