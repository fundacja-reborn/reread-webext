import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import {
  NOTE_TEXT_LIMIT,
  countFromOne,
  gatherNoteParts,
  isBacklink,
  markNumber,
  notesByOrder,
} from "../src/lib/book/notes.js";
import { bodyOf } from "./openings.js";

// The notes of a book imported before the notes were kept (D352). Such a
// book's marks are bare numbers - the import stripped every href - and until
// now the only way to its notes was to import the file again. Where the
// publisher set the notes as one list at the end of the book, the list is
// still in the stored text, every item closed by the arrow back; a list keeps
// its order, so mark 24 is the 24th item. The reader reads that back when it
// meets the first bare mark, and only when the book confirms it from both
// sides: the marks run 1, 2, 3 ... K and the notes are exactly K.
//
// Measured on the book this was written for (Meditations, Standard Ebooks,
// imported 2026-08-19): 122 bare marks counting from one, 122 list items
// with the arrow, in one list in the book's last part.

/** @param {string} path */
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

const BACK = String.fromCodePoint(0x21a9);
const TEXT_STYLE = String.fromCodePoint(0xfe0e);

/**
 * An anchor as `gatherNoteParts` is handed it.
 *
 * @param {string} text
 * @param {Partial<import("../src/lib/book/notes.js").AnchorFacts>} [facts]
 * @returns {import("../src/lib/book/notes.js").AnchorFacts}
 */
function anchor(text, facts = {}) {
  return { text, href: false, kept: false, before: "word", item: null, ...facts };
}

describe("isBacklink", () => {
  it("knows the arrow a note sends its reader back with, with and without the variation selector", () => {
    assert.ok(isBacklink(BACK));
    assert.ok(isBacklink(BACK + TEXT_STYLE));
    assert.ok(isBacklink(` ${BACK}${TEXT_STYLE} `));
    assert.ok(isBacklink(String.fromCodePoint(0x21b5)));
  });

  it("is not a mark, a word or an arrow among words", () => {
    for (const text of ["24", "", "back", `back ${BACK}`, `${BACK} 1`, "*"]) {
      assert.ok(!isBacklink(text), `"${text}" read as a backlink`);
    }
  });
});

describe("markNumber", () => {
  it("reads the number out of a mark, bare or in one pair of brackets", () => {
    assert.equal(markNumber("24"), 24);
    assert.equal(markNumber(" [7] "), 7);
    assert.equal(markNumber("(122)"), 122);
  });

  it("answers nothing for a mark that is not a number", () => {
    for (const text of ["*", String.fromCodePoint(0x2020), "a", "", "12345", "1a", "[]"]) {
      assert.equal(markNumber(text), null, `"${text}" read as a number`);
    }
  });
});

describe("countFromOne", () => {
  it("holds for marks that run one, two, three", () => {
    assert.ok(countFromOne([]));
    assert.ok(countFromOne(["1"]));
    assert.ok(countFromOne(["1", "[2]", "3"]));
  });

  it("fails on a gap, a repeat, a start anywhere else and a symbol", () => {
    assert.ok(!countFromOne(["1", "3"]));
    assert.ok(!countFromOne(["1", "2", "2"]));
    assert.ok(!countFromOne(["2", "3"]));
    assert.ok(!countFromOne(["1", "*"]));
    // A book that numbers its notes anew in every chapter.
    assert.ok(!countFromOne(["1", "2", "3", "1", "2"]));
  });
});

