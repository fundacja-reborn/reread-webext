/**
 * The one way to the network of a copy in the reader's cloud (D364): every
 * request of `webdav.js` and `dropbox.js` goes out here, and this is the only line of
 * `src/lib/cloud/` that can make one. `test/network-sinks.test.js` lists it
 * with the other places of the extension that can.
 *
 * Two pages use it, each from the handler of a press: the settings, to
 * connect and to check the connection, and the reader, to send and to
 * download.
 * Nothing calls it on a clock, when a page opens, or from the background.
 */

/**
 * A `fetch` for the reader's folder, which the page can stop. What must never
 * change is said here whatever the caller asked for: no cookies, and no
 * following of a redirect - the password would travel with it.
 *
 * @param {AbortSignal} [stop] the page's own: the reader's Stop
 * @returns {typeof fetch}
 */
export function cloudNetwork(stop) {
  return (input, init = {}) => {
    const signals = [init.signal, stop].filter((signal) => signal instanceof AbortSignal);
    return fetch(input, {
      ...init,
      credentials: "omit",
      redirect: "manual",
      signal: AbortSignal.any(signals),
    });
  };
}

/**
 * The wait a server asked for before the same request is made again. The one
 * clock of a copy in the cloud: it runs inside a press, and the page's Stop
 * ends it at once - the request after it is then refused by the same Stop.
 *
 * @param {AbortSignal} [stop]
 * @returns {(ms: number) => Promise<void>}
 */
export function cloudPause(stop) {
  return (ms) =>
    new Promise((resolve) => {
      if (stop?.aborted === true) return resolve();
      const timer = setTimeout(end, ms);
      stop?.addEventListener("abort", end, { once: true });
      function end() {
        clearTimeout(timer);
        stop?.removeEventListener("abort", end);
        resolve();
      }
    });
}
