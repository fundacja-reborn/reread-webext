import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { fromArticlesFile, toArticlesFile } from "../src/lib/store/articles-file.js";
import { BACKUP_ENTRIES, backupEntries } from "../src/lib/store/backup-file.js";
import { DocPart } from "../src/lib/store/changed.js";
import {
  REMOVED_KEPT_MS,
  RemovedKind,
  articleIdentity,
  asRemoval,
  bookIdentity,
  fromRemovedFile,
  keptRemovals,
  lastBorn,
  lastTouched,
  markIdentity,
  phraseIdentity,
  removalKey,
  removalPlan,
  toRemovedFile,
} from "../src/lib/store/removed.js";
import { savedArticle } from "../src/lib/store/saved-article.js";
import { Message, asRequest } from "../src/lib/protocol.js";

/**
 * What the reader deleted, remembered so that a backup can carry it (D359).
 */

/** @typedef {import("../src/lib/store/removed.js").Removal} Removal */
/** @typedef {import("../src/lib/store/removed.js").HeldDoc} HeldDoc */

/** @param {string} path */
const source = (path) => readFile(new URL(`../src/${path}`, import.meta.url), "utf8");

/**
 * @param {string} script
 * @param {string} name
 * @returns {string} the function's text, to the next function at the margin
 */
function bodyOf(script, name) {
  const at = script.search(new RegExp(`\\n(?:export )?(?:async )?function\\*? ${name}\\(`));
  assert.notEqual(at, -1, `no function ${name}`);
  const rest = script.slice(at + 1);
  const end = rest.search(/\n(?:export )?(?:async )?function\*? /);
  return end === -1 ? rest : rest.slice(0, end);
}

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const A = "a".repeat(64);
const B = "b".repeat(64);

/**
 * @param {string} key
 * @param {number} at
 * @param {string} [kind]
 * @returns {Removal}
 */
const gone = (key, at, kind = RemovedKind.ARTICLE) => ({ key, kind, at });

/**
 * @param {string} key
 * @param {number} touched
 * @param {Partial<HeldDoc>} [over]
 * @returns {HeldDoc}
 */
const held = (key, touched, over = {}) => ({ key, docId: `doc-${key[0]}`, kind: "article", title: `Title ${key[0]}`, touched, ...over });

const EMPTY = { removed: [], docs: [] };

describe("a deletion's row (D359)", () => {
  it("names the document by a digest, never by its address or its title", async () => {
    const key = await removalKey(RemovedKind.ARTICLE, articleIdentity("https://example.com/one"));
    assert.match(key, /^[0-9a-f]{64}$/);
    // Pinned: the key is what two devices, and two versions, must agree on.
    assert.equal(key, "c95586e963d8564a75cf3e7807c3b83d223b66d656baf38004797098c2644e5e");
    assert.equal(await removalKey(RemovedKind.ARTICLE, "https://example.com/one"), key);
    assert.notEqual(await removalKey(RemovedKind.ARTICLE, "https://example.com/two"), key);
    assert.notEqual(await removalKey(RemovedKind.BOOK, "https://example.com/one"), key, "an address and a title share a key");
    const text = toRemovedFile([gone(key, 5)]);
    assert.doesNotMatch(text, /example/);
  });

  it("knows a book by the title it came with and its author, whatever the reader named it and whichever id it drew", async () => {
    const came = { title: "A Novel", author: "Somebody" };
    const renamed = { title: "My name for it", originalTitle: "A Novel", author: "Somebody" };
    assert.equal(bookIdentity(came), bookIdentity(renamed));
    assert.notEqual(bookIdentity(came), bookIdentity({ title: "A Novel", author: "Somebody else" }));
    assert.equal(bookIdentity({ title: "A Novel", author: null }), bookIdentity({ title: "A Novel" }));
    assert.equal(await removalKey(RemovedKind.BOOK, bookIdentity(came)), "32fa0ec1af4006e48401af7782b91a7a730fe84c9a1c9bad9583250031319318");
  });

  it("is read back only when it is one", () => {
    assert.deepEqual(asRemoval({ key: A, kind: "article", at: 5, title: "leaked" }), gone(A, 5));
    assert.deepEqual(asRemoval(gone(B, 5, "book")), gone(B, 5, "book"));
    for (const broken of [null, "x", {}, gone("short", 5), gone(A.toUpperCase(), 5), gone(A, 0), gone(A, Number.NaN), { ...gone(A, 5), at: "5" }, gone(A, 5, "folder")]) {
      assert.equal(asRemoval(broken), null, JSON.stringify(broken));
    }
  });

  it("is kept twelve months", () => {
    assert.equal(REMOVED_KEPT_MS, 365 * DAY);
    const rows = [gone(A, NOW - 364 * DAY), gone(B, NOW - 365 * DAY)];
    assert.deepEqual(keptRemovals(rows, NOW), [rows[0]]);
  });
});

