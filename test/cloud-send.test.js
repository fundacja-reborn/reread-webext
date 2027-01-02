import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asConnection } from "../src/lib/cloud/connection.js";
import { joinFolder } from "../src/lib/cloud/join.js";
import { keysOf, newKey } from "../src/lib/cloud/key.js";
import { UNCLAIMED_KEPT_MS, contentName, getCodeCheck, getContent, getState, newDevice, putState, stateName } from "../src/lib/cloud/layout.js";
import { NOTHING_YET, asCloudMark, changeCloudMark } from "../src/lib/cloud/mark.js";
import { sendCopy } from "../src/lib/cloud/send.js";
import { DOCUMENTS_ENTRY, contentsNamed, contentsOf, stateEntries } from "../src/lib/cloud/state.js";
import { StorageError, StorageFault, patienceFor } from "../src/lib/cloud/storage.js";
import { articleEntries, bookEntries, namedInState, packed } from "../src/reader/cloud-contents.js";
import { NOW, describeFolders, folder } from "./cloud-folder.js";

/**
 * One sending (D364), against a folder in memory: what goes first, what is
 * left for the next time, and what may be deleted.
 */

const fflate = await import(new URL("../vendor/fflate/browser.js", import.meta.url).href);
const KEY = new Uint8Array(32).fill(9);
const KEYS = await keysOf(KEY);
/** @param {string} text */
const bytes = (text) => new Uint8Array(new TextEncoder().encode(text));

/** @param {string} url @param {object} [more] */
const article = (url, more = {}) => /** @type {any} */ ({ url, title: `On ${url}`, hostname: "example.com", savedAt: 5, words: 100, ...more });
/** @param {string} id @param {object} [more] */
const book = (id, more = {}) => /** @type {any} */ ({ id, title: "A Book", author: "Somebody", lang: "en", addedAt: 7, segmentCount: 3, totalChars: 900, cut: 2, ...more });

/** @param {{ articles?: any[], books?: any[] }} [held] @returns {import("../src/lib/cloud/state.js").Library} */
const library = ({ articles = [], books = [] } = {}) => ({
  app: "0",
  now: NOW,
  device: "mac",
  articles,
  books,
  positions: new Map(),
  phrases: [],
  highlights: [],
  removed: [],
});

/** @param {import("../src/lib/cloud/state.js").Library} held */
const stateOf = async (held) => packed(stateEntries(held, await contentsOf(KEYS, held)), fflate);

/**
 * @param {ReturnType<typeof folder>} at
 * @param {string} device
 * @param {import("../src/lib/cloud/state.js").Library} held
 * @param {Partial<Parameters<typeof sendCopy>[0]>} [more]
 */
const send = async (at, device, held, more = {}) =>
  sendCopy({
    storage: at.storage,
    key: KEY,
    device,
    state: await stateOf(held),
    contents: await contentsOf(KEYS, held),
    read: async (content) => bytes(`the ${content.kind} of ${content.row.title}`),
    named: (state) => namedInState(state, fflate),
    ...more,
  });

