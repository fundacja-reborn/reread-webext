import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { isReferenceLink } from "../src/lib/book/notes.js";
import { bodyOf } from "./openings.js";

// The numbered references of an article from the web (D353): the `[12]` an
// encyclopedia points at its list of sources with, the raised `3` of a
// journal. The reader names such a link a footnote's mark after each render,
// and from the name follows what a book's mark has - the voice does not read
// it, a highlight does not end on it, the sentence shown with a phrase leaves
// it out.
//
// Every shape below was met on a page the rule was measured on (2026-12-31,
// fifteen pages of eight sites, through Readability and the reader's own
// rebuild); the comment over each says where.

/** @param {string} path */
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

/**
 * @param {string} text
 * @param {string} before
 * @param {{ raised?: boolean, href?: string }} [how]
 */
function link(text, before, how = {}) {
  return {
    text,
    before,
    raised: how.raised ?? false,
    href: how.href ?? "https://en.wikipedia.org/wiki/Charles_Darwin#cite_note-1",
  };
}

describe("isReferenceLink: what is named a mark", () => {
  it("takes a number in square brackets, raised and glued to its sentence", () => {
    // Wikipedia, six languages: 2466 of the 2470 references in the text.
    assert.ok(isReferenceLink(link("[1]", "the alteration of species.", { raised: true })));
    assert.ok(isReferenceLink(link("[12]", "maj 1543[b]", { raised: true })));
    assert.ok(isReferenceLink(link("[507]", "Fantasy", { raised: true })));
  });

  it("takes it after a space and after an opening bracket too: its own brackets say what it is", () => {
    // Wikipedia: "przypisywanej Kopernikowi [105]", "([4]".
    assert.ok(isReferenceLink(link("[105]", "przypisywanej Kopernikowi ", { raised: true })));
    assert.ok(isReferenceLink(link("[4]", "the idea (", { raised: true })));
  });

  it("takes a number in square brackets that stands on the line", () => {
    // Wolne Lektury: the publisher raises it by a class, which the reader
    // does not keep. In the text, and opening its note in the list of notes.
    assert.ok(isReferenceLink(link("[1]", "i zajazd na Litwie")));
    assert.ok(isReferenceLink(link("[515]", "za Prejsiż-Iłów ")));
    assert.ok(isReferenceLink(link("[1]", "")));
  });

  it("takes a raised label in square brackets: the marks of an encyclopedia's own notes", () => {
    // Wikipedia: [a], [II], [nota 1], and the [...] of a folded run of references.
    const ellipsis = String.fromCodePoint(0x2026);
    for (const label of ["[a]", "[II]", "[nota 1]", "[uwaga 2]", `[${ellipsis}]`]) {
      assert.ok(isReferenceLink(link(label, "Victor-Marie Hugo", { raised: true })), `${label} should be a mark`);
    }
  });

  it("takes a raised bare number", () => {
    // Nature and gwern.net: <sup><a>3</a></sup> and <a><sup>1</sup></a>.
    assert.ok(isReferenceLink(link("3", "of linear algebra", { raised: true })));
    assert.ok(isReferenceLink(link("1", "because we can" + String.fromCodePoint(0x2019) + "t", { raised: true })));
    // The numbers a list of notes is labelled with, raised, after a space.
    assert.ok(isReferenceLink(link("1", "^ ", { raised: true })));
    assert.ok(isReferenceLink(link("*", "word", { raised: true })));
  });

  it("takes a bare number on the line where it is glued to the word before it", () => {
    // Substack: the footnote's number is raised by a class.
    assert.ok(isReferenceLink(link("1", "mostly from malaria")));
    assert.ok(isReferenceLink(link("2", "chronic parasite infection.")));
    assert.ok(isReferenceLink(link("4", "(see the appendix)")));
  });
});

