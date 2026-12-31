import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { carriedRow } from "../src/lib/book/replace.js";
import { fileRows, fromArticlesFile, toArticlesFile } from "../src/lib/store/articles-file.js";
import { asBookMeta } from "../src/lib/store/book.js";
import { fromBooksIndex, toBooksIndex } from "../src/lib/store/books-file.js";
import {
  DOC_PARTS,
  DocPart,
  asChanged,
  changedAt,
  heldToNow,
  laterChanges,
  readChangedAt,
  renameMoment,
  titleChangedAt,
  withChange,
} from "../src/lib/store/changed.js";
import { asCopiedArticle, asCopiedBook } from "../src/lib/store/library-backup.js";
import { asSavedMeta, savedArticle } from "../src/lib/store/saved-article.js";

/**
 * When the reader last changed a part of a row (D356): the moments a backup
 * carried between the reader's own devices tells the later version by.
 */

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
  const end = rest.search(/\n\}\n/);
  return rest.slice(0, end);
}

/** The articles' store, read once for the wiring checks. */
const articlesSource = await source("lib/store/articles.js");

describe("the moments of a row (D356)", () => {
  it("names a document's title, its tags and its read mark", () => {
    assert.deepEqual([...DOC_PARTS], ["title", "tags", "read"]);
    assert.deepEqual([DocPart.TITLE, DocPart.TAGS, DocPart.READ], ["title", "tags", "read"]);
  });

  it("reads the field part by part, and what is not a moment as never changed", () => {
    assert.deepEqual(asChanged({ title: 5, tags: 9, read: 7 }, DOC_PARTS), { title: 5, tags: 9, read: 7 });
    // A part this kind of row does not have, a moment that is not one.
    assert.deepEqual(asChanged({ title: 5, colour: 9, tags: "today", read: 0 }, DOC_PARTS), { title: 5 });
    assert.deepEqual(asChanged({ tags: Number.NaN, read: -3, title: Infinity }, DOC_PARTS), undefined);
    // A field with nothing left in it is no field: a row is one shape with
    // the rows from before it.
    assert.equal(asChanged({}, DOC_PARTS), undefined);
    assert.equal(asChanged(null, DOC_PARTS), undefined);
    assert.equal(asChanged("yesterday", DOC_PARTS), undefined);
    assert.equal(asChanged([5], DOC_PARTS), undefined);
  });

  it("says zero for a part nobody changed - before every moment there is", () => {
    assert.equal(changedAt({}, DocPart.TAGS), 0);
    assert.equal(changedAt({ changed: { title: 5 } }, DocPart.TAGS), 0);
    assert.equal(changedAt({ changed: { title: 5 } }, DocPart.TITLE), 5);
  });

  it("sets one part's moment and leaves the others, and a write without a moment leaves the row alone", () => {
    const row = { url: "a", changed: { title: 5 } };
    /** @type {{ url: string, changed?: import("../src/lib/store/changed.js").Changed }} */
    const untouched = { url: "a" };
    assert.deepEqual(withChange(row, DocPart.TAGS, 9), { url: "a", changed: { title: 5, tags: 9 } });
    assert.deepEqual(withChange(row, DocPart.TITLE, 9), { url: "a", changed: { title: 9 } });
    assert.deepEqual(withChange(untouched, DocPart.READ, 9), { url: "a", changed: { read: 9 } });
    // The input is never written to.
    assert.deepEqual(row, { url: "a", changed: { title: 5 } });
    // Tags a file adds without a moment: the row's dates stay as they were.
    assert.equal(withChange(row, DocPart.TAGS, undefined), row);
    assert.equal(withChange(row, DocPart.TAGS, 0), row);
  });

  it("merges two rows' moments by the later one, part by part", () => {
    assert.deepEqual(laterChanges({ title: 5, tags: 9 }, { tags: 4, read: 7 }), { title: 5, tags: 9, read: 7 });
    assert.deepEqual(laterChanges(undefined, { read: 7 }), { read: 7 });
    assert.deepEqual(laterChanges({ read: 7 }, undefined), { read: 7 });
    assert.equal(laterChanges(undefined, undefined), undefined);
  });

  it("holds a moment from the future to the device's present", () => {
    assert.equal(heldToNow(500, 900), 500);
    assert.equal(heldToNow(900, 900), 900);
    assert.equal(heldToNow(5000, 900), 900);
    assert.equal(heldToNow(0, 900), 0);
  });

  it("dates a title changed before the moments were kept at the first moment there is", () => {
    assert.equal(titleChangedAt({}), 0);
    assert.equal(titleChangedAt({ originalTitle: "The page's own" }), 1);
    assert.equal(titleChangedAt({ originalTitle: "The page's own", changed: { title: 700 } }), 700);
    // The page's name brought back: no name beside the title, and a moment.
    assert.equal(titleChangedAt({ changed: { title: 700 } }), 700);
    assert.equal(renameMoment(undefined, true), 1);
    assert.equal(renameMoment(undefined, false), 0);
    assert.equal(renameMoment({ title: 700 }, false), 700);
  });

  it("dates a read mark by the mark itself where the row keeps no moment for it", () => {
    assert.equal(readChangedAt({ readAt: null }), 0);
    assert.equal(readChangedAt({ readAt: 300 }), 300);
    // Marked unread again: the mark is gone, the moment says when.
    assert.equal(readChangedAt({ readAt: null, changed: { read: 800 } }), 800);
    assert.equal(readChangedAt({ readAt: 300, changed: { read: 800 } }), 800);
  });
});