describe("the backup's entry of deletions (D359)", () => {
  it("reads back what it wrote, in one order whatever order the rows came in", () => {
    const rows = [gone(B, 6), gone(A, 7, "book"), gone(A, 5)];
    const text = toRemovedFile(rows);
    assert.equal(text, toRemovedFile([...rows].reverse()));
    assert.deepEqual(fromRemovedFile(text), { removed: [gone(A, 5), gone(B, 6), gone(A, 7, "book")], invalid: 0 });
  });

  it("holds nothing when the text is not this file, and counts a row it cannot read", () => {
    for (const text of ["", "[]", "null", "{}", '{"format":"reread-progress","removed":[]}', '{"format":"reread-removed"}']) {
      assert.deepEqual(fromRemovedFile(text), { removed: [], invalid: 0 }, text);
    }
    const torn = JSON.stringify({ format: "reread-removed", version: 1, removed: [gone(A, 5), { key: "x" }] });
    assert.deepEqual(fromRemovedFile(torn), { removed: [gone(A, 5)], invalid: 1 });
  });

  it("goes into the backup of everything and never into a selection", () => {
    const input = { app: "1", now: 5, articles: [], marks: new Map(), pictures: false, positions: new Map(), phrases: [], highlights: [], settings: null, removed: [gone(A, 5)] };
    const entry = backupEntries(input).find((one) => one.name === BACKUP_ENTRIES.removed);
    assert.ok(entry !== undefined);
    assert.deepEqual(fromRemovedFile(new TextDecoder().decode(entry.data)).removed, [gone(A, 5)]);
    assert.ok(!backupEntries({ ...input, selection: true }).some((one) => one.name === "removed.json"), "a selection would delete somebody else's documents");
  });
});

describe("what a deletion is weighed against (D359)", () => {
  it("is the latest moment of anything the reader did to the document", () => {
    assert.equal(lastTouched({ created: 10 }), 10);
    assert.equal(lastTouched({ created: 10, readAt: null }), 10);
    const mark = { segmentIndex: 0, start: { block: 0, offset: 0 }, end: { block: 0, offset: 1 }, color: "yellow", createdAt: 60, text: "q" };
    /** @type {[string, Omit<import("../src/lib/store/removed.js").Touches, "created">, number][]} */
    const touches = [
      ["read", { readAt: 20 }, 20],
      ["title or tags", { changed: { title: 30, tags: 25 } }, 30],
      ["the place", { positionAt: 40 }, 40],
      ["the note", { noteAt: 50 }, 50],
      ["a highlight", { marks: [mark] }, 60],
      ["a highlight's note", { marks: [{ ...mark, changed: { note: 70 } }] }, 70],
    ];
    for (const [what, touch, latest] of touches) assert.equal(lastTouched({ created: 10, ...touch }), latest, what);
    assert.equal(lastTouched({ created: Number.NaN, positionAt: Number.NaN }), 0);
  });

  it("is, for a document of the file, when it was saved there or brought back there, and not when it was read", () => {
    assert.equal(lastBorn({ created: 10 }), 10);
    assert.equal(lastBorn({ created: 10, changed: { title: 99, read: 98, tags: 97 } }), 10);
    assert.equal(lastBorn({ created: 10, changed: { [DocPart.RESTORED]: 40 } }), 40);
    assert.equal(lastBorn({ created: 50, changed: { [DocPart.RESTORED]: 40 } }), 50);
  });

  it("travels with the article: the moment it was brought back is in the file and out of it", () => {
    const article = savedArticle({ url: "https://example.com/one", title: "One", content: "<p>x</p>", dir: null, lang: "en", savedAt: 10 });
    assert.ok(article !== null);
    const filed = fromArticlesFile(toArticlesFile([{ ...article, changed: { restored: 40 } }], new Map())).articles[0];
    assert.deepEqual(filed?.changed, { restored: 40 });
  });
});

