import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

/*
 * The dress of the controls (D338) is a handful of tokens mixed from each
 * theme's ink and paper. Mixed, so nobody sets their values by hand - and
 * nobody sees their numbers either: a field's edge is the one boundary a
 * field has, and a palette whose ink is too close to its paper would take
 * it under the 3:1 WCAG 1.4.11 asks without a single line changing here.
 * The e-ink theme is the other half of the agreement: it was measured on a
 * panel with frames and two strengths of line, and gets exactly those back.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
const source = (path) => readFile(new URL(path, ROOT), "utf8");

/**
 * The declarations of the first block opened at or after `selector`.
 *
 * @param {string} styles
 * @param {string} selector
 * @param {string} [inner] a block inside that one, for a media query
 */
function blockOf(styles, selector, inner) {
  let at = styles.indexOf(selector);
  assert.notEqual(at, -1, `no rule for ${selector}`);
  if (inner !== undefined) at = styles.indexOf(inner, at);
  const open = styles.indexOf("{", at);
  return styles.slice(open + 1, styles.indexOf("}", open));
}

/**
 * @param {string} block
 * @param {string} property
 * @returns {string | null}
 */
function valueOf(block, property) {
  const found = new RegExp(`(?:^|\\s)${property}\\s*:\\s*([^;]+);`).exec(block);
  return found === null ? null : String(found[1]).trim();
}

/** @param {string | null} hex */
function rgb(hex) {
  const digits = /^#([0-9a-f]{6})$/i.exec(hex ?? "");
  assert.ok(digits, `${hex} is not a six-digit colour`);
  const value = String(digits[1]);
  return [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16));
}

