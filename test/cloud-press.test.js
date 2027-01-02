import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { DROPBOX_APP, dropboxOffered } from "../src/lib/cloud/dropbox-app.js";
import { codeOfKey, keysOf } from "../src/lib/cloud/key.js";
import { newDevice, putState } from "../src/lib/cloud/layout.js";
import { stateEntries } from "../src/lib/cloud/state.js";
import { sameDeviceName } from "../src/lib/config.js";
import { packed } from "../src/reader/cloud-contents.js";
import { EMPTY, asks, at, click, elements, empty, faults, focused, freshPage, globals, heard, line, list, page, reading, reload, rows, settle, stored, submit, type as fill } from "./cloud-fake-page.js";
import { NOW, folder } from "./cloud-folder.js";

/**
 * The presses of the copy in the reader's cloud (D365), in the settings and
 * on its page in the reader (D370): what is said before the browser has its
 * answer, and what goes out - nothing - while a field is empty. With a copy on
 * the reader's own server, in the package as it is shipped; what Dropbox adds
 * is in `cloud-press-dropbox.test.js`.
 */

const WAITING = "Waiting for your consent in the browser's window...";
const CONNECTING = "Connecting...";

const FULL = { "cloud-address": "https://dav.example.com/home", "cloud-user": "anna", "cloud-password": "secret", "cloud-device": "mac" };
beforeEach(freshPage);

/**
 * What a reader with a server of their own types, after the answer that the
 * copy goes there: the form's first question, where the package has one.
 *
 * @param {Record<string, string>} values
 */
const type = (values) => {
  if (dropboxOffered() && "cloud-address" in values) at("cloud-kind-webdav").dispatchEvent(new Event("change"));
  fill(values);
};

