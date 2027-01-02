import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { whyNone } from "../src/lib/cloud/join.js";
import { keysOf, newKey } from "../src/lib/cloud/key.js";
import { getContent, newDevice, putContent, putState, standingOf, stateName } from "../src/lib/cloud/layout.js";
import { isWhole, otherCopies, receiveDocuments, sizeOf } from "../src/lib/cloud/receive.js";
import { seal } from "../src/lib/cloud/sealed.js";
import { sendCopy } from "../src/lib/cloud/send.js";
import { contentsOf, fromDocuments, stateEntries } from "../src/lib/cloud/state.js";
import { StorageError, StorageFault } from "../src/lib/cloud/storage.js";
import { NOTHING_YET } from "../src/lib/cloud/mark.js";
import { momentSaid, receivedSentence } from "../src/lib/cloud/words.js";
import { buildPhrase, phrasesToTake } from "../src/lib/store/phrase.js";
import { momentsAlone, progressPlan } from "../src/lib/store/progress-file.js";
import { REMOVED_KEPT_MS } from "../src/lib/store/removed.js";
import { articleEntries, articlePictureEntries, articleOf, bookEntries, bookOf, namedInState, openState, packed } from "../src/reader/cloud-contents.js";
import { endingsSaid, noCopySaid } from "../src/reader/cloud-copy.js";
import { bringsAnything, comingDocuments, isOldCopy, receivingSaid } from "../src/reader/cloud-receive.js";
import { NOW, describeFolders } from "./cloud-folder.js";
import { bodyOf } from "./openings.js";

/**
 * One download (D365): what another device's copy says, what of it is news
 * here, and the documents brought one at a time.
 */

const fflate = await import(new URL("../vendor/fflate/browser.js", import.meta.url).href);
const KEY = new Uint8Array(32).fill(9);
const KEYS = await keysOf(KEY);
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
/** @param {string} text */
const bytes = (text) => new Uint8Array(new TextEncoder().encode(text));
/** @param {string} path */
const source = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

/** @param {string} url @param {object} [more] */
const article = (url, more = {}) => /** @type {any} */ ({ url, title: `On ${url}`, hostname: "a.example", savedAt: 5, readAt: null, words: 100, ...more });
/** @param {string} id @param {object} [more] */
const book = (id, more = {}) => /** @type {any} */ ({ id, title: "A Book", author: "Somebody", lang: "en", addedAt: 7, readAt: null, segmentCount: 2, totalChars: 900, cut: 2, toc: [], ...more });

/** @param {Partial<import("../src/lib/cloud/state.js").Library>} [held] @returns {import("../src/lib/cloud/state.js").Library} */
const library = (held = {}) => ({ app: "0.6", now: NOW, device: "mac", articles: [], books: [], positions: new Map(), phrases: [], highlights: [], removed: [], ...held });

/** @param {import("../src/lib/cloud/state.js").Library} held */
const stateOf = async (held) => packed(stateEntries(held, await contentsOf(KEYS, held)), fflate);

/** @param {import("../src/lib/cloud/state.js").Library} held */
const opened = async (held) => {
  const read = await openState(await stateOf(held), fflate);
  assert.ok(read.ok);
  return read.copy;
};

/** @param {Partial<import("../src/reader/cloud-receive.js").Coming>} more */
const coming = (more) => /** @type {import("../src/reader/cloud-receive.js").Coming} */ ({ id: "x", title: "X", text: null, pictures: null, pictured: false, bytes: 0, ...more });

describe("another device's list of documents (D365)", () => {
  const url = "https://a.example/one";
  const place = { docId: url, segmentIndex: 0, blockIndex: 4, percent: 40, updatedAt: 9 };

  it("comes back as it was sent: the rows, the places and the names of the contents", async () => {
    const held = library({
      articles: [article(url, { tags: ["work"], changed: { tags: 8 }, pictures: { count: 1, bytes: 11 } }), article("https://a.example/two")],
      books: [book("one")],
      positions: new Map([[url, /** @type {any} */ (place)]]),
    });
    const names = (await contentsOf(KEYS, held)).map((content) => [content.kind, content.name]);
    const copy = await opened(held);
    assert.deepEqual([copy.device, copy.sentAt, copy.manifest.scope], ["mac", NOW, "everything"]);
    const [first, second] = copy.articles.articles;
    assert.deepEqual([first?.url, first?.tags, first?.changed, first?.savedAt], [url, ["work"], { tags: 8 }, 5]);
    assert.equal(first?.content, "", "a text that is not in the copy is not told by an empty one");
    assert.deepEqual([first?.position?.docId, first?.position?.updatedAt, second?.position], [url, 9, undefined]);
    assert.equal(copy.books.books[0]?.meta.title, "A Book");
    const nameOf = (/** @type {string} */ kind, /** @type {number} */ at) => names.filter(([one]) => one === kind)[at]?.[1];
    assert.deepEqual(copy.named.get(url), { text: nameOf("article", 0), pictures: nameOf("article-pictures", 0), pictured: true });
    assert.deepEqual(copy.named.get("https://a.example/two"), { text: nameOf("article", 1), pictures: null, pictured: false });
    assert.deepEqual(copy.named.get("one"), { text: nameOf("book", 0), pictures: null, pictured: false });
    assert.deepEqual([copy.vocabulary?.rows, copy.highlights?.documents, copy.removed?.removed], [[], [], []]);
  });

  it("leaves out what is no document, and names of files that are none", () => {
    const good = { format: "reread-documents", version: 1, device: "mac", articles: [], books: [] };
    const rows = fromDocuments(
      JSON.stringify({
        ...good,
        articles: [null, 5, { url: "javascript:alert(1)", title: "x", savedAt: 1 }, { ...article(url), hostname: "bank.example", text: "../etc", pictures: { count: 1, bytes: 1, content: 5 }, position: { blockIndex: "x" } }],
        books: [{ ...book("../up"), text: null }, { title: "no id" }],
      }),
    );
    assert.ok(rows.ok);
    assert.equal(rows.invalid, 5);
    assert.deepEqual(rows.articles.map(({ row, text, pictures, position }) => [row.hostname, text, pictures, position]), [["a.example", null, null, null]], "the site's name is believed, or a file's");
    for (const broken of ["", "[]", "null", JSON.stringify({ ...good, format: "x" }), JSON.stringify({ ...good, articles: {} }), JSON.stringify({ ...good, version: "1" })]) {
      assert.deepEqual(fromDocuments(broken), { ok: false, fault: "damaged" }, broken);
    }
    assert.deepEqual(fromDocuments(JSON.stringify({ ...good, version: 2 })), { ok: false, fault: "newer" });
  });

  it("is refused when it is not one, or a later re/read wrote it", async () => {
    assert.deepEqual(await openState(bytes("not an archive"), fflate), { ok: false, fault: "damaged" });
    assert.deepEqual(await openState(await packed([{ name: "x", data: bytes("y"), deflate: true }], fflate), fflate), { ok: false, fault: "damaged" });
    const manifest = { format: "reread-backup", version: 99, createdAt: NOW, app: "9", scope: "everything", holds: {} };
    const later = await packed([{ name: "manifest.json", data: bytes(JSON.stringify(manifest)), deflate: true }], fflate);
    assert.deepEqual(await openState(later, fflate), { ok: false, fault: "newer" }, "a copy from a later version is called damaged");
  });
});

