export type SeniorityLevel =
  | "entry"
  | "mid"
  | "senior"
  | "lead"
  | "director"
  | "executive"
  | "unknown";

const JUNIOR_PATTERNS = [
  /\bjunior\b/i,
  /\bgraduate\b/i,
  /\bintern(ship)?\b/i,
  /\btrainee\b/i,
  /\bapprentice\b/i,
  /\bworking student\b/i,
  /\bpraktikum\b/i,
  /\bpraktikant/i,
  /\bstage\b/i,
  /\bcoordinator\b/i,
  /\bassistant\b/i,
  /\bentry[- ]level\b/i,
];

const EXECUTIVE_PATTERNS = [
  /\bchief\b/i,
  /\bceo\b/i,
  /\bcoo\b/i,
  /\bcto\b/i,
  /\bcfo\b/i,
  /\bmanaging director\b/i,
  /\bexecutive director\b/i,
  /\bvp\b/i,
  /\bvice president\b/i,
  /\bsvp\b/i,
  /\bevp\b/i,
];

const DIRECTOR_PATTERNS = [
  /\bdirector\b/i,
  /\bhead of\b/i,
  /\bleiter(?:in)?\b/i,
  /\bdirecteur/i,
  /\bdirectrice/i,
  /\bgeschäftsführer/i,
];

const LEAD_PATTERNS = [/\blead\b/i, /\bprincipal\b/i, /\bstaff\b/i];

const SENIOR_PATTERNS = [
  /\bsenior\b/i,
  /\bsr\.?\b/i,
  /\bexperienced\b/i,
  /\bexpert\b/i,
];

export function extractSeniority(title: string, description = ""): SeniorityLevel {
  const text = `${title} ${description.slice(0, 500)}`;

  for (const p of JUNIOR_PATTERNS) {
    if (p.test(text)) return "entry";
  }
  for (const p of EXECUTIVE_PATTERNS) {
    if (p.test(text)) return "executive";
  }
  for (const p of DIRECTOR_PATTERNS) {
    if (p.test(text)) return "director";
  }
  for (const p of LEAD_PATTERNS) {
    if (p.test(text)) return "lead";
  }
  for (const p of SENIOR_PATTERNS) {
    if (p.test(text)) return "senior";
  }

  if (/\bmanager\b/i.test(text)) return "mid";
  return "unknown";
}

export function seniorityScore(level: SeniorityLevel, floor: string = "senior"): number {
  const order: Record<SeniorityLevel, number> = {
    entry: 0,
    mid: 1,
    senior: 2,
    lead: 3,
    director: 4,
    executive: 5,
    unknown: 2,
  };

  const floorOrder: Record<string, number> = {
    entry: 0,
    mid: 1,
    senior: 2,
    lead: 3,
    director: 4,
    executive: 5,
  };

  const lvl = order[level];
  const floorLvl = floorOrder[floor] ?? 2;

  if (lvl === 0) return 0;
  if (lvl < floorLvl - 1) return 3;
  if (lvl === floorLvl - 1) return 8;
  if (lvl === floorLvl) return 12;
  if (lvl === floorLvl + 1) return 14;
  return 15;
}

export function isJuniorRole(title: string, description = ""): boolean {
  return extractSeniority(title, description) === "entry";
}
