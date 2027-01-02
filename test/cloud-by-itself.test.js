import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, describe, it } from "node:test";

import { asSwitches, waitsForReader } from "../src/lib/cloud/by-itself.js";
import { forgetConnection, keepConnection } from "../src/lib/cloud/connection.js";
import { newDevice } from "../src/lib/cloud/layout.js";
import { NOTHING_YET, asCloudMark } from "../src/lib/cloud/mark.js";
import { momentSaid } from "../src/lib/cloud/words.js";
import { printOfState } from "../src/reader/cloud-contents.js";
import { EMPTY, asks, at, click, elements, freshPage, globals, heard, line, reading, rows, settle, stored } from "./cloud-fake-page.js";
import { NOW, folder } from "./cloud-folder.js";
import { bodyOf } from "./openings.js";

/**
 * What goes to the reader's cloud without a press (D406): nothing until the
 * switch is on, then one sending after a document is added and one on the
 * way back from a document to the list - and only with something new to send.
 */

const source = (/** @type {string} */ path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const KEY = new Uint8Array(32).fill(7);
const ACCOUNT = /** @type {const} */ ({ kind: "webdav", address: "https://dav.example.com/home/", user: "anna", password: "secret" });
const mark = () => /** @type {any} */ (stored["cloudCopy"]);
const on = () => asSwitches(stored["cloudAuto"]).send;

/** The two pages are one document here; each gets a switch of its own. */
let inSettings = /** @type {any} */ (null);
let inReader = /** @type {any} */ (null);
/** @type {ReturnType<typeof reading>} */
let shown;
/** What the reader has read by the next sending. */
let library = { ...EMPTY };
/** @type {ReturnType<typeof folder>} */
let cloud;

/** The folder's answers, as a WebDAV server writes them. */
function serve() {
  heard.server = async (method, url, init) => {
    const name = decodeURIComponent(url.split("/").pop() ?? "");
    if (method === "PUT") await cloud.storage.put(name, new Uint8Array(/** @type {any} */ (init.body)));
    if (method === "GET") return new Response(cloud.files.get(name)?.content ?? null, { status: 200 });
    if (method !== "PROPFIND") return new Response(null, { status: 201 });
    const files = [...cloud.files].map(([file, { content, modified }]) => `<d:response><d:href>/home/reread-copy/${file}</d:href><d:propstat><d:prop><d:getcontentlength>${content.length}</d:getcontentlength><d:getlastmodified>${new Date(modified).toUTCString()}</d:getlastmodified></d:prop></d:propstat></d:response>`);
    return new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${files.join("")}</d:multistatus>`, { status: 207 });
  };
}

/** A moment to send at, and the page standing still after it. */
const moment = async () => {
  heard.requests = [];
  shown.sendByItself();
  await settle();
  await settle();
  return heard.requests;
};
/** @param {object} value what another page of re/read writes down */
const write = async (value) => {
  await globals.browser.storage.local.set(value);
  await settle();
};
const trouble = () => (at("cloud-auto-trouble").hidden ? null : at("cloud-auto-trouble").textContent);

beforeEach(async () => {
  const connected = { device: newDevice(), connected: true, since: NOW, ...NOTHING_YET };
  // Before the page is wired for the first time: the settings find the device connected.
  rows.set("copy", { id: "copy", ...ACCOUNT, key: KEY });
  stored["cloudCopy"] = connected;
  await freshPage();
  if (inReader === null) {
    inSettings = at("cloud-auto-send");
    inReader = new inSettings.constructor("cloud-auto-send");
    elements.set("cloud-auto-send", inReader);
    shown = reading();
  }
  cloud = folder();
  library = { ...EMPTY };
  asks.gather = async () => library;
  heard.given = true;
  globals.navigator.onLine = true;
  delete globals.navigator.locks;
  serve();
  await write({ cloudCopy: connected, cloudAuto: { send: true } });
  shown.follow({ here: false, busy: false });
  // What the last test's press said waits for a reader to come and read it.
  at("cloud-status").textContent = "";
  await settle();
  heard.requests = [];
});

describe("the switch that sends without a press (D406)", () => {
  it("is off until it is turned on, in both places, and off sends nothing", async () => {
    delete stored["cloudAuto"];
    await shown.refresh();
    assert.deepEqual([on(), inReader.checked, inReader.disabled], [false, false, false]);
    assert.deepEqual(await moment(), []);
    for (const value of [undefined, null, {}, { send: 1 }, { send: "true" }, "send"]) assert.deepEqual(asSwitches(value), { send: false });
    for (const path of ["src/reader/reader.html", "src/options/options.html"]) {
      const box = (await source(path)).match(/<input type="checkbox" id="cloud-auto-send"[^>]*>/)?.[0] ?? "";
      assert.ok(box !== "" && !box.includes("checked") && box.includes('aria-describedby="cloud-auto-send-note"'), path);
    }
  });

  it("gets the browser's question first, and stays off without the consent", async () => {
    await write({ cloudAuto: { send: false } });
    heard.given = false;
    heard.asked = 0;
    inReader.checked = true;
    click("cloud-auto-send");
    assert.equal(heard.asked, 1, "the question is not the first thing the press does");
    await settle();
    assert.deepEqual([line(), on(), inReader.disabled], ["Waiting for your consent in the browser's window...", false, true]);
    heard.answer(false);
    await settle();
    assert.deepEqual([line(), on(), inReader.checked, inReader.disabled], ["Automatic sending was not turned on, because the browser did not get your consent.", false, false, false]);
    inReader.checked = true;
    click("cloud-auto-send");
    await settle();
    heard.answer(true);
    await settle();
    assert.deepEqual([line(), on(), inReader.checked], ["", true, true]);
    assert.deepEqual(heard.requests, [], "the switch itself has sent something");
  });

  it("is one switch on both pages", async () => {
    assert.deepEqual([inSettings.checked, inReader.checked], [true, true]);
    inReader.checked = false;
    click("cloud-auto-send");
    await settle();
    assert.deepEqual([on(), inSettings.checked, inReader.checked], [false, false, false]);
    inSettings.checked = true;
    inSettings.dispatchEvent(new Event("click"));
    await settle();
    assert.deepEqual([on(), inSettings.checked, inReader.checked], [true, true, true]);
  });

  it("cannot be pressed without a connection, and goes off with it", async () => {
    await forgetConnection();
    await settle();
    assert.deepEqual([on(), inReader.checked, inReader.disabled], [false, false, true]);
    assert.deepEqual(await moment(), []);
  });

  it("stays on when the same folder is connected anew, and goes off for another", async () => {
    await write({ cloudCopy: { ...mark(), trouble: { act: "send", at: NOW, fault: "denied", kind: "webdav" } } });
    await keepConnection({ account: { ...ACCOUNT, password: "new" }, key: KEY });
    await settle();
    assert.deepEqual([on(), mark().trouble, mark().since], [true, null, NOW], "the same folder is another one, or the old trouble stands");
    await keepConnection({ account: { ...ACCOUNT, address: "https://dav.example.com/other/" }, key: KEY });
    await settle();
    assert.equal(on(), false, "the switch sends to a folder it was not turned on for");
    assert.notEqual(mark().since, NOW);
  });
});

describe("a sending that begins by itself (D406)", () => {
  it("sends what Send sends, writes down the day, and says nothing", async () => {
    const asked = await moment();
    assert.ok(asked.includes("PUT"), asked.join());
    assert.ok(mark().sentAt > 0);
    assert.deepEqual([line(), trouble(), at("cloud-progress").hidden, at("cloud-send").disabled], ["", null, true, false]);
  });

  it("asks the server nothing while there is nothing new to send", async () => {
    await moment();
    const { sentAt } = mark();
    assert.deepEqual(await moment(), []);
    assert.equal(mark().sentAt, sentAt);
    library = { ...EMPTY, positions: new Map([["https://example.com/a", { docId: "https://example.com/a", segmentIndex: 0, blockIndex: 3, updatedAt: NOW }]]) };
    library.articles = /** @type {any} */ ([{ url: "https://example.com/a", title: "A", savedAt: NOW, charCount: 5, hostname: "example.com" }]);
    assert.ok((await moment()).includes("PUT"), "a place moved is not news");
  });

  it("goes on with what the last one left, though nothing is new", async () => {
    await moment();
    await write({ cloudCopy: { ...mark(), left: 2 } });
    assert.ok((await moment()).includes("PUT"));
    assert.equal(mark().left, 0);
  });

  it("follows a press the same way: what has just been sent by hand is not sent again", async () => {
    click("cloud-send");
    await settle();
    await settle();
    assert.match(line(), /^Sent/);
    assert.deepEqual(await moment(), []);
  });

  it("does not begin with no network, in a private window, or without a connection", async () => {
    globals.navigator.onLine = false;
    assert.deepEqual(await moment(), []);
    globals.navigator.onLine = true;
    globals.browser.extension = { inIncognitoContext: true };
    const secret = await moment();
    delete globals.browser.extension;
    assert.deepEqual(secret, []);
    await write({ cloudCopy: { ...mark(), connected: false } });
    assert.deepEqual(await moment(), []);
    assert.equal(mark().trouble, null, "no network is called a fault");
  });

  it("waits for a file being written or read, and for a press under way", async () => {
    shown.follow({ here: false, busy: true });
    assert.deepEqual(await moment(), []);
    shown.follow({ here: false, busy: false });
    await settle();
    await settle();
    assert.ok(heard.requests.includes("PUT"), "the moment is lost");
    /** @type {() => void} */
    let go = () => {};
    asks.gather = async () => {
      await new Promise((resolve) => (go = () => resolve(undefined)));
      return library;
    };
    click("cloud-send");
    await settle();
    heard.requests = [];
    shown.sendByItself();
    await settle();
    library = { ...EMPTY, device: "another name" };
    asks.gather = async () => library;
    go();
    await settle();
    await settle();
    await settle();
    assert.deepEqual(heard.requests.filter((method) => method === "PUT").length, 1, "the same thing goes twice");
  });

  it("gives way to another tab that is sending, and a press does not", async () => {
    /** @type {unknown[]} */
    const held = [];
    globals.navigator.locks = {
      request: async (/** @type {string} */ name, /** @type {object} */ how, /** @type {(lock: unknown) => Promise<void>} */ work) => {
        held.push([name, how]);
        return work(null);
      },
    };
    assert.deepEqual(await moment(), []);
    assert.deepEqual(held, [["reread-cloud-round", { ifAvailable: true }]]);
    click("cloud-send");
    await settle();
    await settle();
    assert.ok(heard.requests.includes("PUT"));
  });

  it("ends when the switch is turned off, and is stopped by Stop like any other", async () => {
    for (const end of [() => write({ cloudAuto: { send: false } }), async () => void click("cloud-stop")]) {
      await write({ cloudAuto: { send: true }, cloudCopy: { ...mark(), print: null } });
      // A server that does not answer; the browser ends the request itself.
      heard.server = (_method, _url, { signal }) => new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
      heard.requests = [];
      shown.sendByItself();
      await settle();
      assert.deepEqual([at("cloud-progress").hidden, at("cloud-send").textContent, heard.signals.at(-1)?.aborted], [false, "Sending...", false]);
      await end();
      assert.equal(heard.signals.at(-1)?.aborted, true);
      await settle();
      assert.deepEqual([at("cloud-progress").hidden, line(), trouble(), mark().trouble], [true, "", null, null], "the reader's own hand is called a fault");
    }
  });
});

describe("an automatic sending that went wrong (D406)", () => {
  it("leaves a press alone when the switch is turned off in the middle of it", async () => {
    heard.server = (_method, _url, { signal }) => new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
    click("cloud-send");
    await settle();
    await write({ cloudAuto: { send: false } });
    assert.equal(heard.signals.at(-1)?.aborted, false, "what the reader pressed is ended by another thing");
    click("cloud-stop");
    await settle();
    await settle();
  });

  it("is no trouble when the network went away in the middle", async () => {
    heard.server = () => {
      globals.navigator.onLine = false;
      throw new TypeError("no network");
    };
    assert.equal((await moment()).length, 1);
    assert.deepEqual([mark().trouble, trouble()], [null, null]);
    globals.navigator.onLine = true;
    heard.server = () => {
      throw new TypeError("no such server");
    };
    await moment();
    assert.equal(mark().trouble.fault, "unreachable", "a server that is gone is not told of");
  });

  it("does not send a file again that the server has refused for its size, until Send is pressed", async () => {
    const url = "https://example.org/large";
    const row = { url, hostname: "example.org", title: "Large", savedAt: 1, readAt: null, words: 1 };
    library = /** @type {any} */ ({ ...EMPTY, articles: [row] });
    rows.set(url, { ...row, id: url, content: "<p>text</p>", dir: null, lang: "en" });
    const answer = heard.server;
    // The state is taken, and the one text after it is too large.
    let puts = 0;
    heard.server = (method, at_, init) => (method === "PUT" && (puts += 1) % 2 === 0 ? new Response(null, { status: 413 }) : answer(method, at_, init));
    await moment();
    assert.deepEqual([puts, mark().left, mark().trouble.fault], [2, 1, "large"]);
    assert.deepEqual(await moment(), [], "the server is asked for nothing new");
    library = { ...library, device: "renamed" };
    await moment();
    assert.deepEqual([puts, mark().left, mark().trouble.fault], [3, 1, "large"], "the file goes again and again");
    puts = 0;
    click("cloud-send");
    await settle();
    await settle();
    assert.equal(puts, 2, "a press does not try it");
    rows.delete(url);
  });

  it("says so under the switch, and after a refused password waits for the reader", async () => {
    heard.server = () => new Response(null, { status: 401 });
    assert.equal((await moment()).length, 1);
    const { at: when } = mark().trouble;
    const SAID = `Automatic sending did not succeed (${momentSaid(when)}). The server did not accept this user name or password. re/read will not try again by itself until "Send" succeeds or you change the connection in the settings.`;
    assert.deepEqual([trouble(), line()], [SAID, ""]);
    assert.deepEqual(await moment(), [], "the password is tried again and again");
    serve();
    assert.deepEqual(await moment(), []);
    click("cloud-send");
    await settle();
    await settle();
    assert.deepEqual([trouble(), mark().trouble], [null, null]);
  });

  it("goes on trying after what may pass by itself, and forgets it at the next success", async () => {
    heard.server = () => new Response(null, { status: 507 });
    await moment();
    assert.match(trouble() ?? "", /^Automatic sending did not succeed \(.+\)\. .+[^.]\.$/);
    assert.doesNotMatch(trouble() ?? "", /will not try again/);
    serve();
    assert.ok((await moment()).includes("PUT"));
    assert.equal(trouble(), null);
  });

  it("tries anew when it is turned off and on, and says nothing while it is off", async () => {
    heard.server = () => new Response(null, { status: 401 });
    await moment();
    inReader.checked = false;
    click("cloud-auto-send");
    await settle();
    assert.equal(trouble(), null);
    inReader.checked = true;
    click("cloud-auto-send");
    await settle();
    assert.deepEqual([mark().trouble, (await moment()).length], [null, 1]);
  });

  it("says once that the browser's consent was taken back, and sends nothing", async () => {
    heard.given = false;
    assert.deepEqual(await moment(), []);
    assert.match(trouble() ?? "", /Nothing was sent, because the browser did not get your consent\.$/);
    const first = mark().trouble;
    await moment();
    assert.deepEqual([mark().trouble, heard.asked], [first, 0], "the browser's question comes up with no press");
    heard.given = true;
    assert.ok((await moment()).includes("PUT"));
  });

  it("waits for the reader only where the reader has something to put right", () => {
    const wrong = (/** @type {string} */ fault) => waitsForReader({ act: "send", at: NOW, fault, kind: "webdav" });
    assert.deepEqual(["denied", "other", "claimed"].map(wrong), [true, true, true]);
    assert.deepEqual(["unreachable", "busy", "full", "large", "unexpected", "newer", "damaged", "consent", "forbidden"].map(wrong), Array(9).fill(false));
    assert.equal(waitsForReader(null), false);
  });

  it("reads back what was written down, and nothing else", () => {
    const device = newDevice();
    const kept = { act: /** @type {const} */ ("send"), at: NOW, fault: "denied", kind: /** @type {const} */ ("dropbox") };
    assert.deepEqual(asCloudMark({ device, connected: true, trouble: kept, print: "x", since: 3 }), { device, connected: true, ...NOTHING_YET, since: 3, print: "x", trouble: kept });
    for (const value of [null, "denied", {}, { ...kept, act: "other" }, { ...kept, at: 0 }, { ...kept, fault: 5 }]) assert.equal(asCloudMark({ device, trouble: value })?.trouble, null);
  });
});

describe("the moments a sending may begin at (D406)", () => {
  it("are a document added and the way back from one to the list, and none of them a download", async () => {
    const reader = await source("src/reader/reader.js");
    const calls = reader.split("cloudCopy.sendByItself()").length - 1;
    assert.equal(calls, 5, "a moment nobody was told of");
    assert.match(bodyOf(reader, "saveShownLive"), /await putArticle\(record\);\s*cloudCopy\.sendByItself\(\);/);
    assert.match(bodyOf(reader, "runImport"), /setImportBusy\(false\);\s*\}\s*cloudCopy\.sendByItself\(\);\s*\}\s*$/);
    assert.match(bodyOf(reader, "runBackup"), /if \(cloud === undefined\) cloudCopy\.sendByItself\(\);\s*\}\s*$/, "what a download brought is sent back");
    assert.match(bodyOf(reader, "leaveDocView"), /^\{?\s*epoch \+= 1;\s*if \(shown !== null\) documentLeft = true;/);
    assert.match(bodyOf(reader, "showLibrary"), /if \(documentLeft && document\.body\.dataset\["view"\] === "list"\) \{\s*documentLeft = false;\s*cloudCopy\.sendByItself\(\);\s*\}\s*\}\s*$/);
  });

  it("are promised in the guide and the privacy policy", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /\*\*Sending automatically\.\*\* [^\n]*It is off until you turn it on\. With it on, re\/read sends what \*\*Send\*\* sends at two moments: after you add a document \(a saved page, or an imported book or file\), and when you go back from a document to the reading list\. It connects only if something has changed since the last sending\./);
    assert.match(guide, /re\/read does not try again by itself until \*\*Send\*\* succeeds or you change the connection\./);
    assert.match(await source("PRIVACY.md"), /then it also sends after you add a document, and when you go back from a document to the reading list, if anything has changed since the last sending\. Nothing is sent on a schedule, or while re\/read is closed\./);
  });
});

describe("the code of a state (D406)", () => {
  it("is the same for the same library at another moment, and another for any change", async () => {
    const before = await printOfState(EMPTY, []);
    assert.match(before, /^[0-9a-f]{64}$/);
    assert.equal(await printOfState({ ...EMPTY, now: NOW + 5 }, []), before);
    assert.notEqual(await printOfState({ ...EMPTY, device: "x" }, []), before);
    assert.notEqual(await printOfState({ ...EMPTY, removed: [{ key: "a".repeat(64), kind: "article", at: NOW }] }, []), before);
  });
});
