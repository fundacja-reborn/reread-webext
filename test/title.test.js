import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  TITLE_LIMIT,
  asOriginalTitle,
  cleanTitle,
  identityTitle,
  liveTitle,
  retitled,
} from "../src/lib/store/title.js";

/**
 * A document's title as the reader may change it (D307): the rules shared by
 * an article's row and a book's. The example is Michał's report - a page whose
 * own title names only its site.
 */

const page = "Tove Jansson • Tovejansson.com";
const reader = "Signe Hammarsten Jansson";

describe("cleanTitle", () => {
  it("folds every kind of whitespace to one space and trims the ends", () => {
    assert.equal(cleanTitle(`  ${reader}\n`), reader);
    assert.equal(cleanTitle("Signe\tHammarsten\n\nJansson"), reader);
    assert.equal(cleanTitle(`Signe${String.fromCodePoint(0x00a0)}Hammarsten  Jansson`), reader);
    assert.equal(cleanTitle(" \n\t "), "");
  });

  it("holds the length to the limit without cutting a character in half", () => {
    assert.equal(cleanTitle("a".repeat(TITLE_LIMIT)), "a".repeat(TITLE_LIMIT));
    assert.equal(cleanTitle("a".repeat(TITLE_LIMIT + 50)).length, TITLE_LIMIT);
    // An emoji is two code units: the cut counts characters, so none is torn.
    const long = "😀".repeat(TITLE_LIMIT + 1);
    const cut = cleanTitle(long);
    assert.equal(Array.from(cut).length, TITLE_LIMIT);
    assert.equal(cut, "😀".repeat(TITLE_LIMIT));
    // A space the cut leaves at the end goes with it.
    assert.equal(cleanTitle(`${"a".repeat(TITLE_LIMIT - 1)} b`), "a".repeat(TITLE_LIMIT - 1));
  });
});

describe("asOriginalTitle", () => {
  it("keeps the name a row came with only where it differs from the title", () => {
    assert.equal(asOriginalTitle(page, reader), page);
    assert.equal(asOriginalTitle(page, page), undefined);
    assert.equal(asOriginalTitle(` ${page} `, page), undefined);
    assert.equal(asOriginalTitle("", reader), undefined);
    assert.equal(asOriginalTitle("   ", reader), undefined);
    assert.equal(asOriginalTitle(undefined, reader), undefined);
    assert.equal(asOriginalTitle(7, reader), undefined);
  });
});

describe("retitled", () => {
  const row = { url: "https://tovejansson.com/people/signe", title: page, savedAt: 1 };

  it("puts the reader's title in place and keeps the page's beside it", () => {
    assert.deepEqual(retitled(row, reader), { ...row, title: reader, originalTitle: page });
  });

  it("cleans what was typed before it compares", () => {
    assert.deepEqual(retitled(row, `  ${reader}\n`), { ...row, title: reader, originalTitle: page });
  });

  it("changes nothing when the title would not change", () => {
    assert.equal(retitled(row, page), null);
    assert.equal(retitled(row, ` ${page} `), null);
    // An empty title over a row nobody renamed is the name it has.
    assert.equal(retitled(row, ""), null);
    const renamed = { ...row, title: reader, originalTitle: page };
    assert.equal(retitled(renamed, reader), null);
  });

  it("keeps the name the document came with through a second rename", () => {
    const renamed = { ...row, title: reader, originalTitle: page };
    assert.deepEqual(retitled(renamed, "Ham"), { ...row, title: "Ham", originalTitle: page });
  });

  it("brings the name back - by an empty title or by typing it - and drops the mark of a change", () => {
    const renamed = { ...row, title: reader, originalTitle: page };
    assert.deepEqual(retitled(renamed, ""), row);
    assert.deepEqual(retitled(renamed, "  \n "), row);
    assert.deepEqual(retitled(renamed, page), row);
    assert.equal("originalTitle" in (retitled(renamed, "") ?? {}), false);
  });

  it("leaves the row it was given alone, and works on a book's row the same way", () => {
    const book = { id: "b-1", title: "notes-2026-11", author: null, segmentCount: 3 };
    const before = { ...book };
    assert.deepEqual(retitled(book, "Notes on Moomin"), { ...book, title: "Notes on Moomin", originalTitle: "notes-2026-11" });
    assert.deepEqual(book, before);
  });
});

describe("identityTitle", () => {
  it("is the name the document came with, whatever the reader calls it", () => {
    assert.equal(identityTitle({ title: page }), page);
    assert.equal(identityTitle({ title: reader, originalTitle: page }), page);
  });
});

describe("liveTitle", () => {
  it("puts the reader's title over the page read again, and only theirs", () => {
    assert.equal(liveTitle(page, { title: reader, originalTitle: page }), reader);
    // A row nobody renamed, and a page the list does not hold: the page's
    // own name, fresh from the extractor, as before.
    assert.equal(liveTitle("Fresh name", { title: page }), "Fresh name");
    assert.equal(liveTitle(page, null), page);
  });
});
