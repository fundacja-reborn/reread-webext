import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { DOCUMENTS_ENTRY, fromDocuments, stateEntries } from "../src/lib/cloud/state.js";
import { fromArticlesFile, toArticlesFile } from "../src/lib/store/articles-file.js";
import { CREDIT_LIMIT, asCredit, creditNames, credited } from "../src/lib/store/credit.js";
import { articleRow, asCopiedArticle } from "../src/lib/store/library-backup.js";
import { asSavedMeta, savedArticle } from "../src/lib/store/saved-article.js";

/**
 * Who wrote an article and the site's name, kept with the article (D390):
 * the line under the title is the same over a page read live and over its
 * copy opened from the list.
 */

const NAMES = { byline: "Ann Author, Ben Writer", siteName: "The Example Times" };

/** @param {{ byline?: unknown, siteName?: unknown }} [names] */
function article(names = {}) {
  const built = savedArticle({
    url: "https://example.com/one",
    title: "One",
    content: "<p>Body</p>",
    savedAt: 1000,
    ...names,
  });
  assert.ok(built !== null);
  return built;
}

describe("the names under a title (D390)", () => {
  it("says the author first, then the site, and only what the page named", () => {
    assert.deepEqual(creditNames(asCredit(NAMES)), [NAMES.byline, NAMES.siteName]);
    assert.deepEqual(creditNames(asCredit({ byline: null, siteName: "Site" })), ["Site"]);
    assert.deepEqual(asCredit({ byline: " \n ", siteName: 7 }), {});
  });

  it("folds whitespace and holds the length without cutting a character", () => {
    assert.equal(asCredit({ byline: " Ann\n\t Author " }).byline, "Ann Author");
    const long = asCredit({ byline: String.fromCodePoint(0x1f600).repeat(CREDIT_LIMIT + 5) }).byline ?? "";
    assert.equal(Array.from(long).length, CREDIT_LIMIT);
    assert.ok(!/[\uD800-\uDFFF]/u.test(long));
  });

  it("fills a row that holds neither name, and no other", () => {
    const old = article();
    assert.deepEqual(credited(old, NAMES), { ...old, ...NAMES });
    assert.equal(credited(old, {}), null);
    assert.equal(credited(article({ byline: "Kept" }), NAMES), null);
    assert.equal(credited(article({ siteName: "Kept" }), NAMES), null);
  });
});

describe("the names on an article's row (D390)", () => {
  it("are on the row a save writes and on the row read back", () => {
    const { content, dir, lang, ...meta } = article(NAMES);
    assert.equal(meta.byline, NAMES.byline);
    assert.equal(meta.siteName, NAMES.siteName);
    assert.deepEqual(asSavedMeta(meta), meta);
  });

  it("leave no field where the page named nothing", () => {
    for (const row of [article(), asSavedMeta(article())]) {
      assert.ok(row !== null && !("byline" in row) && !("siteName" in row));
    }
  });

  it("travel in the backup, the safety copy and the cloud's list of documents", () => {
    const whole = article(NAMES);
    assert.deepEqual(fromArticlesFile(toArticlesFile([whole])).articles, [whole]);
    assert.deepEqual(asCopiedArticle(articleRow(whole)), whole);

    const { content, dir, lang, ...meta } = whole;
    const entries = stateEntries(
      { app: "1", now: 1, device: "", articles: [meta], books: [], positions: new Map(), phrases: [], highlights: [], removed: [] },
      [],
    );
    const listed = entries.find(({ name }) => name === DOCUMENTS_ENTRY);
    assert.ok(listed !== undefined);
    const read = fromDocuments(new TextDecoder().decode(listed.data));
    assert.ok(read.ok);
    assert.deepEqual(read.articles[0]?.row, meta);
  });
});

describe("the names in the reader (D390)", () => {
  const script = readFileSync(new URL("../src/reader/reader.js", import.meta.url), "utf8");
  /** @param {string} name */
  const body = (name) => {
    const start = script.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `no function ${name}`);
    return script.slice(start, script.indexOf("\n}\n", start));
  };

  it("come from the page over a live article and from the row over a saved one", () => {
    assert.match(body("renderLive"), /credit: asCredit\(found\),/);
    assert.match(body("renderSaved"), /credit: asCredit\(saved\),/);
  });

  it("are written by the save, and filled in when an old article's page is opened again", () => {
    assert.match(body("saveShownLive"), /byline,\s*siteName,\s*savedAt/);
    assert.match(body("openLiveActions"), /setCredit\(target\.url, target\.credit\)/);
  });
});
