import type { CandidateProfile } from "@prisma/client";
import type { CandidateProfileData } from "./types";

export function profileFromDb(row: {
  slug: string;
  version: string;
  headline: string;
  yearsExperience: number;
  skills: unknown;
  industries: string[];
  roleFamilies: string[];
  seniorityFloor: string;
  education: unknown;
  languages: unknown;
  locations: unknown;
  workAuthorisation: string[];
  exclusions: string[];
  preferredSectors: unknown;
  preferredKeywords: unknown;
}): CandidateProfileData {
  return {
    slug: row.slug,
    version: row.version,
    headline: row.headline,
    yearsExperience: row.yearsExperience,
    skills: row.skills as CandidateProfileData["skills"],
    industries: row.industries,
    roleFamilies: row.roleFamilies,
    seniorityFloor: row.seniorityFloor,
    education: row.education as CandidateProfileData["education"],
    languages: row.languages as CandidateProfileData["languages"],
    locations: row.locations as CandidateProfileData["locations"],
    workAuthorisation: row.workAuthorisation,
    exclusions: row.exclusions,
    preferredSectors: row.preferredSectors as CandidateProfileData["preferredSectors"],
    preferredKeywords: row.preferredKeywords as CandidateProfileData["preferredKeywords"],
  };
}

export function serializeProfile(p: CandidateProfile) {
  return {
    slug: p.slug,
    headline: p.headline,
    isDefault: p.isDefault,
    yearsExperience: p.yearsExperience,
    roleFamilies: p.roleFamilies,
    origin: p.origin,
    sourceFileName: p.sourceFileName,
    createdAt: p.createdAt,
  };
}
