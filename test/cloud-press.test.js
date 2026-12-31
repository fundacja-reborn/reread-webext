import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, describe, it } from "node:test";

import { codeOfKey, keysOf } from "../src/lib/cloud/key.js";
import { newDevice, putState } from "../src/lib/cloud/layout.js";
import { stateEntries } from "../src/lib/cloud/state.js";
import { sameDeviceName } from "../src/lib/config.js";
import { packed } from "../src/reader/cloud-contents.js";
import { NOW, folder } from "./cloud-folder.js";
import { getMessage } from "./i18n-en.js";

/**
 * The presses of the copy in the reader's cloud (D365), in the settings and
 * on its page in the reader (D370): what is said before the browser has its
 * answer, and what goes out - nothing - while a field is empty. Both modules
 * are the page's half, but all they ask of a page fits in a few elements by
 * id, one database and a network that writes down what it was asked.
 */

class FakeElement extends EventTarget {
  hidden = false;
  disabled = false;
  value = "";
  textContent = "";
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
  contains() {
    return false;
  }
  focus() {
    page.activeElement = this;
  }
}
class FakeInput extends FakeElement {}
class FakeButton extends FakeElement {}
class FakeProgress extends FakeElement {}

/** @type {Map<string, FakeElement>} */
const elements = new Map();
const INPUTS = ["cloud-address", "cloud-user", "cloud-password", "cloud-device", "cloud-code"];
const BUTTONS = ["cloud-setup", "cloud-connect", "cloud-cancel", "cloud-check", "cloud-change", "cloud-code-toggle", "cloud-code-copy", "cloud-disconnect", "cloud-send", "cloud-receive", "cloud-stop"];
const OTHERS = ["cloud-private", "cloud-offer", "cloud-form", "cloud-connected", "cloud-browser-asks", "cloud-where", "cloud-sent", "cloud-received", "cloud-code-row", "cloud-code-text", "cloud-code-shown", "cloud-status", "cloud-copy", "cloud-progress", "cloud-stage", "cloud-keep-open", "cloud-last-sent", "cloud-last-received", "cloud-none", "cloud-waits", "nav-cloud", "library-cloud"];

const page = Object.assign(new EventTarget(), {
  /** @type {FakeElement | null} */
  activeElement: null,
  getElementById: (/** @type {string} */ id) => elements.get(id) ?? null,
});

/** @param {string} id */
const at = (id) => {
  const found = elements.get(id);
  assert.ok(found, id);
  return found;
};
const line = () => at("cloud-status").textContent;
const focused = () => page.activeElement?.id;
/**
 * Until the page stands still. A count of turns and not of milliseconds
 * alone: the key's work is done on other threads, which a busy machine
 * keeps waiting.
 */
const settle = async () => {
  let still = 0;
  for (let before = ""; still < 6; still += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    const now = JSON.stringify([heard.requests.length, [...elements.values()].map((one) => [one.textContent, one.hidden, one.disabled, one.value])]);
    if (now !== before) still = 0;
    before = now;
  }
};

/** Everything the reader's side of it did, in order. */
const heard = {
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
  /** @type {(method: string, url: string) => Response} */
  server: () => new Response(null, { status: 401 }),
  /** The page's one listener of the storage. @type {(changes: object, area: string) => void} */
  changed: () => {},
  clipboard: { copied: /** @type {string[]} */ ([]), refuses: false, selected: 0 },
};

/** @type {Record<string, unknown>} */
let stored = {};
/** @type {Map<string, any>} */
const rows = new Map();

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

const globals = /** @type {any} */ (globalThis);
globals.document = page;
globals.Node = FakeElement;
globals.HTMLElement = FakeElement;
globals.HTMLInputElement = FakeInput;
globals.HTMLButtonElement = FakeButton;
globals.HTMLProgressElement = FakeProgress;
globals.indexedDB = fakeIndexedDB;
globals.getSelection = () => ({ selectAllChildren: () => (heard.clipboard.selected += 1) });
globals.fetch = async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
  heard.requests.push(init.method ?? "GET");
  heard.signals.push(init.signal);
  if (heard.held !== null && heard.requests.filter((method) => method === "GET").length > 1) await heard.held;
  return heard.server(init.method ?? "GET", url);
};
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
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
        Object.assign(stored, structuredClone(items));
        heard.changed(Object.fromEntries(Object.keys(items).map((key) => [key, {}])), "local");
      },
      remove: async (/** @type {string} */ key) => void delete stored[key],
    },
    onChanged: { addListener: (/** @type {typeof heard.changed} */ listener) => void (heard.changed = listener), removeListener() {} },
  },
};