describe("the moments on a row and in every copy of it (D356)", () => {
  const article = () => {
    const built = savedArticle({ url: "https://example.com/a", title: "A", content: "<p>Body</p>", savedAt: 100 });
    assert.ok(built !== null);
    return built;
  };

  it("come back with an article's light row, narrowed, and are absent where nothing was changed", () => {
    const { content, dir, lang, ...meta } = article();
    void content;
    void dir;
    void lang;
    assert.equal("changed" in /** @type {object} */ (asSavedMeta(meta)), false);
    assert.deepEqual(asSavedMeta({ ...meta, changed: { tags: 9, nonsense: 5 } })?.changed, { tags: 9 });
    assert.equal("changed" in /** @type {object} */ (asSavedMeta({ ...meta, changed: {} })), false);
  });

  it("come back with a book's row the same way", () => {
    const row = { id: "b", title: "B", author: null, lang: null, segmentCount: 2, totalChars: 9, addedAt: 5, readAt: null, toc: [] };
    assert.equal("changed" in /** @type {object} */ (asBookMeta(row)), false);
    assert.deepEqual(asBookMeta({ ...row, changed: { title: 7, read: "x" } })?.changed, { title: 7 });
  });

  it("travel in the articles' file beside what they date, and a row that changed nothing carries no field", () => {
    const plain = article();
    const touched = { ...article(), url: "https://example.com/b", tags: ["x"], changed: { tags: 900, read: 800 } };
    const rows = fileRows([plain, touched]);
    assert.equal("changed" in /** @type {object} */ (rows[0]), false);
    assert.deepEqual(rows[1]?.changed, { tags: 900, read: 800 });
    const { articles, invalid } = fromArticlesFile(toArticlesFile([plain, touched]));
    assert.equal(invalid, 0);
    assert.equal(articles[0]?.changed, undefined);
    assert.deepEqual(articles[1]?.changed, { tags: 900, read: 800 });
    // An article the import adds is written as the file's row, so its
    // moments arrive on the new device with it.
    const importing = bodyOf(articlesSource, "importArticles");
    assert.match(importing, /const \{ content, dir, lang, marks, position, \.\.\.meta \} = article;\s*await promisify\(stores\.meta\.put\(meta\)\);/);
  });

  it("are read from a file by the row's own rule", () => {
    const file = JSON.stringify({
      format: "reread-articles",
      version: 1,
      articles: [
        { url: "https://example.com/a", title: "A", savedAt: 1, readAt: null, content: "<p>x</p>", changed: { title: 5, other: 6, tags: "now" } },
        { url: "https://example.com/b", title: "B", savedAt: 1, readAt: null, content: "<p>x</p>", changed: "nonsense" },
      ],
    });
    const { articles } = fromArticlesFile(file);
    assert.deepEqual(articles[0]?.changed, { title: 5 });
    assert.equal(articles[1]?.changed, undefined);
  });

  it("travel in the books' index with the row", () => {
    const meta = asBookMeta({
      id: "3b1e2f4a-9c1d-4e5f-8a7b-0c1d2e3f4a5b",
      title: "My name",
      originalTitle: "Its name",
      author: null,
      lang: null,
      segmentCount: 2,
      totalChars: 9,
      addedAt: 5,
      readAt: null,
      toc: [],
      changed: { title: 900 },
    });
    assert.ok(meta !== null);
    const { books, invalid } = fromBooksIndex(toBooksIndex([{ meta, pictures: [] }]));
    assert.equal(invalid, 0);
    assert.deepEqual(books[0]?.meta.changed, { title: 900 });
  });

  it("come back from the copy in storage.local, which reads a row by the row's own rule", () => {
    const whole = { ...article(), changed: { read: 800 } };
    const { content, dir, lang, ...meta } = whole;
    assert.deepEqual(asCopiedArticle({ version: 1, meta, content, dir, lang })?.changed, { read: 800 });
    const book = {
      id: "b",
      title: "B",
      author: null,
      lang: null,
      segmentCount: 1,
      totalChars: 9,
      addedAt: 5,
      readAt: null,
      toc: [],
      changed: { tags: 700 },
    };
    const copied = asCopiedBook({ version: 1, meta: book, segments: [{ blocks: ["<p>x</p>"], charCount: 1 }] });
    assert.deepEqual(copied?.meta.changed, { tags: 700 });
  });

  it("stay with a book whose copy takes the place of an older one: the later moment of the two, part by part", () => {
    /** @param {string} id @param {Partial<import("../src/lib/store/book.js").BookMeta>} rest */
    const book = (id, rest) => ({
      id,
      title: "Dune",
      author: "Frank Herbert",
      lang: "en",
      segmentCount: 3,
      totalChars: 900,
      addedAt: 100,
      readAt: null,
      toc: [],
      ...rest,
    });
    const older = book("old", { tags: ["sf"], changed: { tags: 500, read: 400 } });
    assert.deepEqual(carriedRow(book("new", { addedAt: 900 }), older).changed, { tags: 500, read: 400 });
    assert.deepEqual(carriedRow(book("new", { changed: { read: 950 } }), older).changed, { tags: 500, read: 950 });
    assert.equal("changed" in carriedRow(book("new", {}), book("old", {})), false);
  });
});

