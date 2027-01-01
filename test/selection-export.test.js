import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * The part under the reading list while documents are being selected
 * (D386): it is the export of those alone, and says nothing that is true of
 * the whole list only. Until D386 it kept the description of the whole
 * backup, which names phrases and settings the selection's file leaves out.
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const LOCALES = ["en", "pl", "de", "fr", "es", "uk"];

/** @param {string} locale */
const catalogue = (locale) => JSON.parse(file(`src/_locales/${locale}/messages.json`));

const script = file("src/reader/reader.js");
const page = file("src/reader/reader.html");
const css = file("src/reader/reader.css");

const controls = (() => {
  const from = script.indexOf("function renderExportControls(");
  return script.slice(from, script.indexOf("\n}\n", from));
})();

const section = page.slice(page.indexOf('<section id="transfer"'), page.indexOf("</section>", page.indexOf('<section id="transfer"')));

describe("the export of a selection (D386)", () => {
  it("names itself and counts the ticked documents once, in its heading", () => {
    assert.match(controls, /transferSection\.dataset\["scope"\] = picking \? "selection" : "everything";/);
    assert.match(controls, /transferTitle\.textContent = picking \? t\("reader_export_selected", picked\.size\.toLocaleString\(\)\) : t\("transfer_heading"\);/);
    assert.equal(controls.split("picked.size.toLocaleString()").length, 2, "a button counts the documents again");
    assert.match(section, /^<section id="transfer" class="transfer-section" aria-labelledby="transfer-title">/, "the heading does not name the part for a screen reader");
  });

  it("leaves out the import, the last backup, the whole backup's words and the sync", () => {
    const rule = /#transfer\[data-scope="selection"\] :is\(([^)]*)\),\s*#transfer\[data-scope="selection"\] ~ #library-cloud,\s*#transfer:not\(\[data-scope="selection"\]\) \.transfer-selection \{\s*display: none;\s*\}/.exec(css);
    assert.ok(rule !== null, "the stylesheet does not tell the two apart");
    assert.deepEqual(rule[1]?.split(/,\s*/), ["#library-import", "#library-import-waits", "#library-last-backup", ".transfer-everything"]);
    for (const id of ["library-import", "library-import-waits", "library-last-backup"]) assert.ok(section.includes(`id="${id}"`), id);
    // Each of the two descriptions in its own list, the fold about the
    // files Import takes with the whole backup's.
    assert.match(section, /<ul class="hint transfer-notes transfer-everything">\s*<li data-i18n="reader_backup_scope">/);
    assert.match(section, /<ul class="hint transfer-notes transfer-selection">\s*<li>\s*<strong>re\/read \(\.zip\)<\/strong> -\s*<span data-i18n="reader_export_selected_note">[\s\S]*?<strong>EPUB<\/strong>, <strong>Markdown<\/strong> -\s*<span data-i18n="reader_export_selected_files">/);
    assert.match(section, /<details class="fold-line transfer-everything">\s*<summary data-i18n="reader_format_title">/);
    // The sync stands after the part, where the rule finds it.
    assert.ok(page.indexOf('id="library-cloud"') > page.indexOf('<section id="transfer"'));
  });

  it("keeps the pictures' box and the report of a press in both", () => {
    for (const id of ["library-export-pictures-row", "library-export-progress", "library-transfer-status", "library-import-confirm"]) {
      const at = section.indexOf(`id="${id}"`);
      assert.ok(at !== -1, id);
      assert.doesNotMatch(section.slice(section.lastIndexOf("<", at), section.indexOf(">", at)), /transfer-everything|transfer-selection/, id);
    }
  });

  it("says the formats alone on the buttons, and the whole act in their names for a screen reader", () => {
    for (const label of ['picking ? "re/read (.zip)" : t("action_export")', ': "EPUB"', ': "Markdown"']) assert.ok(controls.includes(label), label);
    assert.match(controls, /if \(picking\) exportButton\.setAttribute\("aria-labelledby", "transfer-title library-export"\);\s*else exportButton\.removeAttribute\("aria-labelledby"\);/);
    for (const id of ["library-export-epub", "library-export-markdown"]) assert.ok(section.includes(`id="${id}" aria-labelledby="transfer-title ${id}" hidden`), id);
    assert.match(css, /#transfer\[data-scope="selection"\] > \.transfer button \{\s*flex-basis: auto;\s*white-space: nowrap;\s*\}/);
  });

  it("counts the documents in its heading in every language", () => {
    for (const locale of LOCALES) assert.match(catalogue(locale).reader_export_selected.message, /\(\$COUNT\$\)/, locale);
  });
});
