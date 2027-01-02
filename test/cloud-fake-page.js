/**
 * A page with the parts of the copy in the reader's cloud on it, for the two
 * modules that work them: the section of the settings and the page in the
 * reader. All they ask of a page fits in a few elements by id, one database
 * and a network that writes down what it was asked. The modules are loaded
 * here, once the browser they expect is standing.
 */

import assert from "node:assert/strict";
import { setMaxListeners } from "node:events";
import { registerHooks } from "node:module";

import { NOW } from "./cloud-folder.js";
import { getMessage } from "./i18n-en.js";

class FakeElement extends EventTarget {
  hidden = false;
  disabled = false;
  value = "";
  checked = false;
  textContent = "";
  title = "";
  offsetParent = null;
  /** @type {Record<string, string | undefined>} */
  dataset = {};
  /** @type {Map<string, string>} */
  attributes = new Map();

  /** @param {string} id */
  constructor(id) {
    super();
    this.id = id;
  }
  /** @param {string} name @param {string} value */
  setAttribute(name, value) {
    this.attributes.set(name, value);
  }
  /** @param {string} name @param {boolean} on */
  toggleAttribute(name, on) {
    if (on) this.attributes.set(name, "");
    else this.attributes.delete(name);
  }
  /** @param {string} name */
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  /** What was put after the text, whose own text the element's then ends with. @type {any[]} */
  children = [];
  /** @param {any} child */
  append(child) {
    this.children.push(child);
    this.textContent += child.textContent;
  }
  /** Every part of the section stands in the one section there is. */
  closest() {
    return this;
  }
  contains() {
    return false;
  }
  /** @param {{ preventScroll?: boolean }} [how] */
  focus(how) {
    page.activeElement = this;
    // A browser brings what it gives the focus to into the window.
    if (how?.preventScroll === true) return;
    heard.untold = true;
    if (heard.above.delete(this.id)) globals.window.scrollY -= 100;
  }
  /** @param {{ block?: string }} how */
  scrollIntoView(how) {
    heard.brought.push([this.id, this.textContent, how.block ?? ""].join("|"));
    heard.untold = true;
    if (heard.above.delete(this.id)) globals.window.scrollY -= 100;
  }
}
class FakeInput extends FakeElement {}
class FakeButton extends FakeElement {}
class FakeProgress extends FakeElement {}

/** @type {Map<string, FakeElement>} */
export const elements = new Map();
const INPUTS = ["cloud-auto-send", "cloud-auto-receive", "cloud-address", "cloud-user", "cloud-password", "cloud-device", "cloud-dropbox-code", "cloud-code", "cloud-kind-dropbox", "cloud-kind-webdav"];
const BUTTONS = ["cloud-setup", "cloud-connect", "cloud-new", "cloud-cancel", "cloud-check", "cloud-change", "cloud-code-toggle", "cloud-code-copy", "cloud-disconnect", "cloud-send", "cloud-receive", "cloud-stop", "cloud-settings", "library-cloud-door", "library-cloud-link"];
const OTHERS = ["cloud-private", "cloud-offer", "cloud-form", "cloud-connected", "cloud-browser-asks", "cloud-where", "cloud-sent", "cloud-received", "cloud-code-row", "cloud-changing", "cloud-new-row", "cloud-code-text", "cloud-code-shown", "cloud-status", "cloud-copy", "cloud-progress", "cloud-stage", "cloud-keep-open", "cloud-last-sent", "cloud-last-received", "cloud-connection", "cloud-connection-where", "cloud-none", "cloud-waits", "cloud-auto-trouble", "cloud-deletions", "nav-cloud", "library-cloud", "library-cloud-about", "cloud-intro", "cloud-kind", "cloud-webdav", "cloud-device-row", "cloud-dropbox", "cloud-dropbox-link", "cloud-dropbox-address", "cloud-device-name", "cloud-code-why", "cloud-code-replaces", "cloud-apps", "cloud-apps-said", "cloud-apps-link"];
/** The fields that are typed into, each with a place for what is wrong with it. */
const TYPED = INPUTS.filter((id) => !id.startsWith("cloud-kind-") && !id.startsWith("cloud-auto-"));

