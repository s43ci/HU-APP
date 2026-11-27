/**
 * Booklets kept for reading without internet: the pictures of a published booklet (web addresses)
 * are downloaded and stored on the device, and the booklet then points to the stored copies.
 */
import type { ImportedBooklet } from '@/data/types';

import { saveImage } from './image-store';
import { logError } from './log';

const isRemote = (uri?: string) => !!uri && /^https?:\/\//.test(uri);

/** Pictures of the booklet that are still on the internet. */
export const remoteImageCount = (b: ImportedBooklet) =>
  b.topics.reduce((n, t) => n + t.blocks.filter((x) => x.type === 'image' && isRemote(x.uri)).length, 0);

/** A copy of the booklet whose pictures are stored on the device. Pictures that fail stay online. */
export async function localizeImages(b: ImportedBooklet, onProgress?: (done: number, total: number) => void): Promise<ImportedBooklet> {
  const total = remoteImageCount(b);
  if (!total) return b;
  let done = 0;
  const topics = [];
  for (const t of b.topics) {
    const blocks = [];
    for (const [i, x] of t.blocks.entries()) {
      if (x.type === 'image' && isRemote(x.uri)) {
        try {
          const res = await fetch(x.uri!);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const mime = (res.headers.get('content-type') || 'image/png').split(';')[0];
          const bytes = new Uint8Array(await res.arrayBuffer());
          const uri = await saveImage(b.id, `off-${t.id.replace(/[^\w-]/g, '')}-${i}`, bytes, mime === 'image/jpeg' ? 'image/jpeg' : 'image/png');
          blocks.push({ ...x, uri });
        } catch (e) {
          logError('offline', e, { step: 'image', bookletId: b.id });
          blocks.push(x);
        }
        onProgress?.(++done, total);
      } else blocks.push(x);
    }
    topics.push({ ...t, blocks });
  }
  return { ...b, topics };
}