describe("a deletion on the other device (D359)", () => {
  it("deletes the document here when nothing was done to it here since, and is remembered here", () => {
    const plan = removalPlan({ removed: [gone(A, NOW - DAY)], docs: [] }, { removed: [], docs: [held(A, NOW - 2 * DAY), held(B, 1)] }, NOW);
    assert.deepEqual(plan.toDelete, [{ ...held(A, NOW - 2 * DAY), at: NOW - DAY }]);
    assert.deepEqual(plan.toRecord, [gone(A, NOW - DAY)]);
    assert.deepEqual(plan.outlived, []);
    assert.equal(plan.leftOut.size, 0);
  });

  it("loses to later work here, at the same moment too, and is then not remembered", () => {
    for (const touched of [NOW - DAY, NOW - DAY + 1]) {
      const plan = removalPlan({ removed: [gone(A, NOW - DAY)], docs: [] }, { removed: [], docs: [held(A, touched)] }, NOW);
      assert.deepEqual(plan.toDelete, []);
      assert.deepEqual(plan.outlived, [held(A, touched)], "the frame has no document to name");
      assert.deepEqual(plan.toRecord, []);
    }
  });

  it("is remembered for a document that never was here, so a third device hears of it", () => {
    const plan = removalPlan({ removed: [gone(A, NOW - DAY)], docs: [] }, EMPTY, NOW);
    assert.deepEqual(plan.toRecord, [gone(A, NOW - DAY)]);
    const known = removalPlan({ removed: [gone(A, NOW - DAY)], docs: [] }, { removed: [gone(A, NOW - DAY)], docs: [] }, NOW);
    assert.deepEqual(known.toRecord, [], "the same news is written twice");
    const later = removalPlan({ removed: [gone(A, NOW - DAY)], docs: [] }, { removed: [gone(A, NOW - 2 * DAY)], docs: [] }, NOW);
    assert.equal(later.toRecord.length, 1);
  });

  it("is void when the same file still holds the document", () => {
    const plan = removalPlan({ removed: [gone(A, NOW - DAY)], docs: [{ key: A, born: 1 }] }, { removed: [], docs: [held(A, 1)] }, NOW);
    assert.deepEqual([plan.toDelete, plan.toRecord], [[], []]);
  });

  it("is void past its twelve months, and one from a clock set ahead is held to the present", () => {
    const old = removalPlan({ removed: [gone(A, NOW - 366 * DAY)], docs: [] }, { removed: [], docs: [held(A, 1)] }, NOW);
    assert.deepEqual([old.toDelete, old.toRecord], [[], []]);
    const ahead = removalPlan({ removed: [gone(A, NOW + 400 * DAY)], docs: [] }, { removed: [], docs: [held(A, NOW - 1)] }, NOW);
    assert.equal(ahead.toDelete[0]?.at, NOW);
    assert.deepEqual(ahead.toRecord, [gone(A, NOW)], "a future moment is remembered as it came");
    assert.deepEqual(removalPlan({ removed: [gone(A, NOW + DAY)], docs: [] }, { removed: [], docs: [held(A, NOW)] }, NOW).toDelete, [], "what was done here this moment is deleted by a clock set ahead");
  });

  it("takes every untouched copy of a book, and is not remembered while one copy stays", () => {
    const two = [held(A, 5, { docId: "one", kind: "book" }), held(A, NOW, { docId: "two", kind: "book" })];
    const plan = removalPlan({ removed: [gone(A, NOW - DAY, "book")], docs: [] }, { removed: [], docs: two }, NOW);
    assert.deepEqual(plan.toDelete.map((doc) => doc.docId), ["one"]);
    assert.deepEqual(plan.outlived.map((doc) => doc.docId), ["two"]);
    assert.deepEqual(plan.toRecord, []);
  });

  it("weighs by the latest of two rows for one document", () => {
    const plan = removalPlan({ removed: [gone(A, NOW - 1), gone(A, NOW - 9)], docs: [] }, { removed: [], docs: [held(A, NOW - 5)] }, NOW);
    assert.equal(plan.toDelete[0]?.at, NOW - 1);
  });
});

describe("a deletion here against the file's documents (D359)", () => {
  it("keeps the document out, however much was read of it there since", () => {
    for (const born of [NOW - 2 * DAY, NOW - DAY]) {
      const plan = removalPlan({ removed: [], docs: [{ key: A, born }, { key: B, born: 1 }] }, { removed: [gone(A, NOW - DAY)], docs: [] }, NOW);
      assert.deepEqual([...plan.leftOut], [A]);
    }
  });

  it("lets it in when it was saved or brought back there after the deletion here", () => {
    const plan = removalPlan({ removed: [], docs: [{ key: A, born: NOW - DAY + 1 }] }, { removed: [gone(A, NOW - DAY)], docs: [] }, NOW);
    assert.equal(plan.leftOut.size, 0);
  });

  it("is forgotten past its twelve months", () => {
    const plan = removalPlan({ removed: [], docs: [{ key: A, born: 1 }] }, { removed: [gone(A, NOW - 366 * DAY)], docs: [] }, NOW);
    assert.equal(plan.leftOut.size, 0);
  });

  it("goes by the latest copy the file holds", () => {
    const docs = [{ key: A, born: 1 }, { key: A, born: NOW }, { key: A, born: 2 }];
    assert.equal(removalPlan({ removed: [], docs }, { removed: [gone(A, NOW - DAY)], docs: [] }, NOW).leftOut.size, 0);
  });
});

