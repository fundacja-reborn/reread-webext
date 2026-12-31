import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  SAME_TEXT_SHARE,
  TELLING_LENGTH,
  carriedPlace,
  carriedPosition,
  carriedRow,
  partPercent,
  sameNamed,
  sameText,
  sharedText,
} from "../src/lib/book/replace.js";

/**
 * A book imported again taking the place of the copy the reading list holds
 * (D355): which copy is the same book, what of the older copy the new one
 * wears, where the reading position lands - and the wiring that asks first
 * and deletes last.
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
 * A paragraph long enough to say which book it is from, different for
 * every number.
 *
 * @param {number} n
 * @returns {string}
 */
const telling = (n) => `Paragraph number ${n} of the book, written out at a length no heading ever reaches in print.`;

/**
 * @param {Partial<import("../src/lib/store/book.js").BookMeta>} [over]
 * @returns {import("../src/lib/store/book.js").BookMeta}
 */
function book(over = undefined) {
  return {
    id: "new",
    title: "Meditations",
    author: "Marcus Aurelius",
    lang: "en",
    segmentCount: 2,
    totalChars: 1000,
    addedAt: 2000,
    readAt: null,
    toc: [],
    ...(over ?? {}),
  };
}

describe("the copies a book imported again may take the place of", () => {
  it("are the other books of the same title and author", () => {
    const fresh = book();
    const older = book({ id: "old", addedAt: 1000 });
    const other = book({ id: "other", title: "Letters from a Stoic", author: "Seneca" });
    assert.deepEqual(sameNamed(fresh, [fresh, older, other]), [older]);
  });

  it("never include the book itself", () => {
    const fresh = book();
    assert.equal(sameNamed(fresh, [fresh]).length, 0);
  });

  it("need the author to be the same too", () => {
    const fresh = book();
    assert.equal(sameNamed(fresh, [book({ id: "old", author: "Someone Else" })]).length, 0);
  });

  it("find a copy the reader renamed by the title its file gave it", () => {
    const fresh = book();
    const renamed = book({ id: "old", title: "Aurelius, for the train", originalTitle: "Meditations" });
    assert.deepEqual(sameNamed(fresh, [renamed]), [renamed]);
  });

  it("read no author and an empty author as the same", () => {
    const fresh = book({ author: "" });
    assert.equal(sameNamed(fresh, [book({ id: "old", author: /** @type {any} */ (null) })]).length, 1);
  });

  it("are all returned when there are several, for the caller to see that it is not one", () => {
    const fresh = book();
    assert.equal(sameNamed(fresh, [book({ id: "a" }), book({ id: "b" }), fresh]).length, 2);
  });
});

