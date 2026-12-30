import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { bodyOf } from "./openings.js";

/**
 * The way to a document's first tag, under its title (D334): until here the
 * tags' line stood only over a document that had some, and a document
 * without tags was tagged from the menu alone. The line now stands over
 * every document the list holds, begins with its own name - "Tags:" - and
 * over a document without tags reads "Tags: add" (Michał, 2026-12-30). What a smoke test sees one screen of at a time is read here off the
 * page, its style sheet and its script: which of the two presses stands,
 * that the line is still hidden over a page the list does not hold, and
 * where the focus goes when a save swaps one press for the other.
 */

const ROOT = new URL("../", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

const LOCALES = ["en", "pl", "de", "fr", "es", "uk"];

describe("the way to a document's first tag (D334) - the page", () => {
  it("names the line, and has the way to a first tag as one word after the name: Tags: add", async () => {
    const page = await source("src/reader/reader.html");
    const from = page.indexOf('<p id="doc-tags" class="reader-tags" hidden>');
    const line = page.slice(from, page.indexOf("</p>", from));
    assert.match(line, /<span id="doc-tags-label" data-i18n="reader_tags_line">Tags:<\/span>\s*<span id="doc-tags-text"><\/span>/);
    assert.match(
      line,
      /id="doc-tags-add"\s+aria-label="Add tags"\s+data-i18n-aria-label="reader_tags_add"\s+data-i18n="reader_line_add"\s+hidden\s*>add<\/button>/,
    );
    const add = line.indexOf('id="doc-tags-add"');
    assert.ok(add > line.indexOf('id="doc-tags-text"') && add < line.indexOf('id="doc-tags-edit"'), "the word is not between the names and the icon");
  });

  it("keeps the line's name whole, a space from what follows, in the block's own dress", async () => {
    const css = (await source("src/reader/reader.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(css, /#doc-tags-label,\s*#doc-note-label \{\s*flex: none;\s*margin-inline-end: 0\.35em;\s*white-space: nowrap;\s*\}/);
    // The name is what gives the empty line a line's height: no invisible
    // character stands in for it.
    assert.doesNotMatch(css, /#doc-tags-text:empty/);
  });

  it("wears the dress of the pictures line's press: the page's text color, underlined, flush with the block's edge", async () => {
    const css = (await source("src/reader/reader.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    // One rule for the two lines' presses (the note's since D336).
    assert.match(css, /#doc-tags-add,\n#doc-note-add \{/);
    const rule = css.slice(css.indexOf("#doc-note-add {"), css.indexOf("}", css.indexOf("#doc-note-add {")));
    // Half the pictures press's padding at the sides: the frame under the
    // pointer ends where the line's name does (the gap is 0.35em).
    assert.match(rule, /align-self: center;\s*justify-content: flex-start;\s*margin-inline-start: calc\(-0\.3rem - 1px\);\s*padding: 0\.35rem 0\.3rem;/);
    assert.match(rule, /color: var\(--page-fg\);\s*font: inherit;\s*text-decoration: underline;/);
    assert.match(rule, /white-space: nowrap;/);
    // The finger-high box and the line's own height are the shared rule's.
    assert.match(css, /\.reader-tags button,\n\.reader-source a,\n\.reader-note button \{[^}]*min-height: 44px;\s*margin-block: -0\.6rem;/);
    assert.doesNotMatch(rule, /min-height|margin-block/);
  });

  it("has its words in every catalogue: a name with a colon, one word to press, and the whole act for a screen reader", async () => {
    for (const locale of LOCALES) {
      const catalogue = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      const name = String(catalogue["reader_tags_line"]?.message ?? "");
      const press = String(catalogue["reader_line_add"]?.message ?? "");
      const whole = String(catalogue["reader_tags_add"]?.message ?? "");
      assert.ok(name.endsWith(":"), `${locale}: "${name}" does not end with a colon`);
      assert.ok(name.startsWith(String(catalogue["reader_tags"]?.message ?? "?")), `${locale}: the line is not named the way the menu's row is`);
      assert.match(press, /^\S+$/u, `${locale}: "${press}" is not one word`);
      assert.equal(press, press.toLocaleLowerCase(locale), `${locale}: "${press}" does not continue the line in lower case`);
      // What is heard holds what is seen (label in name).
      assert.ok(whole.toLocaleLowerCase(locale).includes(press), `${locale}: "${whole}" does not contain "${press}"`);
    }
  });
});

describe("the way to a document's first tag (D334) - the reader page", () => {
  it("shows the line over every document the list holds, and over none it does not", async () => {
    const script = await source("src/reader/reader.js");
    const refresh = bodyOf(script, "refreshActions");
    assert.match(refresh, /docTags = row\?\.tags \?\? \[\];\s*docKept = row !== null;/);
    assert.match(refresh, /if \(docTagsLine !== null\) docTagsLine\.hidden = true;/);
    const dress = bodyOf(script, "dressDocTags");
    assert.match(dress, /if \(docTagsLine !== null\) docTagsLine\.hidden = !docKept;/);
    assert.match(script, /\nlet docKept = false;\n/);
  });

  it("shows the word over a document without tags and the icon over one with them, never both", async () => {
    const dress = bodyOf(await source("src/reader/reader.js"), "dressDocTags");
    assert.match(dress, /const none = docTags\.length === 0;/);
    assert.match(dress, /if \(docTagsAdd !== null\) docTagsAdd\.hidden = !none;\s*if \(docTagsEdit !== null\) docTagsEdit\.hidden = none;/);
  });

  it("hands the focus to the press that took the place of the one a save hid", async () => {
    const dress = bodyOf(await source("src/reader/reader.js"), "dressDocTags");
    // Read before anything is hidden: hiding the focused press drops the focus.
    assert.ok(dress.indexOf("const held = document.activeElement;") < dress.indexOf("docTagsAdd.hidden = !none;"), "the focus is read after the press is hidden");
    assert.match(dress, /if \(held !== null && held === docTagsAdd && !none\) docTagsEdit\?\.focus\(\{ preventScroll: true \}\);/);
    assert.match(dress, /if \(held !== null && held === docTagsEdit && none\) docTagsAdd\?\.focus\(\{ preventScroll: true \}\);/);
  });

  it("opens the dialog the icon and the menu's row open", async () => {
    const script = await source("src/reader/reader.js");
    assert.match(script, /const docTagsAdd = document\.getElementById\("doc-tags-add"\);/);
    assert.match(
      script,
      /docTagsEdit\?\.addEventListener\("click", \(\) => void onTagsPress\(\)\);\s*docTagsAdd\?\.addEventListener\("click", \(\) => void onTagsPress\(\)\);/,
    );
  });

  it("is promised in the user guide: where a document without tags gets its first one", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /The line \*\*Tags:\*\* under the title of an open document \(press \*\*add\*\* on it, or the button beside the tags\), or \*\*Tags\*\* in the reader's menu, opens a window with a field/);
    assert.match(guide, /after the word \*\*Tags:\*\* and beside a button that opens the same window; over a document without tags that line reads \*\*Tags: add\*\*\./);
  });
});
