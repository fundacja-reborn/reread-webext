import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  NOTE_TEXT_LIMIT,
  cleanNoteText,
  internalTarget,
  isBareNoteMark,
  isNoteref,
  textBefore,
} from "../src/lib/book/notes.js";

describe("isNoteref", () => {
  it("believes EPUB 3 when it says noteref out loud", () => {
    assert.ok(isNoteref("noteref", "see the appendix"));
    assert.ok(isNoteref("noteref backlink", "1"));
  });

  it("does not read noteref out of a longer word", () => {
    assert.ok(!isNoteref("notereference", "see the appendix"));
  });

  it("recognizes the marks older books use", () => {
    for (const mark of ["1", "42", "[3]", "(7)", "*", "†", "‡", "§", "¶", "1234"]) {
      assert.ok(isNoteref(null, mark), `"${mark}" should read as a footnote mark`);
    }
  });

  it("leaves the table of contents and cross-references alone", () => {
    // The book's own TOC page and "see chapter 5" links target fragments too;
    // what tells them apart is that their text is words, not a mark.
    for (const text of ["Chapter One", "see chapter 5", "12345", "IV", "a", ""]) {
      assert.ok(!isNoteref(null, text), `"${text}" must not read as a footnote mark`);
    }
  });
});

describe("internalTarget", () => {
  it("takes a same-file fragment apart", () => {
    assert.deepEqual(internalTarget("#fn2"), { path: null, id: "fn2" });
  });

  it("takes a sibling file's fragment apart", () => {
    assert.deepEqual(internalTarget("notes.xhtml#fn2"), { path: "notes.xhtml", id: "fn2" });
    assert.deepEqual(internalTarget("../back/notes.xhtml#a"), { path: "../back/notes.xhtml", id: "a" });
  });

  it("refuses jumps, the outside world and empty fragments", () => {
    assert.equal(internalTarget("chapter2.xhtml"), null);
    assert.equal(internalTarget("https://example.test/page#x"), null);
    assert.equal(internalTarget("//example.test/page#x"), null);
    assert.equal(internalTarget("mailto:someone@example.test#x"), null);
    assert.equal(internalTarget("notes.xhtml#"), null);
    assert.equal(internalTarget(null), null);
  });
});

describe("cleanNoteText", () => {
  it("collapses whitespace the way the store does", () => {
    assert.equal(cleanNoteText("  1. A note,\n   wrapped twice.  "), "1. A note, wrapped twice.");
  });

  it("takes the backlink arrow off the end", () => {
    // Most books close a note with an arrow back to the text; the popover
    // stands IN the text, so the arrow points nowhere it can go.
    assert.equal(cleanNoteText("A note. ↩"), "A note.");
    assert.equal(cleanNoteText("A note. ↩︎"), "A note.");
    assert.equal(cleanNoteText("A note ←"), "A note");
  });

  it("keeps an arrow that is part of the sentence", () => {
    assert.equal(cleanNoteText("press ↩ to continue"), "press ↩ to continue");
  });

  it("caps a runaway note with an honest ellipsis", () => {
    const capped = cleanNoteText("x".repeat(NOTE_TEXT_LIMIT * 2));
    assert.equal(capped.length, NOTE_TEXT_LIMIT);
    assert.ok(capped.endsWith("…"));
  });

  it("has nothing to say about an empty block", () => {
    assert.equal(cleanNoteText("   \n  "), "");
  });
});

