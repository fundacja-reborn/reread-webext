import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The controls the reading list shares with the other pages, held to one
// dress (D312). A review of the list's screenshots (2026-11-29) and the
// measurements after it found the same control in two sizes and a button
// that cannot be pressed one shade from one that can; these are the rules
// that keep them from drifting apart again.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} path */
const file = (path) => readFileSync(join(ROOT, path), "utf8");

/**
 * The declarations of the first rule whose selector list holds `selector`
 * as one of its members, comments set aside.
 *
 * @param {string} css
 * @param {string} selector
 * @returns {string}
 */
function ruleOf(css, selector) {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const members = String(match[1])
      .split(",")
      .map((member) => member.trim());
    if (members.includes(selector)) return String(match[2]);
  }
  assert.fail(`no rule for ${selector}`);
}

describe("a button that cannot be pressed", () => {
  const page = file("src/assets/page.css");

  it("wears the theme's disabled grey on every page, not the notes' muted ink", () => {
    const disabled = ruleOf(page, "button:disabled");
    assert.match(disabled, /color: var\(--page-disabled\)/);
    assert.doesNotMatch(disabled, /--page-muted/);
  });

  it("steps back whole at a pager's end: the frame in the separators' line, hovered or not", () => {
    // The separators' line on every paper: the faint one on glass, where it
    // also gives its fill up (D338), and --page-line itself on e-ink.
    assert.match(ruleOf(page, ".pager button:disabled"), /border-color: var\(--ui-separator\);\s*background: none;/);
    assert.match(ruleOf(page, ".pager button:disabled:hover"), /border-color: var\(--ui-separator\);\s*background: none;/);
    // Still in the row: the count between the two ends must not move from
    // the first page to the last.
    const bare = page.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(bare, /\.pager button:disabled[^{]*\{[^}]*(visibility|display)\s*:/);
  });
});

describe("the boxes of the reader page", () => {
  const reader = file("src/reader/reader.css");

  it("are one size - the size the selection's rows wear", () => {
    const row = ruleOf(reader, ".library-row-pick > .library-pick");
    const size = /width: ([\d.]+rem);/.exec(row)?.[1];
    assert.ok(size !== undefined, "the selection's box has a size");
    for (const selector of ['.search-toggle > input[type="checkbox"]', '.transfer-option input[type="checkbox"]']) {
      const rule = ruleOf(reader, selector);
      assert.match(rule, new RegExp(`width: ${size};`), selector);
      assert.match(rule, new RegExp(`height: ${size};`), selector);
    }
  });

  it("stand with their words as one target a finger of height", () => {
    // Drawn in the list controls' size since D382, with the reach of a
    // finger around it (test/list-controls.test.js).
    assert.match(ruleOf(reader, ".search-toggle"), /min-height: var\(--list-control\)/);
    assert.match(ruleOf(reader, ".transfer-option > label"), /min-height: 44px/);
  });

  it("are every box the page's markup holds", () => {
    // A box added to the page later must land under one of the two labels
    // the size is written for - or be given its size where it is added.
    const html = file("src/reader/reader.html").replace(/<!--[\s\S]*?-->/g, "");
    const boxes = [...html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)];
    assert.ok(boxes.length >= 6);
    for (const box of boxes) {
      const before = html.slice(0, box.index);
      const label = before.slice(before.lastIndexOf("<label"));
      const paragraph = before.slice(before.lastIndexOf("<p"));
      assert.ok(
        /^<label class="search-toggle">/.test(label) || /^<p class="hint transfer-option"/.test(paragraph),
        `a box outside the two dressed labels: ${box[0]}`,
      );
    }
  });
});

describe("a control that is on, under a forced palette", () => {
  it("says so in the system's own colours", () => {
    const page = file("src/assets/page.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const forced = /@media \(forced-colors: active\) \{\s*button\[aria-pressed="true"\],[^}]*\{([^}]*)\}/.exec(page);
    assert.ok(forced !== null, "no forced-colours rule for a pressed button");
    assert.match(String(forced[1]), /background: Highlight !important/);
    assert.match(String(forced[1]), /color: HighlightText !important/);
  });
});

describe("the bar's two openers", () => {
  it("name the panel each of them opens, on every page that has it", () => {
    for (const [path, pairs] of /** @type {Array<[string, Array<[string, string]>]>} */ ([
      ["src/reader/reader.html", [["display", "display-panel"], ["menu", "menu-panel"]]],
      ["src/vocab/vocab.html", [["display", "display-panel"], ["menu", "menu-panel"]]],
      ["src/options/options.html", [["menu", "menu-panel"]]],
    ])) {
      const html = file(path);
      for (const [button, panel] of pairs) {
        const tag = new RegExp(`<button\\s+id="${button}"[^>]*>`).exec(html)?.[0] ?? "";
        assert.match(tag, new RegExp(`aria-controls="${panel}"`), `${path}: #${button}`);
        assert.match(tag, /aria-expanded="false"/, `${path}: #${button}`);
        assert.match(html, new RegExp(`id="${panel}"`), `${path}: no #${panel} to control`);
      }
    }
  });
});

describe("a number and the word it belongs to", () => {
  it("stay on one line in every language: the reading time and the percent read", () => {
    for (const code of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(file(`src/_locales/${code}/messages.json`));
      for (const key of ["reader_time_minutes", "reader_time_hours", "reader_time_hours_minutes", "reader_percent_read"]) {
        const message = String(catalogue[key]?.message ?? "");
        assert.ok(message.length > 0, `${code}: ${key}`);
        assert.ok(!message.includes(" "), `${code}: ${key} can break at an ordinary space`);
      }
    }
  });

  it("are written in the catalogues by code, never as a character nobody sees", () => {
    for (const code of ["en", "pl", "de", "fr", "es", "uk"]) {
      const raw = file(`src/_locales/${code}/messages.json`);
      assert.ok(!raw.includes(String.fromCodePoint(0x00a0)), `${code}: a literal no-break space in the file`);
      assert.match(raw, /"reader_time_minutes": \{\s*"message": "[^"]*\\u00a0/, code);
    }
  });
});