describe("the names of a copy's contents (D364)", () => {
  it("are the same for one book imported on two devices, and new when a page is saved again", async () => {
    /** @param {{ articles?: any[], books?: any[] }} held */
    const names = async (held) => (await contentsOf(KEYS, library(held))).map((content) => content.name);
    assert.deepEqual(await names({ books: [book("one")] }), await names({ books: [book("two", { addedAt: 99, title: "Mine", originalTitle: "A Book" })] }));
    for (const other of [{ author: "Another" }, { segmentCount: 4 }, { totalChars: 901 }, { cut: 1 }]) {
      assert.notDeepEqual(await names({ books: [book("one", other)] }), await names({ books: [book("one")] }), JSON.stringify(other));
    }
    assert.notDeepEqual(await names({ articles: [article("https://a.example/", { savedAt: 6 })] }), await names({ articles: [article("https://a.example/")] }));
    assert.deepEqual(await names({ articles: [article("https://a.example/", { title: "Renamed", tags: ["x"] })] }), await names({ articles: [article("https://a.example/")] }));
    // Pictures downloaded later, or a different set of them, are another file; the text is not.
    const [text, pictures] = await names({ articles: [article("https://a.example/", { pictures: { count: 2, bytes: 10 } })] });
    const [same, others] = await names({ articles: [article("https://a.example/", { pictures: { count: 3, bytes: 15 } })] });
    assert.equal(text, same);
    assert.notEqual(pictures, others);
  });

  it("stand in the state, which says nothing of the settings or of the language pair", async () => {
    const held = library({ articles: [article("https://a.example/", { pair: { from: "en", to: "pl" }, pictures: { count: 2, bytes: 10 } })], books: [book("one")] });
    const contents = await contentsOf(KEYS, held);
    assert.deepEqual(contents.map((content) => content.kind), ["article", "book", "article-pictures"], "the texts do not go before the pictures");
    const entries = stateEntries(held, contents);
    const documents = new TextDecoder().decode(entries.find((entry) => entry.name === DOCUMENTS_ENTRY)?.data);
    assert.deepEqual(contentsNamed(documents), new Set(contents.map((content) => content.name)));
    assert.doesNotMatch(documents, /"pair"/);
    assert.ok(entries.every((entry) => !/settings|articles\.json/.test(entry.name)), entries.map((entry) => entry.name).join());
    assert.deepEqual(await namedInState(await packed(entries, fflate), fflate), new Set(contents.map((content) => content.name)));
  });

  it("are not guessed from a list that is not one", async () => {
    const good = { format: "reread-documents", version: 1, articles: [], books: [] };
    assert.deepEqual(contentsNamed(JSON.stringify(good)), new Set());
    for (const other of ["", "[]", "null", { ...good, version: 2 }, { ...good, format: "x" }, { ...good, books: undefined }, { ...good, articles: [null] }, { ...good, articles: [{ text: "../x" }] }, { ...good, books: [{ pictures: { content: 5 } }] }]) {
      assert.equal(contentsNamed(typeof other === "string" ? other : JSON.stringify(other)), null, JSON.stringify(other));
    }
    assert.equal(await namedInState(bytes("not an archive"), fflate), null);
    assert.equal(await namedInState(await packed([{ name: "x", data: bytes("y"), deflate: true }], fflate), fflate), null);
  });

  it("lead to files that do not say which document they are", () => {
    const [text] = articleEntries({ content: "<p>x</p>", dir: null, lang: "en" });
    assert.deepEqual(Object.keys(JSON.parse(new TextDecoder().decode(text?.data))), ["format", "version", "dir", "lang", "content"]);
    const [parts] = bookEntries([]);
    assert.doesNotMatch(new TextDecoder().decode(parts?.data), /A Book|Somebody/);
  });
});