// The library stands beside the pages in a package, and beside `src` here.
const FFLATE = new URL("../vendor/fflate/browser.js", import.meta.url).href;
registerHooks({ resolve: (name, context, next) => next(name === "../vendor/fflate/browser.js" ? FFLATE : name, context) });

const settings = await import("../src/options/cloud-copy.js");
const list = await import("../src/reader/cloud-copy.js");

const EMPTY = { app: "0", now: NOW, device: "Mac", articles: [], books: [], positions: new Map(), phrases: [], highlights: [], removed: [] };
/** What the page of the copy asks of the reader, as each test wants it answered. */
const asks = {
  /** @type {string[]} */
  made: [],
  /** @type {Parameters<typeof list.armCloudCopy>[0]["gather"]} */
  gather: async () => EMPTY,
  /** @type {Parameters<typeof list.armCloudCopy>[0]["offer"]} */
  offer: async () => ({ end: "cancelled" }),
};
/** @type {ReturnType<typeof list.armCloudCopy> | null} */
let armedPage = null;
/** The page of the copy, wired once: its elements outlive a test. */
const reading = () =>
  (armedPage ??= list.armCloudCopy({
    gather: () => asks.gather(),
    nextPaint: async () => {},
    makeWay: () => void asks.made.push("way"),
    offer: (copy, turn) => asks.offer(copy, turn),
  }));

const WAITING = "Waiting for your consent in the browser's window...";
const CONNECTING = "Connecting to the server...";

/** A folder that is not there yet, then is, and is empty. */
const empty = () => {
  let made = false;
  return (/** @type {string} */ method) => {
    if (method === "MKCOL") made = true;
    if (method === "PROPFIND" && made) return new Response('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"></d:multistatus>', { status: 207 });
    return new Response(null, { status: method === "MKCOL" ? 201 : 404 });
  };
};

/**
 * A press on a button, or Enter in a field, which reaches the button as a
 * click no pointer made.
 *
 * @param {"press" | "enter"} how
 */
const submit = (how) => {
  const click = Object.assign(new Event("click"), { detail: how === "press" ? 1 : 0 });
  at("cloud-connect").dispatchEvent(click);
  at("cloud-form").dispatchEvent(new Event("submit"));
};
/** @param {Record<string, string>} values */
const type = (values) => {
  for (const [id, value] of Object.entries(values)) at(id).value = value;
};
const FULL = { "cloud-address": "https://dav.example.com/home", "cloud-user": "anna", "cloud-password": "secret", "cloud-device": "mac" };
/** @param {string} id @param {object} [more] */
const click = (id, more = {}) => at(id).dispatchEvent(Object.assign(new Event("click"), { detail: 1, clientX: 0, clientY: 0 }, more));

let armed = false;
beforeEach(async () => {
  if (!armed) {
    for (const id of INPUTS) elements.set(id, new FakeInput(id));
    for (const id of BUTTONS) elements.set(id, new FakeButton(id));
    for (const id of OTHERS) elements.set(id, new FakeElement(id));
    elements.set("cloud-progress-bar", new FakeProgress("cloud-progress-bar"));
    await settings.armCloudCopy();
    armed = true;
  }
  heard.requests = [];
  heard.signals = [];
  heard.asked = 0;
  heard.given = false;
  heard.server = () => new Response(null, { status: 401 });
});

