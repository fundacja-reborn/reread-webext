import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * The reading list's dress (D339): the two tabs as one control, a tag as a
 * pill, the filter's list as a surface raised over the rows, and a notice
 * whose sentence flows round its close.
 *
 * All of it is the stylesheet's - no markup and no name changed - so what is
 * held here is the rules a later edit would take apart without seeing it:
 * the tab that must stay 44px to the finger while its fill stops inside the
 * group's, the pill that must take no room on the line, the notice whose act
 * has no sentence to flow round.
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const reader = file("src/reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, "");
const shared = file("src/assets/page.css").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * The declarations of every rule whose selector list holds `selector`, in
 * the sheet's order - a rule inside a media block included.
 *
 * @param {string} sheet
 * @param {string} selector
 * @returns {string[]}
 */
function rulesOf(sheet, selector) {
  const found = [];
  for (const match of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const members = String(match[1])
      .split(",")
      .map((member) => member.trim());
    if (members.includes(selector)) found.push(String(match[2]));
  }
  assert.ok(found.length > 0, `no rule for ${selector}`);
  return found;
}

/**
 * The inside of the media block that opens with `condition`.
 *
 * @param {string} sheet
 * @param {string} condition
 * @returns {string}
 */
function mediaOf(sheet, condition) {
  const opening = `@media ${condition} {`;
  const blocks = [];
  let from = sheet.indexOf(opening);
  while (from !== -1) {
    let depth = 0;
    let at = from + opening.length - 1;
    for (; at < sheet.length; at += 1) {
      if (sheet[at] === "{") depth += 1;
      if (sheet[at] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    blocks.push(sheet.slice(from + opening.length, at));
    from = sheet.indexOf(opening, at);
  }
  assert.ok(blocks.length > 0, `no media block for ${condition}`);
  return blocks.join("\n");
}

describe("the reading list's dress (D339)", () => {
  it("stands the two tabs in one group, the tab in view lit inside it", () => {
    const [group] = rulesOf(reader, ".library-segments");
    assert.match(String(group), /background: var\(--ui-fill\);/, "the group has no fill of its own");

    const [tab] = rulesOf(reader, ".library-segments button");
    // A list control (D382): 36px drawn, 44px to the finger, which
    // test/list-controls.test.js holds. The 3px the group shows round the
    // tab in view are the tab's own border, so the target loses nothing.
    assert.match(String(tab), /min-height: var\(--list-control\);/);
    assert.match(String(tab), /border-width: 3px;/);
    assert.match(String(tab), /background: none;/, "a tab at rest wears a fill over the group's");

    const [inView] = rulesOf(reader, '.library-segments button[aria-pressed="true"]');
    assert.match(String(inView), /background: var\(--page-pressed-bg\);\s*background-clip: padding-box;/);

    // E-ink has no fill to stand in: its tabs are framed, a line wide.
    const [panel] = rulesOf(reader, ':root[data-reader-theme="eink"] .library-segments button');
    assert.match(String(panel), /border-width: 1px;/);
  });

  it("keeps both tabs on one line on a phone, and their own width on a desktop", () => {
    // Equal halves broke the longer label in two and stood the tabs 64px
    // tall at 360px; grown from their labels they hold one line in all six
    // languages (measured in Chrome, 2026-12-30).
    const phone = mediaOf(reader, "(max-width: 30rem)");
    assert.match(phone, /\.library-segments button \{\s*flex: 1 1 auto;\s*padding-inline: 0\.35rem;\s*\}/);

    const wide = mediaOf(reader, "(min-width: 600px)");
    assert.match(wide, /\.library-segments \{\s*width: fit-content;\s*\}/, "the group's fill runs the whole line");
    assert.match(wide, /\.library-segments button \{\s*flex: none;\s*\}/);
  });

  it("draws a tag's pill behind the word, where it takes no room on the line", () => {
    const [tag] = rulesOf(reader, ".library-item-tag");
    assert.match(String(tag), /position: relative;\s*isolation: isolate;\s*margin-inline-end: var\(--tag-pad\);/);

    const [pill] = rulesOf(reader, ".library-item-tag::after");
    assert.match(String(pill), /position: absolute;\s*z-index: -1;/, "the pill is in the line's flow, or over the word");
    // From the end of the mark's room, so a tag at a line's start has its
    // pill begin at the line's edge - the line clips what stands before it.
    assert.match(String(pill), /inset-inline: var\(--fact-mark\) calc\(-1 \* var\(--tag-pad\)\);/);
    assert.match(String(pill), /border: 1px solid var\(--ui-separator\);/);
    assert.match(String(pill), /background: var\(--ui-fill\);/);
  });

  it("raises the filter's list over the rows the way every drop-down is raised", () => {
    const [panel] = rulesOf(reader, ".tag-panel");
    assert.match(String(panel), /border: 1px solid var\(--ui-outline\);/);
    assert.match(String(panel), /border-radius: var\(--ui-radius-l\);/);
    assert.match(String(panel), /box-shadow: var\(--ui-shadow-pop\);/);
    assert.doesNotMatch(String(panel), /rgba?\(/, "the drop-down has a shadow of its own again");
  });

  it("lets a notice's sentence flow round the close, and keeps an act with no sentence clear of it", () => {
    const [notice] = rulesOf(reader, ".notice");
    assert.doesNotMatch(String(notice), /padding-right/, "a column is kept clear down the whole notice again");

    // The box the sentence flows round is the close's own 44px target, less
    // the padding of the notice it stands over.
    const [room] = rulesOf(reader, ".notice p::before");
    assert.match(String(room), /content: "";\s*float: right;\s*width: calc\(45px - 0\.6rem\);\s*height: calc\(45px - 0\.75rem\);/);
    const [close] = rulesOf(reader, ".notice-close");
    assert.match(String(close), /top: 0\.15rem;\s*right: 0\.15rem;[^}]*min-width: 44px;\s*min-height: 44px;/, "the close moved, and the box it is given did not");

    // No sentence, no paragraph to float in (D319's way back to the text).
    const [alone] = rulesOf(reader, ".notice:has(> p:empty)");
    assert.match(String(alone), /padding-right: 3rem;/);
  });

  it("gives a note the accent's bar and its wash, and a frame only on e-ink", () => {
    const [note] = rulesOf(shared, ".note");
    assert.match(String(note), /border: 1px solid transparent;\s*border-left: 3px solid var\(--page-accent\);/);
    assert.match(String(note), /border-radius: 0 var\(--ui-radius-m\) var\(--ui-radius-m\) 0;/);
    // The frame keeps its pixel on every paper, so the box does not move.
    assert.match(String(note), /padding: calc\(0\.9rem - 1px\) calc\(1rem - 1px\) calc\(0\.9rem - 1px\) 1rem;/);

    const [panel] = rulesOf(shared, ':root[data-reader-theme="eink"] .note');
    for (const side of ["top", "right", "bottom"]) {
      assert.match(String(panel), new RegExp(`border-${side}-color: var\\(--page-line\\);`), `the e-ink note has no ${side} line`);
    }

    // Hung on the bar's rule, the notice is square where it meets it.
    const [hung] = rulesOf(reader, ".reader-chrome .note");
    assert.match(String(hung), /margin: -1px 0 0;\s*border-top-right-radius: 0;/);
  });
});
