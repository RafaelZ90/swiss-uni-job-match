import type { JobRecord } from "./types";

type JobDraft = Omit<JobRecord, "id" | "addedAt">;

function normalizeRow(row: Record<string, string>): JobDraft | null {
  const title = row.title ?? row.Title ?? "";
  const company = row.company ?? row.Company ?? "";
  const url = row.url ?? row.URL ?? row.link ?? row.Link ?? "";
  const description =
    row.description ?? row.Description ?? row.details ?? row.body ?? "";
  if (!title.trim() && !description.trim()) return null;
  return {
    title: title.trim() || "Untitled role",
    company: company.trim() || "—",
    url: url.trim() || "#",
    description: description.trim() || "(no description)",
  };
}

export function parseJobsJson(raw: string): JobDraft[] {
  const data = JSON.parse(raw) as unknown;
  if (!Array.isArray(data)) {
    throw new Error("JSON must be an array of job objects.");
  }
  const out: JobDraft[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const draft = normalizeRow({
      title: String(row.title ?? ""),
      company: String(row.company ?? ""),
      url: String(row.url ?? row.link ?? ""),
      description: String(row.description ?? ""),
    });
    if (draft) out.push(draft);
  }
  return out;
}

export function parseJobsCsv(raw: string): JobDraft[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error("CSV needs a header row and at least one data row.");
  }
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const ti = idx("title");
  const ci = idx("company");
  const ui = idx("url");
  const di = idx("description");
  if (ti < 0 || di < 0) {
    throw new Error('CSV must include columns "title" and "description" (and optionally company, url).');
  }
  const out: JobDraft[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const row: Record<string, string> = {
      title: cells[ti] ?? "",
      company: ci >= 0 ? cells[ci] ?? "" : "",
      url: ui >= 0 ? cells[ui] ?? "" : "",
      description: cells[di] ?? "",
    };
    const draft = normalizeRow(row);
    if (draft) out.push(draft);
  }
  return out;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === "," && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += c;
    }
  }
  result.push(cur.trim());
  return result;
}
