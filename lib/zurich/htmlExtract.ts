import * as cheerio from "cheerio";
import type { RawJob } from "./types";
import { canonicalizeUrl } from "./urlCanonicalize";
import { DESCRIPTION_MAX } from "./jobText";
import { safeFetch, stripHtml } from "./adapters/shared";

const DESCRIPTION_SELECTORS = [
  "[data-automation-id='jobPostingDescription']",
  ".job-description",
  "#job-description",
  ".jobDescription",
  "[class*='job-description']",
  "[class*='jobDescription']",
  "[class*='JobDescription']",
  "[id*='job-description']",
  "[id*='jobDescription']",
  ".vacancy-content",
  ".vacancy-description",
  ".job-ad__content",
  ".job-ad-content",
  "[class*='posting-description']",
  "article.job",
  "[itemprop='description']",
];

type JsonLd = Record<string, unknown>;

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function walkJsonLd(node: unknown, visit: (obj: JsonLd) => void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkJsonLd(item, visit);
    return;
  }
  const obj = node as JsonLd;
  visit(obj);
  if (obj["@graph"]) walkJsonLd(obj["@graph"], visit);
}

function textFromUnknown(value: unknown): string {
  if (typeof value === "string") return stripHtml(value);
  if (value && typeof value === "object" && "name" in (value as JsonLd)) {
    return stripHtml(String((value as JsonLd).name || ""));
  }
  return "";
}

export function extractJobFromHtml(html: string): { title: string; description: string; location?: string } {
  const $ = cheerio.load(html);
  $("style, noscript").remove();
  $("script").each((_, el) => {
    if (String($(el).attr("type") || "").toLowerCase() !== "application/ld+json") {
      $(el).remove();
    }
  });

  let title = "";
  let description = "";
  let location: string | undefined;

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    if (!raw.trim()) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      walkJsonLd(parsed, (obj) => {
        const types = asArray(obj["@type"]).map((t) => String(t).toLowerCase());
        if (!types.some((t) => t.includes("jobposting"))) return;
        if (!title) title = textFromUnknown(obj.title);
        const desc = textFromUnknown(obj.description);
        if (desc.length > description.length) description = desc;
        if (!location) {
          const loc = obj.jobLocation;
          location = textFromUnknown(loc) || textFromUnknown((loc as JsonLd | undefined)?.address);
        }
      });
    } catch {
      /* ignore malformed JSON-LD */
    }
  });

  if (description.length < 120) {
    for (const selector of DESCRIPTION_SELECTORS) {
      const node = $(selector).first();
      if (!node.length) continue;
      const clone = node.clone();
      clone.find("script, style, nav, footer").remove();
      const text = stripHtml(clone.html() || clone.text());
      if (text.length > description.length) description = text;
      if (description.length >= 200) break;
    }
  }

  if (!title) {
    title = stripHtml($("h1").first().text() || $("title").first().text().split("|")[0] || "").trim();
  }

  if (description.length < 120) {
    const main = $("main, article, [role='main']").first();
    if (main.length) {
      const clone = main.clone();
      clone.find("nav, header, footer, form, script, style").remove();
      const text = stripHtml(clone.html() || clone.text());
      if (text.length > description.length) description = text;
    }
  }

  description = description.replace(/\s+/g, " ").trim().slice(0, DESCRIPTION_MAX);
  return { title: title || "Untitled", description, location };
}

export async function fetchHtmlJob(url: string): Promise<RawJob> {
  const res = await safeFetch(url, { headers: { Accept: "text/html,application/xhtml+xml" } });
  if (!res.ok) throw new Error(`Job page fetch ${res.status}`);
  const html = await res.text();
  const extracted = extractJobFromHtml(html);
  return {
    url: canonicalizeUrl(url),
    title: extracted.title || "Untitled",
    description: extracted.description,
    locationText: extracted.location,
  };
}
