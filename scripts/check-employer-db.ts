import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();

async function main() {
  const targets = [
    "ubs",
    "google",
    "zurich-insurance",
    "swiss-re",
    "microsoft",
    "aws",
    "finma",
    "partners-group",
    "eth",
    "usz",
  ];
  const rows = await p.employer.findMany({
    where: { slug: { in: targets } },
    select: {
      slug: true,
      name: true,
      careersUrl: true,
      sourceType: true,
      sourceHealth: true,
      _count: { select: { jobs: true } },
    },
    orderBy: { targetPriority: "asc" },
  });
  for (const r of rows) {
    console.log(
      `${r.slug}\t${r.sourceType}\t${r.sourceHealth}\tjobs=${r._count.jobs}\t${r.careersUrl}`,
    );
  }

  const zero = await p.employer.count({
    where: { active: true, jobs: { none: {} } },
  });
  const withJobs = await p.employer.count({
    where: { active: true, jobs: { some: {} } },
  });
  console.log(`\nactive with jobs: ${withJobs}, active with 0 jobs: ${zero}`);
}

main()
  .catch(console.error)
  .finally(() => p.$disconnect());
