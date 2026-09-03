import { PrismaClient, type Sector, type SourceType, type GeographicConfidence } from "@prisma/client";
import { EMPLOYERS } from "../data/employers";
import { CANDIDATE_PROFILES } from "../data/candidateProfiles";

const prisma = new PrismaClient();

/** Legacy duplicate slugs removed from seed — deactivate if still in DB. */
const DUPLICATE_EMPLOYER_SLUGS = [
  "sygnum-alt",
  "bank-julius-baer",
  "bank-vontobel",
  "accenture-global",
  "six-digital-exchange",
  "smg",
  "abb-robotics",
  "siemens-mobility",
];

const SECTOR_MAP: Record<string, Sector> = {
  banking: "banking",
  technology: "technology",
  insurance: "insurance",
  fintech: "fintech",
  crypto: "crypto",
  blockchain: "blockchain",
  consulting: "consulting",
  industrial: "industrial",
  healthcare: "healthcare",
  public: "public",
  research: "research",
  media: "media",
  "financial-services": "banking",
  other: "other",
};

function mapSector(sectors: string[]): Sector {
  for (const s of sectors) {
    const mapped = SECTOR_MAP[s.toLowerCase()];
    if (mapped) return mapped;
  }
  return "other";
}

async function deactivateDuplicateEmployers() {
  const result = await prisma.employer.updateMany({
    where: { slug: { in: DUPLICATE_EMPLOYER_SLUGS } },
    data: { active: false },
  });
  if (result.count > 0) {
    console.log(`Deactivated ${result.count} duplicate employer(s)`);
  }
}

async function seedEmployers() {
  for (const emp of EMPLOYERS) {
    const existing = await prisma.employer.findUnique({
      where: { slug: emp.slug },
      select: { careersUrl: true, sourceType: true },
    });
    const urlChanged =
      existing &&
      (existing.careersUrl !== emp.careersUrl || existing.sourceType !== emp.sourceType);

    await prisma.employer.upsert({
      where: { slug: emp.slug },
      create: {
        slug: emp.slug,
        name: emp.name,
        website: emp.website,
        careersUrl: emp.careersUrl,
        headquarters: `${emp.city}, ${emp.country}`,
        sector: mapSector(emp.sectors),
        subSectors: emp.sectors,
        targetPriority: emp.rank,
        fitReasons: emp.fitReasons,
        sourceType: emp.sourceType as SourceType,
        geographicConfidence: emp.geographicStatus as GeographicConfidence,
        active: emp.active !== false,
        tier: emp.tier,
        locations: {
          create: {
            label: emp.city,
            city: emp.city,
            country: emp.country,
          },
        },
      },
      update: {
        name: emp.name,
        website: emp.website,
        careersUrl: emp.careersUrl,
        targetPriority: emp.rank,
        fitReasons: emp.fitReasons,
        sourceType: emp.sourceType as SourceType,
        geographicConfidence: emp.geographicStatus as GeographicConfidence,
        active: emp.active !== false,
        tier: emp.tier,
        // Clear stale broken status when careers URL / adapter type changed
        ...(urlChanged ? { sourceHealth: "unknown" as const, sourceVerifiedAt: null } : {}),
      },
    });
  }
  console.log(`Seeded ${EMPLOYERS.length} employers`);
}

async function seedProfiles() {
  for (const profile of CANDIDATE_PROFILES) {
    await prisma.candidateProfile.upsert({
      where: { slug: profile.slug },
      create: {
        slug: profile.slug,
        version: profile.version,
        headline: profile.headline,
        yearsExperience: profile.yearsExperience,
        skills: profile.skills,
        industries: profile.industries,
        roleFamilies: profile.roleFamilies,
        seniorityFloor: profile.seniorityFloor,
        education: profile.education,
        languages: profile.languages,
        locations: profile.locations,
        workAuthorisation: profile.workAuthorisation,
        exclusions: profile.exclusions,
        preferredSectors: profile.preferredSectors,
        preferredKeywords: profile.preferredKeywords,
        isDefault: profile.isDefault ?? false,
        origin: "seed",
      },
      update: {
        headline: profile.headline,
        skills: profile.skills,
        preferredSectors: profile.preferredSectors,
        preferredKeywords: profile.preferredKeywords,
        isDefault: profile.isDefault ?? false,
        origin: "seed",
        education: profile.education,
        languages: profile.languages,
        workAuthorisation: profile.workAuthorisation,
      },
    });
  }
  console.log(`Seeded ${CANDIDATE_PROFILES.length} candidate profiles`);
}

async function main() {
  await seedEmployers();
  await deactivateDuplicateEmployers();
  await seedProfiles();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