describe("whether two copies are the same text", () => {
  it("is yes for the same paragraphs", () => {
    const text = [[telling(1), telling(2)], [telling(3)]];
    assert.equal(sharedText(text, text), 1);
    assert.equal(sameText(text, text), true);
  });

  it("is no for another text under the same name", () => {
    const one = [[telling(1), telling(2)], [telling(3)]];
    const translation = [[telling(11), telling(12)], [telling(13)]];
    assert.equal(sharedText(one, translation), 0);
    assert.equal(sameText(one, translation), false);
  });

  it("compares paragraphs, not stored blocks: a chapter kept as one block is the same chapter cut into its paragraphs", () => {
    // The shape measured on a book of the reading list imported before the
    // import took chapter wrappers apart: one block a chapter, its lines
    // divided by breaks and the file's own indentation.
    const older = [[` \t\t\t\nChapter 4\n \t\t\t\n${telling(1)}\n \t\t\t\n${telling(2)}\n`], [`\n${telling(3)}\n`]];
    const newer = [["Chapter 4", telling(1)], [telling(2), telling(3)]];
    assert.equal(sharedText(older, newer), 1);
  });

  it("reads runs of whitespace as one space", () => {
    const older = [[telling(1).replace(" of the book", "  of\tthe   book")]];
    assert.equal(sharedText(older, [[telling(1)]]), 1);
  });

  it("is counted from the older copy: a new copy that brings more is no less the same book", () => {
    const older = [[telling(1), telling(2)]];
    const newer = [[telling(0), telling(1), telling(2), telling(3), telling(4)]];
    assert.equal(sharedText(older, newer), 1);
    assert.equal(sharedText(newer, older), 2 / 5);
  });

  it("holds at four fifths of the older copy's paragraphs and not below", () => {
    assert.equal(SAME_TEXT_SHARE, 0.8);
    const older = [[telling(1), telling(2), telling(3), telling(4), telling(5)]];
    assert.equal(sameText(older, [[telling(1), telling(2), telling(3), telling(4), telling(95)]]), true);
    assert.equal(sameText(older, [[telling(1), telling(2), telling(3), telling(94), telling(95)]]), false);
  });

  it("does not count the lines every book has", () => {
    assert.equal(TELLING_LENGTH, 60);
    const older = [["Chapter One", telling(1), "* * *", "The End"]];
    const newer = [["Chapter One", telling(11), "* * *", "The End"]];
    assert.equal(sharedText(older, newer), 0);
  });

  it("counts every line of a text too short to have a telling one", () => {
    const older = [["A short note.", "Two lines of it."]];
    assert.equal(sharedText(older, [["A short note.", "Two lines of it."]]), 1);
    assert.equal(sharedText(older, [["A short note.", "Another second line."]]), 0.5);
  });

  it("is no for a copy with no words", () => {
    assert.equal(sharedText([], [[telling(1)]]), 0);
    assert.equal(sharedText([[""], ["  \n "]], [[telling(1)]]), 0);
    assert.equal(sameText([], []), false);
  });
});

describe("the row of the new copy once it has taken the older one's place", () => {
  it("is the book as the new import made it", () => {
    const newer = book({
      segmentCount: 53,
      totalChars: 1_030_000,
      cut: 2,
      words: 180_000,
      toc: [{ title: "One", level: 1, segmentIndex: 0, blockIndex: 0 }],
      pictures: { count: 3, bytes: 4096 },
    });
    const older = book({ id: "old", segmentCount: 28, totalChars: 1_027_690, addedAt: 1000 });
    const row = carriedRow(newer, older);
    assert.equal(row.id, "new");
    assert.equal(row.segmentCount, 53);
    assert.equal(row.totalChars, 1_030_000);
    assert.equal(row.cut, 2);
    assert.equal(row.words, 180_000);
    assert.deepEqual(row.toc, newer.toc);
    assert.deepEqual(row.pictures, { count: 3, bytes: 4096 });
  });

  it("joined the list the day the older copy did", () => {
    assert.equal(carriedRow(book({ addedAt: 2000 }), book({ id: "old", addedAt: 1000 })).addedAt, 1000);
  });

  it("keeps the older copy's read mark, unless the new copy was marked read itself", () => {
    assert.equal(carriedRow(book(), book({ id: "old", readAt: 1500 })).readAt, 1500);
    assert.equal(carriedRow(book({ readAt: 2500 }), book({ id: "old", readAt: 1500 })).readAt, 2500);
    assert.equal(carriedRow(book(), book({ id: "old" })).readAt, null);
  });

  it("wears the older copy's tags, with the new file's own added after them", () => {
    const row = carriedRow(book({ tags: ["Stoics", "from the file"] }), book({ id: "old", tags: ["stoics", "to read"] }));
    assert.deepEqual(row.tags, ["stoics", "to read", "from the file"]);
  });

  it("has no tags field when neither copy had a tag", () => {
    assert.equal("tags" in carriedRow(book(), book({ id: "old" })), false);
  });

  it("keeps the title the reader gave the older copy, beside the name the file came with", () => {
    const row = carriedRow(book(), book({ id: "old", title: "Aurelius, for the train", originalTitle: "Meditations" }));
    assert.equal(row.title, "Aurelius, for the train");
    assert.equal(row.originalTitle, "Meditations");
  });

  it("keeps the file's title when the older copy was never renamed", () => {
    const row = carriedRow(book(), book({ id: "old" }));
    assert.equal(row.title, "Meditations");
    assert.equal("originalTitle" in row, false);
  });

  it("leaves a title given to the new copy itself alone", () => {
    const row = carriedRow(
      book({ title: "The new name", originalTitle: "Meditations" }),
      book({ id: "old", title: "The old name", originalTitle: "Meditations" }),
    );
    assert.equal(row.title, "The new name");
    assert.equal(row.originalTitle, "Meditations");
  });

  it("keeps the answer about the language pair", () => {
    const pair = /** @type {any} */ ({ from: "en", to: "pl" });
    assert.deepEqual(carriedRow(book(), book({ id: "old", pair })).pair, pair);
    assert.equal("pair" in carriedRow(book(), book({ id: "old" })), false);
  });

  it("changes neither row it was given", () => {
    const newer = book({ tags: ["a"] });
    const older = book({ id: "old", tags: ["b"], title: "Mine", originalTitle: "Meditations" });
    const before = JSON.stringify([newer, older]);
    carriedRow(newer, older);
    assert.equal(JSON.stringify([newer, older]), before);
  });
});

