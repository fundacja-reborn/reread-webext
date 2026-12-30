import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { bodyOf } from "./openings.js";

/**
 * The way to a document's note, under its title (D336): the note's line
 * stood only over a document that had a note (D284). In the tags line's
 * manner (D334, `doc-tags-add.test.js`) it now stands over every document
 * the list holds, and over a document without a note reads "Note: add" -
 * the name only there: a written note stands as it did, without the name
 * (measured: the name took a note's width on a phone). Read off the page, its style sheet and
 * its script: which of the two presses stands, that an empty note draws no
 * hairline, and where the focus goes when a save swaps one press for the
 * other.
 */

const ROOT = new URL("../", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

const LOCALES = ["en", "pl", "de", "fr", "es", "uk"];

describe("the way to a document's note (D336) - the page", () => {
  it("names the line, and has the way to a note as one word after the name: Note: add", async () => {
    const page = await source("src/reader/reader.html");
    const from = page.indexOf('<p id="doc-note" class="reader-note" hidden>');
    const line = page.slice(from, page.indexOf("</p>", from));
    assert.match(line, /<span id="doc-note-label" data-i18n="reader_note_line">Note:<\/span>\s*<span id="doc-note-text"><\/span>/);
    assert.match(
      line,
      /id="doc-note-add"\s+aria-label="Add a note to this document"\s+data-i18n-aria-label="reader_doc_note_add"\s+data-i18n="reader_line_add"\s+hidden\s*>add<\/button>/,
    );
    const add = line.indexOf('id="doc-note-add"');
    assert.ok(add > line.indexOf('id="doc-note-text"') && add < line.indexOf('id="doc-note-edit"'), "the word is not between the note and the icon");
  });

  it("draws no hairline where there is no note", async () => {
    const css = (await source("src/reader/reader.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(css, /#doc-note-text:empty \{\s*display: none;\s*\}/);
    // Before the rule that draws it: same weight, the later one would win.
    assert.ok(css.indexOf("#doc-note-text:empty {") < css.indexOf("#doc-note-text {"), "the empty rule stands after the one that draws the hairline");
  });

  it("has its words in every catalogue: a name with a colon, and the whole act holding the word on screen", async () => {
    for (const locale of LOCALES) {
      const catalogue = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      const name = String(catalogue["reader_note_line"]?.message ?? "");
      const press = String(catalogue["reader_line_add"]?.message ?? "");
      const whole = String(catalogue["reader_doc_note_add"]?.message ?? "");
      assert.ok(name.length > 1 && name.endsWith(":"), `${locale}: "${name}" does not end with a colon`);
      // What is heard holds what is seen (label in name).
      assert.ok(press.length > 0 && whole.toLocaleLowerCase(locale).includes(press), `${locale}: "${whole}" does not contain "${press}"`);
    }
  });
});

describe("the way to a document's note (D336) - the reader page", () => {
  it("shows the line over every document the list holds, and over a note left on a page it does not", async () => {
    const dress = bodyOf(await source("src/reader/reader.js"), "dressDocNote");
    assert.match(dress, /const none = docNote === undefined;/);
    assert.match(dress, /if \(docNoteLine !== null\) docNoteLine\.hidden = none && !docKept;/);
  });

  it("shows the name and the word over a document without a note, and the icon alone over one with it", async () => {
    const dress = bodyOf(await source("src/reader/reader.js"), "dressDocNote");
    assert.match(
      dress,
      /if \(docNoteLabel !== null\) docNoteLabel\.hidden = !none;\s*if \(docNoteAdd !== null\) docNoteAdd\.hidden = !none;\s*if \(docNoteEdit !== null\) docNoteEdit\.hidden = none;/,
    );
  });

  it("hands the focus to the press that took the place of the one a save hid", async () => {
    const dress = bodyOf(await source("src/reader/reader.js"), "dressDocNote");
    assert.ok(dress.indexOf("const held = document.activeElement;") < dress.indexOf("docNoteAdd.hidden = !none;"), "the focus is read after the press is hidden");
    assert.match(dress, /if \(held !== null && held === docNoteAdd && !none\) docNoteEdit\?\.focus\(\{ preventScroll: true \}\);/);
    assert.match(dress, /if \(held !== null && held === docNoteEdit && none\) docNoteAdd\?\.focus\(\{ preventScroll: true \}\);/);
  });

  it("knows whether the list holds the document before the line is dressed", async () => {
    const refresh = bodyOf(await source("src/reader/reader.js"), "refreshActions");
    assert.ok(refresh.indexOf("docKept = row !== null;") < refresh.indexOf("dressDocNote();"), "the line is dressed by the last document's answer");
  });

  it("opens the dialog the icon and the menu's row open", async () => {
    const script = await source("src/reader/reader.js");
    assert.match(script, /const docNoteAdd = document\.getElementById\("doc-note-add"\);/);
    assert.match(
      script,
      /docNoteEdit\?\.addEventListener\("click", \(\) => onDocNotePress\(\)\);\s*docNoteAdd\?\.addEventListener\("click", \(\) => onDocNotePress\(\)\);/,
    );
  });

  it("is promised in the user guide: where a document without a note gets one", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(
      guide,
      /with a button beside it that opens it for editing; over a document without a note that line reads \*\*Note: add\*\*, and \*\*add\*\* opens the same note window\./,
    );
  });
});