describe("notesByOrder", () => {
  it("gives every mark the note standing at its number in the list", () => {
    const table = notesByOrder(
      ["1", "2", "3"],
      [`His father's name was Annius Verus. ${BACK}${TEXT_STYLE}`, `  A second\n note.  ${BACK}`, "A third, with no arrow."],
    );
    assert.deepEqual(
      [...(table ?? [])],
      [
        [1, "His father's name was Annius Verus."],
        [2, "A second note."],
        [3, "A third, with no arrow."],
      ],
    );
  });

  it("shapes a note the way the import does, the cap included", () => {
    const long = "word ".repeat(600);
    const table = notesByOrder(["1"], [long]);
    assert.equal(table?.get(1)?.length, NOTE_TEXT_LIMIT);
  });

  it("answers nothing unless marks and notes are as many", () => {
    assert.equal(notesByOrder(["1", "2"], ["One."]), null);
    assert.equal(notesByOrder(["1"], ["One.", "Two."]), null);
    assert.equal(notesByOrder([], []), null, "a book with no notes was given a table");
  });

  it("answers nothing for marks out of line - a wrong note is worse than none", () => {
    assert.equal(notesByOrder(["1", "3"], ["One.", "Two."]), null);
    assert.equal(notesByOrder(["2", "1"], ["One.", "Two."]), null);
    assert.equal(notesByOrder(["1", "*"], ["One.", "Two."]), null);
  });

  it("answers nothing where a note has no words left", () => {
    assert.equal(notesByOrder(["1", "2"], ["One.", ` ${BACK} `]), null);
  });
});

describe("gatherNoteParts", () => {
  it("takes the marks of the text and the notes of the list, each in reading order", () => {
    const first = { textContent: `The first note. ${BACK}` };
    const second = { textContent: `The second note. ${BACK}` };
    /** @type {{ marks: string[], notes: string[] }} */
    const into = { marks: [], notes: [] };
    assert.ok(gatherNoteParts([anchor("1", { before: "teeth." }), anchor("2", { before: "nature" })], into));
    assert.ok(gatherNoteParts([anchor(BACK, { item: first, before: " " }), anchor(BACK, { item: second, before: " " })], into));
    assert.deepEqual(into, { marks: ["1", "2"], notes: [first.textContent, second.textContent] });
  });

  it("counts a note once, however many arrows it holds", () => {
    const item = { textContent: `Said in two places. ${BACK} ${BACK}` };
    /** @type {{ marks: string[], notes: string[] }} */
    const into = { marks: [], notes: [] };
    gatherNoteParts([anchor(BACK, { item, before: " " }), anchor(BACK, { item, before: " " })], into);
    assert.equal(into.notes.length, 1);
  });

  it("leaves out a number inside a note, also one that comes before the note's arrow", () => {
    // "Compare 29" inside note 3: glued to nothing here, but a publisher that
    // writes "see¶29" would glue it, and it must not be counted either way.
    const item = { textContent: `Compare section29. ${BACK}` };
    /** @type {{ marks: string[], notes: string[] }} */
    const into = { marks: [], notes: [] };
    gatherNoteParts([anchor("29", { item, before: "section" }), anchor(BACK, { item, before: " " })], into);
    assert.deepEqual(into, { marks: [], notes: [item.textContent] });
  });

  it("takes a number in a list item of the text, where the item is no note", () => {
    const item = { textContent: "A point of a list, with a mark.4" };
    /** @type {{ marks: string[], notes: string[] }} */
    const into = { marks: [], notes: [] };
    gatherNoteParts([anchor("4", { item, before: "mark." })], into);
    assert.deepEqual(into, { marks: ["4"], notes: [] });
  });

  it("does not take a page number of an index for a mark, nor a link to the web", () => {
    /** @type {{ marks: string[], notes: string[] }} */
    const into = { marks: [], notes: [] };
    gatherNoteParts(
      [
        anchor("214", { before: "Aurelius, Marcus " }),
        anchor("1", { before: "teeth.", href: true }),
        anchor("Standard Ebooks", { before: "by " }),
      ],
      into,
    );
    assert.deepEqual(into, { marks: [], notes: [] });
  });

  it("takes no arrow outside a list item for a note", () => {
    /** @type {{ marks: string[], notes: string[] }} */
    const into = { marks: [], notes: [] };
    assert.ok(gatherNoteParts([anchor(BACK, { before: "A note set as a paragraph. " })], into));
    assert.deepEqual(into, { marks: [], notes: [] });
  });

  it("stops at a note the import kept: the book is not one of the old ones", () => {
    /** @type {{ marks: string[], notes: string[] }} */
    const into = { marks: [], notes: [] };
    assert.equal(gatherNoteParts([anchor("1", { before: "teeth." }), anchor("2", { kept: true })], into), false);
    assert.deepEqual(into, { marks: [], notes: [] }, "a block of a new book added to the count");
  });
});