export const page = Object.assign(new EventTarget(), {
  /** @type {FakeElement | null} */
  activeElement: null,
  getElementById: (/** @type {string} */ id) => elements.get(id) ?? null,
  createElement: () => new FakeElement(""),
});

/** @param {string} id */
export const at = (id) => {
  const found = elements.get(id);
  assert.ok(found, id);
  return found;
};
export const line = () => at("cloud-status").textContent;
/** What is said at the fields: each that has something wrong with it, and what. */
export const faults = () => {
  const said = TYPED.filter((id) => !at(`${id}-fault`).hidden).map((id) => [id, at(`${id}-fault`).textContent]);
  const marked = TYPED.filter((id) => at(id).attributes.get("aria-invalid") === "true");
  assert.deepEqual(marked, said.map(([id]) => id), "a field is marked without a word, or the other way round");
  return Object.fromEntries(said);
};
export const focused = () => page.activeElement?.id;
/** How many calls for the key's work have no answer yet. */
let working = 0;
const subtle = /** @type {Record<string, any>} */ (/** @type {unknown} */ (globalThis.crypto.subtle));
for (const name of ["importKey", "exportKey", "deriveKey", "deriveBits", "encrypt", "decrypt", "digest", "sign"]) {
  const real = subtle[name].bind(subtle);
  Object.defineProperty(subtle, name, {
    configurable: true,
    value: async (/** @type {unknown[]} */ ...asked) => {
      working += 1;
      try {
        return await real(...asked);
      } finally {
        working -= 1;
      }
    },
  });
}

/**
 * Until the page stands still. A count of turns and not of milliseconds
 * alone: the key's work is done on other threads, which a busy machine
 * keeps waiting. A page that waits for the key looks still and is not, so
 * nothing is counted while a call for it is open: CI on `main` was red over
 * that once (2027-01-01).
 */
export const settle = async () => {
  let still = 0;
  for (let before = ""; still < 6; still += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    const now = JSON.stringify([heard.requests.length, [...elements.values()].map((one) => [one.textContent, one.hidden, one.disabled, one.value])]);
    if (now !== before || working > 0) still = 0;
    before = now;
  }
};

/** Everything the reader's side of it did, in order. */
export const heard = {
  /** @type {string[]} */
  requests: [],
  /** What each of them can be ended with. @type {(AbortSignal | null | undefined)[]} */
  signals: [],
  asked: 0,
  /** Whether the browser has the reader's consent already. */
  given: false,
  /** @type {(answer: boolean) => void} */
  answer: () => {},
  /** What every file after the first waits for, when a test holds them back. @type {Promise<unknown> | null} */
  held: null,
  /** @type {(method: string, url: string, init: RequestInit) => Response | Promise<Response>} */
  server: () => new Response(null, { status: 401 }),
  /** The page's one listener of the storage. @type {(changes: object, area: string) => void} */
  changed: () => {},
  /** What the page moved for: the element, what it said by then, and how far. @type {string[]} */
  brought: [],
  /** What is over the window's upper edge, and has the page go up for it. @type {Set<string>} */
  above: new Set(),
  /** Whether the page may have moved since the list of sections was last told. */
  untold: false,
  clipboard: { copied: /** @type {string[]} */ ([]), refuses: false, selected: 0 },
};

/** @type {Record<string, unknown>} */
export const stored = {};
/** @type {Map<string, any>} */
export const rows = new Map();

