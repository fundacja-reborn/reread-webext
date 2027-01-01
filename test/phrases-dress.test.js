import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * The saved phrases page after the interface refresh (D344): the two
 * shelves as one control, a row's acts answering inside their own 44px box,
 * and one drawn mark before every fold's name.
 *
 * The geometry was measured in Chrome (row heights against `main` in six
 * languages at 360px, the drawn boxes 6px apart and 8px from the row's
 * line); these are the rules that would come apart quietly.
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

/** @param {string} css */
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const phrases = bare(file("vocab/vocab.css"));
const reader = bare(file("reader/reader.css"));
const page = bare(file("assets/page.css"));

/**
 * Every rule of the sheet, media queries opened: the selector and the
 * declarations of each.
 *
 * @param {string} css
 * @returns {{ selector: string, body: string }[]}
 */
function rules(css) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: String(match[1]).trim().replace(/\s+/g, " "),
    body: String(match[2]),
  }));
}

/**
 * The declarations of the first rule written for exactly this selector
 * list - the one outside the media queries, which stand after it.
 *
 * @param {string} css
 * @param {string} selector the whole selector list, as written
 */
function bodyOf(css, selector) {
  const found = rules(css).find((rule) => rule.selector === selector);
  assert.ok(found !== undefined, `no rule for ${selector}`);
  return found.body;
}