describeFolders("one sending (D364)", (folder) => {
  it("writes the state, then what is missing, and next time the state alone", async () => {
    const at = folder();
    at.how.made = false;
    const device = newDevice();
    const held = library({ articles: [article("https://a.example/")], books: [book("one")] });
    const contents = await contentsOf(KEYS, held);
    /** @type {string[]} */
    const stages = [];
    const first = await send(at, device, held, { onStep: (step) => stages.push(step.stage) });
    assert.deepEqual(at.asked, ["list", "prepare", "list", `put ${stateName(device)}`, ...contents.map((content) => `put ${content.name}`)]);
    assert.deepEqual(stages, ["folder", "state", "content", "content", "clearing"]);
    assert.deepEqual({ ...first, sent: first.sent.length, bytes: first.bytes > 0 }, { state: true, sent: 2, bytes: true, left: [], lost: [], cleared: 0, stopped: false, fault: null, foreign: null });
    assert.deepEqual(await getContent(at.storage, KEYS, contents[0]?.name ?? ""), { ok: true, content: bytes("the article of On https://a.example/") });
    at.asked.length = 0;
    const second = await send(at, device, held, { read: async () => assert.fail("a document already there is read again") });
    assert.deepEqual(at.asked, ["list", `put ${stateName(device)}`]);
    assert.deepEqual([second.state, second.sent.length, second.left.length], [true, 0, 0]);
  });

  it("goes on from where it was stopped or cut off", async () => {
    const at = folder();
    const device = newDevice();
    const held = library({ articles: [1, 2, 3].map((n) => article(`https://a.example/${n}`)) });
    let asked = 0;
    const stopped = await send(at, device, held, { stopped: () => (asked += 1) > 1 });
    assert.deepEqual([stopped.state, stopped.stopped, stopped.sent.length, stopped.left.length, stopped.fault], [true, true, 1, 2, null]);
    let puts = 0;
    at.how.before = (act) => {
      if (act === "put" && (puts += 1) > 2) throw new StorageError(StorageFault.UNREACHABLE);
    };
    const cut = await send(at, device, held);
    assert.deepEqual([cut.state, cut.stopped, cut.sent.length, cut.left.length, cut.fault], [true, false, 1, 1, "unreachable"]);
    at.how.before = () => {};
    const rest = await send(at, device, held);
    assert.deepEqual([rest.sent.length, rest.left.length, rest.fault], [1, 0, null]);
    // Stopped in the middle of a request, which then fails like a dead network.
    at.how.before = () => {
      throw new StorageError(StorageFault.UNREACHABLE);
    };
    const aborted = await send(at, device, held, { stopped: () => true });
    assert.deepEqual([aborted.state, aborted.stopped, aborted.fault], [false, true, null]);
  });

  it("asks a server that failed for nothing more", async () => {
    const at = folder();
    const held = library({ articles: [1, 2, 3].map((n) => article(`https://a.example/${n}`)) });
    const [first] = await contentsOf(KEYS, held);
    at.how.before = (act, name) => {
      if (act === "put" && name === first?.name) throw new StorageError(StorageFault.FULL);
    };
    const report = await send(at, newDevice(), held);
    assert.deepEqual([report.sent.length, report.left.length, report.fault, at.asked.at(-1)], [0, 3, "full", `put ${first?.name}`]);
  });

  it("passes over a file that is too large, and one this device does not have whole", async () => {
    const at = folder();
    const held = library({ articles: [1, 2, 3].map((n) => article(`https://a.example/${n}`)) });
    const [first, second] = await contentsOf(KEYS, held);
    at.how.before = (act, name) => {
      if (act === "put" && name === first?.name) throw new StorageError(StorageFault.LARGE);
    };
    /** @type {number[]} */
    const left = [];
    const report = await send(at, newDevice(), held, {
      read: async (content) => (content.name === second?.name ? null : bytes("x")),
      onStep: (step) => void (step.stage === "content" && left.push(step.left)),
    });
    assert.deepEqual(left, [3, 3, 2], "a file passed over is counted as gone");
    assert.deepEqual([report.sent.length, report.left.map((one) => one.name), report.lost.map((one) => one.name), report.fault], [1, [first?.name], [second?.name], "large"]);
    assert.equal(at.files.has(second?.name ?? ""), false, "half a document stands under the name of a whole one");
  });

  it("does not send again what it is told the server has refused, and still says that it is missing (D406)", async () => {
    const at = folder();
    const held = library({ articles: [1, 2, 3].map((n) => article(`https://a.example/${n}`)) });
    const [first] = await contentsOf(KEYS, held);
    const report = await send(at, newDevice(), held, {
      refused: new Set([first?.name ?? ""]),
      read: async (/** @type {import("../src/lib/cloud/state.js").Content} */ content) => (content.name === first?.name ? assert.fail("the file is read for nothing") : bytes("x")),
    });
    assert.deepEqual([report.sent.length, report.left.map((one) => one.name), report.fault, report.state], [2, [first?.name], "large", true]);
    assert.equal(at.asked.includes(`put ${first?.name}`), false);
  });

  it("does not hide a failure of its own as one of the server's", async () => {
    await assert.rejects(send(folder(), newDevice(), library({ articles: [article("https://a.example/")] }), { read: async () => Promise.reject(new TypeError("ours")) }), TypeError);
  });

  it("sends nothing to a folder that holds a copy with another code", async () => {
    const at = folder();
    await putState(at.storage, await keysOf(newKey()), newDevice(), bytes("another copy"));
    at.asked.length = 0;
    const report = await send(at, newDevice(), library());
    assert.deepEqual([report.foreign, report.state, at.asked.filter((one) => one.startsWith("put")).length], ["other", false, 0]);
  });
});

