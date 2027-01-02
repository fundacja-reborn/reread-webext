/**
 * `fetch` for the app. A page of the app may ask only servers that allow
 * pages of other sites to ask them, which a WebDAV server usually does not;
 * an extension is not held to that. So a request to another host goes out
 * through the native side, and everything else stays the WebView's own.
 *
 * The answer's bytes do not come back through the bridge, which carries text
 * only: the native side writes them to a file of its cache, and the WebView
 * reads that file like any other file of the app.
 *
 * @typedef {{ status: number, statusText: string, headers: Record<string, string>, url: string, path: string | null }} NativeAnswer
 * @typedef {{
 *   request: (asked: { id: string, url: string, method: string, headers: Record<string, string>, body?: string, follow: boolean }) => Promise<NativeAnswer>,
 *   cancel: (asked: { id: string }) => Promise<void>,
 *   release: (asked: { path: string }) => Promise<void>,
 * }} NativeHttp
 */

/** The statuses `Response` refuses a body for. */
const BODYLESS = new Set([101, 103, 204, 205, 304]);

/** @param {Uint8Array} bytes @returns {string} */
export function base64Of(bytes) {
  const made = /** @type {{ toBase64?: () => string }} */ (bytes).toBase64?.();
  if (made !== undefined) return made;
  // In pieces divisible by three, so that the texts join without padding in the middle.
  const PIECE = 0x8000 * 3;
  let text = "";
  for (let at = 0; at < bytes.length; at += PIECE) {
    let piece = "";
    for (let from = at; from < Math.min(at + PIECE, bytes.length); from += 0x8000) {
      piece += String.fromCharCode(...bytes.subarray(from, Math.min(from + 0x8000, at + PIECE, bytes.length)));
    }
    text += btoa(piece);
  }
  return text;
}

/**
 * @param {{
 *   own: typeof fetch,
 *   here: string,
 *   http: NativeHttp,
 *   fileUrl: (path: string) => string,
 * }} given `own` is the WebView's `fetch`, `here` this document's address
 * @returns {typeof fetch}
 */
export function appFetch({ own, here, http, fileUrl }) {
  return async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, here);
    if (!/^https?:$/.test(url.protocol) || url.origin === new URL(here).origin) return own(input, init);

    const signal = init.signal ?? null;
    signal?.throwIfAborted();
    const body = init.body == null ? undefined : base64Of(new Uint8Array(await new Response(init.body).arrayBuffer()));
    const id = crypto.randomUUID();
    const stop = () => void http.cancel({ id }).catch(() => undefined);
    signal?.addEventListener("abort", stop, { once: true });
    try {
      const answer = await http.request({
        id,
        url: url.href,
        method: (init.method ?? "GET").toUpperCase(),
        headers: Object.fromEntries(new Headers(init.headers)),
        ...(body === undefined ? {} : { body }),
        follow: (init.redirect ?? "follow") === "follow",
      });
      /** @type {ArrayBuffer | null} */
      let bytes = null;
      if (answer.path !== null) {
        try {
          const file = await own(fileUrl(answer.path));
          if (!file.ok) throw new TypeError("The answer could not be read");
          bytes = await file.arrayBuffer();
        } finally {
          void http.release({ path: answer.path }).catch(() => undefined);
        }
      }
      signal?.throwIfAborted();
      const response = new Response(BODYLESS.has(answer.status) ? null : (bytes ?? new ArrayBuffer(0)), {
        status: answer.status,
        statusText: answer.statusText,
        headers: answer.headers,
      });
      // Read by the code that checks which host answered in the end (`same-host.js`).
      Object.defineProperty(response, "url", { value: answer.url });
      return response;
    } catch (error) {
      signal?.throwIfAborted();
      // `fetch` has one kind of failure for a request that got no answer.
      throw error instanceof TypeError ? error : new TypeError(error instanceof Error ? error.message : "Failed to fetch");
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  };
}