describe("the notes of an old book in the reader (D352)", () => {
  it("reads the book part by part and gives up at the first part that does not fit", async () => {
    const body = bodyOf(await read("../src/reader/reader.js"), "readOldNotes");
    assert.ok(body.includes("await getBookSegment(book.id, index)"), "the book is no longer read from the store part by part");
    assert.ok(
      body.includes("fits = segment !== null && readNoteParts(segment.blocks, found) && countFromOne(found.marks);"),
      "a part that is missing, holds a kept note or breaks the count no longer ends the reading",
    );
    assert.ok(body.includes("for (let index = 0; fits && index < book.parts; index += 1)"));
    assert.ok(body.includes("mine.table = notesByOrder(found.marks, found.notes);"));
  });

  it("puts the notes on the marks only while the same book is still on screen", async () => {
    const body = bodyOf(await read("../src/reader/reader.js"), "readOldNotes");
    assert.ok(body.includes("if (!fits || oldNotes !== mine) return;"), "an answer for a book that is gone is still used");
    assert.ok(body.includes('shown.origin === "book" && shown.url === book.id'));
  });

  it("writes nothing: no store is asked to put anything", async () => {
    const body = bodyOf(await read("../src/reader/reader.js"), "readOldNotes");
    assert.ok(!/\bput[A-Z]\w*\(/.test(body), "the reading of an old book's notes writes to the store");
    const dom = await read("../src/reader/book-notes.js");
    assert.ok(!dom.includes("../lib/store/"), "the DOM half of the rule reaches into the store");
  });

  it("gives a named mark the note of its number, never a mark inside a note", async () => {
    const body = bodyOf(await read("../src/reader/reader.js"), "applyNoteMarks");
    assert.ok(body.includes("if (table === null || standsInNote(anchor)) continue;"));
    assert.ok(body.includes('const number = markNumber(anchor.textContent ?? "");'));
    assert.ok(body.includes('if (note !== undefined) anchor.setAttribute("data-note", note);'));
    // The marks with a note are dressed after the old ones got theirs.
    assert.ok(body.indexOf('setAttribute("data-note", note)') < body.indexOf('setAttribute("role", "button")'));
  });

  it("starts the reading at the first bare mark of a book, once a book", async () => {
    const body = bodyOf(await read("../src/reader/reader.js"), "applyNoteMarks");
    assert.ok(
      body.includes("if (bare > 0 && book !== null && (oldNotes === null || oldNotes.id !== book.id)) void readOldNotes(book);"),
      "a book without a bare mark is read for notes, or the same book is read twice",
    );
  });

  it("tells a note of the rendered text by the arrow in its list item", async () => {
    const body = bodyOf(await read("../src/reader/book-notes.js"), "standsInNote");
    assert.ok(body.includes('anchor.closest("li")'));
    assert.ok(body.includes('isBacklink(other.textContent ?? "")'));
  });

  it("is promised in the user guide", async () => {
    const guide = await read("../docs/GUIDE.md");
    assert.ok(
      guide.includes(
        "A book imported before version 0.5.33 was stored without its notes. Where such a book lists its notes at the end, each closed by an arrow back to the text, and numbers them 1, 2, 3 through the whole book, the reader finds the note of each number in that list and opens it in the card.",
      ),
    );
    assert.ok(guide.includes("In any other book imported before 0.5.33 the numbers stay without notes, and importing the file again brings them."));
  });
});
