import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The controls over and under a list, in one size (D382).
 *
 * They stood 44px tall in the page's 16px, and over titles of 18px they were
 * the heaviest thing on the page (Michał, 2027-01-01). What is drawn is 36px
 * now, in 14px; what answers a finger is 44px still. The second half is the
 * one that gets lost: a control added later in the drawn size alone looks
 * right on every screenshot and is missed by every third press. So each
 * control is named here, with its size and its reach.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} path */
const file = (path) => readFileSync(join(ROOT, path), "utf8");

/** @param {string} path a sheet without its comments */
const sheet = (path) => file(path).replace(/\/\*[\s\S]*?\*\//g, "");

const page = sheet("src/assets/page.css");
const reader = sheet("src/reader/reader.css");
const phrases = sheet("src/vocab/vocab.css");

/**
 * A selector list cut at its own commas, not at those inside `:is()`.
 *
 * @param {string} list
 * @returns {string[]}
 */
function members(list) {
  return list.split(/,(?![^(]*\))/).map((member) => member.replace(/\s+/g, " ").trim());
}

/**
 * Every rule of a sheet that names the selector, wherever it stands.
 *
 * @param {string} css
 * @param {string} selector
 * @returns {string} their declarations, joined
 */
function rulesOf(css, selector) {
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((match) => members(String(match[1])).includes(selector));
  assert.ok(found.length > 0, `no rule for ${selector}`);
  return found.map((match) => String(match[2])).join("\n");
}

const DRAWN = /min-height: var\(--list-control\);/;
const REACH = /content: "";\s*position: absolute;\s*inset: min\(0px, calc\(\(100% - 44px\) \/ 2\)\);/;

describe("the size of a list's controls (D382)", () => {
  it("is two tokens of the shared sheet, the same on every screen", () => {
    const tokens = rulesOf(page, ":root");
    assert.match(tokens, /--list-control: 2\.25rem;/);
    assert.match(tokens, /--list-control-text: 0\.875rem;/);
    // A Boox answers `pointer: fine` and is pressed with a finger, so no
    // query about the pointer can tell where the size is right. The one
    // place a token changes is the field's text on iOS, below.
    assert.equal([...page.matchAll(/--list-control: /g)].length, 1);
    assert.equal([...page.matchAll(/--list-control-text: /g)].length, 1);
  });

  it("keeps a field's text at 16px on iOS, where Safari zooms the page into a smaller one", () => {
    assert.match(rulesOf(page, ":root"), /--list-field-text: var\(--list-control-text\);/);
    assert.match(page, /@supports \(-webkit-touch-callout: none\) \{\s*:root \{\s*--list-field-text: max\(1rem, 16px\);\s*\}\s*\}/);
    // A select is zoomed into as a field is.
    for (const [css, field] of /** @type {[string, string][]} */ ([
      [reader, ".filter-line input"],
      [reader, ".list-sort"],
      [phrases, ".filter-line input"],
      [phrases, ".filter-line select"],
      [phrases, ".head-row select"],
      [phrases, ".lookup-fold .lookup-input"],
    ])) {
      const rule = rulesOf(css, field);
      assert.match(rule, DRAWN, `${field} stands in another size`);
      assert.match(rule, /font-size: var\(--list-field-text\);/, `${field} is zoomed into on an iPhone`);
    }
  });

  it("gives every press 44px around what is drawn", () => {
    /** @type {[string, string, string][]} the sheet, the control, the reach as it is written */
    const controls = [
      [page, ".pager button", ".pager button::after"],
      [reader, ".library-segments button", ":is(.library-segments, .transfer-tabs, .filter-line, .transfer) > button::after"],
      [reader, ".transfer-tabs button", ":is(.library-segments, .transfer-tabs, .filter-line, .transfer) > button::after"],
      [reader, ".transfer button", ":is(.library-segments, .transfer-tabs, .filter-line, .transfer) > button::after"],
      [reader, ".list-tags", ".list-tags::after"],
      [reader, ".pick-toggle", ".pick-toggle::after"],
      [reader, ".pick-tags", ".pick-act::after"],
      [reader, ".pick-delete", ".pick-act::after"],
      [reader, ".pick-close", ".pick-close::after"],
      [reader, ".search-toggle", ".search-toggle::after"],
      [reader, ".chosen-tag", ".chosen-tag::after"],
      [reader, ".transfer-link", ".transfer-link::after"],
      [reader, ".cloud-door", ".cloud-door::after"],
      [reader, "#library-empty button", "#library-empty button::after"],
      [reader, ".notice-act", ".notice-act::after"],
      [phrases, ".phrase-segments button", ":is(.phrase-segments, .transfer) > button::after"],
      [phrases, ".transfer button", ":is(.phrase-segments, .transfer) > button::after"],
      [phrases, ".lookup-fold .lookup-go", ".lookup-fold .lookup-go::after"],
    ];
    for (const [css, control, reach] of controls) {
      assert.match(rulesOf(css, control), DRAWN, `${control} stands in another size`);
      assert.match(rulesOf(css, reach), REACH, `${control} is pressed only where it is drawn`);
      // The reach is measured from the control, so the control is its box.
      assert.match(rulesOf(css, reach.slice(0, -"::after".length)), /position: relative;/, `${control}'s reach hangs on something else`);
    }
  });

  it("keeps the lines of controls 8px apart, so two reaches meet and do not overlap", () => {
    // 44px around 36px is 4px on each side: two lines need 8.
    assert.match(rulesOf(reader, ".filter-line"), /margin: 0\.5rem 0 0/);
    assert.match(rulesOf(reader, ".list-tools"), /margin: calc\(0\.5rem - 1px\) 0 0/);
    // The saved texts' box stands closer under the field, which has no reach
    // of its own: by the 4px of the box's, or a press on the foot of the
    // field ticks it (found in Chrome).
    assert.match(rulesOf(reader, ".search-line"), /margin: 0\.25rem 0 0;/);
    for (const wrapping of [".list-narrowed", ".pick-bar", ".pick-acts"]) {
      assert.match(rulesOf(reader, wrapping), /gap: 0\.5rem 0\.75rem;/, `${wrapping} wraps its controls closer than their reach`);
    }
  });

  it("fits the field's cross to the field", () => {
    // Its own floor is 44px (page.css), which would stand out of a 36px field.
    assert.match(rulesOf(reader, ".filter-line .clear-field-x"), /min-height: 0;/);
    assert.match(rulesOf(phrases, ":is(.filter-line, .lookup-fold) .clear-field-x"), /min-height: 0;/);
  });
});

describe("the tab in view", () => {
  it("is told by its fill alone: its label is no heavier than the other one's (Michał, 2027-01-01)", () => {
    for (const [css, group] of /** @type {[string, string][]} */ ([
      [reader, ".library-segments"],
      [phrases, ".phrase-segments"],
    ])) {
      const lit = rulesOf(css, `${group} button[aria-pressed="true"]`);
      assert.match(lit, /background: var\(--page-pressed-bg\);/);
      assert.doesNotMatch(lit, /font-weight/, group);
      assert.doesNotMatch(css, new RegExp(`\\${group} button::before`), `${group} keeps room for a label it does not draw`);
    }
  });
});

describe("the names of our own pages (D384)", () => {
  const page = file("src/assets/page.css");

  it("are a step under bold, on every page and in the settings, and the text being read keeps its own", () => {
    assert.match(page, /--ui-heading-weight: 600;/);
    assert.match(page, /\nh1,\nh2,\nh3 \{\s*font-weight: var\(--ui-heading-weight\);\s*\}/);
    assert.doesNotMatch(file("src/options/options.css"), /\n(?:header h1|main h2|main h3) \{[^}]*font-weight/, "a heading of the settings has a weight of its own");
    // No id in the weight of the selector: a book's own style and a
    // reader's own CSS decide after it.
    assert.match(rulesOf(reader, ":where(#article) :is(h1, h2, h3)"), /font-weight: bold;/);
  });

  it("have a panel's edge drawn on dark paper alone, in both of its homes", () => {
    const edges = [...page.matchAll(/--ui-sheet-edge: ([^;]+);/g)].map((match) => match[1]);
    assert.deepEqual(edges, ["transparent", "var(--page-line)", "transparent", "var(--page-line)", "transparent"]);
  });

  it("have a part's frame in the stronger line on dark paper, in both of its homes, and on e-ink", () => {
    // Every theme says its own, in the order of the sheet: no theme chosen,
    // the browser's dark, light, dark, sepia, e-ink. One left out would take
    // the dark line from a dark browser.
    const frames = [...page.matchAll(/--ui-frame: ([^;]+);/g)].map((match) => match[1]);
    const [faint, strong] = ["var(--ui-separator)", "var(--page-line)"];
    assert.deepEqual(frames, [faint, strong, faint, strong, faint, strong]);
  });
});