/** The one database of the connection: one store, its rows by id. */
const fakeIndexedDB = {
  open() {
    const request = /** @type {any} */ ({});
    queueMicrotask(() => {
      request.result = {
        close() {},
        objectStoreNames: { contains: () => true },
        transaction() {
          const transaction = /** @type {any} */ ({});
          /** @param {unknown} result */
          const done = (result) => {
            setTimeout(() => transaction.oncomplete?.(), 0);
            const asked = { result, onsuccess: () => {} };
            queueMicrotask(() => asked.onsuccess());
            return asked;
          };
          transaction.objectStore = () => ({
            get: (/** @type {string} */ id) => done(rows.get(id)),
            put: (/** @type {any} */ row) => done(void rows.set(row.id, row)),
            clear: () => done(void rows.clear()),
          });
          return transaction;
        },
      };
      request.onsuccess?.();
    });
    return request;
  },
};

export const globals = /** @type {any} */ (globalThis);
globals.document = page;
globals.window = { scrollY: 1000 };
globals.Node = FakeElement;
globals.HTMLElement = FakeElement;
globals.HTMLInputElement = FakeInput;
globals.HTMLButtonElement = FakeButton;
globals.HTMLProgressElement = FakeProgress;
globals.indexedDB = fakeIndexedDB;
globals.getSelection = () => ({ selectAllChildren: () => (heard.clipboard.selected += 1) });
globals.fetch = async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
  // As a browser does: nothing goes out for a request that was ended before it began.
  if (init.signal?.aborted === true) throw init.signal.reason;
  heard.requests.push(init.method ?? "GET");
  heard.signals.push(init.signal);
  if (heard.held !== null && heard.requests.filter((method) => method === "GET").length > 1) await heard.held;
  return heard.server(init.method ?? "GET", url, init);
};
/** The tab's own storage, which outlives a page. @type {Map<string, string>} */
const kept = new Map();
Object.defineProperty(globalThis, "sessionStorage", {
  configurable: true,
  value: {
    getItem: (/** @type {string} */ key) => kept.get(key) ?? null,
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => void kept.set(key, value),
    removeItem: (/** @type {string} */ key) => void kept.delete(key),
    clear: () => kept.clear(),
    get length() {
      return kept.size;
    },
  },
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    onLine: true,
    clipboard: {
      writeText: async (/** @type {string} */ text) => {
        if (heard.clipboard.refuses) throw new Error("refused");
        heard.clipboard.copied.push(text);
      },
    },
  },
});
const gecko = { gecko: { data_collection_permissions: { required: ["none"], optional: ["websiteContent"] } } };
globals.browser = {
  runtime: { id: "test", getManifest: () => ({ version: "1", browser_specific_settings: gecko }), getPlatformInfo: async () => ({ os: "mac" }) },
  i18n: { getMessage, getUILanguage: () => "en" },
  permissions: {
    request: () => {
      heard.asked += 1;
      // A consent given before is answered at once, and still after `contains`.
      return heard.given ? new Promise((resolve) => setTimeout(resolve, 3, true)) : new Promise((resolve) => (heard.answer = resolve));
    },
    contains: async () => heard.given,
  },
  storage: {
    local: {
      get: async () => structuredClone(stored),
      set: async (/** @type {object} */ items) => {
        const changes = Object.entries(items).map(([key, newValue]) => [key, { oldValue: stored[key], newValue: structuredClone(newValue) }]);
        Object.assign(stored, structuredClone(items));
        heard.changed(Object.fromEntries(changes), "local");
      },
      remove: async (/** @type {string} */ key) => void delete stored[key],
    },
    onChanged: { addListener: (/** @type {typeof heard.changed} */ listener) => void (heard.changed = listener), removeListener() {} },
  },
};

// The library stands beside the pages in a package, and beside `src` here.
const FFLATE = new URL("../vendor/fflate/browser.js", import.meta.url).href;
registerHooks({ resolve: (name, context, next) => next(name === "../vendor/fflate/browser.js" ? FFLATE : name, context) });

export const settings = await import("../src/options/cloud-copy.js");
export const list = await import("../src/reader/cloud-copy.js");