/** @param {number[]} colour */
function luminance(colour) {
  const [r = 0, g = 0, b = 0] = colour.map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * @param {number[]} one
 * @param {number[]} other
 */
function contrast(one, other) {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const FILLS = ["--ui-fill", "--ui-fill-hover", "--ui-fill-solid", "--ui-shadow-pop"];

describe("the dress of the controls (D338)", () => {
  it("draws a field's edge at 3:1 or more on every paper it is mixed for", async () => {
    const page = await source("assets/page.css");
    const root = blockOf(page, "\n:root {");
    const mixed = /^color-mix\(in srgb, var\(--page-fg\) (\d+)%, var\(--page-bg\)\)$/.exec(valueOf(root, "--ui-edge") ?? "");
    assert.ok(mixed, "the edge is no longer the ink mixed into the paper");
    const share = Number(mixed[1]) / 100;

    const papers = [
      ["the light theme", root],
      ["the browser's dark", blockOf(page, "@media (prefers-color-scheme: dark)", ":root {")],
      ["a hand-set light", blockOf(page, ':root[data-reader-theme="light"]')],
      ["a hand-set dark", blockOf(page, ':root[data-reader-theme="dark"]')],
      ["sepia", blockOf(page, ':root[data-reader-theme="sepia"]')],
    ];
    for (const [name, block] of papers) {
      const ink = rgb(valueOf(String(block), "--page-fg"));
      const paper = rgb(valueOf(String(block), "--page-bg"));
      const edge = ink.map((channel, at) => channel * share + (paper[at] ?? 0) * (1 - share));
      const ratio = contrast(edge, paper);
      assert.ok(ratio >= 3, `a field's edge is ${ratio.toFixed(2)}:1 on ${name}`);
      if (block !== root) {
        assert.equal(valueOf(String(block), "--ui-edge"), null, `${name} sets an edge of its own`);
      }
    }
  });

  it("hands the frames and the two strengths of line back to e-ink", async () => {
    const eink = blockOf(await source("assets/page.css"), ':root[data-reader-theme="eink"]');
    assert.equal(valueOf(eink, "--ui-fill"), "transparent");
    assert.equal(valueOf(eink, "--ui-fill-solid"), "transparent");
    assert.equal(valueOf(eink, "--ui-outline"), "var(--page-border)");
    assert.equal(valueOf(eink, "--ui-outline-hover"), "var(--page-accent)");
    assert.equal(valueOf(eink, "--ui-edge"), "var(--page-border)");
    assert.equal(valueOf(eink, "--ui-separator"), "var(--page-line)");
    // A raised surface is told by its frame there, not by a shadow.
    assert.equal(valueOf(eink, "--ui-shadow-pop"), "none");
  });

  it("keeps the dark fills in both homes of the dark theme, and the light ones under a hand-set light", async () => {
    // The dark theme lives in two blocks, and a hand-set light or sepia has
    // to beat a dark browser: left unsaid there, the fills of the dark
    // query would stand on white paper.
    const page = await source("assets/page.css");
    const root = blockOf(page, "\n:root {");
    const query = blockOf(page, "@media (prefers-color-scheme: dark)", ":root {");
    const dark = blockOf(page, ':root[data-reader-theme="dark"]');
    for (const name of FILLS) {
      assert.notEqual(valueOf(query, name), null, `the dark query has no ${name}`);
      assert.equal(valueOf(dark, name), valueOf(query, name), `${name} differs between the dark theme's two homes`);
      assert.notEqual(valueOf(dark, name), valueOf(root, name), `${name} is the light theme's in the dark`);
      for (const theme of ["light", "sepia"]) {
        const block = blockOf(page, `:root[data-reader-theme="${theme}"]`);
        assert.equal(valueOf(block, name), valueOf(root, name), `${name} under a hand-set ${theme}`);
      }
    }
  });

  it("makes a button a fill that a button dressed as text can take away", async () => {
    const page = (await source("assets/page.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    const button = blockOf(page, "\nbutton {");
    assert.equal(valueOf(button, "border"), "1px solid var(--ui-outline)");
    assert.equal(valueOf(button, "background"), "var(--ui-fill)");
    // The fill under the pointer must weigh no more than the element: a
    // class that says `background: none` has to win under the pointer too,
    // or every title in the reading list turns grey when it is pointed at.
    assert.equal(valueOf(blockOf(page, "\nbutton:where(:hover) {"), "background"), "var(--ui-fill-hover)");
    assert.equal(valueOf(blockOf(page, "\nbutton:hover {"), "background"), null, "the hover fill outweighs a class again");
    assert.equal(valueOf(blockOf(page, "\nselect {"), "background-color"), "var(--ui-fill-solid)");
  });

  it("leaves no bare button with the fill of an ordinary one", async () => {
    // A rule that takes a button's border away means a button dressed as
    // something else - an icon, a word, a row - and since the base rule
    // fills every button, it has to say what stands behind it as well.
    for (const path of ["assets/page.css", "reader/reader.css", "vocab/vocab.css", "popup/popup.css", "options/options.css"]) {
      const sheet = (await source(path)).replace(/\/\*[\s\S]*?\*\//g, "");
      for (const match of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = String(match[1]).trim().replace(/\s+/g, " ");
        const body = String(match[2]);
        if (!/\bbutton\b/.test(selector) || /:(hover|focus-visible|disabled|active)|\[(aria|data)-/.test(selector)) continue;
        // A box drawn inside a button (the wash under the pointer, D341) is
        // not the button: the base rule fills nothing there.
        if (selector.split(",").every((member) => /::(before|after)\s*$/.test(member))) continue;
        const bare =
          /(?:^|\s)border:\s*(?:none|0|[^;]*transparent)\s*;/.test(body) || /(?:^|\s)border-color:\s*transparent\s*;/.test(body);
        if (!bare) continue;
        assert.match(body, /(?:^|\s)background(?:-color)?:/, `${path}: ${selector} is bare and says nothing of its fill`);
      }
    }
  });

  it("gives the one press a dialog or a page exists for the ink and the paper swapped", async () => {
    const reader = (await source("reader/reader.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    const save = blockOf(reader, "\n.note-save,\n.cloud-connection[data-cloud=\"off\"] > button,\n#library-import-run {");
    assert.equal(valueOf(save, "background"), "var(--ui-primary-bg)");
    assert.equal(valueOf(save, "color"), "var(--ui-primary-fg)");
    const root = blockOf(await source("assets/page.css"), "\n:root {");
    assert.equal(valueOf(root, "--ui-primary-bg"), "var(--page-fg)");
    assert.equal(valueOf(root, "--ui-primary-fg"), "var(--page-bg)");
  });
});
