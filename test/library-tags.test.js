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
    assert.match(body, /const standing = article\.tags === undefined \? asSavedMeta\(existing\) : null;\s*const worn = standing\?\.tags;/);
    // The tags that stay keep the moment they were last changed at (D356):
    // saving the page again is not a change of its tags.
    assert.match(body, /if \(standing !== null && worn !== undefined\) \{\s*saved = withChange\(\{ \.\.\.article, tags: worn \}, DocPart\.TAGS, standing\.changed\?\.\[DocPart\.TAGS\]\);/);
    // The row and the copy are written from the same article.
    assert.match(body, /const \{ content, dir, lang, \.\.\.meta \} = saved;\s*await promisify\(stores\.meta\.put\(meta\)\);/);
    assert.match(body, /await copyArticle\(saved, replaced\);/);
  });

  it("need no store of their own: the field is one more on rows that exist", () => {
    // The version has moved since, for the store of what was deleted (D359).
    const db = file("src/lib/store/library-db.js");
    assert.match(db, /const DB_VERSION = 6;/);
    assert.doesNotMatch(db, /createObjectStore\("tags"/);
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
    const line = /** @type {any} */ (rowFacts(["wired.com", "about 4 min"], ["25% read"], ["ai", "to read"]));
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
    assert.equal(/** @type {any} */ (rowFacts(["wired.com"], ["25% read"])).children.length, 2);
    assert.equal(/** @type {any} */ (rowFacts(["wired.com"], [], [])).children.length, 1);
  });
});