describe("where the reading position stands in the new copy", () => {
  it("is the same place when its part reads the same, whatever the other parts do", () => {
    const text = [[telling(1), telling(2)], [telling(3), telling(4), telling(5)]];
    const newer = [[telling(0), telling(1), telling(2)], [telling(3), telling(4), telling(5)]];
    assert.deepEqual(carriedPlace(text, newer, { segmentIndex: 1, blockIndex: 1 }), {
      segmentIndex: 1,
      blockIndex: 1,
      how: "same",
    });
  });

  it("is not taken for the same place because one short block reads the same", () => {
    // Both copies have a "V" as the first block of part 1 - of other chapters.
    const older = [[telling(1)], ["V", telling(2)], [telling(3)]];
    const newer = [[telling(1), "V", telling(2)], ["V", telling(3)]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 1, blockIndex: 0 }), {
      segmentIndex: 0,
      blockIndex: 1,
      how: "found",
    });
  });

  it("is the block that holds the paragraph, when the book is cut otherwise", () => {
    const older = [[telling(1), telling(2)], [telling(3), telling(4)]];
    const newer = [[telling(0), telling(1)], [telling(2), telling(3)], [telling(4)]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 1, blockIndex: 1 }), {
      segmentIndex: 2,
      blockIndex: 0,
      how: "found",
    });
  });

  it("is the paragraph that was being read, where the older copy kept a chapter as one block", () => {
    const chapter = `Chapter 4\n${telling(1)}\n${telling(2)}\n${telling(3)}`;
    const older = [[chapter]];
    const newer = [["Chapter 4", telling(1), telling(2), telling(3)]];
    // The first visible line was the third paragraph's, a few characters in.
    const offset = chapter.indexOf(telling(3)) + 12;
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 0, offset }), {
      segmentIndex: 0,
      blockIndex: 3,
      offset: 12,
      how: "found",
    });
  });

  it("points at the line inside a block that holds more than that line", () => {
    const older = [[telling(1)], [telling(2)]];
    const newer = [[`${telling(1)}\n${telling(2)}`]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 1, blockIndex: 0 }), {
      segmentIndex: 0,
      blockIndex: 0,
      offset: telling(1).length + 1,
      how: "found",
    });
  });

  it("reads a place without an offset from how far down the part it was, a screenful earlier", () => {
    const lines = Array.from({ length: 60 }, (_, n) => telling(n));
    const older = [[lines.join("\n")]];
    const newer = [lines];
    const carried = carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 0, percent: 50 });
    assert.equal(carried?.how, "found");
    // Half of the part is line 30; the window's bottom edge was there, and
    // a screenful (2000 characters, about twenty of these lines) is taken off.
    const at = carried?.blockIndex ?? -1;
    assert.ok(at >= 8 && at <= 12, `landed on line ${at}`);
  });

  it("starts a one-block chapter at its top when the place says nothing more", () => {
    const older = [[`${telling(1)}\n${telling(2)}`]];
    const newer = [[telling(0)], [telling(1), telling(2)]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 0 }), {
      segmentIndex: 1,
      blockIndex: 0,
      how: "found",
    });
  });

  it("takes the nearest of a paragraph that stands more than once", () => {
    const refrain = "And so it goes, the refrain that every chapter of this book ends with, word for word.";
    const older = [[telling(1), refrain], [telling(2), refrain], [telling(3), refrain]];
    const newer = [[telling(1), refrain, telling(2)], [refrain, telling(3), refrain]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 1, blockIndex: 1 }), {
      segmentIndex: 1,
      blockIndex: 0,
      how: "found",
    });
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 2, blockIndex: 1 }), {
      segmentIndex: 1,
      blockIndex: 2,
      how: "found",
    });
  });

  it("is the last paragraph before it that both copies have, when the paragraph itself is gone", () => {
    const gone = "A paragraph the publisher took out of the corrected edition of the book.";
    const older = [[telling(1), telling(2)], [gone], [telling(3), telling(4)]];
    const newer = [[telling(1)], [telling(2)], [telling(3)], [telling(4)]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 1, blockIndex: 0 }), {
      segmentIndex: 1,
      blockIndex: 0,
      how: "near",
    });
  });

  it("does not go by the share of the book while a paragraph before the place is common: a new copy with its notes at the end is longer", () => {
    const gone = "A paragraph the publisher took out of the corrected edition of the book.";
    const older = [[telling(1), telling(2), telling(3), telling(4), telling(5), telling(6), telling(7), gone, telling(8)]];
    const notes = Array.from({ length: 40 }, (_, n) => telling(100 + n));
    const newer = [[telling(1), telling(2), telling(3), telling(4)], [telling(5), telling(6), telling(7), telling(8)], notes];
    // By characters the place would fall in the first part: 7 of 9 paragraphs
    // of the old book is under a fifth of the new one.
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 7 }), {
      segmentIndex: 1,
      blockIndex: 2,
      how: "near",
    });
  });

  it("passes the short lines on the way back: a chapter's number stands before every place", () => {
    const gone = "A paragraph the publisher took out of the corrected edition of the book.";
    const older = [[telling(1), "V", gone]];
    const newer = [["V", telling(0)], [telling(1), "V", telling(2)]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 2 }), {
      segmentIndex: 1,
      blockIndex: 0,
      how: "near",
    });
  });

  it("points at the line inside a block for a place found that way too", () => {
    const gone = "A paragraph the publisher took out of the corrected edition of the book.";
    const older = [[telling(1), telling(2), gone]];
    const newer = [[`${telling(1)}\n${telling(2)}`]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 2 }), {
      segmentIndex: 0,
      blockIndex: 0,
      offset: telling(1).length + 1,
      how: "near",
    });
  });

  it("carries a place on a block with no words by the paragraph before it", () => {
    // A picture: its prose is empty in both copies.
    const older = [[telling(1), "", telling(2), telling(3)]];
    const newer = [[telling(0)], [telling(1)], ["", telling(2)], ["", telling(3)]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 1 }), {
      segmentIndex: 1,
      blockIndex: 0,
      how: "near",
    });
  });

  it("goes by the share of the book only where nothing before the place is common", () => {
    const older = [["An opening the corrected edition of the book words in another way altogether.", telling(1), telling(2), telling(3)]];
    const newer = [["A preface.", telling(1)], [telling(2), telling(3)]];
    assert.deepEqual(carriedPlace(older, newer, { segmentIndex: 0, blockIndex: 0 }), {
      segmentIndex: 0,
      blockIndex: 0,
      how: "near",
    });
  });

  it("is nowhere when the older copy has no such block, or the new copy has no text", () => {
    assert.equal(carriedPlace([[telling(1)]], [[telling(1)]], { segmentIndex: 3, blockIndex: 0 }), null);
    assert.equal(carriedPlace([[telling(1)]], [[telling(1)]], { segmentIndex: 0, blockIndex: 7 }), null);
    assert.equal(carriedPlace([[telling(1)], [telling(2)]], [], { segmentIndex: 1, blockIndex: 0 }), null);
  });
});

