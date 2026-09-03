import { apiError, withApiHandler } from "@/lib/zurich/apiHandler";
import { prisma } from "@/lib/zurich/db";
import { extractTextFromPdf, MAX_CV_FILE_BYTES } from "@/lib/zurich/pdfText";
import { profileFromDb, serializeProfile } from "@/lib/zurich/profile";
import { profileFromCvText, slugifyProfileHeadline } from "@/lib/zurich/profileFromCv";
import { scoreExistingJobsForProfile } from "@/lib/zurich/matching/scoreExistingJobs";
import type { CandidateProfileData } from "@/lib/zurich/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const CLIENT_KEY_RE = /^[a-zA-Z0-9_-]{8,80}$/;
const MAX_CUSTOM_PROFILES = 8;

function assertClientKey(value: string | null | undefined): string {
  const key = (value || "").trim();
  if (!CLIENT_KEY_RE.test(key)) {
    throw new Error("A valid client key is required for custom profiles.");
  }
  return key;
}

async function persistCustomProfile(
  data: CandidateProfileData,
  options: { clientKey: string; sourceText?: string; sourceFileName?: string },
) {
  const existingCount = await prisma.candidateProfile.count({
    where: { origin: "custom", clientKey: options.clientKey },
  });
  if (existingCount >= MAX_CUSTOM_PROFILES) {
    throw new Error(`You already have ${MAX_CUSTOM_PROFILES} custom profiles. Delete one to add another.`);
  }

  const created = await prisma.candidateProfile.create({
    data: {
      slug: data.slug,
      version: data.version,
      headline: data.headline,
      yearsExperience: data.yearsExperience,
      skills: data.skills,
      industries: data.industries,
      roleFamilies: data.roleFamilies,
      seniorityFloor: data.seniorityFloor,
      education: data.education,
      languages: data.languages,
      locations: data.locations,
      workAuthorisation: data.workAuthorisation,
      exclusions: data.exclusions,
      preferredSectors: data.preferredSectors,
      preferredKeywords: data.preferredKeywords,
      isDefault: false,
      origin: "custom",
      clientKey: options.clientKey,
      sourceText: options.sourceText?.slice(0, 20_000) || null,
      sourceFileName: options.sourceFileName || null,
    },
  });

  const scored = await scoreExistingJobsForProfile(created.id, profileFromDb(created));
  return { profile: serializeProfile(created), scored: scored.scored };
}

export async function GET(req: Request) {
  return withApiHandler(async () => {
    const { searchParams } = new URL(req.url);
    const clientKey = searchParams.get("clientKey")?.trim() || "";

    const profiles = await prisma.candidateProfile.findMany({
      where: {
        OR: [
          { origin: { not: "custom" } },
          ...(CLIENT_KEY_RE.test(clientKey) ? [{ origin: "custom", clientKey }] : []),
        ],
      },
      orderBy: [{ origin: "asc" }, { createdAt: "desc" }],
    });

    return {
      profiles: profiles.map(serializeProfile),
    };
  }, "profiles.GET");
}

export async function POST(req: Request) {
  return withApiHandler(async () => {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const clientKey = assertClientKey(String(form.get("clientKey") || ""));
      const headlineOverride = String(form.get("headline") || "").trim();
      const entry = form.get("file") || form.get("files");
      if (!(entry instanceof File) || entry.size === 0) {
        throw new Error("Upload a PDF or text CV.");
      }
      if (entry.size > MAX_CV_FILE_BYTES) {
        throw new Error("File is larger than 6 MB.");
      }

      const buffer = Buffer.from(await entry.arrayBuffer());
      const name = entry.name || "cv.pdf";
      const lower = name.toLowerCase();
      const isPdf = lower.endsWith(".pdf") || entry.type === "application/pdf";
      const isTxt = lower.endsWith(".txt") || entry.type === "text/plain";
      if (!isPdf && !isTxt) {
        throw new Error("Use a .pdf or .txt file.");
      }

      const text = isPdf ? await extractTextFromPdf(buffer) : buffer.toString("utf8");
      if (!text.trim()) {
        throw new Error("No extractable text in that file. Try exporting the CV as text.");
      }

      const slug = `cv-${clientKey.slice(0, 8)}-${slugifyProfileHeadline(headlineOverride || name)}-${Date.now().toString(36)}`;
      const data = profileFromCvText(text, { slug, fileName: name });
      if (headlineOverride) data.headline = headlineOverride;
      return persistCustomProfile(data, { clientKey, sourceText: text, sourceFileName: name });
    }

    const body = (await req.json()) as {
      action?: string;
      clientKey?: string;
      slug?: string;
      headline?: string;
      text?: string;
    };

    if (body.action === "score") {
      const slug = body.slug?.trim();
      if (!slug) throw new Error("slug required");
      const profile = await prisma.candidateProfile.findFirst({ where: { slug } });
      if (!profile) throw new Error("Profile not found");
      if (profile.origin === "custom") {
        const key = assertClientKey(body.clientKey);
        if (profile.clientKey !== key) throw new Error("Not allowed to score that profile");
      }
      const scored = await scoreExistingJobsForProfile(profile.id, profileFromDb(profile));
      return { ok: true, scored: scored.scored, slug: profile.slug };
    }

    const clientKey = assertClientKey(body.clientKey);
    const text = (body.text || "").trim();
    if (text.length < 80) {
      throw new Error("Paste at least a short CV or profile summary (80+ characters).");
    }
    const slug = `cv-${clientKey.slice(0, 8)}-${slugifyProfileHeadline(body.headline || "custom")}-${Date.now().toString(36)}`;
    const data = profileFromCvText(text, { slug, fileName: body.headline });
    if (body.headline?.trim()) data.headline = body.headline.trim();
    return persistCustomProfile(data, { clientKey, sourceText: text, sourceFileName: body.headline || "pasted-profile" });
  }, "profiles.POST");
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get("slug")?.trim();
    const clientKey = searchParams.get("clientKey")?.trim();
    if (!slug) return apiError("slug required", 400);
    const key = assertClientKey(clientKey);
    const profile = await prisma.candidateProfile.findFirst({ where: { slug } });
    if (!profile) return apiError("Profile not found", 404);
    if (profile.origin !== "custom" || profile.clientKey !== key) {
      return apiError("Only your custom profiles can be deleted", 403);
    }
    await prisma.candidateProfile.delete({ where: { id: profile.id } });
    return Response.json({ ok: true, deleted: slug });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return apiError(message, 400);
  }
}
