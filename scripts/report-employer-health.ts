import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();

async function main() {
  const active = await p.employer.count({ where: { active: true } });
  const broken = await p.employer.findMany({
    where: { active: true, sourceHealth: "broken" },
    select: {
      targetPriority: true,
      slug: true,
      _count: { select: { jobs: true } },
    },
    orderBy: { targetPriority: "asc" },
  });
  const warning = await p.employer.findMany({
    where: { active: true, sourceHealth: "warning" },
    select: {
      targetPriority: true,
      slug: true,
      _count: { select: { jobs: true } },
    },
  });
  const unknown = await p.employer.findMany({
    where: { active: true, sourceHealth: "unknown" },
    select: { targetPriority: true, slug: true },
    orderBy: { targetPriority: "asc" },
  });
  const zero = await p.employer.findMany({
    where: { active: true, jobs: { none: {} } },
    select: { targetPriority: true, slug: true, sourceHealth: true },
    orderBy: { targetPriority: "asc" },
  });
  const inactive = await p.employer.findMany({
    where: { active: false },
    select: { slug: true },
  });
  console.log(`active=${active}`);
  console.log(`broken=${broken.length}`, broken.map((e) => `${e.targetPriority}:${e.slug}(${e._count.jobs})`).join(", "));
  console.log(`warning=${warning.length}`, warning.map((e) => `${e.targetPriority}:${e.slug}(${e._count.jobs})`).join(", "));
  console.log(`unknown=${unknown.length}`, unknown.map((e) => `${e.targetPriority}:${e.slug}`).join(", "));
  console.log(`zeroJobs=${zero.length}`);
  for (const e of zero) console.log(`  ${e.targetPriority}\t${e.slug}\t${e.sourceHealth}`);
  console.log(`inactive=${inactive.map((e) => e.slug).join(", ")}`);
}

main().finally(() => p.$disconnect());
