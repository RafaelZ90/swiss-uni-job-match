import { PrismaClient } from "@prisma/client";
import { runEmployerScan } from "../lib/zurich/scan/runScan";
import { CANDIDATE_PROFILES } from "../data/candidateProfiles";

const prisma = new PrismaClient();

const SLUGS = [
  "google",
  "zurich-insurance",
  "swiss-re",
  "microsoft",
  "aws",
  "finma",
  "partners-group",
  "eth",
  "usz",
  "ey",
  "swissquote",
  "lombard-odier",
  "elca",
];

async function main() {
  const profileRow =
    (await prisma.candidateProfile.findFirst({ where: { slug: "general-executive" } })) ||
    (await prisma.candidateProfile.findFirst({ where: { isDefault: true } }));
  if (!profileRow) throw new Error("No profile");

  const profile = CANDIDATE_PROFILES.find((p) => p.slug === profileRow.slug) || CANDIDATE_PROFILES[0];

  const employers = await prisma.employer.findMany({
    where: { slug: { in: SLUGS } },
    orderBy: { targetPriority: "asc" },
  });

  const scan = await prisma.scan.create({
    data: { status: "running", employerCount: employers.length },
  });

  for (const emp of employers) {
    const r = await runEmployerScan(scan.id, emp, profile, profileRow.id);
    console.log(
      `${emp.name}: found=${r.jobsFound} new=${r.jobsNew}${r.error ? ` ERROR=${r.error}` : ""}`,
    );
  }

  await prisma.scan.update({
    where: { id: scan.id },
    data: { status: "completed", finishedAt: new Date() },
  });
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