describe("the position row the new copy gets", () => {
  const place = { docId: "old", segmentIndex: 1, blockIndex: 1, updatedAt: 1234, percent: 60, offset: 7 };

  it("is the older row under the new copy's key when the place did not move", () => {
    const text = [[telling(1)], [telling(2), telling(3)]];
    assert.deepEqual(carriedPosition(text, text, place, "new"), { ...place, docId: "new" });
  });

  it("keeps the day the book was last read, and counts the share of the part anew", () => {
    const older = [[telling(1)], [telling(2), telling(3)]];
    const newer = [[telling(1), telling(2), telling(3), telling(4)]];
    assert.deepEqual(carriedPosition(older, newer, place, "new"), {
      docId: "new",
      segmentIndex: 0,
      blockIndex: 2,
      updatedAt: 1234,
      percent: 52,
      offset: 7,
    });
  });

  it("keeps the moment the reader moved to it, and gives none to a row without one (D368)", () => {
    const text = [[telling(1)], [telling(2), telling(3)]];
    const newer = [[telling(1), telling(2), telling(3), telling(4)]];
    for (const movedAt of [0, 900]) {
      assert.equal(carriedPosition(text, newer, { ...place, movedAt }, "new")?.movedAt, movedAt);
      assert.equal(carriedPosition(text, text, { ...place, movedAt }, "new")?.movedAt, movedAt);
    }
    assert.ok(!("movedAt" in (carriedPosition(text, newer, place, "new") ?? {})));
  });

  it("is none when the place cannot be carried", () => {
    assert.equal(carriedPosition([[telling(1)]], [], { ...place, segmentIndex: 0, blockIndex: 0 }, "new"), null);
  });
});