describeFolders("the copies in the folder (D365)", (folder) => {
  /** @param {ReturnType<typeof folder>} at @param {string} device */
  const others = (at, device) =>
    otherCopies({ storage: at.storage, key: KEY, device, open: async (state) => openState(state, fflate) });

  it("are the other devices', the latest first, and the folder is not made for it", async () => {
    const at = folder();
    const [mine, phone, boox] = [newDevice(), newDevice(), newDevice()];
    at.how.now = NOW - 1000;
    await putState(at.storage, KEYS, phone, await stateOf(library({ device: "phone" })));
    at.how.now = NOW;
    await putState(at.storage, KEYS, boox, await stateOf(library({ device: "boox" })));
    await putState(at.storage, KEYS, mine, await stateOf(library()));
    at.asked.length = 0;
    const found = await others(at, mine);
    assert.deepEqual(found.copies.map((copy) => copy.device), ["boox", "phone"]);
    assert.deepEqual([found.faults, at.asked], [[], ["list", `get ${stateName(boox)}`, `get ${stateName(phone)}`]], "this device's own state is read, or something is written");
    const empty = folder();
    empty.how.made = false;
    const none = await others(empty, mine);
    assert.deepEqual([none.copies, none.faults, empty.asked], [[], [], ["list"]], "a download makes the folder");
  });

  it("say why one of them did not open, and a server that fails is no empty folder", async () => {
    const at = folder();
    await putState(at.storage, await keysOf(newKey()), newDevice(), bytes("x"));
    await putState(at.storage, KEYS, newDevice(), bytes("not an archive"));
    assert.deepEqual((await others(at, newDevice())).faults.sort(), ["damaged", "sealed"]);
    assert.deepEqual([whyNone(["damaged", "sealed", "newer"]), whyNone(["damaged", "newer"]), whyNone(["damaged"])], ["other", "newer", "damaged"]);
    at.how.before = () => {
      throw new StorageError(StorageFault.DENIED);
    };
    await assert.rejects(others(at, newDevice()), (error) => error instanceof StorageError && error.fault === "denied");
  });
});

describeFolders("a document out of its files (D365)", (folder) => {
  const url = "https://a.example/one";
  const name = `content-${"a".repeat(64)}`;

  /**
   * What the folder gives back of some entries: sealed, cut and read again.
   *
   * @param {import("../src/reader/zip.js").ArchiveEntry[]} entries
   */
  const through = async (entries) => {
    const at = folder();
    await putContent(at.storage, KEYS, name, await packed(entries, fflate));
    const back = await getContent(at.storage, KEYS, name);
    assert.ok(back.ok);
    return back.content;
  };

  it("is the article another device saved, whatever its text file says of itself", async () => {
    const copy = await opened(library({ articles: [article(url, { title: "Mine", originalTitle: "Theirs", tags: ["work"], readAt: 9 })] }));
    const [row] = copy.articles.articles;
    assert.ok(row !== undefined);
    const text = await through(articleEntries({ content: "<p>x</p>", dir: null, lang: "en" }));
    const whole = await articleOf(row, text, null, fflate);
    assert.ok(whole !== "newer");
    assert.deepEqual(
      [whole?.article.url, whole?.article.content, whole?.article.lang, whole?.article.title, whole?.article.originalTitle, whole?.article.tags, whole?.article.readAt, whole?.article.savedAt, whole?.pictures],
      [url, "<p>x</p>", "en", "Mine", "Theirs", ["work"], 9, 5, []],
    );
    for (const broken of [bytes("rubbish"), await through([{ name: "article.json", data: bytes("{"), deflate: true }]), await through([{ name: "article.json", data: bytes('{"content":5}'), deflate: true }]), await through([{ name: "book.json", data: bytes("{}"), deflate: true }])]) {
      assert.equal(await articleOf(row, broken, null, fflate), null);
    }
  });

  it("is a book only with every part it promises", async () => {
    const copy = await opened(library({ books: [book("one")] }));
    const [row] = copy.books.books;
    assert.ok(row !== undefined);
    const part = { blocks: ["<p>x</p>"], charCount: 1 };
    const whole = await bookOf(row, await through(bookEntries([part, part])), null, fflate);
    assert.ok(whole !== "newer");
    assert.equal(whole?.segments.length, 2);
    assert.equal(await bookOf(row, await through(bookEntries([part])), null, fflate), null, "a book short of a part is taken for whole");
    assert.equal(await bookOf(row, await through(articleEntries({ content: "x", dir: null, lang: null })), null, fflate), null);
  });

  it("is damaged when a picture is missing", async () => {
    const copy = await opened(library({ articles: [article(url, { pictures: { count: 1, bytes: PNG.length } })] }));
    const [row] = copy.articles.articles;
    assert.ok(row !== undefined);
    const text = await through(articleEntries({ content: "<p>x</p>", dir: null, lang: null }));
    const [account, ...pictures] = articlePictureEntries([{ url, index: 0, src: "https://a.example/a.png", mime: "image/png", width: 5, height: 5, data: PNG.buffer }]);
    assert.ok(account !== undefined && pictures.length === 1);
    const drawn = await articleOf(row, text, await through([account, ...pictures]), fflate);
    assert.ok(drawn !== "newer");
    assert.equal(drawn?.pictures.length, 1);
    assert.equal(await articleOf(row, text, await through([account]), fflate), null, "half the pictures would stand here as all of them");
    assert.equal(await articleOf(row, text, bytes("rubbish"), fflate), null);
  });

  it("is a later version's when any of its files says so, and is not read as this one's (D392)", async () => {
    /** One file of a content with another version's number in it. @param {import("../src/lib/store/articles-archive.js").ArchiveEntry[]} entries @param {number} version */
    const numbered = ([first, ...rest], version) => {
      assert.ok(first !== undefined);
      const file = JSON.parse(new TextDecoder().decode(first.data));
      assert.equal(file.version, 1, "the file does not say which version laid it out");
      return through([{ ...first, data: bytes(JSON.stringify({ ...file, version })) }, ...rest]);
    };
    const copy = await opened(library({ articles: [article(url), article(`${url}/drawn`, { pictures: { count: 1, bytes: PNG.length } })], books: [book("one", { pictures: { count: 1, bytes: PNG.length } })] }));
    const [plain, drawn] = copy.articles.articles;
    const [row] = copy.books.books;
    assert.ok(plain !== undefined && drawn !== undefined && row !== undefined);
    const text = articleEntries({ content: "<p>x</p>", dir: null, lang: null });
    const picture = { index: 0, src: "https://a.example/a.png", mime: "image/png", width: 5, height: 5, data: PNG.buffer };
    const pictures = articlePictureEntries([{ url, ...picture }]);
    const part = { blocks: ["<p>x</p>"], charCount: 1 };
    const parts = bookEntries([part, part]);
    assert.equal(await articleOf(plain, await numbered(text, 2), null, fflate), "newer");
    assert.equal(await articleOf(drawn, await through(text), await numbered(pictures, 2), fflate), "newer");
    assert.equal(await bookOf(row, await numbered(parts, 2), null, fflate), "newer");
    assert.equal(await bookOf(row, await through(parts), await numbered(pictures, 2), fflate), "newer");
    // Its parts may be of another shape by then: the number is asked before they are.
    const other = await through([{ name: "book.json", data: bytes('{"format":"reread-book-text","version":2,"id":"book","segments":[{"chapters":[]}]}'), deflate: true }]);
    assert.equal(await bookOf(row, other, null, fflate), "newer");
    const opens = await articleOf(plain, await numbered(text, 1), null, fflate);
    assert.ok(opens !== null && opens !== "newer");
  });
});