describe("where the deletions are written and read (D359)", () => {
  it("the store of deletions is one more in the reading list's database, made behind the guard the others have", async () => {
    const db = await source("lib/store/library-db.js");
    assert.match(db, /const DB_VERSION = 6;/);
    assert.match(db, /if \(!db\.objectStoreNames\.contains\(REMOVED\)\) db\.createObjectStore\(REMOVED, \{ keyPath: "key" \}\);/);
    assert.match(db, /const ALL_STORES = \[[^\]]*REMOVED\];/);
    assert.match(db, /removed: transaction\.objectStore\(REMOVED\),/);
  });

  it("an article's and a book's deletion is written by the transaction that deletes, and only for the reader's own", async () => {
    const article = bodyOf(await source("lib/store/articles.js"), "deleteArticle");
    assert.match(article, /const removal = await removalOf\(RemovedKind\.ARTICLE, articleIdentity\(url\), removedAt\);\s*await withLibrary\("readwrite", async \(stores\) => \{\s*const held = \(await promisify\(stores\.meta\.getKey\(url\)\)\) !== undefined;\s*if \(removal !== null && held\) await rememberRemoval\(stores, removal\);/);
    const book = bodyOf(await source("lib/store/books.js"), "deleteBook");
    assert.match(book, /const leaving = removedAt === undefined \? null : await getBook\(id\);/);
    assert.match(book, /if \(!twin\) await rememberRemoval\(stores, removal\);/, "one of two copies deleted is remembered as the book deleted");
    const reader = await source("reader/reader.js");
    assert.equal([...reader.matchAll(/deleteBook\([^)]*, Date\.now\(\)\)/g)].length, 2);
    assert.equal([...reader.matchAll(/deleteArticle\([^)]*, Date\.now\(\)\)/g)].length, 2);
    // A failed import tidied away and the older copy replaced (D355) are not the reader deleting a book.
    assert.match(bodyOf(reader, "writeBook"), /await deleteBook\(id\)\.catch/);
    assert.match(bodyOf(reader, "runReplace"), /await deleteBook\(older\.id\);/);
    for (const file of ["reader/import-book.js", "reader/import-markdown.js"]) assert.match(await source(file), /await deleteBook\(bookId\)\.catch/);
  });

  it("nothing is remembered in a private window, and nothing without a moment", async () => {
    const rows = await source("lib/store/removed-rows.js");
    assert.match(bodyOf(rows, "remembersRemovals"), /return copiesWritable\(\);/);
    assert.match(bodyOf(rows, "removalOf"), /if \(at === undefined \|\| !remembersRemovals\(\)\) return null;/);
    assert.match(bodyOf(rows, "recordRemoved"), /if \(removals\.length === 0 \|\| !remembersRemovals\(\)\) return;/);
    assert.match(bodyOf(await source("lib/store/removed-store.js"), "rememberRemoval"), /if \(standing !== null && standing\.at >= removal\.at\) return;/);
  });

  it("every write that makes a document exist forgets its deletion in the same transaction, the key worked out before", async () => {
    const articles = await source("lib/store/articles.js");
    const saving = bodyOf(articles, "putArticle");
    assert.ok(saving.indexOf("await keyIfRemoved(RemovedKind.ARTICLE") < saving.indexOf('await withLibrary("readwrite"'), "a digest inside the transaction ends it");
    assert.match(saving, /saved = await forgetRemoval\(stores, removedKey, saved, saved\.savedAt, Date\.now\(\)\);\s*const \{ content, dir, lang, \.\.\.meta \} = saved;/);
    const importing = bodyOf(articles, "importArticles");
    assert.ok(importing.indexOf("await removalKey(") < importing.indexOf('await withLibrary("readwrite"'));
    assert.match(importing, /const article = await forgetRemoval\(stores, removedKeys\.get\(filed\.url\), filed, filed\.savedAt, now\);/);
    const books = await source("lib/store/books.js");
    assert.match(bodyOf(books, "putBook"), /const row = await forgetRemoval\(stores, removedKey, book, book\.addedAt, Date\.now\(\)\);\s*await promisify\(stores\.books\.put\(row\)\);/);
    const forgetting = bodyOf(await source("lib/store/removed-store.js"), "forgetRemoval");
    assert.match(forgetting, /await promisify\(stores\.removed\.delete\(key\)\);\s*if \(lastBorn\(\{ created, changed: row\.changed \}\) > standing\.at\) return row;\s*return withChange\(\{ \.\.\.row \}, DocPart\.RESTORED, now\);/);
  });

  it("the rows past twelve months go at every opening of the page", async () => {
    assert.match(bodyOf(await source("lib/store/books.js"), "sweepOrphanSegments"), /await sweepRemoved\(stores, Date\.now\(\)\);/);
    assert.match(await source("reader/reader.js"), /void sweepOrphanSegments\(\)\.catch/);
    assert.match(bodyOf(await source("lib/store/removed-store.js"), "sweepRemoved"), /if \(typeof at === "number" && at > now - REMOVED_KEPT_MS\) continue;/);
  });
});