const stale = await contentName(KEYS, "article", "https://gone.example/", [1]);

describeFolders("the clearing after a sending (D364)", (folder) => {
  /** @param {(at: ReturnType<typeof folder>) => Promise<void> | void} [prepare] */
  const after = async (prepare = () => {}) => {
    const at = folder();
    const device = newDevice();
    await send(at, device, library());
    at.files.set(stale, { content: bytes("x"), modified: NOW - UNCLAIMED_KEPT_MS });
    await prepare(at);
    const report = await send(at, device, library());
    assert.equal(report.fault, null);
    return { cleared: report.cleared, there: at.files.has(stale) };
  };

  it("deletes what no device names", async () => {
    assert.deepEqual(await after(), { cleared: 1, there: false });
  });

  it("keeps what another device names, and everything when a state does not open or tell", async () => {
    const other = library({ articles: [article("https://gone.example/", { savedAt: 1 })] });
    const kept = { cleared: 0, there: true };
    assert.deepEqual(await after(async (at) => putState(at.storage, KEYS, newDevice(), await stateOf(other))), kept, "another device's document is deleted");
    assert.deepEqual(await after(async (at) => putState(at.storage, KEYS, newDevice(), bytes("not an archive"))), kept, "a state that tells nothing is taken for one that names nothing");
    assert.deepEqual(await after(async (at) => putState(at.storage, await keysOf(newKey()), newDevice(), await stateOf(library()))), kept, "a state that does not open is passed over");
  });

  it("waits for a sending that was not stopped", async () => {
    const at = folder();
    const device = newDevice();
    await send(at, device, library());
    at.files.set(stale, { content: bytes("x"), modified: NOW - UNCLAIMED_KEPT_MS });
    const report = await send(at, device, library({ articles: [article("https://a.example/")] }), { stopped: () => true });
    assert.deepEqual([report.stopped, report.cleared, at.files.has(stale)], [true, 0, true]);
  });

  it("is no reason to call the sending a failure", async () => {
    const refused = await after((at) => {
      at.how.before = (act) => {
        if (act === "remove") throw new StorageError(StorageFault.FORBIDDEN);
      };
    });
    assert.deepEqual(refused, { cleared: 0, there: true });
  });
});

