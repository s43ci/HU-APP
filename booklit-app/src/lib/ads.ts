/**
 * Home-screen ads: how often each one is seen and opened. Counted on the device and sent in one small
 * request when the app syncs (not one request per view).
 */
import { api } from './api';

export type Ad = {
  id: string;
  kind: 'image' | 'text';
  title: string;
  text: string;
  image?: string;
  link?: string;
  /** Seconds before the next ad. */
  seconds: number;
  /** Text ads: index into AD_GRADIENTS. */
  color: number;
  active: boolean;
};

let counts: Record<string, { v: number; c: number }> = {};

export function trackAd(id: string, what: 'view' | 'click') {
  const e = (counts[id] ??= { v: 0, c: 0 });
  if (what === 'view') e.v++;
  else e.c++;
}

/** Send the counts gathered since the last call (kept for next time if sending fails). */
export async function flushAds() {
  const events = counts;
  if (!Object.keys(events).length) return;
  counts = {};
  try {
    await api('/api/ads', { body: { events }, auth: false });
  } catch {
    for (const [id, e] of Object.entries(events)) {
      const cur = (counts[id] ??= { v: 0, c: 0 });
      cur.v += e.v;
      cur.c += e.c;
    }
  }
}