describe("isReferenceLink: what stays text", () => {
  it("leaves a link that points into no document: a mark's link carries a fragment", () => {
    assert.ok(!isReferenceLink(link("[1]", "word.", { raised: true, href: "https://example.org/source" })));
    assert.ok(!isReferenceLink(link("[1]", "word.", { raised: true, href: "https://example.org/source#" })));
    assert.ok(!isReferenceLink(link("1", "word.", { href: "https://example.org/source" })));
  });

  it("leaves the number of a figure or a section, which follows a space", () => {
    // Nature: "(Fig. 2)"; arXiv and the Stanford Encyclopedia: "section 3.2", "section 7".
    assert.ok(!isReferenceLink(link("2", "an ecosystem (Fig. ")));
    assert.ok(!isReferenceLink(link("3.2", "described in section ")));
    assert.ok(!isReferenceLink(link("7", "see also section ")));
  });

  it("leaves the bare numbers a list of sources links back to the text with", () => {
    // Wikipedia: "1 2 3" before a source used three times - the first opens
    // the item, the rest follow a space.
    assert.ok(!isReferenceLink(link("1", "")));
    assert.ok(!isReferenceLink(link("2", "1 ")));
    // Substack: the note's own number, opening its paragraph.
    assert.ok(!isReferenceLink(link("1", "", { href: "https://example.org/p/post#footnote-anchor-1" })));
  });

  it("leaves a number whose brackets stand outside the link", () => {
    // arXiv and Paul Graham on the line, the Stanford Encyclopedia raised:
    // with the digits gone, "word.[ ] Next" would end no sentence.
    assert.ok(!isReferenceLink(link("13", "as shown in [")));
    assert.ok(!isReferenceLink(link("1", "work.[", { raised: true })));
    assert.ok(!isReferenceLink(link("2", "equation (", { raised: true })));
  });

  it("leaves words, however short and wherever they point", () => {
    // Wikipedia: a citation by name, a link to a section of another article.
    assert.ok(!isReferenceLink(link("Browne 1995", "these ideas.(")));
    assert.ok(!isReferenceLink(link("naturalist", "was an English ")));
    assert.ok(!isReferenceLink(link("1a", "(Fig. ")));
    // A label in brackets is a mark only where it is raised.
    assert.ok(!isReferenceLink(link("[PDF]", "the report ")));
    assert.ok(!isReferenceLink(link("[a]", "word")));
    // And a raised one only while it is a label: a clause in brackets is words.
    assert.ok(!isReferenceLink(link("[see the discussion below]", "word", { raised: true })));
  });

  it("leaves the arrow a note sends its reader back with", () => {
    // Wikipedia opens every source with one, gwern.net closes every note with one.
    assert.ok(!isReferenceLink(link(String.fromCodePoint(0x2191), "")));
    assert.ok(!isReferenceLink(link(String.fromCodePoint(0x21a9), "Perlis 1982")));
    assert.ok(!isReferenceLink(link("^", "notes ", { raised: true })));
  });
});

describe("where the rule is wired (D353)", () => {
  it("names the references after each render, by the name a book's bare mark gets", async () => {
    const reader = await read("../src/reader/reader.js");
    const body = bodyOf(reader, "applyNoteMarks");
    assert.ok(
      body.includes(`querySelectorAll('a[href*="#"]:not([data-note])')`),
      "applyNoteMarks no longer asks the links that point into a document",
    );
    assert.ok(body.includes("isReferenceLink(link)"), "the references are no longer told by isReferenceLink");
    assert.ok(
      body.includes('raised: anchor.closest("sup") !== null || anchor.querySelector("sup") !== null'),
      "a mark is no longer raised both by a <sup> around it and by one inside it",
    );
    assert.ok(body.includes("before: textBefore(anchor)"));
    // Twice: once for the bare marks of an older import, once here.
    assert.equal(body.split('setAttribute("data-note-mark", "")').length - 1, 2);
  });

  it("is asked of every text that stands up, a book or not", async () => {
    const reader = await read("../src/reader/reader.js");
    assert.ok(
      reader.includes('applyNoteMarks(piece.origin === "book" ? { id: piece.url, parts: piece.segment?.count ?? 1 } : null);'),
      "the marks are no longer named after the render of an article",
    );
  });

  it("is promised in the user guide", async () => {
    const guide = await read("../docs/GUIDE.md");
    assert.ok(
      guide.includes(
        "Neither is the number of a reference in an article from the web, such as the [12] an encyclopedia puts after a sentence.",
      ),
    );
    assert.ok(guide.includes("The number of a reference in an article from the web is raised the same way."));
    assert.ok(guide.includes("The same holds for the number of a reference in an article from the web."));
  });
});