describe("isBareNoteMark", () => {
  it("takes a digit glued to a word or to the punctuation that closes a clause", () => {
    // "Meditations" as it was imported before the notes were kept: the mark
    // is a bare anchor, and it stands right after the word it annotates.
    const closingQuote = String.fromCodePoint(0x201d);
    for (const before of ["lower teeth.", "thyself,", "possible", "it is said" + closingQuote, "(see below)", "note 1"]) {
      assert.ok(isBareNoteMark("24", before), `"24" after "${before}" should read as a footnote mark`);
    }
    assert.ok(isBareNoteMark("*", "word"));
    assert.ok(isBareNoteMark("[3]", "word."));
  });

  it("leaves a page number of the index alone", () => {
    // An index is bare anchors too - the import strips every href - and each
    // follows a space: "hip flexors, 4, 6".
    assert.ok(!isBareNoteMark("6", "hip flexors, "));
    assert.ok(!isBareNoteMark("37", "and Plasticity (Lieber), "));
  });

  it("leaves a number that opens its block alone", () => {
    // The table of contents of a book whose chapters are numbers.
    assert.ok(!isBareNoteMark("1", ""));
  });

  it("takes a mark after the long dash of a sentence left unfinished", () => {
    // "Meditations" again: one of its 122 marks stands after a dash, with a
    // word joiner between the word and the dash.
    const emDash = String.fromCodePoint(0x2014);
    const wordJoiner = String.fromCodePoint(0xfeff);
    assert.ok(isBareNoteMark("116", "thy efforts be" + wordJoiner + emDash));
  });

  it("does not read a mark after an opening bracket, or inside a range of pages", () => {
    const enDash = String.fromCodePoint(0x2013);
    const enSpace = String.fromCodePoint(0x2002);
    assert.ok(!isBareNoteMark("12", "see ("));
    assert.ok(!isBareNoteMark("12", "pages 4" + enDash));
    assert.ok(!isBareNoteMark("12", "pages 4-"));
    // The index of the other book this was measured on: 1147 page numbers,
    // each after an en space.
    assert.ok(!isBareNoteMark("154", "Adams, Robert," + enSpace));
  });

  it("takes only what is a mark: words stay words wherever they stand", () => {
    assert.ok(!isBareNoteMark("Chapter One", "word."));
    assert.ok(!isBareNoteMark("12345", "word."));
  });
});

describe("textBefore", () => {
  /**
   * A node as `textBefore` reads one: a name, its text, and its place among
   * its siblings and under its parent.
   *
   * @typedef {{ nodeName: string, textContent: string | null, previousSibling: Piece | null, parentNode: Piece | null }} Piece
   * @param {string} nodeName
   * @param {Array<Piece | string>} children
   * @returns {Piece}
   */
  function element(nodeName, children) {
    /** @type {Piece} */
    const self = { nodeName, textContent: "", previousSibling: null, parentNode: null };
    /** @type {Piece | null} */
    let earlier = null;
    let text = "";
    for (const child of children) {
      /** @type {Piece} */
      const piece =
        typeof child === "string"
          ? { nodeName: "#text", textContent: child, previousSibling: null, parentNode: null }
          : child;
      piece.previousSibling = earlier;
      piece.parentNode = self;
      text += piece.textContent ?? "";
      earlier = piece;
    }
    self.textContent = text;
    return self;
  }

  it("reads the text standing right before the anchor", () => {
    const anchor = element("A", ["24"]);
    element("P", ["like the rows of the upper and lower teeth.", anchor, " To act against one another"]);
    assert.equal(textBefore(anchor), "like the rows of the upper and lower teeth.");
  });

  it("reads it off an element as well as off bare text", () => {
    const anchor = element("A", ["3"]);
    element("P", ["as ", element("I", ["Hamlet"]), anchor]);
    assert.equal(textBefore(anchor), "Hamlet");
  });

  it("climbs out of the wrapper a publisher dressed the mark in", () => {
    const anchor = element("A", ["1"]);
    element("P", ["the end.", element("SUP", [anchor]), " Next."]);
    assert.equal(textBefore(anchor), "the end.");
  });

  it("passes over an empty node on its way", () => {
    const anchor = element("A", ["1"]);
    element("P", ["the end.", element("SPAN", []), anchor]);
    assert.equal(textBefore(anchor), "the end.");
  });

  it("stops at the block: a mark that opens a paragraph is glued to nothing", () => {
    const anchor = element("A", ["2"]);
    const second = element("LI", [anchor]);
    element("UL", [element("LI", [element("A", ["1"])]), second]);
    assert.equal(textBefore(anchor), "");
  });

  it("stops at a line break", () => {
    const anchor = element("A", ["7"]);
    element("P", ["Stoicism", element("BR", []), anchor]);
    assert.equal(textBefore(anchor), "");
  });

  it("names the nodes whatever their case - an XHTML chapter writes them small", () => {
    const anchor = element("a", ["1"]);
    element("p", ["the end.", element("sup", [anchor])]);
    assert.equal(textBefore(anchor), "the end.");
    const broken = element("a", ["7"]);
    element("p", ["Stoicism", element("br", []), broken]);
    assert.equal(textBefore(broken), "");
  });
});
