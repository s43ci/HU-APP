import { recordAdEvents } from '@/server/ads';
import { handle, json, optionsHandler } from '@/server/supa';

/** Views and taps of the home-screen ads, sent in batches by each app: { events: { adId: { v, c } } }. */
export const OPTIONS = optionsHandler;

export const POST = handle(async (request) => {
  const b = (await request.json().catch(() => ({}))) as { events?: unknown };
  await recordAdEvents(b.events);
  return json({ ok: true });
});
