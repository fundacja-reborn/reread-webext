import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";

import { fromArticlesFile, toArticlesFile } from "../src/lib/store/articles-file.js";
import { asBookMeta, bookRecord } from "../src/lib/store/book.js";
import { fromBooksIndex, toBooksIndex } from "../src/lib/store/books-file.js";
import { articleKey, articleRow, asCopiedArticle, patchCopiedMeta } from "../src/lib/store/library-backup.js";
import { Segment, asSavedMeta, savedArticle } from "../src/lib/store/saved-article.js";
import { articleEntry, bookEntry, libraryView, rowMatches, searchableArticle } from "../src/reader/list-view.js";

/**
 * Tags on the documents of the reading list (D331): the field on a
 * document's row, the roads it travels (the files, the copy in
 * `storage.local`), and the list - a row's facts and what finds a row.
 * The names' own rules are in `tags.test.js`.
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/**
 * The body of a named function in a source text, comments left in.
 *
 * @param {string} source
 * @param {string} name
 * @returns {string}
 */
function bodyOf(source, name) {
  const start = source.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(start !== -1, `no function ${name}`);
  const next = source.indexOf("\n}\n", start);
  assert.ok(next !== -1, `no end of ${name}`);
  return source.slice(start, next);
}

/**
 * @param {string} path
 * @param {string[]} [tags]
 * @returns {import("../src/lib/store/saved-article.js").SavedArticle}
 */
function article(path, tags) {
  const built = savedArticle({
    url: `https://example.com/${path}`,
    title: `Title of ${path}`,
    content: `<p>Body of ${path}</p>`,
    savedAt: 1000,
  });
  assert.ok(built !== null);
  return tags === undefined ? built : { ...built, tags };
}

/**
 * @param {string} id
 * @param {string[]} [tags]
 * @returns {import("../src/lib/store/book.js").BookMeta}
 */
function book(id, tags) {
  const row = bookRecord({ id, title: `Book ${id}`, author: "Somebody", lang: "en", segmentCount: 2, totalChars: 3000, addedAt: 1000, cut: 2 });
  assert.ok(row !== null);
  return tags === undefined ? row : { ...row, tags };
}

describe("tags on a document's row (D331)", () => {
  it("stand on an article's row as the names they are, and on no row without them", () => {
    const { content, dir, lang, ...meta } = article("a", ["ai", "to read"]);
    assert.deepEqual(asSavedMeta(meta)?.tags, ["ai", "to read"]);
    const { content: c, dir: d, lang: l, ...bare } = article("b");
    assert.equal("tags" in (asSavedMeta(bare) ?? {}), false);
    assert.equal("tags" in (asSavedMeta({ ...bare, tags: [] }) ?? {}), false, "an empty list is no field");
    void [content, dir, lang, c, d, l];
  });

  it("are read by the names' own rule: one of each, named, and nothing for what is no list", () => {
    const { content, dir, lang, ...meta } = article("a");
    void [content, dir, lang];
    assert.deepEqual(asSavedMeta({ ...meta, tags: ["#AI", "ai", "  ", 7, "to   read"] })?.tags, ["AI", "to read"]);
    assert.equal("tags" in (asSavedMeta({ ...meta, tags: "ai" }) ?? {}), false);
  });

  it("stand on a book's row the same way", () => {
    assert.deepEqual(asBookMeta(book("b-1", ["novel", "#Summer"]))?.tags, ["novel", "Summer"]);
    assert.equal("tags" in (asBookMeta(book("b-2")) ?? {}), false);
    assert.equal("tags" in (asBookMeta({ ...book("b-3"), tags: [] }) ?? {}), false);
  });
});

