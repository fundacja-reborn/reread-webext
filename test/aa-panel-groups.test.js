import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * A row of choices in the Aa panel is one control (D343): one fill behind
 * all of its choices, the one that is on lit inside it. The reader's panel
 * and the saved phrases' wear it alike - one dress in two homes.
 *
 * What is held here is what came apart while it was being written, or
 * would come apart quietly: the group's rules must weigh less than the
 * rule that lights the chosen one and stand before it; the row gives up
 * the group's padding, so the panel does not grow; e-ink is left alone;
 * and no `:has()` stands inside another - a selector the browser drops
 * without a word (the steppers' rows fell out of the row's rule that way
 * and stood 4px taller, measured in Chrome).
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** @param {string} css */
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const HOMES = /** @type {const} */ ([
  { what: "the reader's panel", css: bare(file("src/reader/reader.css")), choices: ".reader-choices", row: ".reader-setting", exclusive: '[id$="-choices"]:not(#marker-color-choices)' },
  { what: "the saved phrases' panel", css: bare(file("src/vocab/vocab.css")), choices: ".page-choices", row: ".page-setting", exclusive: '[id$="-choices"]' },
]);

const GLASS = ':root:where(:not([data-reader-theme="eink"]))';

describe("a row of choices in the Aa panel (D343)", () => {
  it("is one control: a fill behind its choices, and nothing filled inside but the one that is on", () => {
    for (const { what, css, choices, exclusive } of HOMES) {
      const group = `${GLASS} ${choices}:where(${exclusive}, :has(> output))`;
      const at = css.indexOf(`${group} {`);
      assert.notEqual(at, -1, `${what} has no group rule`);
      const dress = css.slice(at, css.indexOf("}", at));
      assert.match(dress, /gap: 0\.7rem 2px;\s*width: fit-content;\s*max-width: 100%;\s*padding: 2px;/, what);
      assert.match(dress, /border-radius: calc\(var\(--ui-radius-m\) \+ 2px\);\s*background: var\(--ui-fill\);/, what);
      assert.ok(css.includes(`${group} button {\n  background: none;\n}`), `${what}: a choice keeps a fill of its own`);
      assert.ok(css.includes(`${group} button:where(:hover:not(:disabled)) {\n  background: var(--ui-fill-hover);\n}`), `${what}: no wash under the pointer`);

      // The rule that lights the chosen one comes after, at the same weight
      // or more, so it has the last word over `background: none`.
      const lit = css.indexOf(`\n${choices} button[aria-pressed="true"] {`);
      assert.ok(lit > at, `${what}: the group's rules stand after the rule that lights the chosen choice`);
      assert.match(css.slice(lit, css.indexOf("}", lit)), /background: var\(--page-pressed-bg\);/, what);
    }
  });

  it("takes the group's padding out of the row's own, so the panel does not grow", () => {
    for (const { what, css, choices, row, exclusive } of HOMES) {
      const rule = `${GLASS} ${row}:where(:has(> ${choices}${exclusive}), :has(> ${choices} > output)) {\n  padding-block: calc(0.35rem - 2px);\n}`;
      assert.ok(css.includes(rule), `${what}: the row keeps its whole padding round a padded group`);
      assert.match(css, new RegExp(String.raw`\n${row.replace(".", "\\.")} \{[^}]*padding: 0\.35rem 0;`), `${what}: the row's own padding changed, and the group's share of it did not`);
    }
  });

  it("is left alone on e-ink, where there is no fill to stand in", () => {
    for (const { what, css, choices } of HOMES) {
      const rules = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((match) => String(match[1]).trim()).filter((selector) => selector.includes(`${choices}:where(`) || selector.includes(":where(:has(>"));
      assert.ok(rules.length >= 4, `${what}: only ${rules.length} group rules found`);
      for (const selector of rules) assert.ok(selector.startsWith(GLASS), `${what}: ${selector} reaches the e-ink theme`);
    }
  });

  it("writes no :has() inside another, in any sheet", () => {
    for (const path of ["assets/page.css", "reader/reader.css", "vocab/vocab.css", "popup/popup.css", "options/options.css"]) {
      const css = bare(file(`src/${path}`));
      let from = css.indexOf(":has(");
      while (from !== -1) {
        let depth = 0;
        let at = from + 4;
        for (; at < css.length; at += 1) {
          if (css[at] === "(") depth += 1;
          if (css[at] === ")") {
            depth -= 1;
            if (depth === 0) break;
          }
        }
        const inside = css.slice(from + 5, at);
        assert.ok(!inside.includes(":has("), `${path}: a :has() inside :has(${inside.slice(0, 60)}...)`);
        from = css.indexOf(":has(", from + 5);
      }
    }
  });
});
