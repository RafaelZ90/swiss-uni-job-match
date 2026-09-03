import { prisma } from "../lib/zurich/db";

async function main() {
  const employers = await prisma.employer.findMany({
    orderBy: { targetPriority: "asc" },
    include: { _count: { select: { jobs: true } } },
  });
  const scans = await prisma.scan.findMany({ orderBy: { startedAt: "desc" }, take: 5 });
  const jobCount = await prisma.job.count();

  console.log(
    JSON.stringify(
      {
        totalEmployers: employers.length,
        activeEmployers: employers.filter((e) => e.active).length,
        totalJobs: jobCount,
        scans: scans.length,
        lastScan: scans[0] ?? null,
        active: employers
          .filter((e) => e.active)
          .map((e) => ({
            priority: e.targetPriority,
            name: e.name,
            sourceType: e.sourceType,
            sourceHealth: e.sourceHealth,
            jobs: e._count.jobs,
          })),
      },
      null,
      2,
    ),
  );
}

main()
  .finally(() => prisma.$disconnect());