describe("tags in the store (D331)", () => {
  const articles = file("src/lib/store/articles.js");
  const books = file("src/lib/store/books.js");

  it("are written in one transaction with the row's read, and only when they change", () => {
    for (const [source, name, get, put, patch] of /** @type {const} */ ([
      [articles, "setArticleTags", "asSavedMeta(await promisify(stores.meta.get(url)))", "stores.meta.put(updated)", "patchArticleCopy(row)"],
      [books, "setBookTags", "asBookMeta(await promisify(stores.books.get(id)))", "stores.books.put(updated)", "patchBookCopy(row)"],
    ])) {
      const body = bodyOf(source, name);
      assert.ok(body.includes("const named = asTags(tags);"), `${name} takes the names as given`);
      assert.ok(body.includes(get) && body.includes(put), `${name} reads and writes elsewhere`);
      assert.ok(body.includes("if (sameTags(row.tags ?? [], named)) return { row, changed: false };"), `${name} writes what did not change`);
      // The last tag off takes the field off: a row without tags is one shape.
      assert.match(body, /if \(named\.length === 0\) delete updated\.tags;\s*else updated\.tags = named;/);
      // The copy in storage.local follows a change, and nothing else does.
      assert.ok(body.includes(`if (row !== null && changed) await ${patch};`), `${name} leaves the copy behind`);
    }
  });

  it("stay on an article saved again, as its note does; an article that brings its own wears those", () => {
    const body = bodyOf(articles, "putArticle");
    assert.match(body, /const worn = article\.tags === undefined \? asSavedMeta\(existing\)\?\.tags : undefined;/);
    assert.match(body, /if \(worn !== undefined\) saved = \{ \.\.\.article, tags: worn \};/);
    // The row and the copy are written from the same article.
    assert.match(body, /const \{ content, dir, lang, \.\.\.meta \} = saved;\s*await promisify\(stores\.meta\.put\(meta\)\);/);
    assert.match(body, /await copyArticle\(saved, replaced\);/);
  });

  it("need no new version of the database: the field is one more on rows that exist", () => {
    assert.match(file("src/lib/store/library-db.js"), /const DB_VERSION = 5;/);
  });
});

describe("tags in the files (D331)", () => {
  it("travel in the articles' file, and a row without tags carries no field", () => {
    const tagged = article("one", ["ai", "to read"]);
    const plain = { ...article("two"), savedAt: 2000 };
    const text = toArticlesFile([tagged, plain]);
    assert.deepEqual(fromArticlesFile(text).articles, [tagged, plain]);
    const [first, second] = JSON.parse(text).articles;
    assert.deepEqual(first.tags, ["ai", "to read"]);
    assert.equal("tags" in second, false);
  });

  it("are read from a file by the names' own rule, and a broken field does not cost the article", () => {
    const entry = { url: "https://example.com/a", title: "T", content: "<p>x</p>", savedAt: 1 };
    const text = JSON.stringify({
      format: "reread-articles",
      version: 1,
      articles: [
        { ...entry, tags: ["#AI", "ai", "", 3] },
        { ...entry, url: "https://example.com/b", tags: "ai" },
        { ...entry, url: "https://example.com/c", tags: [] },
      ],
    });
    const { articles, invalid } = fromArticlesFile(text);
    assert.equal(invalid, 0);
    assert.deepEqual(articles[0]?.tags, ["AI"]);
    assert.equal("tags" in (articles[1] ?? {}), false);
    assert.equal("tags" in (articles[2] ?? {}), false);
  });

  it("travel in the books' index and come back with the book", () => {
    const text = toBooksIndex([
      { meta: book("b-1", ["novel", "summer"]), pictures: [] },
      { meta: book("b-2"), pictures: [] },
    ]);
    const [first, second] = JSON.parse(text).books;
    assert.deepEqual(first.tags, ["novel", "summer"]);
    assert.equal("tags" in second, false);
    const { books, invalid } = fromBooksIndex(text);
    assert.equal(invalid, 0);
    assert.deepEqual(books[0]?.meta.tags, ["novel", "summer"]);
    assert.equal("tags" in (books[1]?.meta ?? {}), false);
  });

  it("ride the copy in storage.local in the row's own account, under no key of their own", async () => {
    const saved = article("a", ["ai"]);
    const copied = articleRow(saved);
    assert.deepEqual(copied.meta.tags, ["ai"]);
    assert.deepEqual(asCopiedArticle(copied)?.tags, ["ai"], "and come back from the copy with the article");
    // A change of tags is a patch of that row's account: one key written,
    // the text beside it untouched.
    /** @type {Record<string, unknown>} */
    const area = { [articleKey(saved.url)]: copied };
    /** @type {string[]} */
    const written = [];
    const deps = /** @type {import("../src/lib/store/library-backup.js").LibraryCopyDeps} */ (
      /** @type {unknown} */ ({
        read: async (/** @type {string} */ key) => area[key],
        write: async (/** @type {Record<string, unknown>} */ items) => {
          written.push(...Object.keys(items));
          Object.assign(area, items);
        },
      })
    );
    const retagged = { ...copied.meta, tags: ["ai", "work"] };
    assert.equal(await patchCopiedMeta("article", saved.url, retagged, deps), true);
    assert.deepEqual(written, [articleKey(saved.url)]);
    assert.deepEqual(area[articleKey(saved.url)], { ...copied, meta: retagged });
    // The last tag off: the account is the row's, so the field goes with it.
    const { tags, ...bare } = retagged;
    void tags;
    await patchCopiedMeta("article", saved.url, bare, deps);
    assert.equal("tags" in /** @type {{ meta: object }} */ (area[articleKey(saved.url)]).meta, false);
  });
});

