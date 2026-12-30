import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * What stands between the bar and a document's first line (D341).
 *
 * The title is the first thing on the page: the read mark and Delete left
 * the box over it, where they stood before a text nobody had read yet, and
 * stay under the last line and in the menu. A document with no note says
 * its two empty lines in one. What shows under the pointer on the header's
 * icons is drawn inside their 44px box, clear of the text beside them, and
 * the ribbon that folds the bar hangs outside the column where the window
 * has the room.
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const page = file("src/reader/reader.html").replace(/<!--[\s\S]*?-->/g, "");
const script = file("src/reader/reader.js");
const css = file("src/reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * The declarations of the first rule whose selector list holds `selector`.
 *
 * @param {string} selector
 * @returns {string}
 */
function ruleOf(selector) {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const members = String(match[1])
      .split(",")
      .map((member) => member.trim().replace(/\s+/g, " "));
    if (members.includes(selector)) return String(match[2]);
  }
  assert.fail(`no rule for ${selector}`);
}

const NO_NOTE = '.reader-note:not([hidden]) > #doc-note-add:not([hidden])';

describe("the head of an open document (D341)", () => {
  it("keeps one act over the title: Save, for a page the list does not have", () => {
    const box = page.slice(page.indexOf('<div id="actions"'), page.indexOf("</div>", page.indexOf('<div class="article-actions">', page.indexOf('<div id="actions"'))));
    assert.match(box, /<button id="keep" type="button" data-i18n="reader_save" hidden>/);
    assert.equal((box.match(/<button/g) ?? []).length, 1, "the box over the title holds more than Save");
    assert.doesNotMatch(page, /id="mark-read"|id="remove"/);

    // And the box takes no room over a document the list already holds.
    assert.match(script, /const offerSave = target\.origin === "live" && row === null;/);
    assert.match(script, /keepButton\.hidden = !offerSave;/);
    assert.match(script, /actions\.hidden = !frame\.head \|\| !offerSave;/);
    assert.doesNotMatch(script, /\b(removeButton|markReadButton)\b/);
  });

  it("leaves the read mark and Delete under the last line and in the menu", () => {
    const end = page.slice(page.indexOf('<div id="actions-end"'));
    assert.match(end, /<button id="mark-read-end"[^>]*>[\s\S]*?<button id="remove-end"/);
    assert.match(page, /<button id="nav-mark-read"/);
    assert.match(page, /<button id="nav-delete"/);
    assert.match(script, /markReadEndButton\.hidden = row === null \|\| !lastPart;/);
    assert.match(script, /removeEndButton\.hidden = row === null \|\| !lastPart;/);
    assert.match(script, /navMarkRead\.hidden = row === null;/);
    assert.match(script, /navDelete\.hidden = row === null;/);
    assert.match(script, /removeEndButton\?\.addEventListener\("click", \(\) => void onRemovePress\(removeEndButton\)\);/);
    assert.match(script, /markReadEndButton\?\.addEventListener\("click", \(\) => void onMarkReadPress\(\)\);/);
  });

  it("is promised in the user guide: under the last line and in the menu", () => {
    const guide = file("docs/GUIDE.md");
    assert.ok(guide.includes("**Mark as read, delete.** Both are shown under the last line of a document in the reader, and in the reader's menu."));
    assert.ok(guide.includes("the same two buttons that are under the last line, so they are available anywhere in a long article or book."));
    assert.doesNotMatch(guide, /next to the title/);
  });

  it("says the two empty lines of a document with no note in one", () => {
    // Two boxes of one line of text while the note's line is the offer:
    // side by side where they fit, one under the other where they do not.
    const both = ruleOf(`.reader-tags:not([hidden]):has(+ ${NO_NOTE})`);
    assert.match(both, /display: inline-flex;\s*max-width: 100%;\s*vertical-align: top;/);
    assert.equal(ruleOf(".reader-note:not([hidden]):has(> #doc-note-add:not([hidden]))"), both, "the note's line is not set the way the tags' is");
    // The hidden attribute is said by both lines' own rules; a line taken
    // out must not come back as a box of a line.
    assert.match(ruleOf(".reader-tags[hidden]"), /display: none;/);
    assert.match(ruleOf(".reader-note[hidden]"), /display: none;/);
    assert.match(css, new RegExp(String.raw`\n\.reader-tags:not\(\[hidden\]\):has\(\+ \.reader-note:not\(\[hidden\]\) > #doc-note-add:not\(\[hidden\]\)\) \{\s*margin-inline-end: 1\.25em;\s*\}`));
  });

  it("draws what shows under the pointer inside the 44px box, and the keyboard's ring on the same box", () => {
    const press = ruleOf(".reader-tags button");
    assert.match(press, /position: relative;\s*isolation: isolate;/);
    assert.match(press, /min-width: 44px;\s*min-height: 44px;/, "the target is no longer a finger's");
    assert.match(press, /border: 1px solid transparent;/);

    // 7px inside the padding box is 8px inside the box: 28px round the icon.
    const wash = ruleOf(".reader-tags button::before");
    assert.match(wash, /position: absolute;\s*z-index: -1;\s*inset: 7px;\s*border: 1px solid transparent;/);

    const lit = ruleOf(".reader-tags button:hover::before");
    assert.match(lit, /border-color: var\(--ui-outline\);\s*background: var\(--ui-fill-hover\);/);
    // The box itself only changes its ink: a frame round all 44px crossed
    // the end of the line's text.
    const pressed = ruleOf(".reader-tags button:hover");
    assert.doesNotMatch(pressed, /border-color|background/);

    assert.match(css, /\.reader-tags button:focus-visible,\s*\.reader-source a:focus-visible,\s*\.reader-note button:focus-visible \{\s*outline: none;\s*\}/);
    assert.match(
      css,
      /\.reader-tags button:focus-visible::before,\s*\.reader-source a:focus-visible::before,\s*\.reader-note button:focus-visible::before \{\s*outline: 2px solid var\(--page-accent\);\s*outline-offset: -2px;\s*\}/,
    );

    // Under a word the wash is the word's width.
    assert.match(ruleOf("#doc-tags-add::before"), /inset-inline: -1px;/);
  });

  it("draws a tag as a pill behind its name", () => {
    assert.match(script, /tag\.className = "doc-tag";/);
    assert.match(ruleOf(".doc-tag"), /position: relative;\s*isolation: isolate;\s*padding-inline: 0\.45em;/);
    const pill = ruleOf(".doc-tag::after");
    assert.match(pill, /position: absolute;\s*z-index: -1;\s*inset: 0\.1em 0;/);
    assert.match(pill, /border: 1px solid var\(--ui-separator\);\s*border-radius: 999px;\s*background: var\(--ui-fill\);/);
  });

  it("hangs the ribbon outside the column where the window has the room, under the bar's own rule", () => {
    const ribbon = ruleOf(".chrome-tab");
    // The margin beside the column, turned into a switch: inside the far
    // edge under 4rem of it, outside over it.
    assert.match(ribbon, /inset-inline-end: clamp\(-3\.15rem, calc\(\(4rem - \(100vw - 100%\) \/ 2\) \* 9999\), 0\.75rem\);/);
    assert.match(ribbon, /width: 2\.4rem;/, "the ribbon's width changed, and the place it is given outside the column did not");

    const rule = ruleOf(".chrome-tab::after");
    assert.match(rule, /bottom: 100%;\s*inset-inline: calc\(-0\.75rem - 1px\) -1px;\s*border-top: 1px solid var\(--ui-separator\);\s*pointer-events: none;/);
  });
});