describe("the form that connects a folder (D365)", () => {
  it("is not on the page while a connection is checked, and nothing is said in it (D376)", async () => {
    click("cloud-setup");
    await settle();
    heard.given = true;
    heard.server = empty();
    type(FULL);
    submit("press");
    await settle();
    await settle();
    heard.server = () => new Response(null, { status: 401 });
    click("cloud-check");
    await settle();
    assert.deepEqual([line(), faults(), at("cloud-form").hidden], ["The server did not accept this user name or password.", {}, true]);
    click("cloud-disconnect");
    click("cloud-disconnect");
    await settle();
    delete stored["cloudCopy"];
    delete stored["config"];
  });

  it("is about the reader's own server alone while the package has no key of a Dropbox app (D373)", async (test) => {
    const { key } = DROPBOX_APP;
    test.after(() => void (DROPBOX_APP.key = key));
    DROPBOX_APP.key = "";
    sessionStorage.setItem("reread:dropbox-sign-in", JSON.stringify({ verifier: "v", device: "d", at: Date.now() }));
    const again = await reload();
    assert.equal(at("cloud-form").hidden, true, "a sign-in at Dropbox is gone on with");
    sessionStorage.clear();
    click("cloud-setup");
    await settle();
    assert.equal(focused(), "cloud-address");
    assert.deepEqual(["cloud-kind", "cloud-webdav", "cloud-dropbox", "cloud-device-row", "cloud-connect", "cloud-browser-asks"].map((id) => at(id).hidden), [true, false, true, false, false, false]);
    assert.equal(at("cloud-dropbox-link").attributes.has("href"), false);
    click("cloud-cancel");
    at("cloud-intro").textContent = "as the page has it";
    again.nameDropbox();
    assert.deepEqual([at("cloud-intro").textContent, at("cloud-intro").dataset["keywords"]], ["as the page has it", undefined]);
  });

  it("asks neither the browser nor the server while a required field is empty", async () => {
    click("cloud-setup");
    await settle();
    for (const id of Object.keys(FULL)) {
      type({ ...FULL, [id]: id === "cloud-password" ? "" : "  " });
      page.activeElement = null;
      submit("enter");
      await settle();
      assert.deepEqual([focused(), line(), faults()], [id, "", {}], "Enter on the way through the form is told off, or goes nowhere");
      page.activeElement = null;
      heard.brought = [];
      submit("press");
      await settle();
      const sentence = id === "cloud-device" ? "Enter the name of this device." : "Fill in this field.";
      // At the field itself (D376), and nothing under the card.
      assert.deepEqual([focused(), faults(), line()], [id, { [id]: sentence }, ""]);
      assert.deepEqual(heard.brought, [`${id}||nearest`]);
      at("cloud-form").dispatchEvent(new Event("input"));
      assert.deepEqual(faults(), {});
    }
    assert.deepEqual([heard.asked, heard.requests], [0, []]);
    // Each of several, and the focus in the first; a password may be made of spaces.
    type({ ...FULL, "cloud-user": "", "cloud-device": "" });
    submit("press");
    await settle();
    assert.deepEqual([focused(), faults()], ["cloud-user", { "cloud-user": "Fill in this field.", "cloud-device": "Enter the name of this device." }]);
    type({ ...FULL, "cloud-password": "  " });
    submit("press");
    assert.deepEqual([heard.asked, faults()], [1, {}]);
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
    assert.deepEqual([line(), faults(), focused()], ["", { "cloud-password": "The server did not accept this user name or password." }, "cloud-password"]);
    // The verdict on what stood there goes with the first letter of what replaces it.
    at("cloud-form").dispatchEvent(new Event("input"));
    assert.deepEqual(faults(), {});
  });

  it("says at the address what an address can put right, and under the card what no field can (D376)", async () => {
    heard.given = true;
    for (const [status, at_, text] of /** @type {[number, string, RegExp][]} */ ([[404, "cloud-address", /no such folder/], [403, "", /does not let this user write/], [500, "", /./]])) {
      heard.server = () => new Response(null, { status });
      type(FULL);
      submit("press");
      await settle();
      if (status === 500) await new Promise((resolve) => setTimeout(resolve, 1100));
      await settle();
      const said = faults();
      assert.deepEqual(Object.keys(said), at_ === "" ? [] : [at_], String(status));
      assert.match(at_ === "" ? line() : (said[at_] ?? ""), text);
      assert.equal(line() === "", at_ !== "");
    }
    type({ ...FULL, "cloud-address": "http://dav.example.com" });
    submit("press");
    await settle();
    assert.deepEqual([faults(), line(), focused()], [{ "cloud-address": "This is not a folder address: it has to begin with https://." }, "", "cloud-address"]);
    at("cloud-form").dispatchEvent(new Event("input"));
  });

  it("speaks of the browser's question only while the browser has one to ask (D376)", async () => {
    for (const given of [false, true]) {
      heard.given = given;
      click("cloud-cancel");
      click("cloud-setup");
      await settle();
      type(FULL);
      assert.equal(at("cloud-browser-asks").hidden, given, String(given));
    }
    heard.given = false;
    click("cloud-cancel");
    click("cloud-setup");
    await settle();
    type(FULL);
    submit("press");
    await settle();
    assert.equal(at("cloud-browser-asks").hidden, false);
    heard.answer(true);
    await settle();
    assert.equal(at("cloud-browser-asks").hidden, true, "a question that has been answered is announced again");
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
  it("tell a device with another code to enter the right one, and speak of a copy only where there is one (D375)", () => {
    const end = ' Nothing was sent. The connection is in the settings, under Data and copies: "Change the connection".';
    const said = (/** @type {string} */ foreign) => list.sendingSaid(/** @type {any} */ ({ foreign }), "webdav");
    assert.deepEqual(said("claimed"), { text: `Another device is already connected to this folder. Enter the code of the copy, which that device shows in its settings, under "Show code".${end}`, tone: "error" });
    assert.deepEqual(said("other"), { text: `There is already a copy in this folder. Enter its code: the device that made it shows it in its settings, under "Show code".${end}`, tone: "error" });
  });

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

describe("the page of the copy and its doors (D370, D383)", () => {
  /** What stands: the page, the menu's row, and on the page the two sentences about grey buttons. */
  const standing = () =>
    ["cloud-copy", "nav-cloud", ...(at("cloud-copy").hidden ? [] : ["cloud-none", "cloud-waits"])].filter((id) => !at(id).hidden);
  /** The list's two doors: whether they stand, the glyph, the glyph's name. */
  const doors = () => {
    const door = at("library-cloud-door");
    assert.equal(door.title, door.attributes.get("aria-label"), "the cloud is named twice, differently");
    return [!door.hidden, door.dataset["cloud"], door.title, !at("library-cloud").hidden];
  };
  const ON = [true, "on", "Sync through your cloud", true];
  const OFF = [true, "off", "Sync through your cloud: not set up", true];
  const held = () => [at("cloud-send").disabled, at("cloud-receive").disabled];
  const mark = () => /** @type {any} */ (stored["cloudCopy"]);
  const connect = async (/** @type {boolean} */ connected) => {
    await globals.browser.storage.local.set({ cloudCopy: { ...mark(), connected } });
    await settle();
  };

  it("has its row in the menu and the list's two doors on every device, and a cloud that says which it is without a reload (D408)", async () => {
    const shown = reading();
    shown.follow({ here: false, busy: false });
    await connect(false);
    assert.deepEqual([standing(), doors()], [["nav-cloud"], OFF]);
    assert.equal(asks.known.at(-1), false);
    await connect(true);
    assert.equal(asks.known.at(-1), true);
    assert.deepEqual([standing(), doors()], [["nav-cloud"], ON], "a connection made in the settings waits for a reload");
    shown.follow({ here: true, busy: false });
    assert.deepEqual([standing(), held()], [["cloud-copy"], [false, false]], "the menu lists the page it stands in");
    // Another key of the storage asks for nothing.
    stored["cloudCopy"] = { ...mark(), connected: false };
    heard.changed({ config: {} }, "local");
    heard.changed({ cloudCopy: {} }, "session");
    await settle();
    assert.deepEqual([standing(), doors()], [["cloud-copy"], ON]);
    await connect(true);
  });

  it("says at its top what it is connected to, off this device alone, and nothing it is connected with (D405)", async () => {
    const shown = reading();
    await connect(true);
    heard.requests.length = 0;
    shown.follow({ here: true, busy: false });
    await shown.refresh();
    const frame = () => [at("cloud-connection").hidden, at("cloud-connection-where").hidden, at("cloud-connection-where").textContent, at("cloud-none").hidden];
    assert.deepEqual(frame(), [false, false, "Connected to https://dav.example.com/home/ as anna.", true]);
    assert.deepEqual(heard.requests, [], "the page asks the server to say where it is");
    await connect(false);
    assert.deepEqual(frame(), [false, true, "", false], "the frame names a connection that is gone, or leaves without the way to make one");
    await connect(true);
    assert.deepEqual(frame(), [false, false, "Connected to https://dav.example.com/home/ as anna.", true]);
  });

  it("stands whole without a connection, with nothing to press but the way to set one up (D408)", async () => {
    const shown = reading();
    await connect(true);
    await globals.browser.storage.local.set({ cloudAuto: { send: true, receive: true }, cloudCopy: { ...mark(), sentAt: 1, receivedAt: 1 } });
    shown.follow({ here: true, busy: false });
    await settle();
    const press = () => [at("cloud-connection").dataset["cloud"], at("cloud-settings").textContent];
    const auto = () => ["cloud-auto-send", "cloud-auto-receive"].map((id) => [at(id).checked, at(id).disabled]);
    const days = () => [at("cloud-last-sent").hidden, at("cloud-last-received").hidden];
    assert.deepEqual([press(), auto(), days()], [["on", "Sync settings"], [[true, false], [true, false]], [false, false]]);
    await connect(false);
    assert.deepEqual([standing(), held()], [["cloud-copy", "cloud-none"], [true, true]]);
    assert.deepEqual([press(), auto()], [["off", "Set up sync"], [[false, true], [false, true]]]);
    assert.deepEqual(days(), [true, true], "it says when a copy was sent to no cloud");
    assert.match(at("cloud-none").textContent, /^This device is not connected to any cloud\. To send and download, connect it to your Dropbox or another cloud with WebDAV/);
    await globals.browser.storage.local.set({ cloudAuto: {} });
    await connect(true);
  });

  it("says why its buttons are grey: no connection, or a file being written or read in the list", async () => {
    const shown = reading();
    await connect(false);
    assert.deepEqual([standing(), held()], [["cloud-copy", "cloud-none"], [true, true]]);
    await connect(true);
    shown.follow({ here: true, busy: true });
    assert.deepEqual([standing(), held()], [["cloud-copy", "cloud-waits"], [true, true]]);
    heard.asked = 0;
    click("cloud-send");
    assert.equal(heard.asked, 0);
    shown.follow({ here: true, busy: false });
    assert.deepEqual([standing(), held()], [["cloud-copy"], [false, false]]);
  });

  it("has no doors in a private window", async () => {
    const shown = reading();
    shown.follow({ here: false, busy: false });
    globals.browser.extension = { inIncognitoContext: true };
    asks.known.length = 0;
    await shown.refresh();
    assert.deepEqual(asks.known, [], "a private window offers a sync it cannot have (D381)");
    const here = [standing().includes("nav-cloud"), !at("library-cloud-door").hidden, !at("library-cloud").hidden];
    delete globals.browser.extension;
    await shown.refresh();
    assert.deepEqual(here, [false, false, false]);
    assert.deepEqual(doors(), ON);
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

  it("says how a press ended until the page is left, and not again when the reader is back (D396)", async () => {
    await join([]);
    const shown = reading();
    const away = [{ here: false, busy: false }, { here: true, covered: true, busy: false }];
    for (const elsewhere of away) {
      shown.follow({ here: true, busy: false });
      for (const fails of [false, true]) {
        asks.gather = async () => {
          if (fails) throw new Error("no library");
          return EMPTY;
        };
        click("cloud-send");
        await settle();
        await settle();
        assert.match(line(), fails ? /\S/ : /^Sent/);
        // A file written here repaints the page, and is no step away from it.
        shown.follow({ here: true, busy: true });
        shown.follow({ here: true, busy: false });
        assert.notEqual(line(), "", "the report goes under the reader's eyes");
        const days = at("cloud-last-sent").textContent;
        shown.follow(elsewhere);
        shown.follow({ here: true, busy: false });
        assert.deepEqual([line(), at("cloud-status").dataset["tone"]], ["", undefined], "an old report reads as news");
        assert.equal(at("cloud-last-sent").textContent, days);
        assert.notEqual(days, "");
      }
    }
  });

  it("keeps the report of a press that ended while the reader was elsewhere, until they have seen it (D396)", async () => {
    for (const elsewhere of [{ here: false, busy: false }, { here: true, covered: true, busy: false }]) {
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
      shown.follow(elsewhere);
      go();
      await settle();
      await settle();
      // From one place elsewhere to another.
      shown.follow({ here: false, busy: false });
      shown.follow({ here: true, covered: true, busy: false });
      shown.follow({ here: true, busy: false });
      assert.match(line(), /^Sent/, "the report was gone before anybody saw it");
      shown.follow({ here: false, busy: false });
      assert.equal(line(), "");
    }
  });

  it("sends nothing more once the connection has ended in another tab, and leaves no day behind (D392)", async () => {
    // Before anything is sent, and with this device's state arriving in the folder at that very moment.
    for (const [change, held] of /** @type {const} */ ([[{ connected: false }, "PROPFIND"], [{ connected: false }, "PUT"], [{ since: 1 }, "PROPFIND"], [{ since: 2 }, "PUT"]])) {
      await join([]);
      reading().follow({ here: true, busy: false });
      asks.gather = async () => EMPTY;
      const serve = heard.server;
      /** @type {() => void} */
      let go = () => {};
      heard.server = (...asked) => (asked[0] === held ? new Promise((resolve) => (go = () => resolve(serve(...asked)))) : serve(...asked));
      click("cloud-send");
      await settle();
      assert.deepEqual([heard.requests.at(-1), heard.signals.at(-1)?.aborted], [held, false], "nothing is on its way");
      const sent = heard.requests.length;
      // What `forgetConnection` writes, and then `keepConnection` of another folder.
      await globals.browser.storage.local.set({ cloudCopy: { ...mark(), ...change, sentAt: null, left: 0, receivedAt: null } });
      assert.equal(heard.signals.at(-1)?.aborted, true, "the request on its way was not ended");
      heard.server = serve;
      go();
      await settle();
      await settle();
      assert.equal(heard.requests.length, sent, "a device that is not connected goes on sending");
      assert.equal(mark().sentAt, null, "the day of a sending stands beside no connection, or another folder's");
      assert.deepEqual([at("cloud-progress").hidden, at("cloud-none").hidden], [true, !("connected" in change)]);
    }
  });

  it("goes on when a day is written down, by itself or by another tab (D392)", async () => {
    await join([]);
    reading().follow({ here: true, busy: false });
    /** @type {() => void} */
    let go = () => {};
    asks.gather = async () => {
      await new Promise((resolve) => (go = () => resolve(undefined)));
      return EMPTY;
    };
    click("cloud-send");
    await settle();
    await globals.browser.storage.local.set({ cloudCopy: { ...mark(), receivedAt: NOW } });
    await globals.browser.storage.local.set({ config: { deviceName: "mac" } });
    go();
    await settle();
    await settle();
    assert.match(line(), /Sent/);
    assert.ok(mark().sentAt > 0);
  });

  it("brings the answer to a press into the window, once, with the page settled around it (D373)", async () => {
    await join([]);
    const shown = reading();
    shown.follow({ here: true, busy: false });
    asks.gather = async () => EMPTY;
    const status = at("cloud-status");
    /** What the page is like when it is moved. @type {unknown[]} */
    const brought = [];
    status.scrollIntoView = (/** @type {{ block?: string }} */ { block }) => void brought.push([line(), block, at("cloud-progress").hidden, held()[0], at("cloud-last-sent").textContent]);
    at("cloud-last-sent").textContent = "";
    try {
      click("cloud-send");
      await settle();
      await settle();
      assert.match(line(), /^Sent/);
      const day = at("cloud-last-sent").textContent;
      assert.match(day, /^Last sent from this device/);
      assert.deepEqual(brought, [[line(), "nearest", true, false, day]], "the page is moved before it stands still");
      // The browser's own question, and the answer to it.
      heard.given = false;
      brought.length = 0;
      click("cloud-send");
      await settle();
      assert.deepEqual(brought, [[WAITING, "nearest", true, true, day]]);
      heard.answer(false);
      await settle();
      assert.deepEqual(brought.slice(1), [[line(), "nearest", true, false, day]]);
    } finally {
      heard.given = true;
      Reflect.deleteProperty(status, "scrollIntoView");
    }
  });

  it("brings the bar with Stop into the window once, when a sending starts (D373)", async () => {
    await join([]);
    const shown = reading();
    shown.follow({ here: true, busy: false });
    const urls = ["one", "two"].map((name) => `https://example.org/${name}`);
    const articles = urls.map((url, n) => ({ url, hostname: "example.org", title: `T${n}`, savedAt: 1, readAt: null, words: 1 }));
    asks.gather = async () => /** @type {any} */ ({ ...EMPTY, articles });
    for (const meta of articles) rows.set(meta.url, { ...meta, id: meta.url, content: "<p>text</p>", dir: null, lang: "en" });
    const answer = heard.server;
    const bar = at("cloud-progress");
    /** What the page is like when it is moved. @type {unknown[]} */
    const brought = [];
    bar.scrollIntoView = (/** @type {{ block?: string }} */ { block }) => void brought.push([bar.hidden, at("cloud-stage").textContent, block, at("cloud-send").textContent]);
    /** @type {Set<string>} */
    const stages = new Set();
    heard.server = (method, url, init) => {
      stages.add(at("cloud-stage").textContent);
      return answer(method, url, init);
    };
    try {
      click("cloud-send");
      await settle();
      await settle();
      assert.match(line(), /^Sent/);
      assert.ok(stages.size > 2, "the line under the bar has not changed, so nothing is told by this test");
      assert.deepEqual(brought, [[false, CONNECTING, "nearest", "Sending..."]], "the page is moved before the bar is there, or again with the next file");
      // Allowed in the browser's window, with the reader at the list by then, and back while it goes on.
      heard.given = false;
      brought.length = 0;
      click("cloud-send");
      await settle();
      assert.deepEqual(brought, [], "a bar that is not there is brought");
      shown.follow({ here: false, busy: false });
      /** @type {() => void} */
      let go = () => {};
      asks.gather = async () => {
        await new Promise((resolve) => (go = () => resolve(undefined)));
        return EMPTY;
      };
      heard.answer(true);
      await settle();
      assert.equal(bar.hidden, false);
      shown.follow({ here: true, busy: false });
      go();
      await settle();
      await settle();
      assert.deepEqual([bar.hidden, brought], [true, []]);
    } finally {
      heard.given = true;
      Reflect.deleteProperty(bar, "scrollIntoView");
      for (const url of urls) rows.delete(url);
    }
  });

  it("brings the bar again for Download in the frame, and not for the next device's copy (D373)", async () => {
    await join([{ name: "boox" }, { name: "phone" }]);
    const shown = reading();
    shown.follow({ here: true, busy: false });
    const bar = at("cloud-progress");
    let brought = 0;
    bar.scrollIntoView = () => {
      assert.equal(bar.hidden, false);
      brought += 1;
    };
    /** @type {import("../src/reader/cloud-receive.js").Turn[]} */
    const turns = [];
    /** @type {(ending: import("../src/reader/cloud-receive.js").Ending) => void} */
    let decide = () => {};
    asks.offer = (_copy, turn) => {
      turns.push(turn);
      turn.waiting();
      return new Promise((resolve) => (decide = resolve));
    };
    try {
      click("cloud-receive");
      await settle();
      await settle();
      assert.deepEqual([turns.length, bar.hidden, brought], [1, true, 1], "the press itself is not answered in sight");
      turns[0]?.working();
      assert.deepEqual([bar.hidden, brought], [false, 2], "Download in the frame leaves Stop under the edge");
      turns[0]?.show(0.5, "Document 1 of 1: T0");
      decide({ end: "written", text: "Added 1 article.", whole: true, last: false });
      await settle();
      await settle();
      assert.deepEqual([turns.length, brought], [2, 2]);
      decide({ end: "cancelled" });
      await settle();
      await settle();
      assert.deepEqual([turns.length, brought], [3, 2], "the page is moved for a copy that is only being read");
      // The third is pressed, and the reader has gone to the list by the time the bar is up.
      shown.follow({ here: false, busy: false });
      turns[2]?.working();
      shown.follow({ here: true, busy: false });
      decide({ end: "written", text: "Added 1 article.", whole: true, last: false });
      await settle();
      await settle();
      assert.deepEqual([at("cloud-receive").disabled, brought], [false, 2]);
    } finally {
      Reflect.deleteProperty(bar, "scrollIntoView");
    }
  });

  it("moves nothing while the reader is in a document or at the list, on the way back, or with nothing to say (D373)", async () => {
    await join([{ name: "boox" }]);
    const shown = reading();
    shown.follow({ here: true, busy: false });
    heard.brought = [];
    /** @type {(ending: import("../src/reader/cloud-receive.js").Ending) => void} */
    let decide = () => {};
    asks.offer = (_copy, turn) => {
      turn.waiting();
      return new Promise((resolve) => (decide = resolve));
    };
    const until = async () => {
      await settle();
      await settle();
    };
    const press = async () => {
      click("cloud-receive");
      await until();
      assert.deepEqual(heard.brought.splice(0), ["cloud-progress||nearest"], "the bar alone answers a press that ends in a frame");
    };
    await press();
    // Said beside the second device's frame, which brings itself.
    decide({ end: "written", text: "Added 2 articles.", whole: true, last: false });
    await until();
    assert.deepEqual([line(), heard.brought], ["Added 2 articles.", []]);
    shown.follow({ here: false, busy: false });
    decide({ end: "cancelled" });
    await until();
    shown.follow({ here: true, busy: false });
    assert.deepEqual([line(), at("cloud-receive").disabled, heard.brought], ["Added 2 articles.", false, []]);
    // Every frame put aside on this page: there is no answer, and nothing to bring.
    await press();
    decide({ end: "cancelled" });
    await until();
    decide({ end: "cancelled" });
    await until();
    assert.deepEqual([line(), at("cloud-receive").disabled, heard.brought], ["", false, []]);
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
      (/** @type {string} */ method, /** @type {string} */ url, /** @type {RequestInit} */ init) =>
        method === "PUT" && puts++ > 0 ? new Promise((resolve) => held.push(() => resolve(answer(method, url, init)))) : answer(method, url, init)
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
      (/** @type {string} */ method, /** @type {string} */ url, /** @type {RequestInit} */ init) => new Promise((resolve) => held.push(() => resolve(answer(method, url, init))))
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
    /** @type {boolean[]} */
    const told = [];
    // Last here on purpose: a second page over the same elements.
    const fresh = list.armCloudCopy({
      gather: async () => EMPTY,
      nextPaint: async () => {},
      makeWay: () => {},
      offer: async () => ({ end: "cancelled" }),
      known: (connected) => void told.push(connected),
      came: () => {},
    });
    fresh.follow({ here: true, busy: false });
    assert.deepEqual([standing(), held()], [["cloud-copy"], [true, true]]);
    assert.deepEqual(told, [], "the reader was told before the device was asked");
    // The cloud keeps its place and shows neither glyph (D383).
    const [door, part] = [at("library-cloud-door"), at("library-cloud")];
    assert.deepEqual([door.hidden, "cloud" in door.dataset, part.hidden], [false, false, false], "a connected device starts with a cloud struck through");
    await settle();
    assert.deepEqual(told, [true]);
    assert.deepEqual([standing(), held()], [["cloud-copy"], [false, false]], "the page does not ask by itself");
    assert.deepEqual([door.hidden, door.dataset["cloud"], part.hidden], [false, "on", false]);
  });
});
