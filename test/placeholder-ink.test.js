import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

/**
 * What a field says before anything is typed into it (Michał's smoke,
 * 2026-09-19).
 *
 * A placeholder has two jobs that pull against each other: it has to be
 * read, and it must not be read as what the field already holds - which is
 * how it looked while it wore the same ink as a note, and again at 4.6:1
 * once the buttons beside a field had lost their frames (Michał's look at
 * the reading list, 2026-12-30, D340).
 *
 * So it has an ink of its own in every palette, and what is held here is
 * where that ink stands on the palette's own paper: paler than the muted
 * ink of the prose beside it, darker than the label of a button that
 * cannot be pressed (at that ink a field reads as switched off), and
 * between two floors - 3.5:1 to 4:1 on glass, and the 4.5:1 this project
 * holds text to on e-ink, where nothing paler has been seen on a panel.
 * Computed from the sheet itself, because a palette added by hand later is
 * exactly where this would be forgotten.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

/**
 * WCAG 2.x contrast between two sRGB colours written as `#rrggbb`.
 *
 * @param {string} one
 * @param {string} other
 * @returns {number}
 */
function contrast(one, other) {
  /** @param {string} hex */
  const luminance = (hex) => {
    const parts = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
    const [r, g, b] = parts.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  };
  const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

describe("what a field says before it is filled in", () => {
  it("gives the placeholder an ink of its own in every palette", async () => {
    const css = await source("assets/page.css");
    // Every block that sets the muted ink is a palette: the page's own, the
    // browser's dark, and one for each paper chosen by hand.
    const palettes = [...css.matchAll(/([^{}]*)\{([^{}]*--page-muted:[^{}]*)\}/g)].map((match) => ({
      eink: String(match[1]).includes('data-reader-theme="eink"'),
      body: String(match[2]),
    }));
    assert.ok(palettes.length >= 4, `only ${palettes.length} palettes found - the sheet has changed shape`);
    assert.equal(palettes.filter((palette) => palette.eink).length, 1, "the e-ink palette is not told apart");

    for (const { eink, body } of palettes) {
      /** @param {string} token */
      const ink = (token) => {
        const found = new RegExp(`--${token}:\\s*(#[0-9a-f]{6})`).exec(body);
        assert.ok(found !== null, `a palette has no --${token}`);
        return String(found?.[1]);
      };
      const paper = ink("page-bg");
      const placeholder = contrast(ink("page-placeholder"), paper);
      const said = `${placeholder.toFixed(2)}:1 on ${paper}`;

      if (eink) {
        assert.ok(placeholder >= 4.5, `the e-ink placeholder stands at ${said}, under the 4.5:1 floor`);
      } else {
        assert.ok(placeholder >= 3.5, `a placeholder stands at ${said}, under the 3.5:1 floor`);
        // At the old 4.6:1 it read as the field's content beside buttons
        // without frames.
        assert.ok(placeholder <= 4, `a placeholder stands at ${said}, dark enough to read as a typed value`);
      }
      // Paler than the prose beside it, or it reads as a value somebody
      // typed rather than as the hint it is.
      assert.ok(placeholder < contrast(ink("page-muted"), paper), `a placeholder is no paler than the muted ink (${said})`);
      // And half a step or more darker than a label that cannot be pressed,
      // or the field reads as switched off.
      assert.ok(
        placeholder >= contrast(ink("page-disabled"), paper) + 0.5,
        `a placeholder is too near the disabled ink (${said})`,
      );
    }
  });

  it("says it in one place, and says the opacity Firefox would dim it with", async () => {
    const css = await source("assets/page.css");
    const rule = css.slice(css.indexOf("\n::placeholder {"), css.indexOf("\n}\n", css.indexOf("\n::placeholder {")));
    assert.match(rule, /color: var\(--page-placeholder\)/, "the placeholder wears somebody else's ink");
    // Firefox dims placeholders with opacity rather than colour, and would
    // dim this one below what was measured for it.
    assert.match(rule, /opacity: 1/, "the browser is left to dim it");
  });
});
