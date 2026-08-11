import { mergedProfileText } from "./store";
import type { ProfilePart } from "./types";

/** Short preview for UI (word-safe cut). */
export function excerptText(text: string, maxChars = 320): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(" ");
  const end = lastSpace > 120 ? lastSpace : maxChars;
  return `${cut.slice(0, end).trim()}…`;
}

/** Single merged preview length (all files concatenated, then excerpted). */
const MERGED_SUMMARY_MAX_CHARS = 2200;

export type ProfileSummaryPayload = {
  totalChars: number;
  partCount: number;
  /** One excerpt over the combined CV text (same merge as fit scoring). */
  mergedExcerpt: string;
};

export function buildProfileSummary(parts: ProfilePart[]): ProfileSummaryPayload {
  const totalChars = parts.reduce((n, p) => n + p.text.length, 0);
  const merged = parts.length ? mergedProfileText(parts) : "";
  return {
    totalChars,
    partCount: parts.length,
    mergedExcerpt: merged ? excerptText(merged, MERGED_SUMMARY_MAX_CHARS) : "",
  };
}
