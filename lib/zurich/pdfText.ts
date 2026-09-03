import { PDFParse } from "pdf-parse";

export const MAX_CV_FILE_BYTES = 6 * 1024 * 1024;

export async function extractTextFromPdf(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return (result.text || "").trim();
  } finally {
    await parser.destroy();
  }
}
