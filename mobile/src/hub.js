/**
 * What a browser does for an extension, done for the app's one window.
 *
 * In a browser the extension's pages and its background are separate
 * documents that talk through the browser. In the app they are documents too:
 * the page on screen is the top one, the background and the rooms over the
 * reading are frames in it. This is the part in the middle, and it lives in
 * the top document: it passes the messages, keeps the storage and tells
 * everybody what changed. No DOM and no native call is made here, so all of
 * it runs under `node --test`.
 *
 * Every document that joins is a *context*. Values cross between documents,
 * and an object made in one is not quite an object in another, so the
 * receiving side copies what it is given (`context.js`) and this side only
 * hands over.
 *
 * @typedef {{ id?: number, tab?: { id: number }, url?: string }} Sender
 * @typedef {{
 *   url: string,
 *   background: boolean,
 *   receive: (message: unknown, sender: Sender, respond: (answer: unknown) => void) => boolean,
 *   changed: (changes: Record<string, { oldValue?: unknown, newValue?: unknown }>, area: string) => void,
 * }} Context
 * @typedef {{
 *   read: (keys: string[] | null) => Promise<Record<string, unknown>>,
 *   write: (items: Record<string, unknown>, gone: string[]) => Promise<void>,
 * }} Store
 */

/** The one window there is, as the extension's code knows a tab. */
export const APP_TAB = 1;

/** What a browser says when nobody listens; the callers only ask whether it threw. */
const NOBODY = "Could not establish connection. Receiving end does not exist.";

/** How long a message waits for the background to be there. */
const BACKGROUND_MS = 15_000;

/**
 * @param {{ stores: Record<string, Store>, wait?: number }} given
 */
export function createHub({ stores, wait = BACKGROUND_MS }) {
  /** @type {Set<Context>} */
  const contexts = new Set();

  /** @type {() => void} */
  let arrived = () => {};
  /** @type {Promise<void>} */
  const background = new Promise((resolve) => (arrived = resolve));

  /** @returns {Promise<void>} once the background listens, or after the wait - then the message finds nobody */
  function backgroundHere() {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const late = new Promise((resolve) => (timer = setTimeout(resolve, wait)));
    return Promise.race([background, late]).then(() => clearTimeout(timer));
  }

  /**
   * To every other document, the background first; the first answer is the
   * answer, as in a browser.
   *
   * @param {Context} from
   * @param {unknown} message
   * @returns {Promise<unknown>}
   */
  async function sendMessage(from, message) {
    if (!from.background) await backgroundHere();
    const others = [...contexts].filter((context) => context !== from);
    others.sort((a, b) => Number(b.background) - Number(a.background));
    if (others.length === 0) throw new Error(NOBODY);
    return new Promise((resolve) => {
      let waiting = false;
      let answered = false;
      /** @param {unknown} answer */
      const respond = (answer) => {
        if (answered) return;
        answered = true;
        resolve(answer);
      };
      for (const context of others) {
        if (context.receive(message, { tab: { id: APP_TAB }, url: from.url }, respond)) waiting = true;
      }
      if (!waiting) respond(undefined);
    });
  }

  /**
   * One storage area. Writes go one after another: a change is told with the
   * value it replaced, and two writes at once would both read the same one.
   *
   * @param {string} area
   */
  function storageArea(area) {
    const store = stores[area];
    if (store === undefined) throw new Error(`No such storage area: ${area}`);
    /** @type {Promise<unknown>} */
    let last = Promise.resolve();

    /**
     * @param {Record<string, unknown>} items
     * @param {string[] | null} gone null for all of them
     */
    function change(items, gone) {
      const turn = last.then(async () => {
        const before = await store.read(gone === null ? null : [...Object.keys(items), ...gone]);
        const leaving = gone ?? Object.keys(before);
        await store.write(items, leaving);
        /** @type {Record<string, { oldValue?: unknown, newValue?: unknown }>} */
        const changes = {};
        for (const key of leaving) {
          if (key in before) changes[key] = { oldValue: before[key] };
        }
        for (const [key, value] of Object.entries(items)) {
          if (key in before && same(before[key], value)) continue;
          changes[key] = key in before ? { oldValue: before[key], newValue: value } : { newValue: value };
        }
        if (Object.keys(changes).length === 0) return;
        for (const context of [...contexts]) context.changed(changes, area);
      });
      last = turn.catch(() => undefined);
      return turn;
    }

    return {
      /** @param {string | string[] | Record<string, unknown> | null} [keys] */
      async get(keys = null) {
        await last;
        if (keys === null) return store.read(null);
        if (typeof keys === "string") return store.read([keys]);
        if (Array.isArray(keys)) return store.read(keys);
        return { ...keys, ...(await store.read(Object.keys(keys))) };
      },
      /** @param {Record<string, unknown>} items */
      set: (items) => change(items, []),
      /** @param {string | string[]} keys */
      remove: (keys) => change({}, typeof keys === "string" ? [keys] : [...keys]),
      clear: () => change({}, null),
    };
  }

  return {
    /** @param {Context} context */
    join(context) {
      contexts.add(context);
    },
    /** @param {Context} context */
    leave(context) {
      contexts.delete(context);
    },
    backgroundReady: () => arrived(),
    sendMessage,
    storage: Object.fromEntries(Object.keys(stores).map((area) => [area, storageArea(area)])),
  };
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean} whether writing one over the other changes nothing - told as no change, as a browser does
 */
function same(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
