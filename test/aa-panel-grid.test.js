import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The Aa panel after the review of 2026-11-29 (D314): its rows on one grid,
// each room of the reader page showing the rows that change something in
// it, a press that reaches past the frame it aims at, and the underline's
// weights under a word. The same grid on the saved phrases page, whose
// panel wears the reader's dress. The geometry itself was measured in a
// browser; these are the rules that would come apart quietly.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} path */
const file = (path) => readFileSync(join(ROOT, path), "utf8");

/** @param {string} css */
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * The declarations of the first rule, outside any media query, whose
 * selector list holds `selector`.
 *
 * @param {string} css comments already taken out
 * @param {string} selector
 * @returns {string}
 */
function ruleOf(css, selector) {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const members = String(match[1])
      .split(",")
      .map((member) => member.trim());
    if (members.includes(selector)) return String(match[2]);
  }
  assert.fail(`no rule for ${selector}`);
}

const reader = bare(file("src/reader/reader.css"));
const phrases = bare(file("src/vocab/vocab.css"));
const page = file("src/reader/reader.html").replace(/<!--[\s\S]*?-->/g, "");

/** The two panels: the reader's and the saved phrases', one dress in two homes. */
const PANELS = /** @type {const} */ ([
  { what: "the reader's panel", css: reader, panel: ".reader-panel", row: ".reader-setting", name: ".reader-setting-name", choices: ".reader-choices" },
  { what: "the saved phrases' panel", css: phrases, panel: ".page-panel", row: ".page-setting", name: ".page-setting-name", choices: ".page-choices" },
]);

describe("the rows of the Aa panel", () => {
  it("stand on one grid: the names in a column of their own width, every row's controls from one edge", () => {
    for (const { what, css, panel, row, name } of PANELS) {
      // The panel may be dressed in more than one rule; the grid is one of them.
      const grid = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
        (match) => String(match[1]).trim() === panel && /display: grid/.test(String(match[2])),
      );
      assert.ok(grid !== undefined, `${what} is not a grid`);
      assert.match(String(grid[2]), /grid-template-columns: max-content minmax\(0, 1fr\);/, what);
      const rule = ruleOf(css, row);
      assert.match(rule, /display: grid;/, what);
      assert.match(rule, /grid-column: 1 \/ -1;/, what);
      assert.match(rule, /grid-template-columns: subgrid;/, `${what}: a row keeps columns of its own`);
      // No name is held to a width any more, and none breaks on a wide screen.
      const named = ruleOf(css, name);
      assert.doesNotMatch(named, /flex:|width:/, `${what}: a name is held to a width`);
      assert.match(named, /white-space: nowrap/, what);
    }
  });

  it("let the names' column give way under a phone's width, in both panels alike", () => {
    for (const { what, css, panel, name } of PANELS) {
      const narrow = new RegExp(
        String.raw`@media \(max-width: 30rem\) \{\s*${panel.replace(".", "\\.")} \{\s*grid-template-columns: fit-content\(5rem\) minmax\(0, 1fr\);\s*column-gap: 0\.5rem;\s*\}\s*${name.replace(".", "\\.")} \{\s*white-space: normal;\s*\}\s*\}`,
      );
      assert.match(css, narrow, what);
    }
  });

  it("fit the five papers on a phone's one line, in both panels alike (D384)", () => {
    for (const { what, css, choices } of PANELS) {
      const fit = `@media (max-width: 30rem) {\n  :root:where(:not([data-reader-theme="eink"])) ${choices}:where(#theme-choices) button {\n    padding-inline: clamp(0.2rem, 0.2rem + (100vw - 360px) / 10, 0.6rem);\n  }\n}`;
      assert.ok(css.includes(fit), what);
      // After the fused group's own rules, which are as heavy.
      assert.ok(css.indexOf(fit) > css.indexOf(`${choices} button::after`), what);
    }
  });

  it("keep the reader's foot strip across both columns", () => {
    assert.match(ruleOf(reader, ".panel-more"), /grid-column: 1 \/ -1;/);
  });
});

describe("a press on the panel's buttons", () => {
  it("reaches the row's own edges, and a finger's width across a narrow button", () => {
    for (const { what, css, row, choices } of PANELS) {
      const button = ruleOf(css, `${choices} button`);
      assert.match(button, /position: relative;/, `${what}: the reach has nothing to stand on`);
      const reach = ruleOf(css, `${choices} button::after`);
      assert.match(reach, /content: "";/, what);
      assert.match(reach, /position: absolute;/, what);
      // Up and down by the row's own padding - exactly, so two rows' reaches
      // meet and never overlap - and sideways only where the button is
      // narrower than 44px.
      const padding = /padding: ([\d.]+rem) 0;/.exec(ruleOf(css, row))?.[1];
      assert.ok(padding !== undefined, `${what}: the row's padding`);
      assert.match(reach, new RegExp(String.raw`inset: -${padding} min\(0px, calc\(\(100% - 44px\) \/ 2\)\);`), what);
    }
  });

  it("stops short of the line above where a row's controls wrap, and of the swatch beside", () => {
    for (const { what, css, row, choices } of PANELS) {
      const padding = Number(/padding: ([\d.]+)rem 0;/.exec(ruleOf(css, row))?.[1]);
      const gap = /gap: ([\d.]+)rem ([\d.]+)rem;/.exec(ruleOf(css, choices));
      assert.ok(gap !== null, `${what}: the controls' gap`);
      assert.match(ruleOf(css, choices), /flex-wrap: wrap;/, what);
      assert.ok(Number(gap[1]) >= 2 * padding, `${what}: two wrapped lines' reaches overlap`);
    }
    // The inks are 29px frames reaching 44px across: their centres must stand
    // at least that far apart. 1.5em of ink at the panel's 0.85rem, 0.2rem of
    // padding each side, a pixel of frame each side.
    const frame = 1.5 * 0.85 * 16 + 2 * 0.2 * 16 + 2;
    const between = Number(/column-gap: ([\d.]+)rem;/.exec(ruleOf(reader, "#marker-color-choices"))?.[1]) * 16;
    assert.ok(frame + between >= 44, `the inks' reaches overlap: ${frame} + ${between}`);
  });
});

