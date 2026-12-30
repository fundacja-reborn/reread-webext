import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { docNotesOf } from "../src/lib/store/marks.js";
import { bodyOf } from "./openings.js";

/**
 * The reading list's search covers the reader's note on a document (D283):
 * the rule of what is searched lives in `list-view.js` under its own tests;
 * what stands here is the store's light read of the notes and the shape
 * of the two pages that use it - the notes read at a press and never for
 * the plain list, the own-words group of the deep search fed the same way,
 * and the found row showing its note.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

describe("docNotesOf", () => {
  it("reads each row's note by the note's own rule, and nothing of its marks", () => {
    const notes = docNotesOf([
      { docId: "a", marks: [{ broken: true }], note: "  about a  " },
      { docId: "b", marks: [], note: "   " },
      { docId: "c", marks: [] },
      { docId: "", marks: [], note: "keyless" },
      { docId: "d", note: 7 },
      null,
      "text",
    ]);
    assert.deepEqual([...notes], [["a", "about a"]]);
  });
});

describe("the reading list page and the notes (D283, D308)", () => {
  it("reads every note only while a search is applied, and dresses the entries with them", async () => {
    const script = await source("reader/reader.js");
    const refreshing = bodyOf(script, "refreshLibrary");
    assert.match(
      refreshing,
      /const searching = libraryQuery\.trim\(\)\.length > 0;[\s\S]*?searching \? allDocNotes\(\)\.catch\(\(\) => new Map\(\)\) : Promise\.resolve\(new Map\(\)\)/,
      "every note is read for the plain list too, or not at all",
    );
    assert.match(refreshing, /articleEntry\(meta, positions\.get\(meta\.url\) \?\? null, notes\.get\(meta\.url\)\)/);
    assert.match(refreshing, /bookEntry\(book, positions\.get\(book\.id\) \?\? null, notes\.get\(book\.id\)\)/);
  });

  it("reads the plain list's notes for the rows on the page alone, before the rows are drawn (D308)", async () => {
    const script = await source("reader/reader.js");
    const refreshing = bodyOf(script, "refreshLibrary");
    const reading = refreshing.indexOf("await docNotesFor(view.rows.map((row) => row.url))");
    const drawing = refreshing.indexOf("libraryRows.replaceChildren(...rows.map(libraryRow));");
    assert.ok(reading !== -1 && drawing > reading, "the page's notes are not read before the rows are drawn");
    assert.match(refreshing, /searching \|\| view\.rows\.length === 0\s*\? view\.rows/, "a search reads the notes twice");
    const store = await source("lib/store/marks.js");
    const page = bodyOf(store, "docNotesFor");
    assert.match(page, /stores\.marks\.get\(docId\)/);
    assert.doesNotMatch(page, /getAll/, "the page's read takes the whole store");
  });

  it("puts the note line under every row that has a note, in both dresses of the row (D308)", async () => {
    const script = await source("reader/reader.js");
    const row = bodyOf(script, "libraryRow");
    assert.equal(row.match(/\.\.\.noteLine\(entry\)/g)?.length, 2, "one of the row's two dresses has no note line");
    const line = bodyOf(script, "noteLine");
    assert.match(line, /return entry\.note === undefined \? \[\] : \[rowNote\(entry\.note\)\];/);
  });

  it("folds the note to its first sentence and opens it whole behind a chevron, as text (D308)", async () => {
    const script = await source("reader/row-note.js");
    const line = bodyOf(script, "rowNote");
    assert.match(line, /line\.className = "library-doc-note";/);
    assert.match(line, /const \{ lead, more \} = noteLead\(note\);/);
    assert.match(line, /words\.textContent = lead;/);
    assert.match(line, /if \(!more\) return line;/, "a note with nothing more gets a chevron");
    assert.match(line, /toggle\.setAttribute\("aria-expanded", "false"\);/);
    assert.match(line, /toggle\.setAttribute\("aria-label", t\("reader_doc_note_whole"\)\);/);
    assert.match(line, /words\.textContent = opening \? note\.trim\(\) : lead;/);
    assert.match(line, /line\.toggleAttribute\("data-open", opening\);/);
    assert.doesNotMatch(script, /innerHTML/, "the note must enter as text");
    // The chevron stands over the title's stretched click area.
    const css = await source("reader/reader.css");
    assert.match(css, /\.library-doc-note-more \{\n  position: relative;\n  z-index: 1;/);
    assert.match(css, /\.library-open::after \{\n  content: "";\n  position: absolute;\n  inset: 0;/);
    assert.match(css, /\.library-doc-note\[data-open\] \.library-doc-note-text \{\n  white-space: pre-line;/);
    // The chevron stands at the line's end folded and open alike: the words
    // fill the line, so opening the note does not move it from under the finger.
    assert.match(css, /\.library-doc-note-text \{\n  flex: 1 1 auto;/, "the chevron moves when the note opens");
    assert.doesNotMatch(css.slice(css.indexOf(".library-doc-note {"), css.indexOf(".library-doc-note-text {")), /nowrap|ellipsis/, "the note is still cut by the stylesheet");
  });

  it("feeds the deep search's own-words group the notes, and shows the note on such a row", async () => {
    const script = await source("reader/library-search.js");
    const loading = bodyOf(script, "loadDocs");
    assert.match(loading, /allDocNotes\(\)\.catch\(\(\) => new Map\(\)\)/);
    assert.match(loading, /articleEntry\(meta, positions\.get\(meta\.url\) \?\? null, notes\.get\(meta\.url\)\)/);
    assert.match(loading, /bookEntry\(book, positions\.get\(book\.id\) \?\? null, notes\.get\(book\.id\)\)/);
    assert.match(loading, /searchable: searchableArticle\(entry\)/);
    const row = bodyOf(script, "docRow");
    // The same fold that put the row in its group decides the line.
    assert.match(row, /if \(hits === null && doc\.note !== undefined && metaMatches\(doc\.note, folded\)\)/);
    assert.match(row, /text\.append\(rowNote\(doc\.note\)\);/, "the search's row does not wear the list's note line");
  });

  it("names the group for what it holds, and the box for what it searches", async () => {
    const en = JSON.parse(await source("_locales/en/messages.json"));
    assert.equal(en.reader_search_in_titles.message, "In titles and notes");
    // What a document is found by, as a list (D331 added the tag): the
    // Search button beside the field is the verb.
    assert.equal(en.reader_filter_placeholder.message, "Title, site, note or tag");
    const markup = await source("reader/reader.html");
    assert.ok(markup.includes('placeholder="Title, site, note or tag"'), "the markup's fallback placeholder disagrees with the catalogue");
  });
});

describe("the note in the list, in the user guide (D308)", () => {
  it("is promised in the user guide", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /A row whose document has a note \(see \[A note on a whole document\]\(#a-note-on-a-whole-document\)\) shows the note's first sentence under the title\./);
  });
});
