import type { DocumentPickerAsset } from 'expo-document-picker';
import { File as FsFile } from 'expo-file-system';
import { Platform } from 'react-native';

import type { ContentBlock, ImportedBooklet, Mcq, Topic } from '@/data/types';
import { API_BASE } from './ai';
import { saveImage } from './image-store';
import { log, logError } from './log';
import { extractPdfImages, type ExtractedImage } from './pdf-images';
import { consume } from './usage';
import { authHeader } from './api';
import { pdfText } from './word-count';
import { better, countWords, measureBooklet, restoreMissing, retryNote, type LengthCheck } from './length-check';

export const ACCEPTED_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/*',
  'text/plain',
  'text/markdown',
  'text/html',
  'text/csv',
];

export const MAX_UPLOAD_MB = 18;

type ServerBooklet = {
  title: string;
  language: string;
  topics: { title: string; blocks: (ContentBlock & { page?: number })[]; mcqs: Omit<Mcq, 'id' | 'topicId' | 'source'>[] }[];
};

/** How the booklet's length compares with the source (from the server). */
export type { LengthCheck };

export type ImportOptions = {
  /** 'enhanced' = AI designs the booklet (lists, tables, exam tips, key points); 'original' = layout as in the file. */
  design: 'enhanced' | 'original';
  questionsPerTopic: number;
  subjectId?: string;
  /** Admin uploads are not counted against the daily allowance. */
  unlimited?: boolean;
  /** Exact number of topics (empty = follow the file's own sections). */
  topics?: number | null;
  /** A prompt for this booklet only (replaces the fixed prompt; the app format is always added). */
  prompt?: string;
  /** How much to shorten, in % (0 = no shortening: reorganise only). */
  shorten?: number;
  /** The file's bytes when already in memory (a part of a big source cut on the device). */
  bytes?: Uint8Array;
};

/** Marks a failure caused by the connection or the host (not by the file), which is worth sending again. */
const retryable = (e: Error) => Object.assign(e, { retryable: true });
const isRetryable = (e: unknown) => !!(e as { retryable?: boolean })?.retryable;

function bytesToBase64(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** JSON -> base64 of its UTF-8 bytes (headers cannot carry Arabic text directly). */
function b64json(v: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(v));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Read the picked file into memory (web: the File object; iOS/Android: from disk). */
export async function readAssetBytes(asset: DocumentPickerAsset): Promise<Uint8Array> {
  if (Platform.OS === 'web' && asset.file) return new Uint8Array(await asset.file.arrayBuffer());
  return await new FsFile(asset.uri).bytes();
}

/**
 * Send a picked file (+ options) to a Studio API route and return its JSON.
 * The file goes as raw bytes (no base64, no form parsing) so the server does almost no work.
 * If raw upload is not possible on this device, it falls back to base64 JSON.
 */
export async function postFile<T>(path: string, asset: DocumentPickerAsset, options: Record<string, unknown>, area: string, signal?: AbortSignal, bytes?: Uint8Array): Promise<T> {
  const meta = { path, name: asset.name, size: asset.size, type: asset.mimeType, platform: Platform.OS };
  log('info', area, 'Uploading', meta);
  const started = Date.now();
  let data: Uint8Array;
  try {
    data = bytes ?? (await readAssetBytes(asset));
  } catch (e) {
    logError(area, e, { ...meta, step: 'read-file' });
    throw new Error('Could not read the file from your device. Try choosing it again.');
  }
  const headers = {
    ...(await authHeader()),
    'Content-Type': 'application/octet-stream',
    'X-File-Name': encodeURIComponent(asset.name),
    'X-File-Type': encodeURIComponent(asset.mimeType ?? ''),
    'X-Options-B64': b64json(options),
  };
  // Base64 JSON upload: used when the raw upload cannot be sent, or when the host's firewall
  // rejects the raw file (it inspects file contents; encoded, the same file goes through).
  const sendEncoded = async () =>
    fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ name: asset.name, mimeType: asset.mimeType ?? '', data: bytesToBase64(data), options }),
      signal,
    });
  let res: Response;
  try {
    try {
      const body = Platform.OS === 'web' && asset.file ? asset.file : (data as unknown as BodyInit);
      res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body, signal });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      // Some fetch implementations cannot send binary bodies: fall back to base64 JSON.
      log('warn', area, 'Raw upload failed, retrying as base64', { ...meta, reason: (e as Error).message });
      res = await sendEncoded();
    }
    // Rejected before reaching BOOKLIT's server (no JSON from us): send it again encoded.
    if (res.status === 403 && !(res.headers.get('content-type') ?? '').includes('application/json')) {
      const why = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
      log('warn', area, 'Upload blocked by the host firewall, retrying encoded', { ...meta, detail: why });
      res = await sendEncoded();
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    logError(area, e, { ...meta, step: 'network' });
    throw retryable(new Error(`Network problem: ${(e as Error).message}. Check your internet connection and try again.`));
  }
  // The answer may arrive slowly (blanks first, then the JSON): a connection that drops half-way is a failure to retry.
  let raw: string;
  try {
    raw = await res.text();
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    logError(area, e, { ...meta, step: 'read-response', status: res.status, ms: Date.now() - started });
    throw retryable(new Error('The connection was interrupted while the booklet was being built. Trying again…'));
  }
  let out: T & { error?: string; detail?: string; status?: number };
  let parsed = true;
  try {
    out = JSON.parse(raw) as typeof out;
  } catch {
    parsed = false;
    // Not from BOOKLIT's server (or cut off): keep the start of the page for the error log.
    out = { detail: raw.replace(/\s+/g, ' ').slice(0, 200) } as typeof out;
  }
  const status = out.status ?? res.status;
  if (!res.ok || out.error || !parsed) {
    const hostFailure = !out.error && (!parsed || [500, 502, 503, 504, 520, 522, 524].includes(status));
    const msg =
      out.error ??
      (hostFailure
        ? `The server stopped before finishing (HTTP ${status}${raw.trim() ? '' : ', empty reply'}). Please try again; if it keeps failing, split the file into parts.`
        : `Upload failed (${status}).`);
    log('error', area, out.error ?? `HTTP ${status}`, { ...meta, status, detail: out.detail, ms: Date.now() - started });
    const err = new Error(msg);
    throw hostFailure ? retryable(err) : err;
  }
  log('info', area, 'Done', { ...meta, ms: Date.now() - started });
  return out;
}

