/**
 * Lexical fit: overlap between uploaded profile vocabulary and job title/tags/description.
 * Single 0–100 score (no academic vs practitioner split).
 */

const STOP = new Set(
  [
    "the",
    "and",
    "for",
    "are",
    "but",
    "not",
    "you",
    "all",
    "can",
    "her",
    "was",
    "one",
    "our",
    "out",
    "day",
    "get",
    "has",
    "him",
    "his",
    "how",
    "its",
    "may",
    "new",
    "now",
    "old",
    "see",
    "two",
    "way",
    "who",
    "boy",
    "did",
    "she",
    "use",
    "many",
    "than",
    "them",
    "these",
    "some",
    "time",
    "very",
    "when",
    "your",
    "from",
    "they",
    "know",
    "want",
    "been",
    "good",
    "much",
    "also",
    "back",
    "only",
    "just",
    "into",
    "year",
    "work",
    "over",
    "such",
    "take",
    "most",
    "made",
    "well",
    "where",
    "being",
    "both",
    "each",
    "those",
    "under",
    "while",
    "this",
    "that",
    "with",
    "have",
    "will",
    "about",
    "would",
    "there",
    "their",
    "other",
    "which",
    "could",
    "years",
    "experience",
    "skills",
    "team",
    "ability",
    "strong",
    "excellent",
    "looking",
    "opportunity",
    "und",
    "der",
    "die",
    "das",
    "den",
    "dem",
    "ein",
    "eine",
    "mit",
    "von",
    "zu",
    "im",
    "für",
    "fur",
    "auf",
    "ist",
    "les",
    "des",
    "une",
    "dans",
    "pour",
    "avec",
    "per",
    "del",
    "della",
  ].map((w) => w.toLowerCase()),
);

const MAX_DESCRIPTION_CHARS = 14_000;
const MAX_DESCRIPTION_TOKENS_FOR_FIT = 800;

export function tokenize(text: string): Set<string> {
  const raw = text.toLowerCase().replace(/[^a-z0-9+.#\u00c0-\u024f-]+/gi, " ");
  const out = new Set<string>();
  for (const w of raw.split(/\s+/)) {
    if (w.length < 3) continue;
    if (STOP.has(w)) continue;
    out.add(w);
  }
  return out;
}

function stripHtmlLite(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#?\w+;/g, " ");
}

/**
 * Share of **job** tokens that appear in **profile** (0–100).
 */
function overlapRecallPercent(profile: Set<string>, job: Set<string>, maxJobTokens?: number): number {
  let words = Array.from(job);
  if (maxJobTokens != null && words.length > maxJobTokens) {
    words = words.slice(0, maxJobTokens);
  }
  if (words.length === 0) return 0;
  let inter = 0;
  for (const w of words) {
    if (profile.has(w)) inter++;
  }
  return (inter / words.length) * 100;
}

export type ProfileFitContext = {
  all: Set<string>;
};

export function buildProfileFitContext(profileText: string): ProfileFitContext {
  return { all: tokenize(profileText) };
}

export type JobFitScores = {
  /** Overall fit (0–100): blend of role title/tags and description overlap. */
  fitScore: number;
};

export function computeJobFitScores(
  ctx: ProfileFitContext,
  title: string,
  tags: string | undefined,
  description: string,
): JobFitScores {
  const roleTokens = tokenize(`${title} ${tags || ""}`);
  const roleFit = overlapRecallPercent(ctx.all, roleTokens);

  const descPlain = stripHtmlLite(description).slice(0, MAX_DESCRIPTION_CHARS);
  const descTokens = tokenize(descPlain);
  const descFit = overlapRecallPercent(ctx.all, descTokens, MAX_DESCRIPTION_TOKENS_FOR_FIT);

  const descSubstantial = descPlain.trim().length >= 120;
  let wRole = 0.55;
  let wDesc = 0.45;
  if (!descSubstantial) {
    wRole = 1;
    wDesc = 0;
  }

  const fitScore = Math.round(wRole * roleFit + wDesc * descFit);
  return { fitScore: Math.min(100, Math.max(0, fitScore)) };
}

export function computeTitleFitScore(profileText: string, title: string, tags?: string): number {
  const ctx = buildProfileFitContext(profileText);
  return computeJobFitScores(ctx, title, tags, "").fitScore;
}
