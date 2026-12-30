import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * What stands between the bar and a document's first line (D341).
 *
 * The title is the first thing on the page: the read mark and Delete left
 * the box over it, where they stood before a text nobody had read yet, and
 * stay under the last line and in the menu. A document with no note says
 * its two empty lines in one, and the ribbon that folds the bar hangs
 * outside the column where the window has the room.
 *
 * Since D348 the lines under the title are small print - eight tenths of
 * the text, one gap apart - and what a line does is a link a line high:
 * the 44px boxes of D341 and the wash drawn inside them are gone, and the
 * finger's reach is drawn out round the link without growing its line.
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

  it("sets the lines under the title as small print: eight tenths of the text, one gap apart (D348)", () => {
    const block = ruleOf(".reader-facts");
    assert.match(block, /--reader-header-gap: max\(0\.2em, 24px - 1lh\);\s*margin: 0 0 2rem;\s*color: var\(--page-muted\);\s*font-size: 0\.8em;/);
    // Every line closes up to the next by that gap and by nothing else:
    // 0.35rem whatever the size stood them further apart than the text's
    // own lines.
    assert.equal((css.match(/\{\s*margin-bottom: var\(--reader-header-gap\);\s*\}/g) ?? []).length, 3, "a line of the block closes up by a gap of its own");
    assert.doesNotMatch(css, /\.reader-(?:byline|source|facts|pictures|tags)[^{}]*\{\s*margin-bottom: 0\.35rem;/);
  });

  it("makes what a line does a link a line high, with the finger's reach drawn out round it (D348)", () => {
    const link = ruleOf(".reader-tags button");
    assert.match(link, /position: relative;\s*display: inline-flex;/);
    assert.match(link, /height: 1lh;\s*margin: 0;\s*margin-inline-start: 0\.3em;\s*padding: 0 0\.2em;\s*border: 0;/, "the icon's link is not a line high");
    // No box, and no negative margin to take one back: a 44px box made its
    // line taller than the lines without one wherever a line was under
    // 25px.
    assert.doesNotMatch(link, /min-height|min-width|margin-block|isolation/);
    for (const word of ["#doc-tags-add", ".reader-pictures button"]) {
      const rule = word === "#doc-tags-add" ? ruleOf(word) : css.slice(css.indexOf("\n.reader-pictures button {"), css.indexOf("}", css.indexOf("\n.reader-pictures button {")));
      assert.match(rule, /padding: 0;/, `${word} keeps a box round the word`);
      assert.doesNotMatch(rule, /min-height|margin-block|calc\(/, `${word} keeps a box round the word`);
      assert.match(rule, /color: var\(--page-fg\);\s*font: inherit;\s*text-decoration: underline;\s*text-underline-offset: 0\.2em;\s*white-space: nowrap;/);
    }

    // The reach: 44px across an icon, half the gap to the next line above
    // and below - two links on neighbouring lines meet halfway.
    const reach = ruleOf(".reader-tags button::before");
    assert.match(reach, /content: "";\s*position: absolute;\s*inset-block: calc\(var\(--reader-header-gap\) \/ -2\);\s*inset-inline: calc\(\(100% - 44px\) \/ 2\);/);
    assert.doesNotMatch(reach, /border|background|z-index|outline/, "the reach draws something");
    assert.match(css, /\.reader-tags button::before,\s*\.reader-source a::before,\s*\.reader-note button::before,\s*\.reader-pictures button::before \{/, "one of the header's links has no reach");
    // A word's reach starts where the word does, 44px across at the least.
    assert.match(css, /#doc-tags-add::before,\s*#doc-note-add::before \{\s*inset-inline: 0 auto;\s*width: 100%;\s*min-width: 44px;\s*\}/);
    assert.match(css, /\n\.reader-pictures button::before \{\s*inset-inline: 0 auto;\s*width: 100%;\s*min-width: 44px;\s*\}/);

    // Under the pointer nothing is drawn but the link's own ink - no wash
    // to stand over the lines above and below - and a word stands on a
    // heavier line.
    assert.doesNotMatch(css, /\.reader-(?:tags|note|pictures) button:(?:hover|focus-visible)::before|\.reader-source a:(?:hover|focus-visible)::before/);
    const lit = ruleOf(".reader-tags button:hover");
    assert.match(lit, /color: var\(--page-fg\);/);
    assert.doesNotMatch(lit, /border-color|background/);
    assert.match(css, /#doc-tags-add:hover,\s*#doc-note-add:hover,\s*\.reader-pictures button:hover \{\s*text-decoration-thickness: 0\.14em;\s*\}/);
    assert.doesNotMatch(css, /\.reader-pictures button:hover,\s*\.reader-pictures button:focus-visible \{[^}]*background/);

    // The keyboard's ring goes round the link itself.
    assert.match(
      css,
      /\.reader-tags button:focus-visible,\s*\.reader-source a:focus-visible,\s*\.reader-note button:focus-visible,\s*\.reader-pictures button:focus-visible \{\s*outline: 2px solid var\(--page-accent\);\s*outline-offset: 1px;\s*\}/,
    );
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