describeFolders("connecting a device (D364)", (folder) => {
  it("makes a key for an empty folder, and asks for the code of a copy that is there", async () => {
    const at = folder();
    at.how.made = false;
    const first = await joinFolder(at.storage, null, "look");
    assert.ok(first.ok && first.made && first.states === 0);
    assert.deepEqual(await joinFolder(at.storage, KEY, "join"), { ok: true, key: KEY, made: false, states: 0 }, "the key a device has is not kept");
    await putState(at.storage, KEYS, newDevice(), bytes("x"));
    assert.deepEqual(await joinFolder(at.storage, null, "join"), { ok: false, why: "code", states: 1 });
    assert.deepEqual(await joinFolder(at.storage, newKey(), "join"), { ok: false, why: "other", states: 1 });
    assert.deepEqual(await joinFolder(at.storage, KEY, "join"), { ok: true, key: KEY, made: false, states: 1 });
  });

  it("asks the second device for the code though nothing has been sent yet (D375)", async () => {
    const at = folder();
    const first = await joinFolder(at.storage, null, "join");
    assert.ok(first.ok && first.made);
    assert.deepEqual([...at.files.keys()], ["code-check"], "what connecting leaves in the folder");
    assert.deepEqual(await getCodeCheck(at.storage, await keysOf(first.key)), { ok: true, content: new Uint8Array(0) }, "it says something");
    for (const how of /** @type {const} */ (["look", "join"])) {
      assert.deepEqual(await joinFolder(at.storage, null, how), { ok: false, why: "code", states: 0 });
      assert.deepEqual(await joinFolder(at.storage, KEY, how), { ok: false, why: "other", states: 0 });
      assert.deepEqual(await joinFolder(at.storage, first.key, how), { ok: true, key: first.key, made: false, states: 0 });
    }
    assert.equal(at.asked.filter((act) => act.startsWith("put")).length, 1, "a folder that is claimed is claimed again");
    at.files.set("code-check", { content: bytes("rubbish"), modified: NOW });
    assert.deepEqual(await joinFolder(at.storage, KEY, "join"), { ok: false, why: "damaged", states: 0 });
  });

  it("writes nothing when it only looks (D375)", async () => {
    const at = folder();
    await joinFolder(at.storage, KEY, "look");
    await joinFolder(at.storage, KEY, "look");
    assert.deepEqual(at.asked, ["list", "list"]);
  });

  it("begins a copy anew as long as nobody has sent to it, and never after that (D375)", async () => {
    const at = folder();
    await joinFolder(at.storage, newKey(), "join");
    assert.deepEqual(await joinFolder(at.storage, KEY, "anew"), { ok: true, key: KEY, made: true, states: 0 }, "the code is not shown");
    assert.equal((await joinFolder(at.storage, KEY, "join")).ok, true);
    const own = await joinFolder(at.storage, null, "anew");
    assert.ok(own.ok && own.made);
    await send(at, newDevice(), library(), { key: own.key });
    const puts = at.asked.length;
    assert.deepEqual(await joinFolder(at.storage, null, "anew"), { ok: false, why: "code", states: 1 });
    assert.deepEqual(await joinFolder(at.storage, KEY, "anew"), { ok: false, why: "other", states: 1 });
    assert.ok(!at.asked.slice(puts).some((act) => act.startsWith("put")), "a copy with something in it is begun anew");
  });

  it("sends nothing to a folder claimed with another key, and is asked nothing more once it has sent (D375)", async () => {
    const at = folder();
    const device = newDevice();
    await joinFolder(at.storage, newKey(), "join");
    const report = await send(at, device, library());
    assert.deepEqual([report.foreign, report.state, at.files.size], ["claimed", false, 1]);
    await joinFolder(at.storage, KEY, "anew");
    const sent = await send(at, device, library());
    assert.deepEqual([sent.foreign, sent.state, sent.cleared, at.files.has("code-check")], [null, true, 0, true]);
    at.asked.length = 0;
    await send(at, device, library());
    assert.ok(!at.asked.includes("get code-check"));
  });

  it("opens by any state that opens, and says damaged only when none does", async () => {
    const at = folder();
    const [broken, whole] = [newDevice(), newDevice()];
    at.files.set(stateName(broken), { content: bytes("rubbish"), modified: NOW + 1000 });
    assert.deepEqual(await joinFolder(at.storage, KEY, "join"), { ok: false, why: "damaged", states: 1 });
    await putState(at.storage, KEYS, whole, bytes("x"));
    assert.equal((await joinFolder(at.storage, KEY, "join")).ok, true);
    assert.equal((await getState(at.storage, KEYS, whole)).ok, true);
  });
});

describe("what a device keeps of its connection (D364)", () => {
  it("is a random id that outlives it, and nothing secret beside it", async () => {
    /** @type {unknown} */
    let stored;
    const deps = {
      read: async () => stored,
      /** @param {unknown} mark */
      write: async (mark) => {
        stored = mark;
      },
    };
    const mark = await changeCloudMark({ connected: true, sentAt: 5, left: 2, receivedAt: 7 }, deps);
    assert.match(mark.device, /^[0-9a-f]{32}$/);
    const gone = await changeCloudMark({ connected: false, sentAt: null, left: 0 }, deps);
    assert.deepEqual(gone, { device: mark.device, connected: false, since: null, ...NOTHING_YET, receivedAt: 7 });
    assert.deepEqual(Object.keys(/** @type {object} */ (stored)).sort(), ["checkedAt", "connected", "device", "left", "print", "receivedAt", "seen", "sentAt", "since", "trouble"]);
    assert.equal(asCloudMark({ device: "../x", connected: true }), null);
    assert.deepEqual(asCloudMark({ device: mark.device, connected: "yes", sentAt: -1, left: 1.5, receivedAt: "7", print: 5, since: "now" }), { device: mark.device, connected: false, since: null, ...NOTHING_YET });
  });

  it("is a connection only when it is whole", () => {
    const row = { id: "copy", address: "https://dav.example.com/home/", user: "a", password: "", key: KEY };
    assert.deepEqual(asConnection(row), { account: { kind: "webdav", address: row.address, user: "a", password: "" }, key: KEY });
    for (const broken of [null, {}, { ...row, address: "http://dav.example.com/" }, { ...row, key: new Uint8Array(31) }, { ...row, key: "x" }, { ...row, password: undefined }]) {
      assert.equal(asConnection(broken), null);
    }
  });

  it("gives a large file the time a slow line needs", () => {
    assert.equal(patienceFor(0), 60_000);
    assert.ok(patienceFor(32 * 1024 * 1024) > 15 * 60_000);
  });
});