describeFolders("the documents of a download, one after another (D365)", (folder) => {
  const names = ["a", "b", "c"].map((letter) => `content-${letter.repeat(64)}`);
  const documents = names.map((text, at) => ({ title: `Document ${at + 1}`, text, pictures: /** @type {string | null} */ (null), pictured: false }));
  /** @typedef {(typeof documents)[number]} Doc */

  /**
   * @param {Partial<Omit<Parameters<typeof receiveDocuments<Doc, Doc>>[0], "standing">>} [more]
   * @param {(at: ReturnType<typeof folder>) => void | Promise<void>} [prepare]
   */
  const receive = async (more = {}, prepare = () => {}) => {
    const at = folder();
    for (const name of names) await putContent(at.storage, KEYS, name, bytes(name));
    await prepare(at);
    const standing = standingOf((await at.storage.list()).files);
    at.asked.length = 0;
    /** @type {string[]} */
    const log = [];
    const report = await receiveDocuments({
      storage: at.storage,
      key: KEY,
      standing,
      documents,
      open: async (document, text) => (new TextDecoder().decode(text) === document.text ? document : null),
      write: async (_, document) => log.push(`write ${document.title}`) > 0,
      onStep: (n, document) => void log.push(`step ${n} ${document.title}`),
      ...more,
    });
    const said = (/** @type {Doc[]} */ docs) => docs.map((document) => Number(document.title.slice(-1)));
    return { ...report, written: said(report.written), missing: said(report.missing), damaged: said(report.damaged), newer: said(report.newer), removed: said(report.removed), log, asked: at.asked, standing };
  };
  const clean = { missing: [], damaged: [], newer: [], removed: [], stopped: false, fault: null, failed: false };

  it("are each written before the next is asked for", async () => {
    const { log, asked, standing, ...report } = await receive();
    assert.deepEqual(report, { ...clean, written: [1, 2, 3] });
    assert.deepEqual(log, ["step 1 Document 1", "write Document 1", "step 2 Document 2", "write Document 2", "step 3 Document 3", "write Document 3"]);
    assert.equal(asked.length, 3);
  });

  it("are passed over when they are gone or do not open, and nothing of them is written", async () => {
    const { log, asked, standing, ...report } = await receive({}, async (at) => {
      at.files.delete(names[0] ?? "");
      at.files.set(names[1] ?? "", { content: bytes("rubbish"), modified: NOW });
    });
    assert.deepEqual(report, { ...clean, written: [3], missing: [1], damaged: [2], removed: [2] });
    assert.deepEqual(log.filter((line) => line.startsWith("write")), ["write Document 3"]);
    assert.equal(asked.filter((line) => line.startsWith("get")).length, 3);
    // Its pictures do not open: not a document without any.
    const drawn = await receive({ documents: [{ ...documents[0], title: "Document 1", text: names[0] ?? "", pictures: names[1] ?? "", pictured: true }] }, (at) => {
      at.files.set(names[1] ?? "", { content: bytes("rubbish"), modified: NOW });
    });
    assert.deepEqual([drawn.damaged, drawn.written], [[1], []]);
    // A document whose pictures nobody has a name for has not been sent whole.
    const bare = await receive({ documents: documents.map((document) => ({ ...document, pictured: true })) });
    assert.deepEqual([bare.missing, bare.written, bare.asked], [[1, 2, 3], [], []]);
  });

  it("wait for an update when a later version wrote them, and its files are left alone (D392)", async () => {
    const [one = "", two = "", three = ""] = names;
    /** What a later version's file looks like from here: the number in its header. @param {ReturnType<typeof folder>} at @param {string} name */
    const later = (at, name) => {
      const file = at.files.get(name);
      assert.ok(file !== undefined);
      at.files.set(name, { ...file, content: file.content.map((byte, n) => (n === 8 ? 2 : byte)) });
    };
    const sealed = await receive({}, (at) => later(at, one));
    assert.deepEqual([sealed.newer, sealed.damaged, sealed.missing, sealed.written], [[1], [], [], [2, 3]]);
    // The seal is this version's, and what is in it is not.
    const laid = await receive({ open: async (document) => (document.text === two ? "newer" : document) });
    assert.deepEqual([laid.newer, laid.damaged, laid.written], [[2], [], [1, 3]]);
    for (const { asked } of [sealed, laid]) assert.deepEqual(asked.filter((line) => !line.startsWith("get")), [], "a file of theirs was touched");
    // Said once, as what it waits for; what is damaged beside it goes, and a sending writes it again.
    const both = await receive({ documents: [{ ...documents[0], title: "Document 1", text: one, pictures: three, pictured: true }] }, (at) => {
      later(at, one);
      at.files.set(three, { content: bytes("rubbish"), modified: NOW });
    });
    assert.deepEqual([both.newer, both.damaged, both.removed, both.asked.at(-1)], [[1], [], [], `remove ${three}`]);
  });

  it("lose their files on the server when those are damaged, and the download goes on (D367)", async () => {
    const [one = "", two = "", three = ""] = names;
    const ruin = (/** @type {ReturnType<typeof folder>} */ at, /** @type {string[]} */ ...which) => {
      for (const name of which) at.files.set(name, { content: bytes("rubbish"), modified: NOW });
    };
    const { log, asked, standing, ...report } = await receive({}, (at) => ruin(at, two));
    assert.deepEqual(report, { ...clean, written: [1, 3], damaged: [2], removed: [2] });
    assert.deepEqual(asked, [`get ${one}`, `get ${two}`, `remove ${two}`, `get ${three}`]);
    assert.deepEqual([...standing.contents.keys()], [one, three], "the next device's copy is offered with a file that is gone");
    // All its parts, though one is damaged; the text and the pictures in one go, and only the damaged of the two.
    const drawn = { title: "Document 1", text: one, pictures: /** @type {string | null} */ (two), pictured: true };
    const parts = await receive({ documents: [drawn] }, (at) => {
      ruin(at, two);
      at.files.set(`${two}-1`, { content: bytes("a part"), modified: NOW });
    });
    assert.deepEqual([parts.removed, parts.asked], [[1], [`get ${one}`, `get ${two}`, `remove ${two}`, `remove ${two}-1`]]);
    const both = await receive({ documents: [drawn] }, (at) => ruin(at, one, two));
    assert.deepEqual([both.damaged, both.removed, both.asked], [[1], [1], [`get ${one}`, `get ${two}`, `remove ${one}`, `remove ${two}`]]);
    // A further part gone from the folder: what is left of the content goes, so that a sending writes all of it (D391).
    const short = await receive({ documents: documents.slice(0, 1) }, async (at) => {
      at.files.set(`${one}-2`, { content: new Uint8Array(await seal(KEYS, `${one}-2`, new Uint8Array([3]))), modified: NOW });
      await at.storage.put(one, await seal(KEYS, one, new Uint8Array([0, 3, 1])));
    });
    assert.deepEqual([short.damaged, short.removed, short.missing, short.asked], [[1], [1], [], [`get ${one}`, `get ${one}-1`, `remove ${one}`, `remove ${one}-2`]]);
    const { log: _, asked: refusedAsked, standing: left, ...refused } = await receive({}, (at) => {
      ruin(at, two);
      at.how.before = (act) => {
        if (act === "remove") throw new StorageError(StorageFault.FORBIDDEN);
      };
    });
    assert.deepEqual(refused, { ...clean, written: [1, 3], damaged: [2] }, "a server that lets nothing be deleted ends the download");
    assert.deepEqual([refusedAsked.at(-1), left.contents.size], [`get ${three}`, 3]);
  });

  it("keep their files on the server in any doubt (D367)", async () => {
    const [one = "", two = ""] = names;
    const kept = async (/** @type {(at: ReturnType<typeof folder>) => void | Promise<void>} */ prepare, more = {}) => {
      const report = await receive({ documents: documents.slice(0, 1), ...more }, prepare);
      assert.deepEqual([report.removed, report.asked.filter((line) => line.startsWith("remove"))], [[], []]);
      return [report.damaged, report.missing, report.fault];
    };
    const later = (/** @type {ReturnType<typeof folder>} */ at, name = one) => {
      const content = at.files.get(name)?.content ?? new Uint8Array();
      at.files.set(name, { content: content.map((byte, n) => (n === 8 ? 2 : byte)), modified: NOW });
    };
    assert.deepEqual(await kept((at) => later(at)), [[], [], null], "a later re/read wrote it, and it is called damaged");
    // Its seal is whole, and what is inside is not what this version writes.
    assert.deepEqual(await kept((at) => putContent(at.storage, KEYS, one, bytes("article.json, version 2"))), [[1], [], null]);
    assert.deepEqual(await kept((at) => void at.files.delete(one)), [[], [1], null]);
    // A further part that the folder lists and the server does not give: the list is a moment old, and the next one tells.
    const vanishing = async (/** @type {ReturnType<typeof folder>} */ at) => {
      await at.storage.put(one, await seal(KEYS, one, new Uint8Array([0, 2, 1])));
      await at.storage.put(`${one}-1`, await seal(KEYS, `${one}-1`, new Uint8Array([2])));
      at.how.before = (act, name) => void (act === "get" && name === `${one}-1` && at.files.delete(name));
    };
    assert.deepEqual(await kept(vanishing), [[], [1], null]);
    // Not on the list, and the server fails to answer for it: nothing is known of it.
    const silent = async (/** @type {ReturnType<typeof folder>} */ at) => {
      await at.storage.put(one, await seal(KEYS, one, new Uint8Array([0, 2, 1])));
      at.how.before = (act, name) => {
        if (act === "get" && name === `${one}-1`) throw new StorageError(StorageFault.UNEXPECTED);
      };
    };
    assert.deepEqual(await kept(silent), [[], [], StorageFault.UNEXPECTED]);
    for (const fault of [StorageFault.UNREACHABLE, StorageFault.DENIED, StorageFault.UNEXPECTED]) {
      const failing = (/** @type {ReturnType<typeof folder>} */ at) => {
        at.how.before = (act) => {
          if (act === "get") throw new StorageError(fault);
        };
      };
      assert.deepEqual(await kept(failing), [[], [], fault]);
    }
    // Pressed Stop while it was on its way.
    let fetched = false;
    const stopped = await receive({ documents: documents.slice(0, 1), stopped: () => fetched }, (at) => {
      at.files.set(one, { content: bytes("rubbish"), modified: NOW });
      at.how.before = (act) => void (fetched = act === "get");
    });
    assert.deepEqual([stopped.stopped, stopped.damaged, stopped.asked], [true, [], [`get ${one}`]]);
    // The text is damaged for certain, the pictures are a later version's: one goes, nothing is promised.
    const mixed = await receive({ documents: [{ title: "Document 1", text: one, pictures: two, pictured: true }] }, (at) => {
      at.files.set(one, { content: bytes("rubbish"), modified: NOW });
      later(at, two);
    });
    assert.deepEqual([mixed.newer, mixed.damaged, mixed.removed, mixed.asked.at(-1)], [[1], [], [], `remove ${one}`]);
    // Half of a document that opens is not a document: neither the text without its pictures nor the other way round.
    for (const half of [one, two]) {
      const said = await receive({ documents: [{ title: "Document 1", text: one, pictures: two, pictured: true }] }, (at) => later(at, half));
      assert.deepEqual([said.newer, said.damaged, said.removed, said.log.filter((line) => !line.startsWith("step"))], [[1], [], [], []], half === one ? "the text" : "the pictures");
    }
  });

  it("stop between two of them, and a request cut by the Stop is no failure of the server", async () => {
    let written = 0;
    const stopped = await receive({ stopped: () => written >= 1, write: async () => (written += 1) > 0 });
    assert.deepEqual([stopped.written, stopped.stopped, stopped.fault, stopped.asked.length], [[1], true, null, 1]);
    let pressed = false;
    const cut = await receive({ stopped: () => pressed }, (at) => {
      at.how.before = (act) => {
        if (act !== "get") return;
        pressed = true;
        throw new StorageError(StorageFault.UNREACHABLE);
      };
    });
    assert.deepEqual([cut.written, cut.stopped, cut.fault], [[], true, null]);
    // Stopped while the last bytes were on their way: whole, and not written.
    let fetched = false;
    const late = await receive({
      stopped: () => fetched,
      open: async (document) => {
        fetched = true;
        return document;
      },
    });
    assert.deepEqual([late.written, late.stopped, late.log.filter((line) => line.startsWith("write"))], [[], true, []]);
  });

  it("end where the server or this device fails, and a fault of ours is not hidden", async () => {
    const fault = await receive({}, (at) => {
      at.how.before = (act, name) => {
        if (act === "get" && name === names[1]) throw new StorageError(StorageFault.DENIED);
      };
    });
    assert.deepEqual([fault.written, fault.fault, fault.asked.length], [[1], "denied", 2]);
    const failed = await receive({ write: async () => false });
    assert.deepEqual([failed.written, failed.failed, failed.asked.length], [[], true, 1]);
    await assert.rejects(receive({ open: async () => Promise.reject(new TypeError("ours")) }), TypeError);
  });

  it("are asked for only when the server has all of them, and weighed by its own list", () => {
    const [text = "", pictures = "", half = ""] = names;
    const file = (/** @type {number | null} */ size) => ({ name: "x", size, modified: NOW });
    const standing = /** @type {any} */ ({
      begun: null,
      states: [],
      contents: new Map([
        [text, { whole: true, files: [file(1000), file(24)] }],
        [pictures, { whole: true, files: [file(5000)] }],
        [half, { whole: false, files: [file(7)] }],
      ]),
    });
    /** @param {string | null} one @param {string | null} [other] @param {boolean} [pictured] */
    const named = (one, other = null, pictured = false) => ({ text: one, pictures: other, pictured });
    assert.equal(isWhole(standing, named(text)), true);
    assert.equal(isWhole(standing, named(text, pictures, true)), true);
    for (const short of [named(null), named(half), named(text, null, true), named(text, half, true)]) assert.equal(isWhole(standing, short), false);
    assert.equal(sizeOf(standing, named(text, pictures, true)), 6024);
    assert.equal(sizeOf(standing, named(text)), 1024);
    const laid = comingDocuments(
      new Map([["https://a.example/", named(text)], ["one", named(half)]]),
      standing,
      [article("https://a.example/"), article("https://b.example/")],
      [{ meta: book("one"), text: "" }],
    );
    assert.deepEqual([laid.whole.map((one) => [one.id, one.bytes]), laid.missing.map((one) => one.title)], [[["https://a.example/", 1024]], ["On https://b.example/", "A Book"]]);
  });
});