describe("the form that connects a folder (D365)", () => {
  it("asks neither the browser nor the server while a required field is empty", async () => {
    click("cloud-setup");
    await settle();
    for (const id of Object.keys(FULL)) {
      type({ ...FULL, [id]: id === "cloud-password" ? "" : "  " });
      page.activeElement = null;
      submit("enter");
      await settle();
      assert.deepEqual([focused(), line()], [id, ""], "Enter on the way through the form is told off, or goes nowhere");
      submit("press");
      await settle();
      const sentence = id === "cloud-device" ? "Enter the name of this device." : "Fill in all the fields.";
      assert.deepEqual([focused(), line(), at("cloud-status").dataset["tone"]], [id, sentence, "error"]);
      at("cloud-form").dispatchEvent(new Event("input"));
      assert.equal(line(), "");
    }
    assert.deepEqual([heard.asked, heard.requests], [0, []]);
    // The first empty one of several; a password may be made of spaces.
    type({ ...FULL, "cloud-user": "", "cloud-device": "" });
    submit("press");
    assert.deepEqual([focused(), line()], ["cloud-user", "Fill in all the fields."]);
    type({ ...FULL, "cloud-password": "  " });
    submit("press");
    assert.equal(heard.asked, 1);
    heard.answer(false);
    await settle();
  });

  it("says that the browser is waited for, and connects only after the answer", async () => {
    type(FULL);
    submit("press");
    assert.deepEqual([heard.asked, line()], [1, ""], "the browser's question is not the first thing a press does");
    await settle();
    assert.deepEqual([line(), heard.requests], [WAITING, []]);
    heard.answer(false);
    await settle();
    assert.deepEqual([line(), heard.requests], ["Nothing was sent, because the browser did not get your consent.", []]);
    submit("press");
    await settle();
    assert.equal(line(), WAITING);
    /** @type {string[]} */
    const during = [];
    heard.server = () => {
      during.push(line());
      return new Response(null, { status: 401 });
    };
    heard.answer(true);
    await settle();
    assert.equal(during[0], CONNECTING);
    assert.match(line(), /did not accept/);
    // The verdict on what stood there goes with the first letter of what replaces it.
    at("cloud-form").dispatchEvent(new Event("input"));
    assert.equal(line(), "");
  });

  it("does not speak of a window that is not there", async () => {
    heard.given = true;
    type(FULL);
    const status = at("cloud-status");
    /** @type {string[]} */
    const said = [];
    let text = "";
    Object.defineProperty(status, "textContent", { configurable: true, get: () => text, set: (value) => void said.push((text = value)) });
    submit("press");
    await settle();
    Object.defineProperty(status, "textContent", { configurable: true, writable: true, value: text });
    assert.deepEqual([heard.asked, said.includes(WAITING), said.includes(CONNECTING)], [1, false, true], said.join(" / "));
  });

  it("sends nothing after Cancel, whatever the window answers then", async () => {
    type(FULL);
    submit("press");
    await settle();
    click("cloud-cancel");
    assert.equal(line(), "");
    heard.answer(true);
    await settle();
    assert.deepEqual([line(), heard.requests, at("cloud-connect").disabled], ["", [], false]);
  });

  it("ends the request on its way at Cancel", async () => {
    click("cloud-setup");
    heard.given = true;
    /** @type {() => void} */
    let answer = () => {};
    heard.server = /** @type {any} */ (() => new Promise((resolve) => (answer = () => resolve(new Response(null, { status: 401 })))));
    type(FULL);
    submit("press");
    await settle();
    assert.deepEqual(heard.signals.map((signal) => signal?.aborted), [false]);
    click("cloud-cancel");
    assert.deepEqual(heard.signals.map((signal) => signal?.aborted), [true]);
    answer();
    await settle();
    assert.deepEqual([line(), at("cloud-form").hidden], ["", true]);
  });

  it("keeps the device's name with the connection, and not before it", async () => {
    click("cloud-setup");
    await settle();
    heard.given = true;
    type({ ...FULL, "cloud-device": "  my mac " });
    submit("enter");
    await settle();
    assert.equal(/** @type {any} */ (stored["config"])?.deviceName, undefined, "a connection that failed renames the device");
    heard.server = empty();
    submit("enter");
    await settle();
    await settle();
    assert.equal(/** @type {any} */ (stored["config"])?.deviceName, "my mac");
    assert.deepEqual([rows.size, /** @type {any} */ (stored["cloudCopy"]).connected, at("cloud-form").hidden], [1, true, true]);
    click("cloud-change");
    await settle();
    assert.equal(at("cloud-device").value, "my mac", "the form forgets the name this device has");
    assert.equal(at("cloud-where").textContent, "Connected to https://dav.example.com/home/ as anna.");
    assert.deepEqual([at("cloud-address").value, at("cloud-user").value, at("cloud-password").value], ["https://dav.example.com/home/", "anna", ""]);
    click("cloud-cancel");
  });

  it("keeps the days of the last sending and the last download for the same folder alone", async () => {
    heard.given = true;
    const mark = () => /** @type {any} */ (stored["cloudCopy"]);
    Object.assign(mark(), { sentAt: 5, receivedAt: 6 });
    for (const [address, days] of /** @type {[string, unknown[]][]} */ ([[FULL["cloud-address"], [5, 6]], ["https://dav.example.com/other", [null, null]]])) {
      heard.server = empty();
      click("cloud-change");
      await settle();
      type({ ...FULL, "cloud-address": address });
      submit("press");
      await settle();
      await settle();
      assert.deepEqual([mark().sentAt, mark().receivedAt, at("cloud-form").hidden], [...days, true], address);
    }
  });
});