export const EMPTY = { app: "0", now: NOW, device: "Mac", articles: [], books: [], positions: new Map(), phrases: [], highlights: [], removed: [] };
/** What the page of the copy asks of the reader, as each test wants it answered. */
export const asks = {
  /** @type {string[]} */
  made: [],
  /** What the reader was told of the connection (D381). @type {boolean[]} */
  known: [],
  /** What a download nobody asked for has told the reader (D407). @type {[import("../src/reader/cloud-receive.js").Brought, boolean][]} */
  came: [],
  /** @type {Parameters<typeof list.armCloudCopy>[0]["gather"]} */
  gather: async () => EMPTY,
  /** @type {Parameters<typeof list.armCloudCopy>[0]["offer"]} */
  offer: async () => ({ end: "cancelled" }),
};
/** @type {ReturnType<typeof list.armCloudCopy> | null} */
let armedPage = null;
/** The page of the copy, wired once: its elements outlive a test. */
export const reading = () =>
  (armedPage ??= list.armCloudCopy({
    gather: () => asks.gather(),
    nextPaint: async () => {},
    makeWay: () => void asks.made.push("way"),
    offer: (copy, turn) => asks.offer(copy, turn),
    known: (connected) => void asks.known.push(connected),
    came: (brought, waits) => void asks.came.push([brought, waits]),
  }));

/** A folder that is not there yet, then is, and is empty. */
export const empty = () => {
  let made = false;
  return (/** @type {string} */ method) => {
    if (method === "MKCOL") made = true;
    if (method === "PROPFIND" && made) return new Response('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"></d:multistatus>', { status: 207 });
    return new Response(null, { status: method === "MKCOL" || (method === "PUT" && made) ? 201 : 404 });
  };
};

/**
 * A press on a button, or Enter in a field, which reaches the button as a
 * click no pointer made.
 *
 * @param {"press" | "enter"} how
 */
export const submit = (how) => {
  const click = Object.assign(new Event("click"), { detail: how === "press" ? 1 : 0 });
  at("cloud-connect").dispatchEvent(click);
  at("cloud-form").dispatchEvent(new Event("submit"));
};
/** @param {Record<string, string>} values */
export const type = (values) => {
  for (const [id, value] of Object.entries(values)) at(id).value = value;
};
/** @param {string} id @param {object} [more] */
export const click = (id, more = {}) => at(id).dispatchEvent(Object.assign(new Event("click"), { detail: 1, clientX: 0, clientY: 0 }, more));

// A page loaded anew listens to the document it had: there is one of it here.
setMaxListeners(0, page);

let armed = false;
const told = () => void (heard.untold = false);

function build() {
  for (const id of INPUTS) elements.set(id, new FakeInput(id));
  for (const id of BUTTONS) elements.set(id, new FakeButton(id));
  for (const id of OTHERS) elements.set(id, new FakeElement(id));
  for (const id of TYPED) elements.set(`${id}-fault`, new FakeElement(`${id}-fault`));
  elements.set("cloud-progress-bar", new FakeProgress("cloud-progress-bar"));
}

let loaded = 0;
/**
 * The settings loaded anew in the same tab, the way a browser does with a
 * page it had put away: the elements and the module's own memory are new,
 * the databases and the tab's storage are not.
 *
 * @returns {Promise<typeof settings>}
 */
export async function reload() {
  build();
  page.activeElement = null;
  const again = await import(new URL(`../src/options/cloud-copy.js?${(loaded += 1)}`, import.meta.url).href);
  await again.armCloudCopy(told);
  await settle();
  return again;
}

/** Before each test: the page wired the first time, and nothing heard yet. */
export async function freshPage() {
  if (!armed) {
    build();
    await settings.armCloudCopy(told);
    armed = true;
  }
  heard.requests = [];
  heard.signals = [];
  heard.asked = 0;
  heard.given = false;
  heard.above.clear();
  heard.server = () => new Response(null, { status: 401 });
}