describeFolders("a file damaged on the server, all the way round (D367)", (folder) => {
  const url = "https://a.example/one";
  const pictures = { count: 1, bytes: PNG.length };
  const held = library({ articles: [article(url, { pictures }), article("https://a.example/two")] });
  const drawn = articlePictureEntries([{ url, index: 0, src: "https://a.example/a.png", mime: "image/png", width: 5, height: 5, data: PNG.buffer }]);
  const [a, b] = [newDevice(), newDevice()];

  /** What the device that has the documents sends. @param {ReturnType<typeof folder>} at */
  const send = async (at) =>
    sendCopy({
      storage: at.storage,
      key: KEY,
      device: a,
      state: await stateOf(held),
      contents: await contentsOf(KEYS, held),
      read: (content) => packed(content.kind === "article" ? articleEntries({ content: `<p>${content.row.title}</p>`, dir: null, lang: "en" }) : drawn, fflate),
      named: (state) => namedInState(state, fflate),
    });

  /**
   * What the other one downloads, with the documents it has already.
   *
   * @param {ReturnType<typeof folder>} at
   * @param {string[]} here
   */
  const download = async (at, here) => {
    const { copies, standing } = await otherCopies({ storage: at.storage, key: KEY, device: b, open: (state) => openState(state, fflate) });
    const [copy] = copies;
    assert.ok(copy !== undefined);
    const laid = comingDocuments(copy.named, standing, copy.articles.articles.filter((one) => !here.includes(one.url)), []);
    /** @type {string[]} */
    const texts = [];
    const report = await receiveDocuments({
      storage: at.storage,
      key: KEY,
      standing,
      documents: laid.whole,
      open: async ({ filed }, text, drawings) => (filed.kind === "article" ? articleOf(filed.article, text, drawings, fflate) : null),
      write: async ({ article: written, pictures: rows }) => texts.push(`${written.content} ${rows.length}`) > 0,
    });
    const titles = (/** @type {{ title: string }[]} */ documents) => documents.map(({ title }) => title);
    return { texts, missing: titles(laid.missing), damaged: titles(report.damaged), removed: titles(report.removed) };
  };

  it("is found by a download, sent again by the device that has the document, and brought by the next download", async () => {
    const at = folder();
    assert.equal((await send(at)).sent.length, 3);
    const contents = await contentsOf(KEYS, held);
    const ruined = contents.filter((content) => content.row === held.articles[0]).map((content) => content.name);
    assert.equal(ruined.length, 2);
    // What a server with a full disk makes of a file, and what a bad block does.
    const [text = "", drawings = ""] = ruined;
    at.files.set(text, { content: new Uint8Array(0), modified: NOW });
    const picture = at.files.get(drawings)?.content ?? new Uint8Array();
    at.files.set(drawings, { content: picture.map((byte, n) => (n === picture.length - 20 ? byte ^ 4 : byte)), modified: NOW });
    assert.deepEqual((await send(at)).sent, [], "a sending tells what is there by its name alone");

    const title = `On ${url}`;
    assert.deepEqual(await download(at, []), { texts: ["<p>On https://a.example/two</p> 0"], missing: [], damaged: [title], removed: [title] });
    // The states stay, and the other document.
    assert.deepEqual([...at.files.keys()].sort(), [stateName(a), ...contents.map((content) => content.name).filter((name) => !ruined.includes(name))].sort());
    // Before the sending it is one that is not on the server in full: nothing to ask the reader about.
    assert.deepEqual(await download(at, ["https://a.example/two"]), { texts: [], missing: [title], damaged: [], removed: [] });

    assert.deepEqual((await send(at)).sent.map((content) => content.name), ruined);
    assert.deepEqual(await download(at, ["https://a.example/two"]), { texts: [`<p>${title}</p> 1`], missing: [], damaged: [], removed: [] });
  });
});

