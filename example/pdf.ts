import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const pdfDirectory = dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")));

export async function extractPdfPages(body: Uint8Array): Promise<string[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(body),
    cMapUrl: `${pdfDirectory}/cmaps/`,
    standardFontDataUrl: `${pdfDirectory}/standard_fonts/`,
  });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const text = items.map((item) =>
        "str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""
      ).join("");
      pages.push(text);
      page.cleanup();
    }
    return pages;
  } catch {
    throw new Error("Could not read this PDF. Try an unlocked PDF with selectable text.");
  } finally {
    await task.destroy();
  }
}