describe("a highlight's deletion (D360)", () => {
  const mark = { createdAt: 1000, text: "a quote" };

  it("names the highlight by its document, the moment it was drawn and its words, and not by its place", async () => {
    const one = markIdentity("https://example.com/one", mark);
    assert.equal(one, markIdentity("https://example.com/one", { .../** @type {any} */ (mark), start: { block: 9, offset: 9 }, color: "pink", note: "x" }));
    assert.notEqual(one, markIdentity("https://example.com/two", mark));
    assert.notEqual(one, markIdentity("https://example.com/one", { ...mark, createdAt: 1001 }));
    assert.notEqual(one, markIdentity("https://example.com/one", { ...mark, text: "a quote longer" }), "a highlight given another shape is the same one");
    assert.equal(await removalKey(RemovedKind.MARK, one), "2f938400fd2776235fd20d557236ab53b1e9e08b2f289cfee34f11c73bf1bd95");
    assert.deepEqual(asRemoval(gone(A, 5, "mark")), gone(A, 5, "mark"));
  });

  it("is weighed by when the highlight was drawn and what was changed on it since, in both directions", () => {
    /** @type {HeldDoc} */
    const here = { ...held(A, 0), kind: "mark", touched: lastTouched({ created: 1000, changed: { note: NOW - 5 } }) };
    assert.equal(removalPlan({ removed: [gone(A, NOW - 6, "mark")], docs: [] }, { removed: [], docs: [here] }, NOW).toDelete.length, 0, "a note written later is deleted");
    assert.equal(removalPlan({ removed: [gone(A, NOW - 4, "mark")], docs: [] }, { removed: [], docs: [here] }, NOW).toDelete.length, 1);
    const born = lastBorn({ created: 1000, changed: { note: NOW } });
    assert.equal(removalPlan({ removed: [], docs: [{ key: A, born }] }, { removed: [gone(A, NOW - 4, "mark")], docs: [] }, NOW).leftOut.size, 1, "a note written there brings a deleted highlight back");
    const again = lastBorn({ created: 1000, changed: { restored: NOW } });
    assert.equal(removalPlan({ removed: [], docs: [{ key: A, born: again }] }, { removed: [gone(A, NOW - 4, "mark")], docs: [] }, NOW).leftOut.size, 0);
  });

  it("is written by every press that takes a highlight away, and by no other write", async () => {
    const reader = await source("reader/reader.js");
    for (const name of ["commitSpan", "onMarkDeletePress", "removeNoticeMark"]) {
      assert.match(bodyOf(reader, name), /await putMarks\(target\.url, docMarks, Date\.now\(\)\);/, name);
    }
    assert.match(bodyOf(reader, "deleteMarkRow"), /await putMarks\(row\.docId, kept, Date\.now\(\)\);/);
    assert.equal([...reader.matchAll(/putMarks\([^;]*Date\.now\(\)\)/g)].length, 4);
    // A place healed, a deletion a file brought: the list, and nothing remembered by it.
    assert.match(bodyOf(reader, "adoptHealedMarks"), /void putMarks\(target\.url, docMarks\)\.catch/);
    assert.match(bodyOf(reader, "deleteMarksHere"), /await putMarks\(docId, kept\);/);
  });

  it("dates a highlight given another shape, so its old words do not count as deleted when it has them again", async () => {
    assert.match(bodyOf(await source("reader/reader.js"), "commitSpan"), /\.\.\.\(reshaped === undefined \? \{\} : \{ \[MarkPart\.RESTORED\]: Date\.now\(\) \}\),/);
  });

  it("is worked out before the transaction that writes the list, by comparing it with the one that stood", async () => {
    const store = await source("lib/store/marks.js");
    const writing = bodyOf(store, "putMarks");
    assert.match(writing, /const changes = at === undefined \? null : await markChanges\(docId, await getMarks\(docId\), marks, at\);\s*await withLibrary\("readwrite"/);
    assert.match(writing, /for \(const removal of changes\?\.removals \?\? \[\]\) await rememberRemoval\(stores, removal\);\s*for \(const key of changes\?\.fresh \?\? \[\]\) await promisify\(stores\.removed\.delete\(key\)\);/);
    const comparing = bodyOf(await source("lib/store/removed-rows.js"), "markChanges");
    assert.match(comparing, /if \(!remembersRemovals\(\)\) return/);
    assert.match(comparing, /const gone = standing\.filter\(\(mark\) => !after\.has\(self\(mark\)\)\);\s*const came = next\.filter\(\(mark\) => !before\.has\(self\(mark\)\)\);/);
    // An import that writes a deleted highlight again forgets the deletion.
    assert.match(bodyOf(store, "putMarksRows"), /const keys = await markKeysIfRemoved\(rows\);\s*await withLibrary[\s\S]*?const marks = await forgetMarks\(stores, keys, listed, Date\.now\(\)\);/);
    assert.match(bodyOf(await source("lib/store/articles.js"), "importArticles"), /const written = await forgetMarks\(stores, markKeys, marks, now\);/);
  });

  it("is followed before the file's highlights are added: a new shape would overlap the old one", async () => {
    const running = bodyOf(await source("reader/reader.js"), "runBackup");
    const deleting = running.indexOf("await deleteMarksHere(leavingMarks);");
    const planning = running.indexOf("const plan = marksImportPlan(");
    assert.ok(deleting !== -1 && deleting < planning);
    assert.match(running, /const leavingMarks = cut\s*\? \[\]\s*: \(removal\?\.marks \?\? \[\]\)\.filter\(\(mark\) => namedMarks\.has\(/, "a highlight the frame did not name is deleted");
    // The ones deleted here stay out of both entries that hold them.
    assert.match(running, /marks: comingMarks\(article\.marks\) \}\)\);/);
    assert.match(running, /\.map\(\(doc\) => \(\{ \.\.\.doc, marks: comingMarks\(doc\.marks\) \}\)\);/);
  });

  it("is named in the frame by its words, and is counted once: not again when its document goes or stays out", async () => {
    const reader = await source("reader/reader.js");
    assert.match(bodyOf(reader, "renderBackupOffer"), /if \(index === removingMarksAt\) \{\s*item\.append\(titlesList\(removingMarks\.map\(\(mark\) => firstWords\(mark\.title\)\), REMOVAL_TITLES\)\);/);
    const plan = bodyOf(reader, "removalsOf");
    assert.match(plan, /doc\.kind === "mark" && !going\.has\(doc\.docId\)/);
    assert.match(plan, /leftOutMarks: outMarks\.filter\(\(key\) => !plan\.leftOut\.has\(markDocs\.get\(key\) \?\? ""\)\)\.length,/);
  });

  it("is promised in the user guide and the privacy note", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /A single highlight follows the same rule: one you deleted on the other device is deleted here, and one you deleted here is not brought back\./);
    assert.match(guide, /A highlight you made longer or shorter there takes its new length here\./);
    assert.doesNotMatch(guide, /A highlight you deleted on one device is not deleted on the other/);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /for a highlight, of its document's address or title, the moment it was drawn and its words/);
  });
});

