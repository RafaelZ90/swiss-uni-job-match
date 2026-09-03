/** Role-family scoring for senior transformation/operations/governance profiles */

export type RoleFamilyMatch = {
  family: string;
  score: number;
};

const ROLE_PATTERNS: { family: string; score: number; patterns: RegExp[] }[] = [
  {
    family: "transformation-director",
    score: 30,
    patterns: [
      /transformation\s+(director|lead|head)/i,
      /director.*transformation/i,
      /head.*transformation/i,
      /transformation\s+programme\s+director/i,
    ],
  },
  {
    family: "programme-director",
    score: 30,
    patterns: [/programme\s+director/i, /program\s+director/i, /portfolio\s+director/i],
  },
  {
    family: "head-of-operations",
    score: 30,
    patterns: [/head\s+of\s+operations/i, /director.*operations/i, /operations\s+director/i],
  },
  {
    family: "chief-of-staff",
    score: 29,
    patterns: [/chief\s+of\s+staff/i, /ceo\s+office/i, /chief\s+operating\s+officer/i, /\bcoo\b/i],
  },
  {
    family: "senior-programme-manager",
    score: 27,
    patterns: [/senior\s+programme\s+manager/i, /senior\s+program\s+manager/i, /strategic\s+programme\s+manager/i],
  },
  {
    family: "governance-director",
    score: 27,
    patterns: [
      /governance\s+(director|lead|head)/i,
      /head.*governance/i,
      /director.*governance/i,
      /ai\s+governance/i,
      /technology\s+governance/i,
      /digital\s+governance/i,
    ],
  },
  {
    family: "digital-transformation",
    score: 27,
    patterns: [
      /digital\s+transformation/i,
      /enterprise\s+transformation/i,
      /business\s+transformation/i,
      /digitale\s+transformation/i,
    ],
  },
  {
    family: "pmo-director",
    score: 26,
    patterns: [/pmo\s+director/i, /head\s+of\s+pmo/i, /enterprise\s+pmo/i],
  },
  {
    family: "strategy-transformation",
    score: 26,
    patterns: [/strategy.*transformation/i, /transformation.*strategy/i, /operating\s+model/i],
  },
  {
    family: "blockchain-governance",
    score: 26,
    patterns: [/blockchain/i, /web3/i, /digital\s+assets?/i, /ecosystem\s+(operations|governance)/i],
  },
  {
    family: "regulatory-transformation",
    score: 25,
    patterns: [/regulatory\s+transformation/i, /risk.*transformation/i, /controls\s+transformation/i],
  },
  {
    family: "project-manager",
    score: 15,
    patterns: [/project\s+manager/i, /\bpmo\b/i, /programme\s+manager/i, /program\s+manager/i],
  },
  {
    family: "transformation-manager",
    score: 24,
    patterns: [
      /transformation\s+manager/i,
      /transformation\s+lead/i,
      /change\s+(manager|lead)/i,
      /programme\s+lead/i,
      /program\s+lead/i,
    ],
  },
  {
    family: "software-engineer",
    score: 5,
    patterns: [
      /software\s+engineer/i,
      /\bdeveloper\b/i,
      /\bengineer\b.*\b(python|java|react|typescript|rust|go)\b/i,
      /ml\s+engineer/i,
      /machine\s+learning\s+engineer/i,
      /data\s+scientist/i,
    ],
  },
];

