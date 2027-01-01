/**
 * The two halves of "Import and export" under the reading list (D387): which
 * one is in view, what moves it, and what does not.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { exportFirst, stampOf } from "../src/lib/store/export-stamp.js";

/** @param {string} path */
const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const page = read("reader/reader.html");
const script = read("reader/reader.js");
const css = read("reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, "");

const LOCALES = ["en", "pl", "de", "fr", "es", "uk"];
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 0, 1);

/** @param {string} name */
function functionNamed(name) {
  const from = script.indexOf(`function ${name}(`);
  assert.ok(from !== -1, name);
  return script.slice(from, script.indexOf("\n}\n", from) + 2);
}

/** @param {string} start */
function listenerFrom(start) {
  const from = script.indexOf(start);
  assert.ok(from !== -1, start);
  return script.slice(from, script.indexOf("\n});\n", from) + 4);
}

/**
 * The section on stand-ins: the page's own two functions and its own press,
 * cut out of the script by name.
 */
function section() {
  /** @param {string} which */
  const tab = (which) => {
    /** @type {Map<string, string>} */
    const attributes = new Map([["data-transfer", which]]);
    return {
      getAttribute: (/** @type {string} */ name) => attributes.get(name) ?? null,
      setAttribute: (/** @type {string} */ name, /** @type {string} */ value) => attributes.set(name, value),
    };
  };
  const tabs = [tab("import"), tab("export")];
  const at = { transferTabs: { hidden: false, querySelectorAll: () => tabs }, transferImport: { hidden: false }, transferExport: { hidden: true } };
  class Element {
    /** @param {ReturnType<typeof tab> | null} button */
    constructor(button) {
      this.button = button;
    }
    closest() {
      return this.button;
    }
  }
  /** @type {(event: { target: unknown }) => void} */
  let press = () => assert.fail("nothing listens in the section");
  const transferSection = { addEventListener: (/** @type {string} */ _name, /** @type {typeof press} */ heard) => (press = heard) };
  const acts = new Function(
    "at",
    "transferSection",
    "Element",
    `const { transferTabs, transferImport, transferExport } = at;
     let picking = false, transferTab = "import", transferTouched = false;
     ${functionNamed("renderTransferTab")}
     ${functionNamed("openTransferTab")}
     ${listenerFrom('transferSection?.addEventListener("click"')}
     return { open: openTransferTab, pick: (on) => { picking = on; renderTransferTab(); } };`,
  )(at, transferSection, Element);
  return {
    open: /** @type {(exportLeads: boolean) => void} */ (acts.open),
    pick: /** @type {(on: boolean) => void} */ (acts.pick),
    press: (/** @type {"import" | "export" | null} */ which) => press({ target: new Element(which === null ? null : tab(which)) }),
    /** What stands: the half in view, the tab that is pressed, whether there are tabs. */
    shown: () => {
      assert.notEqual(at.transferImport.hidden, at.transferExport.hidden, "both halves in view, or none");
      const half = at.transferImport.hidden ? "export" : "import";
      const pressed = tabs.filter((one) => one.getAttribute("aria-pressed") === "true").map((one) => one.getAttribute("data-transfer"));
      assert.deepEqual(pressed, [half], "the pressed tab is not the half in view");
      return at.transferTabs.hidden ? `${half}, no tabs` : half;
    },
  };
}