/** Upload a picked file and turn the server's result into an ImportedBooklet. */
export async function convertFile(
  asset: DocumentPickerAsset,
  options: ImportOptions,
  signal?: AbortSignal,
  onStage?: (stage: 'uploading' | 'retrying' | 'images') => void,
): Promise<{ booklet: ImportedBooklet; truncated: boolean; length: LengthCheck | null }> {
  await consume('convert', options.unlimited);
  onStage?.('uploading');
  const bytes = options.bytes ?? (await readAssetBytes(asset).catch(() => undefined));
  const isPdfFile = /\.pdf$/i.test(asset.name) || asset.mimeType === 'application/pdf';
  // The source text (read here, no AI), to check the booklet kept its information and length.
  // Word and PowerPoint files are checked by the server, which reads their text itself.
  const source = isPdfFile && bytes ? await pdfText(bytes) : undefined;
  const sourceText = source?.text;
  // Share of pages that have real text (not only a header): below 90%, the server uses only AI models that see the pages.
  const textPages = source ? source.pages.filter((t) => countWords(t) >= 25).length / Math.max(1, source.pages.length) : 0;
  const shorten = options.shorten ?? 0;
  type Reply = { booklet: ServerBooklet; truncated?: boolean; length?: LengthCheck | null; via?: string };
  const sendOnce = (extra: Record<string, unknown>) =>
    postFile<Reply>(
      '/api/import',
      asset,
      { questionsPerTopic: options.questionsPerTopic, topics: options.topics ?? null, prompt: options.prompt || undefined, shorten, sourceWords: sourceText ? countWords(sourceText) : undefined, textPages, ...extra },
      'upload',
      signal,
      bytes,
    );
  // A dropped connection or a host failure is tried again (twice), so a blip never reaches the student.
  const send = async (extra: Record<string, unknown>) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await sendOnce(extra);
      } catch (e) {
        if (!isRetryable(e) || attempt >= 3 || signal?.aborted) throw e;
        log('warn', 'upload', `Sending again (attempt ${attempt + 1} of 3)`, { reason: (e as Error).message });
        await new Promise((r) => setTimeout(r, 2500 * attempt));
      }
    }
  };
  const check = (r: Reply) => (sourceText ? measureBooklet(r.booklet, { words: null, text: sourceText }, shorten) : (r.length ?? null));
  let data = await send({});
  let length = check(data);
  log('info', 'upload', 'Converted', { topics: data.booklet.topics.length, truncated: !!data.truncated, via: data.via, length: length && { ...length, missing: length.missing.slice(0, 20) } });
  // Off target: one more attempt that is told exactly what was wrong. With no shortening, small gaps are
  // filled from the source below instead (faster, and exact).
  if (length && !length.ok && !data.truncated && (shorten > 0 || (length.coverage ?? 0) < 85)) {
    onStage?.('retrying');
    const first = length;
    try {
      const { note, askWords } = retryNote(first);
      const again = await send({ retryNote: note, askWords });
      const second = check(again);
      log('info', 'upload', 'Second attempt', { via: again.via, length: second && { ...second, missing: second.missing.slice(0, 20) } });
      if (second && again.booklet.topics.length && better(first, second) === second) {
        data = again;
        length = second;
      }
    } catch (e) {
      logError('upload', e, { step: 'second-attempt' });
    }
    length = { ...length, retried: true };
  }
  // Safety net from the source, word for word (no AI):
  // - no shortening: whatever the AI still left out is added back;
  // - shortening: if the AI shortened more than asked, the most informative missing sentences are added
  //   back until the booklet has the asked length.
  if (length && source && !length.ok && (shorten <= 0 || length.outputWords < length.targetWords)) {
    const restored = restoreMissing(data.booklet as Parameters<typeof restoreMissing>[0], source.pages, shorten > 0 ? length.targetWords - length.outputWords : undefined);
    const after = measureBooklet(data.booklet, { words: null, text: source.text }, shorten);
    // No shortening: every sentence that lost its information is back, so the booklet is complete.
    if (after) length = { ...after, ok: shorten <= 0 ? true : after.ok, retried: length.retried, restored };
    log('info', 'upload', 'Restored from the source', { sentences: restored, coverage: length.coverage, words: length.outputWords });
  }

  const id = `upload-${Date.now().toString(36)}`;

  // Pictures are pulled out of the PDF here on the device (keeps the server fast).
  onStage?.('images');
  const isPdf = /\.pdf$/i.test(asset.name) || asset.mimeType === 'application/pdf';
  let images: ExtractedImage[] = [];
  if (isPdf && bytes) {
    try {
      images = await extractPdfImages(bytes);
    } catch (e) {
      logError('upload', e, { step: 'extract-images' });
    }
  }
  const uris: string[] = [];
  for (const [i, im] of images.entries()) {
    try {
      uris[i] = await saveImage(id, `img-${i}`, im.data, im.mime);
    } catch (e) {
      logError('upload', e, { step: 'save-image', ref: i });
    }
  }
  placeImages(data.booklet.topics, images, uris);
  log('info', 'upload', 'Images', { extracted: images.length, saved: uris.filter(Boolean).length });

  const topics: Topic[] = [];
  const mcqs: Mcq[] = [];
  data.booklet.topics.forEach((t, i) => {
    const topicId = `${id}--t${i + 1}`;
    const blocks = t.blocks
      .map(({ page: _p, ...b }) => {
        void _p;
        return b as ContentBlock;
      })
      // A figure without a picture and without a caption is empty: drop it.
      .filter((b) => b.type !== 'image' || !!b.uri || !!b.caption);
    const words = blocks.reduce((n, b) => n + JSON.stringify(b).split(/\s+/).length, 0);
    topics.push({ id: topicId, bookletId: id, title: t.title, order: i + 1, minutes: Math.max(1, Math.round(words / 200)), blocks });
    t.mcqs.forEach((q, k) => mcqs.push({ ...q, id: `${topicId}--q${k + 1}`, topicId, source: 'generated' }));
  });

  return {
    booklet: { id, title: data.booklet.title, fileName: asset.name, language: data.booklet.language, createdAt: Date.now(), topics, mcqs, subjectId: options.subjectId },
    truncated: !!data.truncated,
    length,
  };
}