describe("what of a copy is news (D365)", () => {
  /** @param {string} text @param {object} [more] @returns {any} */
  const saved = (text, more = {}) => {
    const built = buildPhrase({ id: text, text, translations: ["x"], langFrom: "en", langTo: "pl", now: 5 });
    assert.ok(built.ok);
    return { ...built.value, ...more };
  };
  /** @param {string} text @param {object} [more] @returns {any} */
  const row = (text, more = {}) => ({ text, translations: ["x"], langFrom: "en", langTo: "pl", createdAt: 5, ...more });

  it("is the phrases not here and those that would change one, by the write's own rule", () => {
    const here = [saved("bank"), saved("river"), saved("tree")];
    const rows = [row("Bank"), row("river", { recallCount: 3, lastRecallAt: 9 }), row("tree", { learnedAt: 50 }), row("new"), row("NEW"), row("")];
    const taken = phrasesToTake(rows, here, true, NOW);
    assert.deepEqual([taken.added.map((one) => one.text), taken.raised.map((one) => one.text), taken.counted], [["new"], ["river", "tree"], 1]);
    const kept = phrasesToTake(rows, here, false, NOW);
    assert.deepEqual([kept.added.length, kept.raised.map((one) => one.text), kept.counted], [1, ["river"], 1], "what is newer is taken without the box");
    // Written twice in one copy, the second changes nothing any more.
    assert.equal(phrasesToTake([row("river", { recallCount: 3 }), row("River", { recallCount: 2 })], here, true, NOW).raised.length, 1);
    // A phrase of another pair is another phrase.
    assert.equal(phrasesToTake([row("bank", { langTo: "de" })], here, true, NOW).added.length, 1);
  });

  it("is no news when everything is here, was deleted here or is not whole on the server", () => {
    const none = { coming: [], missing: [], phrases: [], counted: 0, highlights: 0, docNotes: 0, updated: 0, renoted: 0, bytes: { ticked: 0, all: 0 } };
    const still = { documents: 0, tagged: 0, titled: 0, learned: 0, relearned: 0, meanings: 0, marks: 0, docNotes: 0, removing: [], leftOut: 4, removingMarks: [], leftOutMarks: 1, removingPhrases: [], leftOutPhrases: 2 };
    assert.equal(bringsAnything({ ...none, missing: [coming({})], bytes: { ticked: 0, all: 5 } }, still), false);
    assert.equal(bringsAnything(none, null), false);
    for (const news of [{ coming: [coming({})] }, { phrases: [{ langFrom: "en", langTo: "pl" }] }, { counted: 1 }, { highlights: 1 }, { docNotes: 1 }]) {
      assert.equal(bringsAnything({ ...none, ...news }, null), true, Object.keys(news).join());
    }
    for (const part of ["documents", "tagged", "titled", "learned", "relearned", "meanings", "marks", "docNotes"]) {
      assert.equal(bringsAnything(none, { ...still, [part]: 1 }), true, part);
    }
    for (const part of ["removing", "removingMarks", "removingPhrases"]) assert.equal(bringsAnything(none, { ...still, [part]: [{}] }), true, part);
  });

  it("takes a place in an article only for the same saving", () => {
    const url = "https://a.example/";
    const position = /** @type {any} */ ({ docId: url, updatedAt: 9, blockIndex: 4 });
    const plan = (/** @type {number} */ savedAt) =>
      progressPlan(
        { articles: [article(url, { content: "", savedAt, position })], books: [] },
        { articles: [article(url)], books: [], positions: new Map([[url, /** @type {any} */ ({ ...position, blockIndex: 2, updatedAt: 1 })]]) },
        NOW,
      );
    assert.deepEqual([plan(5).articlePlaces.length, plan(5).recut], [1, 0]);
    assert.deepEqual([plan(6).articlePlaces.length, plan(6).recut], [0, 1], "a place counts the paragraphs of another text");
  });

  it("keeps the later date of what both devices have come to, and never one ahead of this clock", () => {
    const url = "https://a.example/";
    const moved = (/** @type {object} */ theirs, /** @type {object} */ mine) =>
      momentsAlone({ articles: [article(url, { content: "", ...theirs })], books: [] }, { articles: [article(url, mine)], books: [] }, NOW).articles[0]?.changed;
    assert.deepEqual(moved({ tags: ["b", "a"], changed: { tags: 20 } }, { tags: ["a", "b"], changed: { tags: 10, title: 3 } }), { tags: 20, title: 3 });
    assert.equal(moved({ tags: ["a"], changed: { tags: 20 } }, { tags: ["b"], changed: { tags: 10 } }), undefined, "a date of another set of tags is taken");
    assert.equal(moved({ tags: ["a"], changed: { tags: 5 } }, { tags: ["a"], changed: { tags: 10 } }), undefined);
    assert.deepEqual(moved({ title: "T", originalTitle: "O", changed: { title: 20 } }, { title: "T", originalTitle: "O", changed: { title: 10 } }), { title: 20 });
    assert.equal(moved({ title: "T", originalTitle: "O", changed: { title: 20 } }, { title: "U", originalTitle: "O", changed: { title: 10 } }), undefined);
    assert.equal(moved({ title: "T", originalTitle: "O", changed: { title: 20 } }, { title: "T" }), undefined, "the page's own title is taken for the reader's");
    assert.deepEqual(moved({ changed: { read: 20 } }, { changed: { read: 10 } }), { read: 20 });
    assert.equal(moved({ readAt: 20, changed: { read: 20 } }, { changed: { read: 10 } }), undefined);
    assert.deepEqual(moved({ changed: { restored: 20 } }, {}), { restored: 20 });
    assert.deepEqual(moved({ changed: { read: NOW + 5 } }, {}), { read: NOW });
    const books = momentsAlone(
      { articles: [], books: [/** @type {any} */ ({ id: "theirs", title: "A Book", author: "Somebody", readAt: null, changed: { tags: 9 } })] },
      { articles: [], books: [book("mine")] },
      NOW,
    ).books;
    assert.deepEqual(books, [{ id: "mine", changed: { tags: 9 } }], "a book is not found by its name");
  });

  it("is an old copy past the twelve months the deletions are kept", () => {
    assert.deepEqual([isOldCopy(NOW - REMOVED_KEPT_MS, NOW), isOldCopy(NOW - REMOVED_KEPT_MS - 1, NOW)], [false, true]);
  });
});