describe("tags in the list (D331)", () => {
  /**
   * @param {number} at
   * @param {Partial<import("../src/lib/store/saved-article.js").SavedMeta>} [rest]
   */
  const meta = (at, rest = {}) => ({
    url: `https://example.org/article/${at}`,
    hostname: "example.org",
    title: `Article ${at}`,
    savedAt: at,
    readAt: null,
    ...rest,
  });

  it("ride an article's entry and a book's", () => {
    assert.deepEqual(articleEntry(meta(1, { tags: ["ai"] }), null).tags, ["ai"]);
    assert.equal("tags" in articleEntry(meta(1), null), false);
    assert.deepEqual(bookEntry(book("b-1", ["novel"]), null).tags, ["novel"]);
    assert.equal("tags" in bookEntry(book("b-2"), null), false);
  });

  it("are among the words a row is found by, as they are written out", () => {
    const searchable = searchableArticle(meta(1, { title: "Old Chinese", tags: ["Linguistics", "to read"] }));
    for (const word of ["linguistics", "#linguistics", "to read", "#to read"]) {
      assert.ok(searchable.includes(word), `misses ${word}`);
    }
    // A row without tags reads exactly as it did.
    assert.equal(searchableArticle(meta(1)), "article 1 example.org ");
  });

  it("find a row by a plain word, like its title does", () => {
    const row = meta(1, { title: "Old Chinese", tags: ["Linguistics"] });
    assert.equal(rowMatches(row, "linguist"), true);
    assert.equal(rowMatches(row, "chinese linguistics"), true);
    assert.equal(rowMatches(row, "biology"), false);
    assert.equal(rowMatches(row, ""), true);
  });

  it("find by the sign only the documents that wear the whole tag", () => {
    const tagged = meta(1, { title: "Notes", tags: ["ai"] });
    const titled = meta(2, { title: "Thailand by train" });
    const longer = meta(3, { title: "Planes", tags: ["aircraft"] });
    assert.equal(rowMatches(tagged, "#ai"), true);
    assert.equal(rowMatches(tagged, "#AI"), true, "whatever the case");
    assert.equal(rowMatches(titled, "#ai"), false, "a title is not a tag");
    assert.equal(rowMatches(titled, "ai"), true, "and a plain word still finds it");
    assert.equal(rowMatches(longer, "#ai"), false, "the start of a longer tag is not the tag");
    assert.equal(rowMatches(longer, "#aircraft"), true);
  });

  it("take several tags as all of them, and plain words beside them", () => {
    const row = meta(1, { title: "Borrow checker", tags: ["rust", "work"] });
    assert.equal(rowMatches(row, "#rust #work"), true);
    assert.equal(rowMatches(row, "#rust #ai"), false);
    assert.equal(rowMatches(row, "checker #rust"), true);
    assert.equal(rowMatches(row, "garbage #rust"), false);
    assert.equal(rowMatches(row, "#rust checker"), true, "a word after the tag is a plain word");
    assert.equal(rowMatches(row, "#rust garbage"), false);
  });

  it("find a tag of two words as it is written on the row", () => {
    const row = meta(1, { title: "Essay", tags: ["to read", "ai"] });
    assert.equal(rowMatches(row, "#to read"), true);
    assert.equal(rowMatches(row, "#to read #ai"), true);
    assert.equal(rowMatches(row, "#to"), false, "half a name is not the tag");
  });

  it("take a sign inside a word as part of the word", () => {
    const sharp = meta(1, { title: "Generics", tags: ["c#"] });
    assert.equal(rowMatches(sharp, "c#"), true);
    assert.equal(rowMatches(sharp, "#c#"), true);
    assert.equal(rowMatches(meta(2, { title: "Issue c#12" }), "c#12"), true);
  });

  it("find every tagged document by the sign alone", () => {
    assert.equal(rowMatches(meta(1, { tags: ["ai"] }), "#"), true);
    assert.equal(rowMatches(meta(2), "#"), false);
  });

  it("narrow the list's view, and leave the tabs' counts alone", () => {
    const metas = [meta(1, { tags: ["ai"] }), meta(2), meta(3, { tags: ["ai", "work"] }), meta(4, { readAt: 9, tags: ["ai"] })];
    const view = libraryView(metas, { segment: Segment.UNREAD, query: "#ai", page: 1 });
    assert.deepEqual(view.rows.map((row) => row.savedAt), [3, 1]);
    assert.deepEqual([view.matching, view.inSegment, view.unread, view.read], [2, 3, 3, 1]);
    assert.equal(libraryView(metas, { segment: Segment.UNREAD, query: "#ai #work", page: 1 }).matching, 1);
  });
});