describe("the browser's own question (D364)", () => {
  const optional = ["authenticationInfo", "websiteContent"];

  /** @param {object} manifest @param {object | undefined} permissions */
  const asked = async (manifest, permissions) => {
    const before = globalThis.browser;
    globalThis.browser = /** @type {any} */ ({ runtime: { id: "test", getManifest: () => manifest }, permissions });
    try {
      const { agreedToSend, browserAsks } = await import("../src/lib/cloud/consent.js");
      return { asks: browserAsks(), agreed: await agreedToSend(() => {}) };
    } finally {
      globalThis.browser = before;
    }
  };

  it("is put wherever the package declares it, and its answer is kept to", async () => {
    /** @type {unknown[]} */
    const requests = [];
    /** @param {boolean} answer */
    const permissions = (answer) => ({
      /** @param {unknown} what */
      request: async (what) => {
        requests.push(what);
        return answer;
      },
      contains: async () => answer,
    });
    const gecko = { gecko: { data_collection_permissions: { required: ["none"], optional } } };
    assert.deepEqual(await asked({ browser_specific_settings: gecko }, permissions(true)), { asks: true, agreed: true });
    assert.deepEqual(await asked({ applications: gecko }, permissions(false)), { asks: true, agreed: false });
    assert.deepEqual(requests, [{ data_collection: optional }, { data_collection: optional }]);
    const failing = { request: async () => Promise.reject(new Error("not a press")) };
    assert.deepEqual(await asked({ browser_specific_settings: gecko }, failing), { asks: true, agreed: false }, "a question that could not be put is taken for a yes");
    // Chromium and Safari: nothing declared, nothing to ask.
    assert.deepEqual(await asked({}, permissions(false)), { asks: false, agreed: true });
    assert.equal(requests.length, 2);
  });
});

