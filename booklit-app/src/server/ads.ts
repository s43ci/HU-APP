/**
 * Home-screen ads set by the admin, and how often students see and open them.
 * Events arrive in batches from each app (views and taps since its last sync) and are written as empty
 * marker objects whose names carry the counts; the admin's stats call adds them to a totals file.
 */
import { getJson, listObjects, putJson, putMarker, removeObjects } from './supa';

export type Ad = {
  id: string;
  kind: 'image' | 'text';
  title: string;
  text: string;
  image?: string;
  link?: string;
  /** How long it stays before the next ad, in seconds. */
  seconds: number;
  /** Gradient for text ads (index into the app's set of colours). */
  color: number;
  active: boolean;
};

export type AdStats = Record<string, { views: number; clicks: number }>;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function cleanAds(input: unknown): Ad[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 30).flatMap((x) => {
    const a = (x ?? {}) as Record<string, unknown>;
    const id = str(a.id, 40).replace(/[^\w-]/g, '');
    if (!id) return [];
    const image = /^https:\/\//.test(String(a.image ?? '')) ? str(a.image, 600) : undefined;
    const link = /^(https?:\/\/|booklit:\/\/|\/)/.test(String(a.link ?? '')) ? str(a.link, 600) : undefined;
    const kind = a.kind === 'image' && image ? 'image' : 'text';
    const seconds = Math.min(3600, Math.max(3, Math.round(Number(a.seconds) || 300)));
    return [{ id, kind, title: str(a.title, 120), text: str(a.text, 400), image, link, seconds, color: Math.min(7, Math.max(0, Math.round(Number(a.color) || 0))), active: a.active !== false }];
  });
}

export const getAds = () => getJson<Ad[]>('config/ads.json', []);

/** Record a batch of views / taps from one app: { adId: { v, c } }. One write per batch. */
export async function recordAdEvents(events: unknown) {
  if (!events || typeof events !== 'object') return;
  const parts = Object.entries(events as Record<string, { v?: unknown; c?: unknown }>)
    .slice(0, 30)
    .map(([id, e]) => [id.replace(/[^\w-]/g, '').slice(0, 40), Math.min(10_000, Math.max(0, Math.round(Number(e?.v) || 0))), Math.min(10_000, Math.max(0, Math.round(Number(e?.c) || 0)))] as const)
    .filter(([id, v, c]) => id && (v || c));
  if (!parts.length) return;
  // e.g. ads/e/abc.12.1~def.3.0_<random>  ("." and "~" are avoided: Supabase rejects "~"; ids use [\w-] only)
  const name = parts.map(([id, v, c]) => `${id}-${v}-${c}`).join('__');
  await putMarker(`ads/e/${name.slice(0, 800)}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
}

/** Totals per ad: the saved totals plus every new marker, which is then folded in and removed. */
export async function adStats(): Promise<AdStats> {
  const [saved, markers] = await Promise.all([getJson<AdStats>('ads/totals.json', {}), listObjects('ads/e/', 1000)]);
  if (!markers.length) return saved;
  const totals: AdStats = JSON.parse(JSON.stringify(saved));
  for (const m of markers) {
    const body = m.name.slice(0, m.name.lastIndexOf('_'));
    for (const part of body.split('__')) {
      const bits = part.split('-');
      const c = Number(bits.pop());
      const v = Number(bits.pop());
      const id = bits.join('-');
      if (!id || Number.isNaN(v) || Number.isNaN(c)) continue;
      const t = (totals[id] ??= { views: 0, clicks: 0 });
      t.views += v;
      t.clicks += c;
    }
  }
  await putJson('ads/totals.json', totals);
  await removeObjects('booklit', markers.map((m) => `ads/e/${m.name}`));
  return totals;
}