describe("tags among a row's facts (D331)", () => {
  /** @type {unknown} */
  let before;

  beforeEach(() => {
    before = /** @type {Record<string, unknown>} */ (globalThis)["document"];
    /** @type {Record<string, unknown>} */ (globalThis)["document"] = {
      createElement: (/** @type {string} */ tag) => {
        /** @type {{ tag: string, className: string, textContent: string, children: unknown[], append: (...nodes: unknown[]) => void }} */
        const element = { tag, className: "", textContent: "", children: [], append: (...nodes) => void element.children.push(...nodes) };
        return element;
      },
    };
  });

  afterEach(() => {
    /** @type {Record<string, unknown>} */ (globalThis)["document"] = before;
  });

  it("stand after what the document is and before how far the reading is, each a fact with its sign", async () => {
    const { rowFacts } = await import("../src/reader/row-facts.js");
    const line = /** @type {any} */ (rowFacts(["wired.com", "about 4 min"], "25% read", ["ai", "to read"]));
    assert.deepEqual(
      line.children.map((/** @type {any} */ fact) => [fact.className, fact.textContent]),
      [
        ["library-item-fact", "wired.com"],
        ["library-item-fact", "about 4 min"],
        ["library-item-fact library-item-tag", "#ai"],
        ["library-item-fact library-item-tag", "#to read"],
        ["library-item-fact library-item-progress", "25% read"],
      ],
    );
  });

  it("leave a row without tags as it was", async () => {
    const { rowFacts } = await import("../src/reader/row-facts.js");
    assert.equal(/** @type {any} */ (rowFacts(["wired.com"], "25% read")).children.length, 2);
    assert.equal(/** @type {any} */ (rowFacts(["wired.com"], "", [])).children.length, 1);
  });
});
