import { readdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import type { ProfilePart } from "./types";
import { replaceProfileParts } from "./store";

const CV_DIR = path.join(process.cwd(), "data", "cv-text");

export async function syncProfileFromCvDir(): Promise<{ count: number; labels: string[] }> {
  const names = await readdir(CV_DIR).catch(() => [] as string[]);
  const files = names.filter((n) => n.toLowerCase().endsWith(".txt")).sort();
  if (!files.length) {
    throw new Error(
      `No .txt CVs found in ${CV_DIR}. Add exported CV text files (e.g. CV_*.txt) or run PDF extraction into that folder.`,
    );
  }

  const now = new Date().toISOString();
  const parts: ProfilePart[] = [];

  for (const file of files) {
    const text = await readFile(path.join(CV_DIR, file), "utf8");
    if (!text.trim()) continue;
    const label = file.replace(/\.txt$/i, "").replace(/_/g, " ");
    parts.push({
      id: randomUUID(),
      label,
      text: text.trim(),
      addedAt: now,
    });
  }

  if (!parts.length) {
    throw new Error("CV text files are empty.");
  }

  await replaceProfileParts(parts);
  return { count: parts.length, labels: parts.map((p) => p.label) };
}
