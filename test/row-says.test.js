import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { LIBRARY_SORTS } from "../src/lib/config.js";
import { rowSays } from "../src/reader/row-facts.js";

/**
 * What a row of the reading list says under its title (D385): a document in
 * the middle of being read says how much is left and not how long the whole
 * is, and whatever the list is ordered by is said on every row.
 */

const SAVED = Date.UTC(2026, 10, 29, 12);
const DATE = new Date(SAVED).toLocaleDateString();

/**
 * @param {Partial<import("../src/reader/list-view.js").LibraryEntry>} over
 * @returns {import("../src/reader/list-view.js").LibraryEntry}
 */
const row = (over) =>
  /** @type {any} */ ({ kind: "article", hostname: "www.wired.com", savedAt: SAVED, words: 2000, percentRead: null, readAt: null, ...over });

/**
 * The facts said, the empty ones left out as the line leaves them out.
 *
 * @param {Partial<import("../src/reader/list-view.js").LibraryEntry>} over
 * @param {import("../src/lib/config.js").LibrarySort} [sort]
 */
const said = (over, sort = "opened") => {
  const { facts, progress } = rowSays(row(over), { sort, time: (words) => `${Math.round(words)} words` });
  return [facts.filter((fact) => fact.length > 0), progress.replaceAll("\u00a0", " ")];
};

describe("the line under a row's title (D385)", () => {
  it("says the site, the date and the length of a document nobody has started", () => {
    for (const percentRead of [null, 0]) {
      assert.deepEqual(said({ percentRead }), [["wired.com", DATE, "2000 words"], ""]);
    }
  });

  it("says how far a started one is and what is left, in place of the date and the whole length", () => {
    assert.deepEqual(said({ percentRead: 25 }), [["wired.com"], "25% · 1500 words left"]);
    assert.deepEqual(said({ percentRead: 99 }), [["wired.com"], "99% · 20 words left"]);
  });

  it("says the two as one fact that no narrow screen breaks, in every language", () => {
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const { message } = JSON.parse(readFileSync(new URL(`../src/_locales/${locale}/messages.json`, import.meta.url), "utf8"))["reader_percent_left"];
      assert.match(message, /^\$PERCENT\$.?%/, `${locale}: the percent does not come first`);
      assert.match(message, /\$TIME\$/, `${locale}: the time left is not said`);
      assert.doesNotMatch(message, / /, `${locale}: a plain space lets the line break inside the fact`);
    }
  });

  it("says the percent with its word where no time is left to say", () => {
    assert.deepEqual(said({ percentRead: 100 }), [["wired.com", "2000 words"], "100% read"]);
    for (const words of [0, undefined]) {
      assert.deepEqual(said({ percentRead: 25, words }), [["wired.com"], "25% read"]);
    }
  });

  it("says nothing of the place in a document marked as read, whose mark says more", () => {
    assert.deepEqual(said({ percentRead: 60, readAt: SAVED }), [["wired.com", DATE, "2000 words"], ""]);
  });

  it("keeps on every row what the list is ordered by", () => {
    for (const sort of LIBRARY_SORTS) {
      const [facts] = said({ percentRead: 25 }, sort);
      assert.equal(facts?.includes(DATE), sort === "added" || sort === "added-oldest", `${sort}: the date`);
      assert.equal(facts?.includes("2000 words"), sort === "shortest" || sort === "longest", `${sort}: the length`);
    }
    assert.deepEqual(said({ percentRead: 25 }, "longest")[1], "25% read", "the whole length and what is left stand side by side");
  });

  it("says the author of a document that came as a file, or that it is one, with a date only in the orders by date", () => {
    assert.deepEqual(said({ kind: "book", hostname: "Marcus Aurelius" }), [["Marcus Aurelius", "2000 words"], ""]);
    assert.deepEqual(said({ kind: "book", hostname: "" }), [["File", "2000 words"], ""]);
    assert.deepEqual(said({ kind: "book", hostname: "" }, "added"), [["File", DATE, "2000 words"], ""]);
    assert.deepEqual(said({ savedAt: 0 }, "added"), [["wired.com", "2000 words"], ""], "a row without a date says one");
    assert.deepEqual(said({ kind: "book", hostname: "Marcus Aurelius", percentRead: 6 }), [["Marcus Aurelius"], "6% · 1880 words left"]);
  });

  it("keeps the pictures and the space they take, started or not", () => {
    const pictures = /** @type {any} */ ({ count: 3, bytes: 2_000_000 });
    for (const percentRead of [0, 25]) {
      assert.match(String(said({ pictures, percentRead })[0]?.at(-1)), /^3 pictures/);
    }
  });
});
