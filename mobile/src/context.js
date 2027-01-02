/**
 * The `browser` one document of the app sees: the calls the extension's code
 * makes (`types/webext.d.ts` is the list), answered by the hub in the top
 * document. What the app has no counterpart for is left out rather than
 * faked - the extension's code already asks whether those exist, because
 * Firefox on Android has none of them either (`commands`, `contextMenus`,
 * `offscreen`). The one thing faked is the toolbar button: every browser has
 * one, so the code paints it without asking.
 */

import { APP_TAB } from "./hub.js";

/**
 * A list of listeners with the browser's three calls on it.
 *
 * @template {(...args: any[]) => any} L
 */
function listeners() {
  /** @type {Set<L>} */
  const held = new Set();
  return {
    held,
    api: {
      /** @param {L} listener */
      addListener: (listener) => void held.add(listener),
      /** @param {L} listener */
      removeListener: (listener) => void held.delete(listener),
      /** @param {L} listener */
      hasListener: (listener) => held.has(listener),
    },
  };
}

/**
 * @param {{
 *   hub: ReturnType<typeof import("./hub.js").createHub>,
 *   manifest: Record<string, unknown>,
 *   root: string,
 *   os: string,
 *   url: string,
 *   background: boolean,
 *   copy: (value: any) => any,
 *   getMessage: (key: string, substitutions?: string | string[]) => string,
 *   tabs: Record<string, unknown>,
 *   shownUrl: () => string,
 * }} given `copy` makes a value this document's own: what comes in was made in another one
 */
export function createContext({ hub, manifest, root, os, url, background, copy, getMessage, tabs, shownUrl }) {
  const message = listeners();
  const installed = listeners();
  const started = listeners();
  const changed = listeners();

  /** @type {import("./hub.js").Context} */
  const context = {
    url,
    background,
    receive(sent, sender, respond) {
      let later = false;
      for (const listener of [...message.held]) {
        // A listener that throws has not answered; the others still may.
        try {
          if (listener(copy(sent), { ...sender }, respond) === true) later = true;
        } catch (error) {
          console.error(error);
        }
      }
      return later;
    },
    changed(changes, area) {
      for (const listener of [...changed.held]) {
        try {
          listener(copy(changes), area);
        } catch (error) {
          console.error(error);
        }
      }
    },
  };

  /** @param {string} name */
  const area = (name) => {
    const held = hub.storage[name];
    if (held === undefined) throw new Error(`No such storage area: ${name}`);
    return {
      /** @param {any} [keys] */
      get: async (keys) => copy(await held.get(keys)),
      // Copied on the way in as well: the caller may go on changing it.
      /** @param {any} items */
      set: (items) => held.set(copy(items)),
      /** @param {any} keys */
      remove: (keys) => held.remove(keys),
      clear: () => held.clear(),
    };
  };

  const browser = {
    runtime: {
      id: "reread-app",
      getURL: (/** @type {string} */ path) => new URL(path.replace(/^\//, ""), root).href,
      getManifest: () => copy(manifest),
      getPlatformInfo: async () => ({ os }),
      getContexts: async () => [{ contextType: "TAB", documentUrl: shownUrl(), tabId: APP_TAB }],
      sendMessage: async (/** @type {unknown} */ sent) => copy(await hub.sendMessage(context, copy(sent))),
      onMessage: message.api,
      onInstalled: installed.api,
      onStartup: started.api,
    },
    storage: { local: area("local"), session: area("session"), onChanged: changed.api },
    i18n: { getMessage },
    tabs,
    windows: { update: async () => ({}) },
    action: { setIcon: async () => undefined },
  };

  return {
    context,
    browser,
    /** @param {{ reason: string, previousVersion?: string } | null} installedNow */
    start(installedNow) {
      if (installedNow !== null) for (const listener of [...installed.held]) listener(installedNow);
      for (const listener of [...started.held]) listener();
    },
  };
}