describe("what a download says (D365)", () => {
  const done = { written: [], missing: [], damaged: [], newer: [], removed: [], stopped: false, fault: null, failed: false };

  it("begins with how it ended, then what it brought and what it could not", () => {
    const one = coming({ title: "One" });
    const said = receivingSaid({ ...done, written: [one] }, ["Added 1 new article."], "webdav");
    assert.deepEqual(said, { end: "written", text: "Added 1 new article.", whole: true, last: false });
    const stopped = receivingSaid({ ...done, written: [one], stopped: true }, ["Added 1 new article."], "webdav");
    assert.match(stopped.text, /^Stopped\. What has been downloaded stays here;.* Added 1 new article\.$/);
    assert.deepEqual([stopped.tone, stopped.whole, stopped.last], [undefined, false, true]);
    const cut = receivingSaid({ ...done, written: [one], fault: "unreachable" }, ["Added 1 new article."], "webdav");
    assert.match(cut.text, /^Not everything was downloaded\. The server does not answer\./);
    assert.deepEqual([cut.tone, cut.whole, cut.last], ["error", false, true]);
    assert.match(receivingSaid({ ...done, fault: "denied" }, [], "webdav").text, /^Nothing was downloaded\. The server did not accept/);
    assert.match(receivingSaid({ ...done, fault: "denied" }, [], "dropbox").text, /^Nothing was downloaded\. Dropbox no longer accepts/);
    const failed = receivingSaid({ ...done, failed: true }, [], "webdav");
    assert.deepEqual([failed.tone, failed.last], ["error", true]);
    const short = receivingSaid({ ...done, missing: [one], damaged: [coming({ title: "Two" })] }, [], "webdav");
    assert.match(short.text, /^Nothing was downloaded\. These documents are not in your cloud in full yet, so they were not added: One\..*damaged: Two\.$/);
    assert.deepEqual([short.tone, short.whole, short.last], ["error", false, false]);
    assert.equal(receivingSaid({ ...done, written: [one], missing: [one] }, ["x"], "webdav").tone, undefined);
    const many = Array.from({ length: 7 }, (_, at) => coming({ title: `T${at}` }));
    assert.match(receivingSaid({ ...done, missing: many }, [], "webdav").text, /T0, T1, T2, T3, T4\.\.\./);
  });

  it("asks for a sending only where the damaged files are gone from the server (D367)", () => {
    const [one, two] = [coming({ title: "One" }), coming({ title: "Two" })];
    const damaged = "These documents could not be opened, because their files in your cloud are damaged";
    const send = 'Press "Send" on the device that has them.';
    const said = (/** @type {object} */ more) => receivingSaid({ ...done, written: [coming({})], ...more }, ["Added 1 new article."], "dropbox");
    assert.equal(said({ damaged: [one], removed: [one] }).text, `Added 1 new article. ${damaged}: One. ${send}`);
    assert.equal(said({ damaged: [one] }).text, `Added 1 new article. ${damaged}: One.`, "a sending is promised to help, and will pass the file by");
    assert.equal(said({ damaged: [one, two], removed: [two] }).text, `Added 1 new article. ${damaged}: One. ${damaged}: Two. ${send}`);
    assert.deepEqual([said({ damaged: [one], removed: [one] }).tone, said({ damaged: [one], removed: [one] }).whole], ["error", true]);
  });

  it("sends the reader of a later version's documents to the update, and does not call them damaged (D392)", () => {
    const [one, two] = [coming({ title: "One" }), coming({ title: "Two" })];
    const said = receivingSaid({ ...done, written: [coming({})], newer: [one, two] }, ["Added 1 new article."], "dropbox");
    assert.deepEqual([said.text, said.tone], ['Added 1 new article. These documents were sent by a newer version of re/read, so they were not added: One, Two. Update re/read on this device and press "Download" again.', "error"]);
  });

  it("is a paragraph for each device, and 'everything is here' only when all of it is", () => {
    /** @typedef {import("../src/reader/cloud-receive.js").Ending} Ending */
    const nothing = /** @type {Ending} */ ({ end: "nothing", missing: [] });
    const written = /** @type {Extract<Ending, { end: "written" }>} */ ({ end: "written", text: "Added.", whole: true, last: false });
    assert.deepEqual(endingsSaid([nothing, nothing], []), { text: "Everything in the copy is already on this device." });
    assert.deepEqual(endingsSaid([written, nothing, { ...written, text: "Also." }], []), { text: "Added.\nAlso." });
    assert.deepEqual(endingsSaid([nothing, { end: "cancelled" }], []), { text: "" }, "a copy put aside is said to be here");
    assert.match(endingsSaid([{ end: "nothing", missing: ["One"] }], []).text, /^These documents are not in your cloud in full yet.*One/);
    const some = endingsSaid([written], ["newer", "damaged"]);
    assert.match(some.text, /^Added\.\nCopies from other devices that could not be opened: 2\. .*newer version of re\/read/);
    assert.equal(some.tone, "error");
    assert.equal(endingsSaid([{ ...written, tone: "error" }], []).tone, "error");
  });

  it("tells a folder with no other device from one this code does not open", () => {
    assert.deepEqual(noCopySaid([]), { text: 'There is no copy from another device in your cloud yet. Press "Send" on that device.' });
    assert.match(noCopySaid(["sealed", "newer"]).text, /Nothing was downloaded\. The connection is in the settings/);
    assert.match(noCopySaid(["newer"]).text, /^Nothing was downloaded\. The copy in this folder was made by a newer version/);
    assert.equal(noCopySaid(["damaged"]).tone, "error");
  });

  it("has the day of the last one, and none before the first", () => {
    const mark = { device: "x", connected: true, since: null, ...NOTHING_YET };
    assert.equal(receivedSentence(mark), "");
    assert.equal(receivedSentence({ ...mark, receivedAt: NOW }), `Last downloaded to this device: ${momentSaid(NOW)}.`);
  });
});

