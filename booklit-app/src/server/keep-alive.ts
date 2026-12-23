/**
 * The conversion can take minutes (the AI writes a whole booklet). Phone networks, proxies and the host
 * drop a connection that stays silent for a while (the app then only saw "the server took too long"), so
 * the answer starts at once and a blank (harmless JSON whitespace) is sent every few seconds until the
 * booklet is ready. Whatever happens, the last bytes are JSON: the booklet, or { error, status }.
 */
export function keepAlive(work: () => Promise<Response>, cors: Record<string, string>): Response {
  const enc = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const w = writable.getWriter();
  const beat = (ch: string) => w.write(enc.encode(ch)).catch(() => {});
  void beat(' ');
  const timer = setInterval(() => void beat(' '), 7000);
  void (async () => {
    let body: string;
    try {
      const r = await work();
      body = await r.text();
      // The status of a failure moves into the body (the HTTP status is already 200 by now).
      if (r.status >= 400) {
        try {
          body = JSON.stringify({ ...(JSON.parse(body) as object), status: r.status });
        } catch {
          body = JSON.stringify({ error: `The conversion failed (${r.status}). Please try again.`, status: r.status });
        }
      }
    } catch (e) {
      body = JSON.stringify({ error: 'The conversion stopped unexpectedly. Please try again.', detail: String((e as Error)?.message ?? e).slice(0, 300), status: 500 });
    }
    clearInterval(timer);
    await beat(body);
    await w.close().catch(() => {});
  })();
  // An event-stream type with no transformation: proxies and compression layers pass it on as it is written
  // instead of holding it until the end (the body is still the JSON the app reads).
  return new Response(readable, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'Content-Encoding': 'identity', 'X-Accel-Buffering': 'no', ...cors },
  });
}