describe("the tags of the open document (D331) - the page", () => {
  const page = file("src/reader/reader.html");
  const css = file("src/reader/reader.css");

  it("has a row in the menu after the rename row, over a document the list holds", () => {
    const row = page.indexOf('id="nav-tags"');
    assert.ok(row > page.indexOf('id="nav-title"') && row < page.indexOf('id="nav-mark-read"'), "the row is not between the title and the read mark");
    assert.match(page, /<button id="nav-tags" type="button" data-group="document" data-i18n="reader_tags" hidden>Tags<\/button>/);
  });

  it("says the tags under the title, before the note, with the door to the dialog beside them", () => {
    const line = page.indexOf('<p id="doc-tags" class="reader-tags" hidden>');
    assert.ok(line > page.indexOf('id="pictures-offer"') && line < page.indexOf('<p id="doc-note"'), "the tags are not the line before the note");
    const block = page.slice(line, page.indexOf('<p id="doc-note"'));
    assert.match(block, /<span id="doc-tags-text"><\/span>/);
    assert.match(
      block,
      /id="doc-tags-edit"\s+title="Change this document's tags"\s+data-i18n-title="reader_tags_change"\s+aria-label="Change this document's tags"\s+data-i18n-aria-label="reader_tags_change"/,
    );
  });

  it("wears the header block's dress, closes up to its neighbours, and leaves a book's later stretches", () => {
    assert.match(css, /\.reader-tags,\n\.reader-note,\n\.reader-byline,/);
    // The pencil after the tags is a link a line high (D348).
    assert.match(css, /\.reader-tags button,\n\.reader-source a,\n\.reader-note button \{[^}]*height: 1lh;/);
    assert.match(
      css,
      /\.reader-byline:has\(~ \.reader-tags:not\(\[hidden\]\)\),\n\.reader-source:has\(~ \.reader-tags:not\(\[hidden\]\)\),\n\.reader-facts:has\(~ \.reader-tags:not\(\[hidden\]\)\),\n\.reader-pictures:has\(~ \.reader-tags:not\(\[hidden\]\)\),\n\.reader-tags:has\(~ \.reader-note:not\(\[hidden\]\)\) \{\n  margin-bottom: var\(--reader-header-gap\);/,
    );
    // A flex row says its own hidden state.
    assert.match(css, /\.reader-tags\[hidden\] \{\n  display: none;\n\}/);
    assert.match(css, /#article\[data-book-place="within"\] > :is\([^)]*\.reader-tags[^)]*\) \{\n  display: none;/);
  });

  it("has a dialog in the note dialog's dress: the title, one field, the list of tags, Cancel and Save", () => {
    const from = page.indexOf('<dialog id="tags-dialog"');
    const dialog = page.slice(from, page.indexOf("</dialog>", from));
    assert.match(dialog, /^<dialog id="tags-dialog" class="note-dialog tags-dialog" aria-labelledby="tags-dialog-heading">/);
    assert.match(dialog, /<h2 id="tags-dialog-heading" data-i18n="reader_tags">Tags<\/h2>/);
    assert.match(dialog, /<p id="tags-about" class="note-quote"><\/p>/);
    assert.match(dialog, /id="tags-field"[\s\S]*?placeholder="Find or create a tag"\s+data-i18n-placeholder="reader_tags_field"\s+aria-label="Find or create a tag"\s+data-i18n-aria-label="reader_tags_field"/);
    assert.match(dialog, /<div id="tags-list" class="tag-list" role="group" aria-label="Tags" data-i18n-aria-label="reader_tags"><\/div>/);
    assert.match(dialog, /<p id="tags-empty" class="hint tags-empty" data-i18n="reader_tags_empty" hidden>\s*You have no tags yet\. Type the first one in the field above\.\s*<\/p>/);
    assert.match(dialog, /<button type="button" id="tags-cancel" data-i18n="action_cancel">Cancel<\/button>\s*<button type="button" id="tags-save" class="note-save" data-i18n="action_save">Save<\/button>/);
    // The field over the list it searches.
    assert.ok(dialog.indexOf('id="tags-field"') < dialog.indexOf('id="tags-list"'), "the field is not over the list");
    // No wall of buttons: the wrapped groups are gone.
    assert.doesNotMatch(dialog, /tags-cloud|tags-own|tags-more/);
  });

  it("lists the tags as rows a finger high in a box that scrolls by itself", () => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(bare, /\.tag-list \{\s*flex: 0 1 auto;\s*min-height: 46px;\s*max-height: calc\(5\.5 \* 44px \+ 2px\);[^}]*overflow-y: auto;\s*overscroll-behavior: contain;/);
    assert.match(bare, /\.tag-list\[hidden\],\s*\.tag-list:empty \{\s*display: none;/);
    assert.match(bare, /\.tag-row \{[^}]*min-height: 44px;/);
    // One line a row, whatever the tag is called.
    assert.match(bare, /\.tag-row-name \{[^}]*overflow: hidden;\s*text-overflow: ellipsis;\s*white-space: nowrap;/);
    assert.match(bare, /\.tag-row:hover,\s*\.tag-row:has\(:focus-visible\),\s*\.tag-row:focus-visible \{/);
    assert.doesNotMatch(bare, /\.tag-chip|\.tags-cloud/);
  });

  it("parts a tag from what stands before it by its pill, and keeps the room of the mark (D339)", () => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
    // Every tag, the first included: the pill is what parts it now, and a
    // dot in front of a pill said the same thing twice.
    assert.match(bare, /\.library-item-tag::before \{\s*content: "";\s*padding-inline-end: var\(--tag-pad\);\s*\}/);
    assert.doesNotMatch(bare, /\.library-item-tag \+ \.library-item-tag::before/);
  });
});

describe("the tags of the open document (D331) - the reader page", () => {
  const script = file("src/reader/reader.js");
  const dialog = file("src/reader/tags-dialog.js");

  it("reads the tags with the row, and shows the row and the line only over a document the list holds", () => {
    const refresh = bodyOf(script, "refreshActions");
    assert.match(refresh, /docTags = row\?\.tags \?\? \[\];/);
    assert.match(refresh, /if \(navTags !== null\) navTags\.hidden = row === null;/);
    assert.match(refresh, /dressDocNote\(\);\s*dressDocTags\(\);/);
    // Over no document, at render and on the way out, the last document's are not this one's.
    assert.match(refresh, /if \(navTags !== null\) navTags\.hidden = true;\s*if \(docTagsLine !== null\) docTagsLine\.hidden = true;/);
    assert.equal(script.split("if (docTagsLine !== null) docTagsLine.hidden = true;").length - 1, 2);
    assert.equal(script.split("if (navTags !== null) navTags.hidden = true;").length - 1, 2);
    const dress = bodyOf(script, "dressDocTags");
    // Since D334 the line stands over every document the list holds (the
    // way to a first tag is on it): `doc-tags-add.test.js` has the rest.
    assert.match(refresh, /docTags = row\?\.tags \?\? \[\];\s*docKept = row !== null;/);
    assert.match(dress, /docTagsLine\.hidden = !docKept;/);
    assert.match(dress, /tag\.textContent = tagLabel\(name\);/);
    assert.doesNotMatch(dress, /innerHTML/);
  });

  it("opens the dialog over the tags of the whole list, from the menu and from the line", () => {
    const press = bodyOf(script, "onTagsPress");
    assert.match(press, /setPanel\(menuButton, menuPanel, false\);/);
    assert.match(press, /const \[metas, books\] = await Promise\.all\(\[listArticles\(\), listBooks\(\)\]\);/);
    // The most worn first: what the dialog offers before anything is typed.
    assert.match(press, /all = commonTags\(\s*\[\.\.\.metas, \.\.\.books\]\.map\(\(row\) => row\.tags\),\s*uiLocale\(\),\s*\);/);
    // The document's own tags come from the same fresh read: another tab
    // may have changed them, and Save writes the whole set.
    assert.match(
      press,
      /const row =\s*target\.origin === "book"\s*\? books\.find\(\(book\) => book\.id === target\.url\)\s*: metas\.find\(\(meta\) => meta\.url === target\.url\);\s*if \(shown === target && row !== undefined && !sameTags\(docTags, row\.tags \?\? \[\]\)\) \{\s*docTags = row\.tags \?\? \[\];\s*dressDocTags\(\);\s*\}/,
    );
    // A list that cannot be read does not keep the dialog shut.
    assert.match(press, /\} catch \{\s*all = \[\.\.\.docTags\];\s*\}/);
    assert.match(press, /if \(shown !== target\) return;\s*openTagsDialog\(\{\s*title: docTitle,\s*tags: docTags,\s*all,\s*save: \(tags\) => void applyTags\(target, tags\),\s*\}\);/);
    assert.match(script, /navTags\?\.addEventListener\("click", \(\) => void onTagsPress\(\)\);\s*docTagsEdit\?\.addEventListener\("click", \(\) => void onTagsPress\(\)\);/);
  });

  it("writes the tags to the row of the document's kind, and says so when the write does not land", () => {
    const apply = bodyOf(script, "applyTags");
    assert.match(apply, /const at = Date\.now\(\);\s*row = target\.origin === "book" \? await setBookTags\(target\.url, tags, at\) : await setArticleTags\(target\.url, tags, at\);/);
    assert.match(apply, /\} catch \{\s*showNotice\(t\("reader_list_write_failed"\)\);\s*return;/);
    assert.match(apply, /if \(row === null \|\| shown !== target\) return;\s*await refreshActions\(\);/);
  });

  it("leaves a press on the tags' line out of the text's selection, and Escape to the dialog", () => {
    assert.match(script, /docTagsLine\?\.contains\(target\) === true \|\|/);
    assert.match(script, /if \(tagsDialogOpen\(\) \|\| tagsManageOpen\(\)\) return;\s*if \(event\.key === "Escape" && markerOn/);
  });

  it("holds the tags until Save: one write for a whole session of pressing", () => {
    assert.match(bodyOf(dialog, "save"), /takeTyped\(field\?\.value \?\? ""\);\s*const send = onSave;\s*const tags = worn;\s*const left = mixed;\s*close\(\);\s*send\?\.\(tags, left\);/);
    // Every other way down hands nothing over.
    assert.match(bodyOf(dialog, "close"), /onSave = null;\s*if \(dialog !== null && dialog\.open\) dialog\.close\(\);/);
    assert.match(dialog, /cancelButton\?\.addEventListener\("click", \(\) => close\(\)\);\s*closeButton\?\.addEventListener\("click", \(\) => close\(\)\);/);
    assert.match(dialog, /dialog\?\.addEventListener\("close", \(\) => \{\s*onSave = null;\s*\}\);/);
    assert.match(dialog, /if \(event\.target === dialog\) close\(\);/);
    // A box changes what the dialog holds, and nothing in the store.
    assert.doesNotMatch(dialog, /setArticleTags|setBookTags|from "\.\.\/lib\/store\/articles\.js"/);
  });

  it("takes Enter as the typed name and nothing else, and as Save in an empty field", () => {
    const from = dialog.indexOf('field?.addEventListener("keydown"');
    const keys = dialog.slice(from, dialog.indexOf("});", from));
    assert.match(keys, /if \(event\.key !== "Enter" \|\| event\.isComposing\) return;/);
    assert.match(keys, /if \(field\.value\.trim\(\)\.length === 0\) \{\s*save\(\);\s*return;\s*\}\s*takeTyped\(field\.value\);\s*startOver\(\);/);
    // A comma ends a name: what stands before the last one goes on, the rest stays.
    const input = dialog.slice(dialog.indexOf('field?.addEventListener("input"'), from);
    assert.match(input, /const cut = text\.lastIndexOf\(","\);\s*if \(cut !== -1\) \{\s*takeTyped\(text\.slice\(0, cut\)\);\s*field\.value = text\.slice\(cut \+ 1\)\.trimStart\(\);/);
  });

  it("lists every tag as a row with a box - the document's own first - and the typed name as a new one, last", () => {
    const open = bodyOf(dialog, "openTagsDialog");
    // Over several documents (D332) the tags some of them have follow the ones all have.
    assert.match(open, /order = listOrder\(\[\.\.\.tags, \.\.\.some\], all\);\s*worn = tags;/);
    const draw = bodyOf(dialog, "draw");
    assert.match(draw, /const \{ tags, create \} = tagCloud\(order, typed\);/);
    assert.match(draw, /const rows = tags\.map\(\(tag\) => tagRow\(tag, stateOf\(tag\), \(box\) => press\(tag, box\)\)\);/);
    assert.match(draw, /if \(create !== null\) \{\s*rows\.push\(\s*newTagRow\(t\("reader_tags_create", create\), \(\) => \{\s*takeTyped\(typed\);\s*startOver\(\);/);
    assert.match(draw, /list\.replaceChildren\(\.\.\.rows\);\s*list\.hidden = rows\.length === 0;/);
    // The box keeps its height over more tags than it shows, so the acts do not move while letters are typed.
    assert.match(draw, /list\.toggleAttribute\("data-long", order\.length > LIST_ROWS\);/);
    assert.match(dialog, /const LIST_ROWS = 5;/);
    assert.match(file("src/reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, ""), /\.tag-list\[data-long\] \{\s*height: calc\(5\.5 \* 44px \+ 2px\);/);
    assert.match(draw, /empty\.hidden = order\.length > 0 \|\| create !== null;/);
    // A row is a label over a real checkbox, the name as text.
    const rows = file("src/reader/tag-list.js");
    assert.match(bodyOf(rows, "tagRow"), /const row = document\.createElement\("label"\);\s*row\.className = "tag-row";\s*const box = document\.createElement\("input"\);\s*box\.type = "checkbox";\s*setBox\(box, state\);/);
    assert.match(bodyOf(rows, "tagRow"), /word\.className = "tag-row-name";\s*word\.textContent = name;/);
    assert.match(bodyOf(rows, "newTagRow"), /row\.className = "tag-row tag-row-new";/);
    assert.doesNotMatch(dialog + rows, /innerHTML/);
  });

  it("turns a box in place in the list as it stands, and holds it to what the document can wear", () => {
    const press = bodyOf(dialog, "press");
    assert.match(press, /worn = next === "true" \? withTag\(worn, tag\) : withoutTag\(worn, tag\);/);
    assert.match(press, /\/\/ What holds, not what the box turned to[^\n]*\n\s*setBox\(box, stateOf\(tag\)\);/);
  });

  it("ends a search with the press on the tag it found: the letters are not left to become a tag on Save", () => {
    const press = bodyOf(dialog, "press");
    assert.match(press, /const searching = \(field\?\.value \?\? ""\)\.trim\(\)\.length > 0;\s*if \(searching && next === "true"\) \{\s*takeTyped\(tag\);\s*startOver\(\);\s*return;\s*\}/);
    assert.match(press, /if \(searching\) \{\s*if \(field !== null\) field\.value = "";\s*startOver\(\);\s*return;\s*\}/);
    assert.match(bodyOf(dialog, "takeTyped"), /\(\{ order, worn \} = withTyped\(\{ order, worn \}, text\)\);[\s\S]*?if \(field !== null\) field\.value = "";/);
    assert.match(bodyOf(dialog, "startOver"), /draw\(\);\s*if \(list !== null\) list\.scrollTop = 0;\s*if \(!touch\(\)\) field\?\.focus\(\);/);
    assert.ok(file("docs/GUIDE.md").includes("ticking one of them puts it on the document, empties the field and shows it at the top of the list."));
  });

  it("walks the field and the rows with the arrow keys", () => {
    assert.match(dialog, /dialog\?\.addEventListener\("keydown", \(event\) => walkTagList\(event, field, list\)\);/);
    const walk = bodyOf(file("src/reader/tag-list.js"), "walkTagList");
    assert.match(walk, /if \(event\.key !== "ArrowDown" && event\.key !== "ArrowUp"\) return;/);
    assert.match(walk, /const next = stops\[at \+ \(event\.key === "ArrowDown" \? 1 : -1\)\];\s*if \(next === undefined\) return;\s*event\.preventDefault\(\);\s*next\.focus\(\);/);
  });

  it("does not raise the keyboard over the tags on a device a finger works", () => {
    assert.match(dialog, /const touch = \(\) => navigator\.maxTouchPoints > 0;/);
    const open = bodyOf(dialog, "openTagsDialog");
    assert.match(open, /dialog\.showModal\(\);\s*if \(list !== null\) list\.scrollTop = 0;\s*if \(!touch\(\)\) field\.focus\(\);/);
  });
});

describe("tags in the user guide and the privacy policy (D331)", () => {
  const guide = file("docs/GUIDE.md");
  const privacy = file("PRIVACY.md");

  it("is promised in the user guide: what a tag is, how one is made, and that Enter adds only the typed name", () => {
    assert.ok(guide.includes("**Tags.** A tag is a name you put on a document to find it by later"));
    // The window stays the same height whatever the number of tags.
    assert.ok(guide.includes("a list of all your tags, each with a checkbox. The tags of the open document are first and ticked"));
    assert.ok(guide.includes("The list scrolls, so the window has the same height however many tags you have."));
    assert.ok(guide.includes("Typing in the field narrows the list to the tags that hold the typed letters"));
    assert.ok(guide.includes("type its name and press `Enter` or a comma, or press **Create** at the end of the list"));
    assert.ok(guide.includes("`Enter` adds the name you typed and nothing else, also when other tags begin with the same letters."));
    assert.ok(guide.includes("Nothing is changed until you press **Save**, or `Enter` in the empty field"));
    assert.ok(guide.includes("Capital letters do not make a second tag: `AI` and `ai` are one tag."));
    assert.ok(guide.includes("a document that is already in the list keeps its own."));
  });

  it("is promised in the user guide: the search finds by tags, and the sign asks for a whole name", () => {
    assert.ok(guide.includes("The search box searches titles, sites, your notes on documents and tags"));
    assert.ok(guide.includes("`#ai` finds the documents tagged `ai`, and not a title that holds those letters."));
    assert.ok(guide.includes("`#` alone finds every document that has a tag."));
    assert.ok(guide.includes("- **Tags**, for a document that is in the reading list"));
  });

  it("is said in the privacy policy: stored, deleted with the document, and part of the files", () => {
    assert.ok(privacy.includes("| Tags you put on articles and books in the reading list | To find a document by them in the list |"));
    assert.match(privacy, /text, pictures, highlights, notes, tags and\s+the reading position/);
    assert.match(privacy, /the reading list with its highlights, tags, reading positions/);
    assert.match(privacy, /the books with their text, tags, pictures and reading positions/);
  });
});