describe("the rows each room of the reader page shows", () => {
  it("are marked in the page: three for every room, three more for the quotes", () => {
    /** @type {Record<string, string | null>} */
    const scopes = {};
    for (const match of page.matchAll(/<div class="reader-setting"([^>]*)>\s*<(?:span|label) class="reader-setting-name"[^>]*data-i18n="([a-z_]+)"/g)) {
      scopes[String(match[2])] = /data-scope="([a-z]+)"/.exec(String(match[1]))?.[1] ?? null;
    }
    assert.equal(Object.keys(scopes).length, 16, "a row of the panel was not read");
    // The pair's row (D324) is about the text being read: over a document alone.
    assert.equal(scopes["language_pair"], null, "the pair's row is shown away from a document");
    // The Pictures row (D318) changes a document's text and nothing else.
    assert.equal(scopes["reader_pictures"], null, "the Pictures row is shown where no picture stands");
    assert.deepEqual(
      Object.entries(scopes)
        .filter(([, scope]) => scope === "page")
        .map(([key]) => key),
      ["reader_theme", "reader_font", "reader_size"],
    );
    assert.deepEqual(
      Object.entries(scopes)
        .filter(([, scope]) => scope === "quotes")
        .map(([key]) => key),
      ["reader_underline", "reader_voice", "reader_speed"],
    );
  });

  it("are taken out whole where they change nothing: the list keeps three, the highlights six, a document all", () => {
    const hidden = ruleOf(reader, 'body.reader[data-view="list"] .reader-setting:not([data-scope="page"])');
    assert.match(hidden, /display: none;/);
    assert.equal(hidden, ruleOf(reader, 'body.reader[data-view="marks"] .reader-setting:not([data-scope])'));
    // No rule hides a row over a document.
    assert.doesNotMatch(reader, /\[data-view="doc"\][^{]*\.reader-setting/);
    // The views are the three the script names.
    const script = file("src/reader/reader.js");
    for (const view of ["list", "marks", "doc"]) assert.ok(script.includes(`enterView("${view}")`), `no view called ${view}`);
  });

  it("is promised in the user guide", () => {
    assert.match(
      file("docs/GUIDE.md"),
      /On the reading list it shows \*\*Theme\*\*, \*\*Type\*\* and \*\*Size\*\*; on the Highlights page it also shows \*\*Underline\*\*, \*\*Voice\*\* and its speed\./,
    );
  });
});

describe("the underline's three weights", () => {
  it("are each drawn under a word, in a frame as tall as the word buttons'", () => {
    const samples = [...page.matchAll(/<span class="underline-swatch" data-swatch="(fine|medium|strong)" aria-hidden="true" data-i18n="reader_underline_sample">([^<]+)<\/span>/g)];
    assert.deepEqual(
      samples.map((match) => match[1]),
      ["fine", "medium", "strong"],
    );
    const swatch = ruleOf(reader, ".underline-swatch");
    assert.match(swatch, /border-bottom-style: dotted;/);
    assert.doesNotMatch(swatch, /width:/, "the swatch is still a bare line of a set width");
    // The word buttons: a line of the panel's text, their padding, their frame.
    const word = ruleOf(reader, ".reader-choices button");
    assert.match(word, /padding: 0\.2rem 0\.6rem;/);
    assert.match(word, /font-size: 0\.85rem;/);
    assert.match(ruleOf(reader, "#underline-choices button"), /min-height: calc\(0\.85rem \* 1\.5 \+ 0\.4rem \+ 2px\);/);
  });

  it("have a word to stand under in every language, never read aloud", () => {
    for (const code of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(file(`src/_locales/${code}/messages.json`));
      const sample = String(catalogue["reader_underline_sample"]?.message ?? "");
      assert.equal(Array.from(sample).length, 3, `${code}: the sample is not three letters`);
    }
    // The button's name is the weight; the word under the line is not said.
    for (const weight of ["fine", "medium", "strong"]) {
      assert.match(page, new RegExp(String.raw`<button type="button" data-underline="${weight}" aria-label="[A-Za-z]+" data-i18n-aria-label="underline_${weight}">\s*<span class="underline-swatch" data-swatch="${weight}" aria-hidden="true"`));
    }
  });
});
