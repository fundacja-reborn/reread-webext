import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { bodyOf } from "./openings.js";

/**
 * The backup's scope on the reading list page (2026-09-13): what Export
 * writes and what it leaves out, said in the open under the buttons; the
 * books' rows inside the selection saying why they wear no box; and the
 * import report naming the books whose highlights the file holds and the
 * reading list does not. The rules have their tests (`reader-list-view`,
 * `marks-copy`); this reads the markup and the call sites they meet at,
 * the way `backup-page.test.js` reads the backup's.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

describe("what the section under the list says of its files", () => {
  it("names the files the import takes in the open, and what importing a backup changes in the fold (D387)", async () => {
    const page = await source("reader/reader.html");
    const importing = page.slice(page.indexOf('<div id="transfer-import"'), page.indexOf('<div id="transfer-export"'));
    // The line and the three kinds of file, over the button that picks one.
    assert.match(importing, /^<div id="transfer-import" class="transfer-panel">\s*<p class="hint" data-i18n="reader_transfer_accepts">[^<]*<\/p>\s*<ul class="hint transfer-notes">/);
    const open = importing.slice(0, importing.indexOf('id="library-import"'));
    const order = [["epub", "reader_transfer_epub"], ["md", "reader_transfer_marks"], ["zip", "reader_transfer_zip"]].map(([kind, key]) => {
      const entry = new RegExp(`<strong>\\.${kind}</strong> -\\s*<span data-i18n="${key}">`).exec(open);
      assert.ok(entry !== null, `.${kind} is not said over the button, its extension in bold`);
      return entry.index;
    });
    assert.deepEqual(order, [...order].sort((a, b) => a - b), "the kinds of file are in another order");
    assert.equal((open.match(/<strong>/g) ?? []).length, 3, "something beyond the three extensions is bold");
    // What they all take is what the file window offers.
    for (const kind of [".epub", ".md", ".zip", ".json"]) assert.match(importing, new RegExp(`accept="[^"]*\\${kind}[,"]`), kind);
    const fold = importing.slice(importing.indexOf("<details"), importing.indexOf("</details>"));
    assert.match(fold, /^<details class="fold-line">\s*<summary data-i18n="reader_transfer_details">/);
    assert.match(fold, /<strong>\.zip<\/strong> -\s*<span data-i18n="reader_transfer_note">[\s\S]*?<p data-i18n="reader_transfer_settings">[\s\S]*?<p data-i18n="reader_transfer_progress">/, "the rules of importing a backup are not one entry");
    assert.match(fold, /<strong>\.md<\/strong> -\s*<span data-i18n="reader_transfer_quotes">/);
    assert.match(fold, /<strong>\.json<\/strong> -\s*<span data-i18n="reader_transfer_json">/);
    assert.doesNotMatch(page, /reader_transfer_pick|reader_transfer_books|reader_format_title/, "a sentence given up is back");
  });

  it("says what the backup holds over the boxes, and what an unticked box leaves out under it", async () => {
    const page = await source("reader/reader.html");
    const exporting = page.slice(page.indexOf('<div id="transfer-export"'), page.indexOf("</section>", page.indexOf('<div id="transfer-export"')));
    const places = ['data-i18n="reader_backup_scope"', 'id="library-export-pictures-row"', 'id="library-export-books-row"', 'data-i18n="reader_backup_books_note"', 'id="library-export"'].map((mark) => exporting.indexOf(mark));
    assert.ok(!places.includes(-1));
    assert.deepEqual(places, [...places].sort((a, b) => a - b), "the scope, the boxes, the note and the button are in another order");
    // The note is the box's description, and comes and goes with its row.
    assert.match(exporting, /<input type="checkbox" id="library-export-books" aria-describedby="library-export-books-note" \/>/);
    assert.match(exporting, /<div id="library-export-books-row" hidden>(?:(?!<\/div>)[\s\S])*<p class="hint transfer-option-note" id="library-export-books-note" data-i18n="reader_backup_books_note">/);
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await readFile(new URL(`_locales/${locale}/messages.json`, ROOT), "utf8"));
      for (const gone of ["reader_transfer_books", "reader_format_title"]) assert.equal(catalogue[gone], undefined, `${locale} still carries ${gone}`);
      assert.match(catalogue["reader_backup_books_note"].message, /\.epub/, `${locale}: the books paragraph does not name the .epub file`);
    }
  });
});

describe("the pictures box under the buttons", () => {
  it("counts the pictures with their unit and a middle dot before the size, in the language's plural", async () => {
    const script = await source("reader/reader.js");
    assert.match(
      bodyOf(script, "renderExportControls"),
      /plural\(kept\.count, "reader_export_pictures", \[megabytes\(kept\.bytes\)\]\)/,
      "the label does not count through the plural family",
    );
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await readFile(new URL(`_locales/${locale}/messages.json`, ROOT), "utf8"));
      for (const family of ["reader_export_pictures", "library_pictures"]) {
        const sentence = catalogue[`${family}_other`].message;
        assert.match(sentence, /\$COUNT\$ \S+ · \$SIZE\$/, `${locale}/${family}: not "N unit · size"`);
      }
    }
  });
});

describe("the books' rows inside the selection", () => {
  it("wear a box like an article's, with nothing left of the dimmed row or the line under the bar (D218)", async () => {
    const script = await source("reader/reader.js");
    const row = bodyOf(script, "libraryRow");
    assert.doesNotMatch(row, /library-row-still|aria-disabled|reader_pick_book_title/, "a book's row is still kept out of the selection");
    assert.match(row, /if \(picking\) \{\s*item\.classList\.add\("library-row-pick"\);\s*const box = document\.createElement\("input"\);/, "the selection's row does not start with its box for every kind");
    const page = await source("reader/reader.html");
    assert.doesNotMatch(page, /library-pick-books|reader_pick_books_note/, "the line about unselectable books survives");
    const styles = await source("reader/reader.css");
    assert.doesNotMatch(styles, /library-row-still|\.pick-note/, "the dimmed row's or the line's rules survive");
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await readFile(new URL(`_locales/${locale}/messages.json`, ROOT), "utf8"));
      assert.equal(catalogue["reader_pick_book_title"], undefined, `${locale} still carries the tooltip's key`);
      assert.equal(catalogue["reader_pick_books_note"], undefined, `${locale} still carries the line's key`);
      // The point that sent a reader up to Select for a partial export is
      // gone (D313): the selection's bar has its own way down to the export.
      assert.equal(catalogue["reader_transfer_pick"], undefined, `${locale} still carries the fourth point`);
    }
  });
});

describe("the import report about books that are not in the reading list", () => {
  it("names them apart from the articles, with the file to import again after the book", async () => {
    const script = await source("reader/reader.js");
    const notes = bodyOf(script, "marksImportNotes");
    assert.match(notes, /missingByKind\(plan\.missing\)/, "the missing documents are not told apart by kind");
    assert.match(notes, /plural\(books\.length, "reader_marks_import_books", \[sampleOf\(books\)\]\)/, "the books get no sentence of their own");
    assert.match(notes, /plural\(articles\.length, "reader_marks_import_missing", \[sampleOf\(articles\)\]\)/, "the articles lost their sentence");
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await readFile(new URL(`_locales/${locale}/messages.json`, ROOT), "utf8"));
      const sentence = catalogue["reader_marks_import_books_other"].message;
      assert.match(sentence, /\$COUNT\$/, `${locale}: the sentence does not count the books`);
      assert.match(sentence, /\$TITLES\$/, `${locale}: the sentence does not name the books`);
      assert.match(sentence, /\.epub/, `${locale}: the sentence does not say where a book comes back from`);
    }
  });
});