type PageBlock = ContentBlock & { page?: number };

/**
 * Put each extracted picture into the booklet:
 * 1) into a figure block from the same page (in order), else
 * 2) as a new figure right after the last block from that page (or an earlier one), else
 * 3) proportionally through the booklet when the AI gave no page numbers.
 */
function placeImages(topics: { blocks: PageBlock[] }[], images: ExtractedImage[], uris: string[]) {
  if (!images.length) return;
  const pages = Math.max(1, ...images.map((im) => im.page));
  const known = topics.some((t) => t.blocks.some((b) => (b.page ?? 0) > 0));
  images.forEach((im, i) => {
    const uri = uris[i];
    if (!uri) return;
    for (const t of topics) {
      const fig = t.blocks.find((b) => b.type === 'image' && !b.uri && b.page === im.page);
      if (fig && fig.type === 'image') {
        fig.uri = uri;
        return;
      }
    }
    const block: PageBlock = { type: 'image', caption: '', icon: 'image', uri, page: im.page };
    if (known) {
      let target: { t: number; i: number } | null = null;
      topics.forEach((t, ti) =>
        t.blocks.forEach((b, bi) => {
          if ((b.page ?? 0) > 0 && (b.page ?? 0) <= im.page) target = { t: ti, i: bi };
        }),
      );
      const tg = target as { t: number; i: number } | null;
      if (tg) {
        topics[tg.t].blocks.splice(tg.i + 1, 0, block);
        return;
      }
    }
    const ti = Math.min(topics.length - 1, Math.floor(((im.page - 1) / pages) * topics.length));
    topics[ti].blocks.push(block);
  });
}

export type BankQuestion = { question: string; options: string[]; answerIndex: number; answerFromAi: boolean; explanation: string; topicId: string };

/** Upload a question bank; the server extracts every MCQ and assigns it to one of the given topics. */
export async function importMcqBank(asset: DocumentPickerAsset, topics: { id: string; title: string }[], signal?: AbortSignal) {
  return postFile<{ questions: BankQuestion[]; truncated?: boolean }>('/api/mcq-bank', asset, { topics }, 'mcq-bank', signal);
}