describe("a saved phrase's deletion (D361)", () => {
  const bank = { langFrom: "en", langTo: "pl", normalized: "bank" };

  it("names the phrase by its pair and its normalized words, the key it is saved under", async () => {
    assert.equal(await removalKey(RemovedKind.PHRASE, phraseIdentity(bank)), "ea48f180f2d8c06f73fa4d117a61c1007a42c40a398c08fe48ef9e2b37ef3fe0");
    for (const other of [{ ...bank, langFrom: "de" }, { ...bank, langTo: "uk" }, { ...bank, normalized: "banks" }]) {
      assert.notEqual(phraseIdentity(other), phraseIdentity(bank));
    }
    assert.deepEqual(asRemoval(gone(A, 5, "phrase")), gone(A, 5, "phrase"));
  });

  it("goes to the background with the box and never without it, and a list that will not read refuses the message", () => {
    const rows = [{ langFrom: "en", langTo: "pl", text: "bank", translations: ["brzeg"] }];
    const base = { kind: Message.RESTORE_VOCABULARY, rows };
    const deletions = { leaving: [bank], removed: [gone(A, 5, "phrase")] };
    const asked = asRequest({ ...base, newer: true, ...deletions });
    assert.ok(asked !== null && asked.kind === Message.RESTORE_VOCABULARY);
    assert.deepEqual([asked.leaving, asked.removed], [[bank], [gone(A, 5, "phrase")]]);
    const unasked = asRequest({ ...base, ...deletions });
    assert.ok(unasked !== null && !("leaving" in unasked) && !("removed" in unasked), "phrases are deleted without the box");
    const plain = asRequest({ ...base, newer: true, leaving: [], removed: [] });
    assert.ok(plain !== null && !("leaving" in plain) && !("removed" in plain));
    for (const broken of [{ leaving: "bank" }, { leaving: [{ ...bank, normalized: "" }] }, { leaving: [null] }, { removed: [{ key: "x" }] }, { removed: {} }]) {
      assert.equal(asRequest({ ...base, newer: true, ...broken }), null, JSON.stringify(broken));
    }
  });

  it("is remembered for the reader's own press on the phrases page, and not for the step the touch chain takes back", async () => {
    assert.match(bodyOf(await source("vocab/vocab.js"), "deleteOne"), /kind: Message\.DELETE_PHRASE, text: phrase\.phrase, remember: true, \.\.\.pairOf\(phrase\) \}/);
    assert.match(await source("content/reading.js"), /void ask\(\{ kind: Message\.DELETE_PHRASE, text: kept\.text \}\);/, "a word the reader never decided about would be deleted on their other device");
    assert.match(bodyOf(await source("background/vocabulary.js"), "deletePhrase"), /const at = request\.remember === true \? Date\.now\(\) : undefined;/);
    const store = await source("lib/store/vocab.js");
    assert.match(bodyOf(store, "deletePhrase"), /const removal = at === undefined \? null : \{ key: await removedKey\(key\), kind: RemovedKind\.PHRASE, at \};[\s\S]*?if \(id === undefined\) return false;\s*if \(removal !== null\) await rememberRemoval\(stores, removal\);\s*await promisify\(store\.delete\(id\)\);/);
    assert.match(bodyOf(store, "deleteLearned"), /if \(key !== undefined\) await rememberRemoval\(stores, \{ key, kind: RemovedKind\.PHRASE, at \}\);\s*await promisify\(store\.delete\(phrase\.id\)\);/);
  });

  it("has a store of its own in the vocabulary's database, made for a new one and an old one alike", async () => {
    const store = await source("lib/store/vocab.js");
    assert.match(store, /const DB_VERSION = 2;/);
    assert.match(store, /if \(!db\.objectStoreNames\.contains\(REMOVED\)\) db\.createObjectStore\(REMOVED, \{ keyPath: "key" \}\);\s*if \(db\.objectStoreNames\.contains\(PHRASES\)\) return;/, "an older vocabulary gets no store of deletions");
    assert.match(store, /db\.transaction\(\[PHRASES, REMOVED\], mode\)/);
  });

  it("is forgotten by every write that saves the phrase again, the keys worked out before the transaction", async () => {
    const store = await source("lib/store/vocab.js");
    for (const name of ["putPhrase", "putMissingPhrases", "restorePhrases"]) {
      const writing = bodyOf(store, name);
      assert.ok(writing.indexOf("await keysIfRemoved(") !== -1 && writing.indexOf("await keysIfRemoved(") < writing.indexOf('withPhrases("readwrite"'), name);
      assert.match(writing, /await forgetRemoval\(stores, keys\.get\(phrase\), phrase, phrase\.createdAt, Date\.now\(\)\);/, name);
    }
    assert.match(await source("background/vocabulary.js"), /await sweepRemovedPhrases\(Date\.now\(\)\);/, "a deletion is kept past its twelve months");
  });

  it("is laid against the vocabulary by the documents' rules, named in the frame, and written by the background", async () => {
    const reader = await source("reader/reader.js");
    const plan = bodyOf(reader, "phraseRemovalsOf");
    assert.match(plan, /if \(theirs\.length === 0 && mine\.length === 0\) return null;/);
    assert.match(plan, /born: lastBorn\(\{ created: row\.createdAt \?\? 0, changed: row\.changed \}\),/);
    assert.match(plan, /touched: Math\.max\(\s*phrase\.learnedAt \?\? 0,\s*lastTouched\(\{ created: phrase\.createdAt, changed: phrase\.changed \}\),\s*\),/);
    assert.match(bodyOf(reader, "removalsOf"), /removed\.filter\(\(row\) => row\.kind !== RemovedKind\.PHRASE\)/, "a phrase's deletion is written into the reading list's database");
    assert.match(bodyOf(reader, "renderBackupOffer"), /item\.append\(titlesList\(removingPhrases\.map\(\(phrase\) => firstWords\(phrase\.title\)\), REMOVAL_TITLES\)\);/);
    const running = bodyOf(reader, "runBackup");
    assert.match(running, /const leavingPhrases = \(phraseRemoval\?\.leaving \?\? \[\]\)\.filter\(\(one\) => namedPhrases\.has\(one\.key\)\);/);
    assert.match(running, /const phraseRemoval =\s*takesProgress && !cut \?/);
    assert.match(running, /if \(comingPhrases\.length > 0 \|\| leavingPhrases\.length > 0 \|\| phraseDeletions\.length > 0\) \{/, "a file with no phrase left cannot delete one");
    const restoring = bodyOf(await source("background/vocabulary.js"), "restoreFromBackup");
    assert.match(restoring, /await followRemovals\(leaving, deletions\);/);
  });

  it("is promised in the user guide and the privacy note", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /A saved phrase you deleted for good from the \*\*Learned\*\* list follows the same rule/);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /for a saved phrase, of its language pair and its words/);
  });
});