describe("how far down its part a place stands", () => {
  it("is the share of the part's characters before it", () => {
    const part = ["a".repeat(100), "b".repeat(100), "c".repeat(200)];
    assert.equal(partPercent(part, 0), 0);
    assert.equal(partPercent(part, 1), 25);
    assert.equal(partPercent(part, 2), 50);
    assert.equal(partPercent(part, 2, 100), 75);
  });

  it("stays between 0 and 100 whatever it is asked", () => {
    assert.equal(partPercent([], 0), 0);
    assert.equal(partPercent(["abc"], 5), 100);
    assert.equal(partPercent(["abc"], 0, 99), 100);
    assert.equal(partPercent(["abc"], 0, -4), 0);
  });
});

describe("a book imported again is asked about before anything is replaced", () => {
  const script = file("src/reader/reader.js");
  const books = file("src/lib/store/books.js");
  const page = file("src/reader/reader.html");

  it("asks only about exactly one older copy, and only when its text is the same", () => {
    const offer = bodyOf(script, "offerReplace");
    assert.match(offer, /const named = sameNamed\(book, await listBooks\(\)\);\s*const older = named\.length === 1 \? named\[0\] : undefined;\s*if \(older === undefined\) return;/);
    assert.match(offer, /if \(!sameText\(await wholeBookProse\(older\), await wholeBookProse\(book\)\)\) return;\s*replaceOffer = \{ newer: book, older \};/);
    // The name is asked before either text is read.
    assert.ok(offer.indexOf("sameNamed(") < offer.indexOf("wholeBookProse("));
  });

  it("names the older copy as the list shows it, with the day it was added", () => {
    assert.match(
      bodyOf(script, "offerReplace"),
      /t\("reader_book_replace_offer", \[\s*older\.title,\s*new Date\(older\.addedAt\)\.toLocaleDateString\(uiLocale\(\)\),\s*\]\)/,
    );
  });

  it("is asked after the import's own report, inside the import's lock, and a failed question is no failed import", () => {
    const run = bodyOf(script, "runBookImport");
    assert.match(run, /await refreshLibrary\(\);\s*void refreshBackupLine\(\);[\s\S]*?await offerReplace\(outcome\.book\)\.catch\(\(\) => undefined\);/);
    assert.ok(run.indexOf('t("reader_book_added"') < run.indexOf("offerReplace("));
    assert.ok(run.indexOf("offerReplace(") < run.indexOf("importingBook = false"));
  });

  it("takes the question of the import before away when another import starts", () => {
    assert.match(bodyOf(script, "runBookImport"), /importingBook = true;[\s\S]*?closeReplaceOffer\(\);[\s\S]*?bookImportStatus\(importing\("1"\)\);/);
  });

  it("goes away with the book import's report when a backup file is picked", () => {
    assert.match(
      bodyOf(script, "dispatchImport"),
      /closeImportOffer\(\);\s*bookImportStatus\(""\);[\s\S]*?closeReplaceOffer\(\);\s*transferStatus\(t\("reader_import_reading", \[file\.name\]\)\);/,
    );
  });

  it("deletes the older copy last, after its highlights, its place and its row have reached the new one", () => {
    const run = bodyOf(script, "runReplace");
    const order = ["reanchorMarks(came, marks)", "putMarksRows(", "carriedPosition(stood, came, place, newer.id)", "putPosition(carried)", "carryBookRow(newer.id, older.id)", "deleteBook(older.id)"];
    const at = order.map((step) => run.indexOf(step));
    assert.ok(at.every((index) => index !== -1), `a step is missing: ${at.join(", ")}`);
    assert.deepEqual([...at].sort((a, b) => a - b), at);
    assert.equal(run.split("deleteBook(").length, 2);
  });

  it("writes the highlights the way a highlights file is written: nothing standing in the new copy is changed", () => {
    const run = bodyOf(script, "runReplace");
    assert.match(run, /const plan = marksImportPlan\(/);
    assert.match(run, /docId: newer\.id,\s*title: identityTitle\(newer\),\s*author: newer\.author,\s*marks: laid\.marks,/);
    assert.match(run, /marks: new Map\(\[\[newer\.id, ownMarks\]\]\)/);
    assert.match(run, /if \(planWrites\(plan\)\) await putMarksRows\(rowsOfPlan\(plan\)\);/);
  });

  it("reads both rows again at the press, and replaces nothing when one is gone", () => {
    const run = bodyOf(script, "runReplace");
    assert.match(run, /const \[newer, older\] = await Promise\.all\(\[getBook\(offer\.newer\.id\), getBook\(offer\.older\.id\)\]\);\s*if \(newer === null \|\| older === null\) \{\s*bookImportStatus\(""\);\s*return;\s*\}/);
    assert.match(run, /const row = await carryBookRow\(newer\.id, older\.id\);\s*if \(row === null\) throw /);
  });

  it("says how many highlights found no place in the new text", () => {
    assert.match(bodyOf(script, "runReplace"), /t\("reader_book_replace_done", row\.title\),\s*\.\.\.unplacedNotes\(lost > 0 \? \[\{ title: row\.title, count: lost \}\] : \[\]\),/);
  });

  it("reports a failure by what the list holds, and shows the list as it is either way", () => {
    const run = bodyOf(script, "runReplace");
    assert.match(run, /const still = await getBook\(offer\.older\.id\)\.catch\(\(\) => offer\.older\);\s*if \(still === null\) bookImportStatus\(t\("reader_book_replace_done", offer\.older\.title\)\);\s*else bookImportStatus\(t\("reader_book_replace_failed"\), "error"\);/);
    assert.match(run, /finally \{[\s\S]*?await refreshLibrary\(\);\s*void refreshBackupLine\(\);/);
  });

  it("takes one press at a time and shares the import's lock", () => {
    const run = bodyOf(script, "runReplace");
    assert.match(run, /const offer = replaceOffer;\s*if \(offer === null \|\| importingBook\) return;\s*closeReplaceOffer\(\);\s*importingBook = true;/);
  });

  it("leaves both copies alone on Keep both", () => {
    assert.match(script, /bookReplaceRun\?\.addEventListener\("click", \(\) => void runReplace\(\)\);\s*bookReplaceKeep\?\.addEventListener\("click", \(\) => closeReplaceOffer\(\)\);/);
    const close = bodyOf(script, "closeReplaceOffer");
    assert.equal(/deleteBook|putBook|carryBookRow|putMarks/.test(close), false);
  });

  it("carries the row in one transaction that reads both copies, and deletes nothing itself", () => {
    const carry = bodyOf(books, "carryBookRow");
    assert.match(carry, /withLibrary\("readwrite", async \(stores\) => \{\s*const newer = asBookMeta\(await promisify\(stores\.books\.get\(newerId\)\)\);\s*const older = asBookMeta\(await promisify\(stores\.books\.get\(olderId\)\)\);\s*if \(newer === null \|\| older === null\) return null;\s*const carried = carriedRow\(newer, older\);\s*await promisify\(stores\.books\.put\(carried\)\);/);
    assert.match(carry, /if \(row !== null\) \{\s*await patchBookCopy\(row\);[\s\S]*?await rebuildMarksBackup\(\);/);
    assert.equal(carry.includes(".delete("), false);
  });

  it("stands under the book import's report, hidden until there is something to ask", () => {
    assert.match(
      page,
      /<p id="book-import-status" class="status report" role="status"><\/p>[\s\S]*?<div id="book-replace" class="import-confirm" hidden>\s*<p id="book-replace-summary"><\/p>\s*<p class="transfer">\s*<button type="button" id="book-replace-run" data-i18n="reader_book_replace_run">Replace the older copy<\/button>\s*<button type="button" id="book-replace-keep" data-i18n="reader_book_replace_keep">Keep both<\/button>\s*<\/p>\s*<\/div>/,
    );
  });

  it("has its sentences in the catalogue, the question with the title and the date", () => {
    const en = JSON.parse(file("src/_locales/en/messages.json"));
    for (const key of ["offer", "run", "keep", "working", "done", "failed"]) {
      assert.equal(typeof en[`reader_book_replace_${key}`]?.message, "string", key);
    }
    assert.match(en.reader_book_replace_offer.message, /\$TITLE\$[\s\S]*\$DATE\$/);
    assert.match(en.reader_book_replace_done.message, /\$TITLE\$/);
  });

  it("is promised in the user guide", () => {
    const guide = file("docs/GUIDE.md");
    assert.ok(guide.includes("A file imported again is added as a new copy."));
    assert.ok(guide.includes("When the list already holds one copy with the same title and author and the same text, a question appears under the import's message."));
    assert.ok(guide.includes("**Replace the older copy** moves the older copy's highlights, notes, tags, title and reading position to the new copy and then deletes the older copy."));
    assert.ok(guide.includes("**Keep both** leaves two copies in the list."));
    assert.ok(guide.includes("one whose words cannot be found stays on the Highlights page, and the message says how many."));
    assert.ok(guide.includes("The question is not asked when the two texts differ, as two translations of one work do, or when the list held two or more copies with that title and author before the import."));
    assert.equal(guide.includes("becomes a second copy"), false);
  });
});