describe("what is written about the copy", async () => {
  const { readFile } = await import("node:fs/promises");
  const { FOLDER } = await import("../src/lib/cloud/storage.js");
  const { PART_BYTES } = await import("../src/lib/cloud/layout.js");
  const { ARTICLE_ENTRY, BOOK_ENTRY, PICTURES_ENTRY } = await import("../src/reader/cloud-contents.js");
  /** @param {string} path */
  const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

  it("describes the folder as the code writes it", async () => {
    const format = await read("docs/SEALED-FORMAT.md");
    const entries = stateEntries({ app: "0", now: NOW, device: "", articles: [], books: [], positions: new Map(), phrases: [], highlights: [], removed: [] }, []);
    for (const name of [FOLDER, ARTICLE_ENTRY, BOOK_ENTRY, PICTURES_ENTRY, DOCUMENTS_ENTRY, ...entries.map((entry) => entry.name)]) {
      assert.ok(format.includes(`\`${name}\``), `docs/SEALED-FORMAT.md does not name ${name}`);
    }
    assert.ok(format.includes(`one file of ${PART_BYTES / 1024 / 1024} MiB`));
  });

  it("names in the privacy policy everything a document's row carries (D391)", async () => {
    const dates = { title: 1 };
    const shared = { title: "T", originalTitle: "O", readAt: 2, words: 3, pictures: { count: 1, bytes: 1 }, tags: ["t"], changed: dates };
    const article = { ...shared, url: "https://a.example/", hostname: "a.example", byline: "B", siteName: "S", savedAt: 1 };
    const book = { ...shared, id: "b", author: "A", lang: "en", segmentCount: 1, totalChars: 1, addedAt: 1, toc: [], cut: 2 };
    const position = { docId: article.url, segmentIndex: 0, blockIndex: 1, charOffset: 0, updatedAt: 1, movedAt: 1 };
    const held = /** @type {any} */ ({ app: "0", now: NOW, device: "mac", articles: [article], books: [book], positions: new Map([[article.url, position], ["b", position]]), phrases: [], highlights: [], removed: [] });
    const entry = stateEntries(held, [{ name: "content-text", kind: "article", row: held.articles[0], weight: 1 }]).find(({ name }) => name === DOCUMENTS_ENTRY);
    const said = JSON.parse(new TextDecoder().decode(entry?.data));
    /** What each field is called there; null for one that says nothing about the reader. @type {Record<string, string | null>} */
    const words = {
      url: "addresses", title: "titles", originalTitle: "the original one", byline: "authors", author: "authors", siteName: "names of the sites", lang: "languages",
      words: "lengths", totalChars: "lengths", toc: "tables of contents", tags: "tags", pictures: "pictures", text: "text", position: "reading positions",
      readAt: "read marks", savedAt: "when a document was saved", addedAt: "when a document was saved", changed: "when you last changed any of them",
      id: null, segmentCount: null, cut: null,
    };
    const paragraph = /\*\*What is sent\.\*\*.*/.exec(await read("PRIVACY.md"))?.[0] ?? "";
    for (const field of new Set([...Object.keys(said.articles[0]), ...Object.keys(said.books[0])])) {
      const word = words[field];
      assert.notEqual(word, undefined, `PRIVACY.md does not say that ${field} is sent`);
      if (word !== null) assert.ok(paragraph.includes(word ?? ""), `${field}: ${word}`);
    }
    assert.match(paragraph, /The name you gave the device/);
  });

  it("promises nowhere that nothing at all is ever sent (D391)", async () => {
    assert.match(await read("README.md"), /nothing you read or select is sent anywhere, unless you set up the optional sync through your own cloud: what goes there is encrypted on your device first/);
    const security = (await read("SECURITY.md")).replace(/\s+/g, " ");
    assert.ok(security.includes("leaves your device, except the copy that goes to your own cloud once you set that up, which is encrypted on your device first"));
    assert.ok(security.includes("leave the device unencrypted, or go anywhere other than the cloud you connected, or go there without a press on **Send** while **Send automatically** is off"));
  });

  it("says that Disconnect ends what is under way (D392)", async () => {
    assert.ok((await read("PRIVACY.md")).includes("A sending or a download that is still under way in another tab ends."));
    assert.ok((await read("docs/GUIDE.md")).includes("A sending or a download that is under way in another tab ends then"));
  });

  it("is promised in the user guide, the README and the privacy policy", async () => {
    const guide = await read("docs/GUIDE.md");
    assert.ok(guide.includes("You press **Send** on one device and **Download** on another. You can also turn on **Send automatically** and **Download automatically**; until you do, nothing is sent or downloaded on its own. re/read connects only to the cloud you choose."));
    assert.ok(guide.includes(`the largest file re/read sends takes ${PART_BYTES / 1024 / 1024} MB`));
    assert.ok((await read("README.md")).includes("only when you press **Connect**, **Check the connection**, **Send** or **Download**. It connects on its own only if you turn on **Send automatically** or **Download automatically**, which are off until you do"));
    const privacy = await read("PRIVACY.md");
    assert.ok(privacy.includes("Without a press it connects only if you turn on **Send automatically** or **Download automatically**, which are off until you do"));
    assert.ok(privacy.includes("`reread-cloud`"), "PRIVACY does not name the database with the password");
    assert.ok(privacy.includes("They are in no backup, no export and no safety copy."));
  });
});
