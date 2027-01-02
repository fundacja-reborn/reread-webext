/**
 * The first script of every page of the app. It puts a `browser` in the
 * page, and the page's own scripts then run as they do in an extension:
 * nothing of `src/` is changed for the app, and nothing in it knows.
 *
 * The page on screen is the top document; it keeps the hub and raises the
 * background in a frame nobody sees. The rooms over the reading are frames
 * already (D243), and join the same hub.
 */

import { createContext } from "./context.js";
import { catchDownloads } from "./files.js";
import { APP_TAB, createHub } from "./hub.js";
import { localeFor, messagesOf } from "./messages.js";
import { nativeSide } from "./native.js";
import { appFetch } from "./network.js";
import { speakThrough, speechOver } from "./speech.js";
import { localStore, readKept, sessionStore, writeKept } from "./stores.js";
import { keepTouches } from "./touch-log.js";

/** What the build writes into `app/data.js`, which every page loads before this. */
const { catalogues, manifest } = /** @type {any} */ (globalThis).rereadData;

/** The page brought in to be read, as the extension's code knows a tab with a page in it. */
const PAGE_TAB = 2;
const PAGE_KEY = "page";
const VERSION_KEY = "version";

const BACKGROUND = "app/background.html";

const script = /** @type {HTMLScriptElement} */ (document.currentScript);
const root = new URL("../", script.src).href;
const own = globalThis.fetch.bind(globalThis);
const isTop = window.top === window;
const isBackground = location.href.startsWith(new URL(BACKGROUND, root).href);

// An app has the whole screen already. The pages offer a full screen only
// where the document says there is one, in the bar and in the menu alike.
Object.defineProperty(document, "fullscreenEnabled", { value: false });

/** The top document's part, made once there and reached from the frames. */
function makeTop() {
  const native = nativeSide();
  const hub = createHub({ stores: { local: localStore, session: sessionStore(sessionStorage) } });

  /** @type {Set<(event: any) => void>} */
  const hearing = new Set();
  native?.listenToSpeech((event) => hearing.forEach((heard) => heard(event)));
  native?.followBack();

  return {
    hub,
    native,
    hearing,
    os: native?.os ?? "android",

    /** @param {string} url */
    show(url) {
      if (url !== location.href) location.assign(url);
    },

    /**
     * Opens an address in the page view and, when Save was pressed there,
     * hands the page to the reader by the road a tab's page takes.
     *
     * @param {string} url
     * @param {{ save: string, close: string }} words
     * @returns {Promise<"saved" | "closed" | "too-long">}
     */
    async addPage(url, words) {
      if (native === null) throw new Error("There is no page view here");
      const text = await (await own(new URL("app/grab.js", root).href)).text();
      const { page } = await native.pages.open({ url, script: text, ...words });
      if (page === null) return "closed";
      const grabbed = JSON.parse(page);
      if (grabbed.tooLong === true) return "too-long";
      await writeKept(PAGE_KEY, grabbed);
      await api.browser.runtime.sendMessage({ kind: "open-reader", sourceTabId: PAGE_TAB });
      return "saved";
    },

    /** Whether this version has run here before: what an install event tells an extension. */
    async installed() {
      const version = String(manifest.version);
      const before = await readKept(VERSION_KEY);
      if (before === version) return null;
      await writeKept(VERSION_KEY, version);
      return before === undefined ? { reason: "install" } : { reason: "update", previousVersion: String(before) };
    },
  };
}

/** @typedef {ReturnType<typeof makeTop>} Top */

const top = /** @type {{ rereadTop?: Top }} */ (/** @type {unknown} */ (window.top));
if (isTop) top.rereadTop = makeTop();
const app = /** @type {Top} */ (top.rereadTop);

const api = createContext({
  hub: app.hub,
  manifest,
  root,
  os: app.os,
  url: location.href,
  background: isBackground,
  copy: (value) => (value === undefined ? undefined : structuredClone(value)),
  getMessage: messagesOf(catalogues, localeFor(navigator.languages, Object.keys(catalogues))),
  shownUrl: () => /** @type {Window} */ (window.top).location.href,
  tabs: {
    getCurrent: async () => ({ id: APP_TAB, windowId: 1, active: true }),
    /** @param {number} id @param {{ url?: string }} change */
    update: async (id, change) => {
      if (id !== APP_TAB) throw new Error(`No tab with id: ${id}`);
      if (change.url !== undefined) app.show(change.url);
      return { id: APP_TAB, windowId: 1, active: true };
    },
    /** @param {{ url: string }} asked */
    create: async ({ url }) => {
      app.show(url);
      return { id: APP_TAB, windowId: 1, active: true };
    },
    /** @param {number} id */
    sendMessage: async (id) => {
      const page = id === PAGE_TAB ? await readKept(PAGE_KEY) : undefined;
      if (page === undefined) throw new Error(`No page in tab: ${id}`);
      return { ok: true, value: page };
    },
  },
});

Object.defineProperty(globalThis, "browser", { value: api.browser, configurable: true });

app.hub.join(api.context);
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) app.hub.leave(api.context);
});
window.addEventListener("pageshow", () => app.hub.join(api.context));

if (app.native !== null) {
  const { native } = app;
  globalThis.fetch = appFetch({ own, here: location.href, http: native.http, fileUrl: native.fileUrl });
  catchDownloads({ save: native.saveFile, own });
  // Asked by name and not by value: reading it in a frame makes one there.
  if (!("speechSynthesis" in globalThis)) {
    const { synthesis, Utterance } = speechOver({
      speech: native.speech,
      listen: (heard) => {
        app.hearing.add(heard);
        window.addEventListener("pagehide", () => app.hearing.delete(heard));
      },
    });
    Object.assign(globalThis, { speechSynthesis: synthesis, SpeechSynthesisUtterance: Utterance });
  } else if (!isTop) {
    speakThrough(globalThis, /** @type {Window & typeof globalThis} */ (window.top));
  }
}

if (isBackground) {
  // The background's own script has run by now, and its listeners are in place.
  window.addEventListener("load", async () => {
    app.hub.backgroundReady();
    api.start(await app.installed());
  });
} else if (isTop) {
  // Not on the trial's own screen, whose presses would push the reader's out of the list.
  if (!location.href.startsWith(new URL("app/", root).href)) keepTouches();
  document.addEventListener("DOMContentLoaded", () => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.src = new URL(BACKGROUND, root).href;
    document.documentElement.append(frame);
  });
}