describe("the saved phrases' two shelves (D344)", () => {
  it("are one control: a fill behind both, the one in view lit inside it", () => {
    const group = bodyOf(phrases, ".phrase-segments");
    assert.match(group, /border-radius: calc\(var\(--ui-radius-m\) \+ 3px\);\s*background: var\(--ui-fill\);/, "the group has no fill of its own");
    const shelf = bodyOf(phrases, ".phrase-segments button");
    assert.match(shelf, /min-height: var\(--list-control\);/, "a shelf is not in the list controls' size (D382)");
    assert.match(shelf, /border-width: 3px;[\s\S]*background: none;/, "a shelf keeps a fill of its own inside the group's");
    assert.match(bodyOf(phrases, ".phrase-segments button:hover"), /background: var\(--ui-fill-hover\) padding-box;/, "the pointer's wash runs under the shelf's edge");
    // The lit shelf stops at its own transparent edge, so the group's fill
    // shows round it as a rim.
    assert.match(bodyOf(phrases, '.phrase-segments button[aria-pressed="true"]'), /background: var\(--page-pressed-bg\);\s*background-clip: padding-box;/, "the lit shelf fills the group to its edge");
  });

  it("keep two framed shelves on e-ink, and one line of labels on a phone", () => {
    assert.match(bodyOf(phrases, ':root[data-reader-theme="eink"] .phrase-segments button'), /border-width: 1px;/, "e-ink wears the 3px rim, which is a frame there");
    // Each grown from its own label: as equal halves the longer label
    // broke in French, Spanish and Ukrainian at 360px (64px of shelf).
    const phone = phrases.slice(phrases.indexOf("@media (max-width: 30rem) {\n  .phrase-segments button"));
    assert.match(phone.slice(0, phone.indexOf("}\n}")), /flex: 1 1 auto;\s*padding-inline: 0\.35rem;/, "the shelves are equal halves on a phone");
    // This sheet's breakpoints are in rem (test/vocab-row.test.js).
    assert.match(phrases, /@media \(min-width: 37\.5rem\) \{\s*\.phrase-segments \{\s*width: fit-content;\s*\}\s*\.phrase-segments button \{\s*flex: none;/, "the group's fill runs the whole line on a desktop");
  });
});

describe("a row's acts on the saved phrases page (D344)", () => {
  const ACT = ".phrase-actions > button.quiet";

  it("draw what they show inside the 44px box, clear of the next act and of the row's lines", () => {
    const press = bodyOf(phrases, ACT);
    assert.match(press, /position: relative;\s*isolation: isolate;/, "the drawn box has no stacking context to stand behind the label in");
    const box = bodyOf(phrases, `${ACT}::before`);
    assert.match(box, /content: "";\s*position: absolute;\s*z-index: -1;\s*inset: 6px 2px;/, "the box is not 6px from the lines and 2px from the sides");
    assert.match(box, /border: 1px solid transparent;\s*border-radius: var\(--ui-radius-s\);/, "the box has no edge for e-ink to draw");
  });

  it("hand every state to the drawn box, so nothing is painted on the whole press", () => {
    const own = bodyOf(phrases, [`${ACT}:hover`, `${ACT}:focus-visible`, `${ACT}[data-armed]`, `${ACT}[aria-busy="true"]`, `${ACT}[aria-pressed="true"]`].join(", "));
    assert.match(own, /border-color: transparent;\s*background: none;/, "a state still paints the whole 44px press");
    assert.match(bodyOf(phrases, `${ACT}:hover::before, ${ACT}:focus-visible::before`), /border-color: var\(--ui-outline\);\s*background: var\(--ui-fill-hover\);/, "no wash under the pointer");
    assert.match(bodyOf(phrases, `${ACT}:focus-visible`), /outline: none;/, "the keyboard's ring is on the whole press");
    assert.match(bodyOf(phrases, `${ACT}:focus-visible::before`), /outline: 2px solid var\(--page-accent\);\s*outline-offset: -2px;/, "the keyboard's ring is not on the drawn box, or stands outside it");
    // Every state the shared quiet dress paints has its twin on the box.
    for (const [state, paint] of /** @type {const} */ ([
      ["button.quiet-learned:hover", "var(--page-accent)"],
      ["button.quiet-unlearn:hover", "var(--page-accent)"],
      ["button.quiet-delete[data-armed]", "var(--page-accent)"],
      ['button.quiet-speak[aria-busy="true"]', "var(--page-fg)"],
      ['button.quiet-speak[aria-pressed="true"]', "var(--page-fg)"],
    ])) {
      const twin = rules(phrases).find((rule) => rule.selector.split(", ").includes(`.phrase-actions > ${state}::before`));
      assert.ok(twin !== undefined, `${state} has no rule for the drawn box`);
      assert.ok(twin.body.includes(`border-color: ${paint};`), `${state} draws its box in another colour`);
    }
  });

  it("keep a speaker that is speaking in ink under the pointer", () => {
    const speaking = rules(phrases).findIndex((rule) => rule.selector.includes('.phrase-actions > button.quiet-speak[aria-pressed="true"]:hover::before'));
    const hover = rules(phrases).findIndex((rule) => rule.selector === `${ACT}:hover::before, ${ACT}:focus-visible::before`);
    assert.ok(speaking > hover && hover !== -1, "the pointer's wash is written after the speaking speaker's ink, and wins");
  });
});

describe("the mark before a fold's name (D344-D346)", () => {
  const FOLDS = [":is(.fold-line, .phrase-sentence) > summary", ".lookup-group-label", ".lookup-about-label"];
  const NAMES = FOLDS.join(", ");
  const marks = FOLDS.map((name) => `${name}::before`).join(", ");
  const OPEN = ":is(.fold-line, .phrase-sentence)[open] > summary::before, details[open] > .lookup-group-label::before, details[open] > .lookup-about-label::before";
  const settings = bare(file("options/options.css"));

  it("is drawn on every fold of the extension's pages, in place of the browser's triangle", () => {
    assert.match(bodyOf(page, NAMES), /list-style: none;/, "the browser's triangle stays beside the drawn mark");
    assert.match(bodyOf(page, FOLDS.map((name) => `${name}::-webkit-details-marker`).join(", ")), /display: none;/, "WebKit's older marker stays beside the drawn mark");
    const mark = bodyOf(page, marks);
    assert.match(mark, /content: "";\s*display: inline-block;/, "the mark is not a box in the line");
    // Two still positions: never a turn an e-ink panel would smear.
    assert.doesNotMatch(`${mark}${bodyOf(page, OPEN)}`, /transition|animation/, "the mark eases its turn");
  });

  it("is a thin angle sized by the text it stands in", () => {
    const mark = bodyOf(page, marks);
    // Half an em square, turned: 0.71em from end to end, the capitals'
    // height - 8.8px beside a book's 12.5px name, 12.7px beside an 18px
    // sentence (looked at in Chrome beside each).
    assert.match(mark, /box-sizing: border-box;\s*width: 0\.5em;\s*height: 0\.5em;/, "the angle is not half an em square");
    assert.match(mark, /border: solid currentColor;\s*border-width: 0 max\(1\.5px, 0\.09em\) max\(1\.5px, 0\.09em\) 0;/, "its line is not the letters' weight in the line's own ink");
    assert.match(mark, /transform: translate\(-0\.107em, -0\.05em\) rotate\(-45deg\);/, "closed does not point at the name");
    assert.match(bodyOf(page, OPEN), /transform: translateY\(-0\.227em\) rotate\(45deg\);/, "open does not point down");
    // Nothing in px but the floor of its line: a mark in px would stand
    // still while the Aa panel grew the sentence beside it.
    assert.doesNotMatch(`${mark}${bodyOf(page, OPEN)}`.replace(/max\(1\.5px, 0\.09em\)/g, ""), /\dpx/, "a size of the mark stopped following its text");
    // No background: a forced palette paints over one, and borders keep
    // their ink there.
    assert.doesNotMatch(mark, /background|clip-path/, "the mark is a filled shape again");
    // A book's name is in capitals, whose middle stands higher.
    assert.match(bodyOf(page, ".lookup-group-label::before"), /transform: translate\(-0\.107em, -0\.105em\) rotate\(-45deg\);/, "the mark beside capitals stands at the lowercase letters' middle");
    assert.match(bodyOf(page, "details[open] > .lookup-group-label::before"), /transform: translateY\(-0\.282em\) rotate\(45deg\);/);
  });

  it("is the settings page's mark, number for number", () => {
    // One mark for one thing on every page of the extension. The
    // declarations that make the shape are read from the settings' sheet
    // and looked for here, so neither sheet can be tuned alone.
    const theirs = bodyOf(settings, "button.note-more[aria-expanded]::before, .show-all::before, .fold > summary::before");
    const mine = bodyOf(page, marks);
    for (const property of ["box-sizing", "width", "height", "margin-inline", "border", "border-width", "transform"]) {
      const said = new RegExp(`(?:^|\\s)${property}: ([^;]+);`).exec(theirs)?.[1];
      assert.ok(said !== undefined, `the settings' mark says no ${property}`);
      assert.ok(mine.includes(`${property}: ${said};`), `${property}: the settings say ${said}`);
    }
    const theirOpen = bodyOf(settings, 'button.note-more[aria-expanded="true"]::before, .show-all[aria-expanded="true"]::before, .fold[open] > summary::before');
    assert.equal(bodyOf(page, OPEN).trim(), theirOpen.trim(), "an open fold's mark is not the settings' open mark");
  });

  it("is the bubble's mark too, number for number", () => {
    // The dictionaries' shelf stands on the saved-phrases page and in the
    // bubble on a page (D347): one shelf, one mark. The bubble's sheet is a
    // string in tooltip.js with rules of its own, so the declarations are
    // read out of it and compared with this page's.
    const bubble = bare(file("content/tooltip.js"));
    /** @param {string} selector as the bubble's sheet writes it */
    const theirs = (selector) => {
      const at = bubble.indexOf(`${selector} {`);
      assert.notEqual(at, -1, `the bubble's sheet has no rule for ${selector}`);
      return bubble.slice(bubble.indexOf("{", at) + 1, bubble.indexOf("}", at)).replace(/\s+/g, " ").trim();
    };
    /** @param {string} css */
    const flat = (css) => css.replace(/\s+/g, " ").trim();
    const mine = flat(bodyOf(page, marks));
    assert.equal(theirs(".lookup-group-label::before,\n  .lookup-about-label::before"), mine, "the bubble's mark is not the pages'");
    assert.equal(theirs("details[open] > .lookup-group-label::before,\n  details[open] > .lookup-about-label::before"), flat(bodyOf(page, OPEN)), "the bubble's open mark is not the pages'");
    // Beside a book's name in capitals, closed and open.
    assert.equal(theirs("\n  .lookup-group-label::before"), flat(bodyOf(page, ".lookup-group-label::before")), "the bubble's mark beside capitals is not the pages'");
    assert.equal(theirs("\n  details[open] > .lookup-group-label::before"), flat(bodyOf(page, "details[open] > .lookup-group-label::before")), "the bubble's open mark beside capitals is not the pages'");
  });

  it("leaves no rule dressing the triangle that is gone", () => {
    for (const [name, css] of /** @type {const} */ ([["page.css", page], ["reader.css", reader], ["vocab.css", phrases]])) {
      const stale = rules(css).filter((rule) => /summary::marker|lookup-(group|about)-label::marker/.test(rule.selector));
      assert.deepEqual(stale.map((rule) => rule.selector), [], `${name} still dresses a fold's marker`);
      assert.doesNotMatch(css, /list-style-position: inside/, `${name} still places a marker that is not drawn`);
    }
  });
});

describe("reduced motion", () => {
  it("stops the drawn boxes too, on every page whose sheets ease one", () => {
    // `*` does not name `::before` or `::after`. The document's head (D341)
    // and a row's acts here ease a wash on a pseudo-element, and until D344
    // that wash kept easing for a reader who had asked motion to stop.
    const PAGES = /** @type {const} */ ([
      ["the reader", ["assets/page.css", "reader/reader.css"]],
      ["the saved phrases", ["assets/page.css", "vocab/vocab.css"]],
      ["the settings", ["assets/page.css", "options/options.css"]],
      ["the popup", ["popup/popup.css"]],
    ]);
    for (const [name, sheets] of PAGES) {
      const css = sheets.map((sheet) => bare(file(sheet))).join("\n");
      const eased = rules(css).filter((rule) => /::(before|after)/.test(rule.selector) && /transition:(?! none)/.test(rule.body));
      if (eased.length === 0) continue;
      const at = css.indexOf("@media (prefers-reduced-motion: reduce) {");
      assert.notEqual(at, -1, `${name}: ${eased[0]?.selector} eases, and nothing stops it`);
      assert.match(css.slice(at, at + 200), /\*,\s*\*::before,\s*\*::after \{\s*transition: none !important;/, `${name}: ${eased[0]?.selector} eases through reduced motion`);
    }
  });
});