describe("the import that follows deletions (D359)", () => {
  it("names what it would delete before the press, and deletes only what it named", async () => {
    const reader = await source("reader/reader.js");
    const rendering = bodyOf(reader, "renderBackupOffer");
    assert.match(rendering, /if \(removing\.length > 0\) lines\.push\(plural\(removing\.length, "reader_backup_part_removed"\)\);/);
    assert.match(rendering, /if \(index === removingAt\) item\.append\(documentsList\(removing, REMOVAL_TITLES\)\);/);
    assert.match(rendering, /plural\(offer\.progress\.leftOut, "reader_backup_part_left_out"\)/);
    // The sample of the file's articles stands under the line that counts
    // them: after the whole list it read as more documents to be deleted.
    assert.match(rendering, /if \(index === 0 && offer\.articles\.length > 0\) \{\s*item\.append\(titlesList\(offer\.sample \?\? offer\.articles\.map\(\(article\) => article\.title\), SAMPLE_TITLES\)\);/);
    assert.match(rendering, /const lines = \[\];\s*if \(offer\.articles\.length > 0\) \{\s*lines\.push\(plural\(offer\.articles\.length, "reader_backup_part_articles"/, "the first line is not the articles'");
    assert.doesNotMatch(rendering, /importSample\.append/);
    const listing = bodyOf(reader, "titlesList");
    assert.match(listing, /item\.textContent = title;/);
    assert.doesNotMatch(listing, /innerHTML/);
    const running = bodyOf(reader, "runBackup");
    // Named, and not opened since the press (`cloud-page.test.js` runs it).
    assert.match(running, /const leaving = removal\.documents\.filter\(\s*\(doc\) => named\.has\(doc\.docId\) && /);
    assert.match(running, /for \(const doc of leaving\) \{/);
    assert.match(running, /await recordRemoved\(removal\.toRecord\.filter\(\(row\) => !unnamed\.has\(row\.key\)\)\);/);
  });

  it("follows deletions only with the box, and only for a backup of everything", async () => {
    const reader = await source("reader/reader.js");
    const running = bodyOf(reader, "runBackup");
    assert.match(running, /const removal = takesProgress\s*\? await removalsOf\(/);
    const offering = bodyOf(reader, "offerParts");
    assert.match(offering, /const removed = parts\.manifest\?\.scope === "everything" \? \(parts\.removed\?\.removed \?\? \[\]\) : \[\];/);
    assert.match(offering, /parts\.manifest\?\.scope === "everything" \? await removalsOf\(\{ removed, articles, books: filed, highlights \}\) : null;/);
    // The deletions after every part that adds or moves.
    assert.ok(running.indexOf("await takeProgress(") < running.indexOf("for (const doc of leaving)"));
  });

  it("weighs a document here by everything its rows date", async () => {
    const plan = bodyOf(await source("reader/reader.js"), "removalsOf");
    assert.match(plan, /lastTouched\(\{\s*created,\s*readAt: row\.readAt,\s*changed: row\.changed,\s*positionAt: placeAt\(positions\.get\(docId\)\),\s*marks: standing\.marks\.get\(docId\),\s*noteAt: standing\.noteMoments\.get\(docId\),\s*\}\)/);
  });

  it("is promised in the user guide, the privacy note and the README", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /A document you deleted on the other device is deleted here too, and the frame names it first: up to ten titles, and a count of the rest\./);
    assert.match(await source("reader/reader.js"), /const REMOVAL_TITLES = 10;/);
    assert.match(guide, /It stays here if you did anything in it here after that deletion/);
    assert.match(guide, /A document you deleted here is not brought back by the file, unless you saved or imported it on the other device again after that/);
    assert.match(guide, /Deletions are remembered for twelve months\./);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /for twelve months: a one-way code \(SHA-256\) of its address, or of the book's title and author/);
    assert.match(privacy, /guesses an address can check whether you deleted it/);
    const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
    assert.match(readme, /it also takes what you changed or deleted later on your other device/);
  });
});