const NEGATIVE_PATTERNS: { family: string; penalty: number; patterns: RegExp[] }[] = [
  {
    family: "pure-engineering",
    penalty: 20,
    patterns: [/senior\s+ml\s+engineer/i, /machine\s+learning\s+engineer/i, /quantitative\s+trader/i, /data\s+scientist/i],
  },
  {
    family: "junior",
    penalty: 25,
    patterns: [/\bjunior\b/i, /\bgraduate\b/i, /\bintern\b/i, /\bcoordinator\b/i],
  },
  {
    family: "sales",
    penalty: 15,
    patterns: [/\bsales\s+(manager|director|rep|executive)\b/i, /relationship\s+manager/i],
  },
  {
    family: "admin-support",
    penalty: 20,
    patterns: [
      /\breceptionist\b/i,
      /\boffice\s+coordinator\b/i,
      /\badministrative\s+assistant\b/i,
      /\bfront\s+desk\b/i,
    ],
  },
  {
    family: "pure-compliance",
    penalty: 10,
    patterns: [/compliance\s+officer/i, /kyc\s+analyst/i],
  },
];

export function classifyRoleFamily(title: string, description = ""): RoleFamilyMatch[] {
  const text = `${title}\n${description.slice(0, 2000)}`;
  const matches: RoleFamilyMatch[] = [];

  for (const role of ROLE_PATTERNS) {
    for (const p of role.patterns) {
      if (p.test(text)) {
        matches.push({ family: role.family, score: role.score });
        break;
      }
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}

export function roleFitScore(title: string, description = ""): { score: number; families: string[]; penalties: string[] } {
  const matches = classifyRoleFamily(title, description);
  const text = `${title}\n${description.slice(0, 2000)}`;
  const penalties: string[] = [];
  let penaltyTotal = 0;

  for (const neg of NEGATIVE_PATTERNS) {
    for (const p of neg.patterns) {
      if (p.test(text)) {
        penalties.push(neg.family);
        penaltyTotal += neg.penalty;
        break;
      }
    }
  }

  const best = matches[0]?.score ?? 5;
  let score = Math.max(0, Math.min(30, best - penaltyTotal * 0.5));

  // Generic project manager without transformation/governance context scores lower
  if (
    matches.some((m) => m.family === "project-manager") &&
    !/transformation|governance|programme|portfolio|operations|digital|change|strategy/i.test(text)
  ) {
    score = Math.min(score, 12);
  }

  return { score, families: matches.map((m) => m.family), penalties };
}

export function normalizeTitle(title: string): string {
  return title
    .replace(/\s+/g, " ")
    .replace(/[^\w\s\-/&]/g, "")
    .trim()
    .toLowerCase();
}

/** Listing filters — grouped chips, keyword OR against title/description. */
export type RoleFamilyFilter = {
  id: string;
  label: string;
  keywords: string[];
};

export const ROLE_FAMILY_FILTERS: RoleFamilyFilter[] = [
  { id: "transformation", label: "Transformation", keywords: ["transformation"] },
  {
    id: "programme-pmo",
    label: "Programme / PMO",
    keywords: ["programme director", "program director", "portfolio director", "pmo", "programme manager", "program manager"],
  },
  { id: "operations", label: "Operations", keywords: ["operations"] },
  {
    id: "chief-of-staff",
    label: "Chief of staff",
    keywords: ["chief of staff", "chief operating", "ceo office"],
  },
  { id: "governance", label: "Governance", keywords: ["governance"] },
  { id: "strategy", label: "Strategy", keywords: ["strategy", "operating model"] },
  {
    id: "blockchain",
    label: "Blockchain / digital assets",
    keywords: ["blockchain", "web3", "digital asset"],
  },
  { id: "project-manager", label: "Project manager", keywords: ["project manager"] },
  {
    id: "engineering",
    label: "Engineering",
    keywords: ["software engineer", "software developer", "ml engineer", "machine learning", "data scientist"],
  },
];

export function keywordsForRoleFamilies(ids: string[]): string[] {
  const want = new Set(ids);
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const family of ROLE_FAMILY_FILTERS) {
    if (!want.has(family.id)) continue;
    for (const keyword of family.keywords) {
      const key = keyword.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      keywords.push(keyword);
    }
  }
  return keywords;
}

export function formatRoleFamily(id: string): string {
  const chip = ROLE_FAMILY_FILTERS.find((f) => f.id === id);
  if (chip) return chip.label;
  return id
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
