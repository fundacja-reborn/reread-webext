import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { getMessage } from "./i18n-en.js";

/**
 * The presses of the copy in the reader's cloud (D365), in the settings and
 * at the foot of the reading list: what is said before the browser has its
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
const OTHERS = ["cloud-private", "cloud-offer", "cloud-form", "cloud-connected", "cloud-browser-asks", "cloud-where", "cloud-sent", "cloud-received", "cloud-code-row", "cloud-code-text", "cloud-code-shown", "cloud-status", "cloud-copy", "cloud-progress", "cloud-stage", "cloud-keep-open", "cloud-last-sent", "cloud-last-received"];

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
  asked: 0,
  /** Whether the browser has the reader's consent already. */
  given: false,
  /** @type {(answer: boolean) => void} */
  answer: () => {},
  /** @type {(method: string) => Response} */
  server: () => new Response(null, { status: 401 }),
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
            return { result };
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
globals.fetch = async (/** @type {string} */ _, /** @type {RequestInit} */ init) => {
  heard.requests.push(init.method ?? "GET");
  return heard.server(init.method ?? "GET");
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
      set: async (/** @type {object} */ items) => void Object.assign(stored, structuredClone(items)),
      remove: async (/** @type {string} */ key) => void delete stored[key],
    },
    onChanged: { addListener() {}, removeListener() {} },
  },
};

const settings = await import("../src/options/cloud-copy.js");
const list = await import("../src/reader/cloud-copy.js");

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

describe("Send and Download at the foot of the list (D365)", () => {
  it("say that the browser is waited for, with no bar and no word of the server until it has answered", async () => {
    /** @type {string[]} */
    const made = [];
    /** @type {unknown[]} */
    let during = [];
    const seen = () => (during = [line(), at("cloud-progress").hidden, at("cloud-stage").textContent]);
    const shown = list.armCloudCopy({
      gather: async () => {
        seen();
        throw new Error("nothing is sent in this test");
      },
      nextPaint: async () => {},
      makeWay: () => void made.push("way"),
      offer: async () => assert.fail("there is no copy to offer"),
    });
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
    assert.deepEqual(made, ["way", "way"]);
  });
});
