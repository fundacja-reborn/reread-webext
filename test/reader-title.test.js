import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { TITLE_LIMIT } from "../src/lib/store/title.js";
import { bodyOf } from "./openings.js";

/**
 * Renaming a document (D307). The rules live in `title.test.js`, the files
 * in `articles-file.test.js`, `books-file.test.js` and `marks-copy.test.js`;
 * this reads the places the rules are put to work - the dialog's markup and
 * dress, the reader page's hand on them, the store's two writers - because
 * a row nobody shows or a title nobody writes back is a feature that
 * silently does nothing. The page only exists in a browser, so it is read
 * from its sources, the note line's manner (`reader-doc-note.test.js`).
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

describe("the rename dialog (D307) - the page", () => {
  it("is one field as long as a title may be, with the way back under it, in the note dialog's dress", async () => {
    const html = await source("reader/reader.html");
    const from = html.indexOf('<dialog id="title-dialog"');
    assert.ok(from !== -1, "the dialog is not in the page");
    const dialog = html.slice(from, html.indexOf("</dialog>", from));
    assert.match(dialog, /class="note-dialog title-dialog"/);
    assert.match(dialog, new RegExp(`<input\\s+id="title-field"[^>]*maxlength="${TITLE_LIMIT}"`), "the field's length is not the store's");
    assert.match(dialog, /data-i18n-aria-label="reader_title_heading"/);
    assert.match(dialog, /<p id="title-original" class="title-original" hidden>/);
    assert.match(dialog, /<span id="title-original-text"><\/span>/, "the name the document came with carries markup of its own");
    assert.match(dialog, /id="title-restore" data-i18n="reader_title_restore"/);
    assert.match(dialog, /id="title-save" class="note-save" data-i18n="action_save"/);
  });

  it("keeps the field and the line under it whole when the dialog's cap bites", async () => {
    const css = await source("reader/reader.css");
    assert.match(css, /\.title-field \{\n {2}flex-shrink: 0;/);
    assert.match(css, /\.title-original \{[^}]*flex-shrink: 0;/);
  });
});

describe("the rename dialog (D307) - the reader page", () => {
  it("shows the row over every document the list holds, and takes it away with the document", async () => {
    const script = await source("reader/reader.js");
    const acts = bodyOf(script, "refreshActions");
    assert.match(acts, /navTitle\.hidden = row === null;/);
    assert.match(acts, /docOriginalTitle = row\?\.originalTitle;/);
    const nothing = acts.indexOf("if (target === null) {");
    assert.match(acts.slice(nothing, acts.indexOf("return;", nothing)), /navTitle\.hidden = true/);
    assert.match(bodyOf(script, "leaveDocView"), /navTitle\.hidden = true/);
  });

  it("puts the name the document came with in as text, and sends the empty title as the way back", async () => {
    const script = await source("reader/reader.js");
    const opening = bodyOf(script, "onTitlePress");
    assert.match(opening, /setPanel\(menuButton, menuPanel, false\);/);
    assert.match(opening, /titleField\.value = docTitle;/);
    assert.match(opening, /titleOriginal\.hidden = docOriginalTitle === undefined;/);
    assert.match(opening, /titleOriginalText\.textContent = /);
    assert.doesNotMatch(opening, /innerHTML/);
    assert.match(script, /navTitle\?\.addEventListener\("click", \(\) => onTitlePress\(\)\);/);
    assert.match(script, /titleRestoreButton\?\.addEventListener\("click", \(\) => onTitleSave\(""\)\);/);
    // Esc is the dialog's to answer, not a step out of the pen as well.
    assert.match(script, /noteDialog\?\.open !== true && titleDialog\?\.open !== true\) stepOut\(\);/);
  });

  it("writes a book's title to the book and an article's to the article, and shows what the write left", async () => {
    const script = await source("reader/reader.js");
    const applying = bodyOf(script, "applyTitle");
    assert.match(
      applying,
      /const at = Date\.now\(\);\s*row = target\.origin === "book" \? await setBookTitle\(target\.url, text, at\) : await setArticleTitle\(target\.url, text, at\)/,
    );
    assert.match(applying, /showNotice\(t\("reader_list_write_failed"\)\);/);
    assert.match(applying, /showTitle\(row\.title\);\n\s+await refreshActions\(\);/);
    const showing = bodyOf(script, "showTitle");
    assert.match(showing, /titleElement\.textContent = title;/);
    assert.match(showing, /document\.title = `\$\{title\} - re\/read`;/);
  });

  it("puts the reader's title over the page opened again, read before the first paint", async () => {
    const script = await source("reader/reader.js");
    assert.match(bodyOf(script, "renderLive"), /title: liveTitle\(/);
    const loading = bodyOf(script, "showPage");
    const kept = loading.indexOf("const kept = await getArticleMeta(page.url).catch(() => null);");
    const render = loading.indexOf("renderLive(page, kept);");
    assert.ok(kept !== -1 && render > kept, "the row is not read before the live page renders");
    assert.match(loading.slice(kept, render), /if \(turn !== epoch\) return;/);
  });

  it("names a renamed book in the highlights file by the title it came with", async () => {
    const script = await source("reader/reader.js");
    assert.match(bodyOf(script, "marksDocs"), /identity: identityTitle\(book\),/);
    assert.match(bodyOf(script, "copyDocOf"), /title: doc\.identity \?\? doc\.title/);
    // The notes file reads by the title the book wears.
    assert.match(bodyOf(script, "notesDocOf"), /title: doc\.title,/);
  });
});

describe("renaming in the store (D307)", () => {
  it("writes through the shared rule and, on a change only, patches the copy and rebuilds the highlights' copy", async () => {
    const writers = [
      { file: "lib/store/articles.js", name: "setArticleTitle", patch: "patchArticleCopy" },
      { file: "lib/store/books.js", name: "setBookTitle", patch: "patchBookCopy" },
    ];
    for (const { file, name, patch } of writers) {
      const body = bodyOf(await source(file), name);
      assert.match(body, /const retitledRow = retitled\(row, text\);/, name);
      assert.match(body, /if \(retitledRow === null\) return \{ row, changed: false \};/, name);
      // The moment of the change goes on the row with the title (D356), and
      // only when the title changed.
      assert.match(body, /const updated = withChange\(retitledRow, DocPart\.TITLE, at\);/, name);
      assert.match(
        body,
        new RegExp(`if \\(row !== null && changed\\) \\{\\n\\s+await ${patch}\\(row\\);\\n\\s+await rebuildMarksBackup\\(\\);`),
        name,
      );
    }
  });
});

describe("renaming in the user guide (D307)", () => {
  it("is promised in the user guide under the menu row's own words", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    const catalogue = JSON.parse(await source("_locales/en/messages.json"));
    for (const key of ["reader_title_change", "reader_title_restore"]) {
      const words = catalogue[key]?.message;
      assert.ok(typeof words === "string" && guide.includes(`**${words}**`), `the guide does not name ${key}`);
    }
    assert.match(guide, /Opening the same page in the reader again shows your title, and the page is not added to the list a second time\./);
  });
});
