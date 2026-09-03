import { withApiHandler, apiError } from "@/lib/zurich/apiHandler";
import { prisma } from "@/lib/zurich/db";

export const dynamic = "force-dynamic";

export async function GET() {
  return withApiHandler(async () => {
    const employers = await prisma.employer.findMany({
      orderBy: { targetPriority: "asc" },
      include: {
        _count: { select: { jobs: { where: { hidden: false } } } },
        locations: true,
      },
    });
    return { employers };
  }, "employers.GET");
}

export async function PATCH(req: Request) {
  try {
    const body = (await req.json()) as {
      id?: string;
      targetPriority?: number;
      watch?: boolean;
      ignore?: boolean;
      active?: boolean;
    };

    if (!body.id) return apiError("id required", 400);

    const employer = await prisma.employer.update({
      where: { id: body.id },
      data: {
        ...(body.targetPriority != null ? { targetPriority: body.targetPriority } : {}),
        ...(body.watch != null ? { watch: body.watch } : {}),
        ...(body.ignore != null ? { ignore: body.ignore } : {}),
        ...(body.active != null ? { active: body.active } : {}),
      },
    });

    return Response.json({ employer });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return apiError(message, 500);
  }
}