const KEY = new Uint8Array(32).fill(9);
const own = () => /** @type {any} */ (stored["cloudCopy"]).device;

/**
 * Connects this device as "Mac" to a folder with some states in it.
 *
 * @param {{ device?: string, name: string | null }[]} states a null name for a state that does not open
 * @param {(method: string, asked: number) => boolean} [down] whether a request fails
 */
const join = async (states, down = () => false) => {
  const at_ = folder();
  const keys = await keysOf(KEY);
  // The one connected by, sent last: it opens, and its reader named no device.
  for (const { device = newDevice(), name } of [...states, { name: "" }]) {
    at_.how.now += 1000;
    const library = { app: "0", now: NOW, device: name ?? "", articles: [], books: [], positions: new Map(), phrases: [], highlights: [], removed: [] };
    const state = name === null ? new Uint8Array([1, 2, 3]) : await packed(stateEntries(library, []));
    await putState(at_.storage, keys, device, state);
  }
  let asked = 0;
  heard.requests = [];
  heard.given = true;
  heard.server = (method, url) => {
    asked += 1;
    if (down(method, asked)) return new Response(null, { status: 500 });
    if (method === "GET") return new Response(at_.files.get(decodeURIComponent(url.split("/").pop() ?? ""))?.content ?? null, { status: 200 });
    const rows = [...at_.files].map(([name, { content, modified }]) => `<d:response><d:href>/home/${name}</d:href><d:propstat><d:prop><d:getcontentlength>${content.length}</d:getcontentlength><d:getlastmodified>${new Date(modified).toUTCString()}</d:getlastmodified></d:prop></d:propstat></d:response>`);
    return new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${rows.join("")}</d:multistatus>`, { status: 207 });
  };
  click("cloud-change");
  await settle();
  type({ ...FULL, "cloud-device": "Mac", "cloud-code": await codeOfKey(KEY) });
  submit("press");
  await settle();
  await settle();
  assert.deepEqual([rows.size, at("cloud-form").hidden, at("cloud-status").dataset["tone"]], [1, true, "idle"], "the connection is not kept");
  return line();
};

describe("a name that another device in the copy has already (D365)", () => {
  const TAKEN = 'Connected. This copy already has a device named "mac". If it is another device, change the name of this one in the "Name of this device" field, so that you can tell them apart.';

  it("is said after connecting, whatever the case of its letters", async () => {
    assert.equal(await join([{ name: "boox" }, { name: "mac" }]), TAKEN);
    assert.equal(await join([{ name: null }, { name: "mac" }]), TAKEN, "a state that does not open hides the rest");
    assert.deepEqual([sameDeviceName(" Mac ", "mac"), sameDeviceName("mac", "mac 2"), sameDeviceName("", "")], [true, false, false]);
  });

  it("is not said of this device's own state, of another name, or of none", async () => {
    assert.equal(await join([{ device: own(), name: "mac" }]), "Connected.");
    assert.equal(await join([{ name: "boox" }, { name: "" }, { name: null }]), "Connected.");
  });

  it("takes nothing back when the server fails in the meantime, and nothing over what the line says by then", async () => {
    assert.equal(await join([{ name: "mac" }], (method, asked) => method === "GET" && asked > 2), "Connected.");
    // Another button pressed while the names were on their way.
    /** @type {() => void} */
    let arrive = () => {};
    heard.held = new Promise((resolve) => (arrive = () => resolve(undefined)));
    assert.equal(await join([{ name: "mac" }]), "Connected.");
    click("cloud-disconnect");
    const asking = line();
    assert.notEqual(asking, "Connected.");
    arrive();
    heard.held = null;
    await settle();
    assert.equal(line(), asking);
    page.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  });

  it("is asked for by Connect alone", async () => {
    await join([{ name: "mac" }]);
    heard.requests = [];
    click("cloud-check");
    await settle();
    assert.equal(line().includes("already has a device"), false);
    assert.deepEqual(heard.requests.filter((method) => method === "GET").length, 1);
  });
});

describe("the code of the copy (D365)", () => {
  it("is copied by the icon and by a press on it, and not by a selection drawn over it", async () => {
    const code = at("cloud-code-text");
    if (code.textContent === "") click("cloud-code-toggle");
    await settle();
    assert.ok(code.textContent.length > 20);
    const { clipboard } = heard;
    clipboard.copied = [];
    click("cloud-code-copy");
    await settle();
    assert.deepEqual([clipboard.copied, line(), at("cloud-status").dataset["tone"]], [[code.textContent], "Code copied.", "idle"]);
    /** @param {number} moved */
    const press = async (moved) => {
      code.dispatchEvent(Object.assign(new Event("pointerdown"), { clientX: 10, clientY: 10 }));
      click("cloud-code-text", { clientX: 10 + moved, clientY: 10 });
      await settle();
      return clipboard.copied.length;
    };
    assert.deepEqual([await press(2), await press(80), await press(0)], [2, 2, 3]);
    clipboard.refuses = true;
    click("cloud-code-copy");
    await settle();
    assert.deepEqual([clipboard.selected, at("cloud-status").dataset["tone"]], [1, "error"]);
    assert.match(line(), /selected/);
  });
});

describe("Send and Download on the page of the copy (D365)", () => {
  it("say that the browser is waited for, with no bar and no word of the server until it has answered", async () => {
    /** @type {unknown[]} */
    let during = [];
    const seen = () => (during = [line(), at("cloud-progress").hidden, at("cloud-stage").textContent]);
    const shown = reading();
    asks.made = [];
    asks.gather = async () => {
      seen();
      throw new Error("nothing is sent in this test");
    };
    asks.offer = async () => assert.fail("there is no copy to offer");
    shown.follow({ here: true, busy: false });
    await shown.refresh();
    assert.equal(at("cloud-copy").hidden, false);
    heard.server = () => {
      seen();
      return new Response(null, { status: 401 });
    };
    for (const { id, refused, first, end } of [
      { id: "cloud-send", refused: "sent", first: CONNECTING, end: /went wrong/ },
      { id: "cloud-receive", refused: "downloaded", first: "Reading the copies...", end: /did not accept/ },
    ]) {
      at("cloud-stage").textContent = "";
      click(id);
      await settle();
      assert.deepEqual([line(), at("cloud-progress").hidden, at("cloud-stage").textContent, at("cloud-send").disabled, at("cloud-receive").disabled], [WAITING, true, "", true, true], id);
      assert.deepEqual([at("cloud-send").textContent, at("cloud-receive").textContent], ["Send", "Download"]);
      heard.answer(false);
      await settle();
      assert.deepEqual([line(), at("cloud-send").disabled, heard.requests], [`Nothing was ${refused}, because the browser did not get your consent.`, false, []]);
      click(id);
      await settle();
      heard.answer(true);
      await settle();
      assert.deepEqual(during, ["", false, first], "the work begins before the page says so");
      assert.match(line(), end);
      assert.equal(at("cloud-progress").hidden, true);
    }
    assert.deepEqual(asks.made, ["way", "way"]);
  });
});

describe("the page of the copy and its two doors (D370)", () => {
  /** What stands: the page, the menu's row, the list's line, and on the page the two sentences about grey buttons. */
  const standing = () =>
    ["cloud-copy", "nav-cloud", "library-cloud", ...(at("cloud-copy").hidden ? [] : ["cloud-none", "cloud-waits"])].filter((id) => !at(id).hidden);
  const held = () => [at("cloud-send").disabled, at("cloud-receive").disabled];
  const mark = () => /** @type {any} */ (stored["cloudCopy"]);
  const connect = async (/** @type {boolean} */ connected) => {
    await globals.browser.storage.local.set({ cloudCopy: { ...mark(), connected } });
    await settle();
  };

  it("has its doors on a connected device alone, and they come and go without a reload", async () => {
    const shown = reading();
    shown.follow({ here: false, busy: false });
    await connect(false);
    assert.deepEqual(standing(), []);
    await connect(true);
    assert.deepEqual(standing(), ["nav-cloud", "library-cloud"], "a connection made in the settings waits for a reload");
    shown.follow({ here: true, busy: false });
    assert.deepEqual([standing(), held()], [["cloud-copy", "library-cloud"], [false, false]], "the menu lists the page it stands in");
    // Another key of the storage asks for nothing.
    stored["cloudCopy"] = { ...mark(), connected: false };
    heard.changed({ config: {} }, "local");
    heard.changed({ cloudCopy: {} }, "session");
    await settle();
    assert.deepEqual(standing(), ["cloud-copy", "library-cloud"]);
    await connect(true);
  });

  it("says why its buttons are grey: a connection that is gone, or a file being written or read in the list", async () => {
    const shown = reading();
    await connect(false);
    assert.deepEqual([standing(), held()], [["cloud-copy", "cloud-none"], [true, true]]);
    await connect(true);
    shown.follow({ here: true, busy: true });
    assert.deepEqual([standing(), held()], [["cloud-copy", "library-cloud", "cloud-waits"], [true, true]]);
    heard.asked = 0;
    click("cloud-send");
    assert.equal(heard.asked, 0);
    shown.follow({ here: true, busy: false });
    assert.deepEqual([standing(), held()], [["cloud-copy", "library-cloud"], [false, false]]);
  });

  it("has no doors in a private window", async () => {
    const shown = reading();
    globals.browser.extension = { inIncognitoContext: true };
    await shown.refresh();
    const here = standing();
    delete globals.browser.extension;
    await shown.refresh();
    assert.deepEqual([here.includes("nav-cloud"), here.includes("library-cloud")], [false, false]);
    assert.ok(standing().includes("library-cloud"));
  });

  it("goes on with a sending the reader has walked away from, and shows it with Stop when they are back", async () => {
    await join([]);
    const shown = reading();
    shown.follow({ here: true, busy: false });
    /** @type {() => void} */
    let go = () => {};
    asks.gather = async () => {
      await new Promise((resolve) => (go = () => resolve(undefined)));
      return EMPTY;
    };
    click("cloud-send");
    await settle();
    const running = () => [at("cloud-copy").hidden, at("cloud-progress").hidden, at("cloud-send").textContent];
    assert.deepEqual(running(), [false, false, "Sending..."]);
    shown.follow({ here: false, busy: false });
    // A file written in the list meanwhile is held against the next press, not this one.
    shown.follow({ here: false, busy: true });
    shown.follow({ here: true, busy: true });
    assert.deepEqual([running(), at("cloud-waits").hidden], [[false, false, "Sending..."], true]);
    shown.follow({ here: false, busy: false });
    go();
    await settle();
    await settle();
    assert.ok(heard.requests.includes("PUT"), "nothing was sent");
    const said = line();
    assert.match(said, /Sent/);
    shown.follow({ here: true, busy: false });
    assert.deepEqual([running(), line()], [[false, true, "Send"], said], "the report does not wait for the reader");
  });

  it("keeps a waiting frame's download through a walk to the list, and says when a file took its place", async () => {
    await join([{ name: "boox" }]);
    const shown = reading();
    /** @type {(ending: import("../src/reader/cloud-receive.js").Ending) => void} */
    let decide = () => {};
    asks.offer = (_copy, turn) => {
      turn.waiting();
      return new Promise((resolve) => (decide = resolve));
    };
    const press = async () => {
      click("cloud-receive");
      await settle();
      await settle();
      assert.deepEqual([at("cloud-progress").hidden, ...held()], [true, true, true], "no frame waits");
    };
    await press();
    shown.follow({ here: false, busy: false });
    shown.follow({ here: true, busy: false });
    assert.deepEqual([held(), line()], [[true, true], ""], "the walk ended the download");
    decide({ end: "gone" });
    await settle();
    assert.deepEqual([line(), at("cloud-status").dataset["tone"], held()], ["Nothing was downloaded.", undefined, [false, false]]);
    // Put aside by the reader, on this page: they know.
    await press();
    decide({ end: "cancelled" });
    await settle();
    await settle();
    decide({ end: "cancelled" });
    await settle();
    assert.equal(line(), "");
    // Something of it is here already: its own report stands.
    await press();
    decide({ end: "written", text: "Added 2 articles.", whole: true, last: false });
    await settle();
    await settle();
    decide({ end: "gone" });
    await settle();
    assert.equal(line(), "Added 2 articles.");
  });

  it("gives no number of files left over the bar that counts them, and the true one when it ends or is stopped (D371)", async () => {
    await join([]);
    const shown = reading();
    shown.follow({ here: true, busy: false });
    const { storage } = globals.browser;
    const last = () => at("cloud-last-sent").textContent;
    const inSettings = () => at("cloud-sent").textContent;
    const urls = ["one", "two", "three"].map((name) => `https://example.org/${name}`);
    const articles = urls.map((url, n) => ({ url, hostname: "example.org", title: `T${n}`, savedAt: 1, readAt: null, words: 1 }));
    asks.gather = async () => /** @type {any} */ ({ ...EMPTY, articles });
    for (const meta of articles) rows.set(meta.url, { ...meta, id: meta.url, content: "<p>text</p>", dir: null, lang: "en" });
    const answer = heard.server;
    /** @type {(() => void)[]} */
    const held = [];
    // The state goes at once; each text after it when the test says so.
    let puts = 0;
    heard.server = /** @type {any} */ (
      (/** @type {string} */ method, /** @type {string} */ url) =>
        method === "PUT" && puts++ > 0 ? new Promise((resolve) => held.push(() => resolve(answer(method, url)))) : answer(method, url)
    );
    const step = async () => {
      for (let n = 0; n < 40 && held.length === 0; n += 1) await settle();
    };
    click("cloud-send");
    await step();
    assert.match(at("cloud-stage").textContent, /1 .*3.*T0/);
    assert.equal(mark().left, 3, "a page closed now would not know what it has left");
    assert.match(last(), /^Last sent from this device: /);
    assert.doesNotMatch(last(), /still to send/, "a number stands over a bar that says another");
    // Something else of the storage redraws the lines in the middle of it.
    await storage.local.set({ cloudCopy: { ...mark() } });
    await settle();
    assert.doesNotMatch(last(), /still to send/);
    assert.match(inSettings(), /Files still to send: 3\.$/);
    held.shift()?.();
    await step();
    assert.deepEqual([mark().left, last().includes("still to send")], [2, false], "the number stays the one the sending began with");
    assert.match(inSettings(), /Files still to send: 2\.$/, "settings open beside a sending give an old number");
    // The storage's own word of the change may come late: the line must not
    // wait for it with the number the sending began with.
    const { changed } = heard;
    heard.changed = () => {};
    assert.equal(heard.signals.at(-1)?.aborted, false);
    click("cloud-stop");
    assert.equal(heard.signals.at(-1)?.aborted, true, "Stop waits for the file on its way");
    held.shift()?.();
    for (let n = 0; n < 40 && !at("cloud-progress").hidden; n += 1) await settle();
    heard.changed = changed;
    // The second had left already when Stop was pressed; the third had not.
    assert.equal(mark().left, 1);
    assert.match(last(), /Files still to send: 1\.$/);
    // A download leaves the number alone: it sends nothing.
    heard.server = /** @type {any} */ (
      (/** @type {string} */ method, /** @type {string} */ url) => new Promise((resolve) => held.push(() => resolve(answer(method, url))))
    );
    click("cloud-receive");
    await step();
    assert.equal(at("cloud-progress").hidden, false);
    assert.match(last(), /Files still to send: 1\.$/);
    click("cloud-stop");
    assert.equal(heard.signals.at(-1)?.aborted, true, "Stop waits for the list on its way");
    heard.server = answer;
    held.shift()?.();
    for (let n = 0; n < 40 && at("cloud-receive").disabled; n += 1) await settle();
    for (const url of urls) rows.delete(url);
  });

  it("says nothing of the connection before this device has been asked", async () => {
    stored["cloudCopy"] = { ...mark(), connected: true };
    // Last here on purpose: a second page over the same elements.
    const fresh = list.armCloudCopy({ gather: async () => EMPTY, nextPaint: async () => {}, makeWay: () => {}, offer: async () => ({ end: "cancelled" }) });
    fresh.follow({ here: true, busy: false });
    assert.deepEqual([standing(), held()], [["cloud-copy"], [true, true]]);
    await settle();
    assert.deepEqual([standing(), held()], [["cloud-copy", "library-cloud"], [false, false]], "the page does not ask by itself");
  });
});