describe("the tabs of Import and export (D387)", () => {
  it("stand under the heading, the import first", () => {
    assert.match(
      page,
      /<h2 id="transfer-title"[^>]*>[^<]*<\/h2>\s*<!--(?:(?!-->)[\s\S])*-->\s*<div class="transfer-tabs" id="transfer-tabs" role="group" aria-labelledby="transfer-title">\s*<button type="button" data-transfer="import" aria-pressed="true" data-i18n="reader_transfer_tab_import">[^<]*<\/button>\s*<button type="button" data-transfer="export" aria-pressed="false" data-i18n="reader_transfer_tab_export">[^<]*<\/button>\s*<\/div>\s*<div id="transfer-import" class="transfer-panel">/,
    );
    assert.match(page, /<div id="transfer-export" class="transfer-panel" hidden>/);
    for (const locale of LOCALES) {
      const words = JSON.parse(read(`_locales/${locale}/messages.json`));
      assert.notEqual(words.reader_transfer_tab_import.message, words.reader_transfer_tab_export.message, locale);
      // The entry about the backup sends the reader to the tab by its name.
      assert.ok(words.reader_transfer_zip.message.includes(words.reader_transfer_tab_export.message), `${locale}: the .zip entry names another tab`);
      assert.ok(words.reader_library_note.message.includes(words.reader_transfer_tab_import.message), `${locale}: "How it works" names another tab`);
    }
  });

  it("keep each act's controls and its report in its own half", () => {
    const importing = page.slice(page.indexOf('<div id="transfer-import"'), page.indexOf('<div id="transfer-export"'));
    const exporting = page.slice(page.indexOf('<div id="transfer-export"'), page.indexOf("</section>", page.indexOf('<div id="transfer-export"')));
    for (const id of ["library-import", "library-import-waits", "library-import-confirm", "library-transfer-status", "book-import-status", "book-replace", "library-import-file"]) {
      assert.ok(importing.includes(`id="${id}"`) && !exporting.includes(`id="${id}"`), id);
    }
    for (const id of ["library-export", "library-export-epub", "library-export-markdown", "library-export-pictures-row", "library-export-books-row", "library-export-progress", "library-last-backup", "library-export-status"]) {
      assert.ok(exporting.includes(`id="${id}"`) && !importing.includes(`id="${id}"`), id);
    }
    for (const name of ["exportList", "exportSelection", "exportPickedDocuments"]) {
      assert.match(functionNamed(name), /\bexportStatus\(/, name);
      assert.doesNotMatch(functionNamed(name), /\btransferStatus\(/, `${name} reports into the import's half`);
    }
  });

  it("show the half whose tab is pressed", () => {
    const it = section();
    it.open(false);
    assert.equal(it.shown(), "import");
    it.press("export");
    assert.equal(it.shown(), "export");
    it.press("import");
    assert.equal(it.shown(), "import");
  });

  it("open on the export when the list appears with a backup overdue, and not against the reader", () => {
    const it = section();
    it.open(true);
    assert.equal(it.shown(), "export");
    // The backup written elsewhere, or nothing new any more: the next time
    // the list appears it is the import again.
    it.open(false);
    assert.equal(it.shown(), "import");
    it.press("import");
    it.open(true);
    assert.equal(it.shown(), "import", "the tab the reader pressed gives way");
    // A press on a button counts as much as one on a tab: its report stands there.
    const other = section();
    other.open(true);
    other.press(null);
    other.open(false);
    assert.equal(other.shown(), "export", "the half with the export's report is put away");
  });

  it("give way to the export alone inside a selection, and come back as they were", () => {
    for (const before of /** @type {const} */ (["import", "export"])) {
      const it = section();
      it.press(before);
      it.pick(true);
      assert.equal(it.shown(), "export, no tabs");
      it.press(null);
      it.pick(false);
      assert.equal(it.shown(), before);
    }
    // A selection's own presses do not hold the tab.
    const fresh = section();
    fresh.open(false);
    fresh.pick(true);
    fresh.press(null);
    fresh.pick(false);
    fresh.open(true);
    assert.equal(fresh.shown(), "export");
    assert.match(functionNamed("renderExportControls"), /renderTransferTab\(\);/, "entering the selection does not turn the section");
  });

  it("take the report of one export away from the buttons of the other", () => {
    assert.match(functionNamed("closePick"), /picking = false;[\s\S]*?exportStatus\(""\);/);
    assert.match(listenerFrom('libraryPickToggle?.addEventListener("click"'), /picking = true;[\s\S]*?exportStatus\(""\);/);
  });

  it("are not landed on behind a notice: the anchor's landing counts its height", () => {
    assert.match(read("assets/page.css"), /scroll-padding-top: calc\(var\(--header-h\) \+ var\(--notice-h, 0px\) \+ 0\.25rem\);/);
    assert.match(script, /document\.documentElement\.style\.setProperty\("--notice-h", `\$\{Math\.round\(notice\.getBoundingClientRect\(\)\.height\)\}px`\);\s*\}\)\.observe\(notice\);/);
  });

  it("have the note of a box as the next line under it, and the box's reach over the note", () => {
    assert.match(css, /\.transfer-option-note \{\s*margin: -0\.5rem 0 0\.25rem;/);
    assert.match(css, /\.transfer-option:has\(\+ \.transfer-option-note\) > label \{\s*position: relative;\s*\}/);
  });

  it("are a folder's: one line round the tab in view and what it holds, the other tab a muted word", () => {
    const rule = (/** @type {string} */ selector) => {
      const from = css.indexOf(`\n${selector} {`);
      assert.ok(from !== -1, selector);
      return css.slice(from, css.indexOf("}", from));
    };
    const tab = rule(".transfer-tabs button");
    assert.match(tab, /margin-bottom: -1px;/, "the tab does not reach over the frame's line");
    assert.match(tab, /border: 1px solid transparent;\s*border-bottom: none;/);
    assert.match(tab, /color: var\(--page-muted\);/);
    const inView = rule('.transfer-tabs button[aria-pressed="true"]');
    assert.match(inView, /border-color: var\(--ui-separator\);\s*background: var\(--page-bg\);\s*color: var\(--page-fg\);/);
    assert.doesNotMatch(tab + inView, /font-weight/, "a tab is told by a bolder word");
    assert.match(rule(".transfer-panel"), /border: 1px solid var\(--ui-separator\);/, "the frame is drawn in another line than the tab");
    assert.match(rule("#transfer-import"), /border-start-start-radius: 0;/);
    // The heading is out of sight, not out of the page: a screen reader
    // steps from heading to heading, and a selection shows it.
    assert.match(rule('#transfer:not([data-scope="selection"]) > h2'), /position: absolute;[\s\S]*clip-path: inset\(50%\);/);
    assert.doesNotMatch(css, /#transfer-title[^{]*\{[^}]*display: none/);
  });

  it("have buttons under them as wide as the other sections'", () => {
    assert.match(css, /:is\(\.transfer-section, \.transfer-panel\) > \.transfer button \{\s*flex: 1 1 0;\s*\}/);
    const wide = css.slice(css.indexOf("@media (min-width: 600px)"));
    assert.match(wide, /:is\(\.transfer-section, \.transfer-panel\) > \.transfer button,\s*\.cloud-copy > \.transfer button \{\s*flex: none;\s*\}/);
  });
});

describe("whether the section opens on the export by itself (D387)", () => {
  const stamp = stampOf(NOW - 40 * DAY, { phrases: 1, articles: 1, books: 0, highlights: 0 });

  it("does when the line about the last backup presses and a file was written once", () => {
    assert.equal(exportFirst(true, stamp, NOW, NOW), true);
    assert.equal(exportFirst(false, stamp, NOW - 400 * DAY, NOW), false);
  });

  it("does without any backup only once the oldest document has been here for a month", () => {
    assert.equal(exportFirst(true, null, NOW - 30 * DAY, NOW), true);
    assert.equal(exportFirst(true, null, NOW - 30 * DAY + 1, NOW), false);
    assert.equal(exportFirst(true, null, null, NOW), false, "phrases alone on an empty list press for it");
  });

  it("is told by the page from the same line, off the dates the list holds", () => {
    const refreshing = functionNamed("refreshBackupLine");
    assert.match(refreshing, /return exportFirst\(reminder\?\.due === true, stamp, oldest, now\);/);
    assert.match(refreshing, /libraryShown\.metas\.map\(\(meta\) => meta\.savedAt\), \.\.\.libraryShown\.bookRows\.map\(\(book\) => book\.addedAt\)/);
  });
});
