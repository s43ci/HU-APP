/**
 * Big sources (hundreds of pages): the PDF is cut on the device into parts of a few dozen pages,
 * and each part becomes its own booklet. A part that is still too heavy to send (many pictures) is
 * cut again in half, so any book can be uploaded without breaking the app or the server.
 */
import { PDFDocument } from 'pdf-lib';

/** Above this many pages a PDF is converted in parts. */
export const SPLIT_FROM_PAGES = 60;
/** The largest part sent to the server (the server accepts up to 18 MB per file). */
const MAX_PART_BYTES = 16 * 1024 * 1024;

export async function loadPdf(bytes: Uint8Array) {
  return PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
}

export type PdfPart = { from: number; to: number; bytes: Uint8Array };

async function cut(src: PDFDocument, from: number, to: number): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i));
  pages.forEach((pg) => out.addPage(pg));
  return out.save({ useObjectStreams: true });
}

/** Page ranges of the parts (1-based, inclusive). */
export function partRanges(pageCount: number, perPart: number): { from: number; to: number }[] {
  const out = [];
  for (let from = 1; from <= pageCount; from += perPart) out.push({ from, to: Math.min(pageCount, from + perPart - 1) });
  return out;
}

/** The bytes of one part; if it is too heavy, it comes back as smaller pieces of the same pages. */
export async function makePart(src: PDFDocument, from: number, to: number): Promise<PdfPart[]> {
  const bytes = await cut(src, from, to);
  if (bytes.length <= MAX_PART_BYTES || to === from) return [{ from, to, bytes }];
  const mid = Math.floor((from + to) / 2);
  return [...(await makePart(src, from, mid)), ...(await makePart(src, mid + 1, to))];
}