describe("who writes the moments (D356)", () => {
  it("the stores' writers put the caller's moment on the part they change, and only when they change it", async () => {
    const books = await source("lib/store/books.js");
    // The read mark: written on every press, the moment with it.
    assert.match(bodyOf(articlesSource, "setReadAt"), /const updated = withChange\(\{ \.\.\.row, readAt \}, DocPart\.READ, at\);/);
    assert.match(bodyOf(books, "setBookReadAt"), /const updated = withChange\(\{ \.\.\.row, readAt \}, DocPart\.READ, at\);/);
    // The tags: after the check that they change at all.
    for (const [script, name] of /** @type {[string, string][]} */ ([
      [articlesSource, "setArticleTags"],
      [books, "setBookTags"],
    ])) {
      const body = bodyOf(script, name);
      const same = body.indexOf("if (sameTags(row.tags ?? [], named)) return { row, changed: false };");
      const stamp = body.indexOf("const updated = withChange({ ...row }, DocPart.TAGS, at);");
      assert.ok(same > 0 && stamp > same, `${name} dates tags that did not change`);
    }
    // The title: after the rule that says whether it changes.
    for (const [script, name] of /** @type {[string, string][]} */ ([
      [articlesSource, "setArticleTitle"],
      [books, "setBookTitle"],
    ])) {
      const body = bodyOf(script, name);
      const same = body.indexOf("if (retitledRow === null) return { row, changed: false };");
      const stamp = body.indexOf("const updated = withChange(retitledRow, DocPart.TITLE, at);");
      assert.ok(same > 0 && stamp > same, `${name} dates a title that did not change`);
    }
  });

  it("the read toggle gives its own press's moment both ways - taking a mark off leaves none in the mark", async () => {
    const reader = await source("reader/reader.js");
    const press = bodyOf(reader, "onMarkReadPress");
    assert.match(press, /const now = Date\.now\(\);/);
    assert.match(press, /await setBookReadAt\(target\.url, book\.readAt === null \? now : null, now\);/);
    assert.match(press, /await setReadAt\(target\.url, meta\.readAt === null \? now : null, now\);/);
  });

  it("nothing else calls a writer without a moment for a change the reader made", async () => {
    const reader = await source("reader/reader.js");
    // Every call of the three kinds of writer hands over a moment. The tags'
    // writers may be called with none only by the import, for tags a file
    // adds without one - and that call passes the plan's own `at` too.
    for (const call of reader.matchAll(/\b(setReadAt|setBookReadAt|setArticleTags|setBookTags|setArticleTitle|setBookTitle)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
      const [whole, name, args = ""] = call;
      if (whole.startsWith("function")) continue;
      const count = args.split(",").length;
      assert.equal(count, 3, `${name}(${args}) hands over no moment`);
    }
  });
});