describe("a download on the reading list page (D365)", () => {
  it("writes nothing before the press in the frame, and settles each turn whatever ends it", async () => {
    const script = await source("src/reader/reader.js");
    assert.match(bodyOf(script, "offerCloudCopy"), /settings: null,/, "a download offers the settings");
    for (const name of ["offerCloudCopy", "offerParts", "cloudNews", "renderBackupOffer", "newsAlone"]) {
      assert.doesNotMatch(bodyOf(script, name), /\b(?:importArticles|put\w+|set[A-Z]\w*(?:At|Tags|Title|Moments)|delete\w+|recordRemoved|sendMessage|writeConfig|receiveDocuments)\(/, `${name} writes`);
    }
    const parts = bodyOf(script, "offerParts");
    assert.match(parts, /if \(cloud\.turn\.stopped\(\)\) return cloud\.settle\(\{ end: "cancelled" \}\);\s*if \(pendingImport !== null \|\| pendingBackup !== null \|\| importBusy\) return cloud\.settle\(\{ end: "gone" \}\);\s*if \(!bringsAnything\(news, progress\)\) \{\s*await keepDeletions\(removal, phraseRemoval, new Set\(waiting\)\);\s*return cloud\.settle\(\{ end: "nothing"/);
    // The one thing written without a press, and only where there is no frame to press in (D391, `cloud-third-device.test.js`).
    assert.equal(script.split("keepDeletions(").length, 3);
    assert.match(parts, /pendingBackup\?\.cloud\?\.settle\(\{ end: "gone" \}\);\s*pendingImport = null;/, "a file's frame leaves the download waiting for ever");
    assert.match(bodyOf(script, "closeImportOffer"), /pendingBackup\?\.cloud\?\.settle\(\{ end: "gone" \}\);\s*pendingImport = null;\s*pendingBackup = null;/);
    assert.match(script, /importCancel\?\.addEventListener\("click", \(\) => \{[^}]*?pendingBackup\?\.cloud\?\.settle\(\{ end: "cancelled" \}\);\s*closeImportOffer\(\);/);
    assert.match(bodyOf(script, "runBackup"), /\} finally \{\s*setImportBusy\(false\);\s*\}\s*if \(ending !== null\) cloud\?\.settle\(ending\);/, "a download that failed leaves the section locked");
  });

  it("brings the documents before their highlights, and takes the rest only when it was not cut short", async () => {
    const running = bodyOf(await source("src/reader/reader.js"), "runBackup");
    const at = (/** @type {string} */ words) => {
      const found = running.indexOf(words);
      assert.ok(found !== -1, words);
      return found;
    };
    assert.ok(at("await receiveHere(cloud, fetched.whole, meter, sentences)") < at("kind: Message.RESTORE_VOCABULARY"));
    assert.ok(at("kind: Message.RESTORE_VOCABULARY") < at("marksImportPlan(laid.documents"));
    assert.ok(at("await takeProgress(") < at("await takeMoments("));
    assert.match(running, /const cut = received !== null && \(received\.stopped \|\| received\.failed\);/);
    assert.match(running, /const comingPhrases = cloud === undefined \? filedPhrases : cut \? \[\] : await phrasesNewHere\(filedPhrases, takesProgress\);/);
    assert.match(running, /if \(takesProgress && !cut && offered\.progress !== null\) \{/);
    assert.match(running, /if \(removal !== null && !cut\) \{/, "a stopped download deletes");
  });
});

describe("the public texts about a download (D365)", () => {
  it("promise the frame before any change, and name what the server still sees beside the encryption", async () => {
    const [guide = "", readme = "", privacy = "", format = ""] = await Promise.all(["docs/GUIDE.md", "README.md", "PRIVACY.md", "docs/SEALED-FORMAT.md"].map(source));
    assert.ok(guide.includes("Nothing in your library changes on this device until you press **Download** in the frame."));
    assert.ok(guide.includes("End-to-end encryption hides what is in the files, not that they are there. The server sees how many files there are, how large they are, when they were written and how many devices write there."));
    assert.doesNotMatch(guide, /it does not read it back/);
    assert.ok(readme.includes("Dropbox or your server sees the number, the sizes and the times of the files and how many devices write there, not what is in them"));
    assert.ok(privacy.includes("Nothing in your library is added, changed or deleted until you confirm it in the frame that shows what is new."));
    assert.ok(format.includes("A device that downloads reads the states of the others and never its own."));
    // What a download deletes on the reader's server is theirs to know (D367).
    assert.ok(privacy.includes("a download deletes the files of a document on the server when they are damaged and cannot be opened"));
    assert.ok(guide.includes("When a document's files on the server are damaged, **Download** deletes them there"));
    assert.ok(format.includes("it deletes the parts of a content that is damaged"));
    // A later version's documents wait for an update, and devices need not have the same one (D392).
    assert.ok(guide.includes("Your devices do not have to have the same version of re/read"));
    assert.ok(guide.includes("A file written by a newer version is never deleted."));
    assert.ok(format.includes("leaves the document out and asks for an update"));
    // And so is what a copy without news leaves here with no question (D391).
    assert.ok(privacy.includes("re/read keeps one thing from it without asking: the one-way codes and dates, described above, of what you deleted on that device."));
    assert.ok(guide.includes("From a copy that brings nothing new re/read still remembers, without a question, what you deleted on that device"));
  });
});
