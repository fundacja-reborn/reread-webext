import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * The popup after the interface refresh (D345): its three toggles drawn as
 * switches on the same `input`, the panel wider by what a switch has over a
 * tick box, and the fresh-install row in a notice's dress.
 *
 * Measured in Chrome: every row as tall as on `main` in all six languages
 * at the new width; at the old one a row or two stood a line taller in
 * German, French and Ukrainian. These are the rules behind that.
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

const sheet = file("popup/popup.css").replace(/\/\*[\s\S]*?\*\//g, "");
const markup = file("popup/index.html").replace(/<!--[\s\S]*?-->/g, "");

/** The three rows' inputs, with what follows the word `input` in each selector. */
const inputs = (/** @type {string} */ tail) => [".popup-site", ".popup-reader-only", ".popup-no-translation"].map((row) => `${row} input${tail}`).join(",\n");

/**
 * @param {string} selector the whole selector list, as written
 * @returns {string}
 */
function bodyOf(selector) {
  const at = sheet.indexOf(`\n${selector} {`);
  assert.notEqual(at, -1, `no rule for ${selector.replace(/\n/g, " ")}`);
  return sheet.slice(at, sheet.indexOf("}", at));
}

describe("the popup's three switches (D345)", () => {
  it("are the same inputs as before, named as switches", () => {
    const boxes = [...markup.matchAll(/<input\b[^>]*>/g)].map((match) => match[0].replace(/\s+/g, " "));
    assert.equal(boxes.length, 3, "the popup holds another input, which the switch rules do not dress");
    for (const box of boxes) {
      assert.match(box, /type="checkbox" role="switch" id="(site-toggle|reader-only|no-translation)"/, `not a switch: ${box}`);
    }
  });

  it("are drawn as a track and a knob, with no box of their own to draw the knob", () => {
    const off = bodyOf(inputs(""));
    assert.match(off, /-webkit-appearance: none;\s*appearance: none;/, "the browser's tick box is still drawn");
    assert.match(off, /flex: none;/, "a wrapped label squeezes the switch");
    assert.match(off, /width: 2\.5rem;\s*height: 1\.5rem;\s*margin: 0;/);
    // A field's edge: the boundary of a control against the paper (3:1).
    assert.match(off, /border: 1px solid var\(--ui-edge\);\s*border-radius: 999px;/, "the track has no edge to be told from the paper by");
    assert.match(off, /--switch-knob: var\(--page-muted\);/);
    assert.match(off, /background: var\(--ui-fill\) radial-gradient\(circle closest-side, var\(--switch-knob\) 96%, transparent\) no-repeat 3px 50% \/ 1rem 1rem;/, "the knob is not one painted circle at the track's near end");
    // The knob is a background because a pseudo-element on an input is not
    // every engine's to draw; and nothing eases, as nothing in the popup does.
    assert.doesNotMatch(sheet, /input[^{]*::(before|after)/, "the knob is a box of its own");
    assert.doesNotMatch(sheet, /transition|animation/, "the popup eases something, with no rule to stop it for reduced motion");
  });

  it("say on with the text's ink and the knob's side, and never with the accent", () => {
    const on = bodyOf(inputs(":checked"));
    assert.match(on, /--switch-knob: var\(--ui-primary-fg\);\s*border-color: var\(--ui-primary-bg\);\s*background-color: var\(--ui-primary-bg\);\s*background-position: calc\(100% - 3px\) 50%;/, "on is not the ink track with the knob at the far end");
    assert.doesNotMatch(on, /--page-accent/, "a switch wears the accent, which on this page means start here");
  });

  it("wait in a disabled control's ink, and give way to the browser's box under a forced palette", () => {
    assert.match(bodyOf(inputs(":disabled")), /--switch-knob: var\(--page-disabled\);\s*border-color: var\(--page-disabled\);\s*cursor: default;/);
    assert.match(bodyOf(inputs(":disabled:checked")), /background-color: var\(--page-disabled\);/, "a switch that is on and waiting looks ready");
    // A forced palette paints over backgrounds, and the knob is one.
    assert.match(sheet, /@media \(forced-colors: active\) \{\s*\.popup-site input,\s*\.popup-reader-only input,\s*\.popup-no-translation input \{\s*all: revert;\s*flex: none;\s*margin: 0;/, "the switch is drawn under a forced palette, where its knob is painted over");
  });

  it("stand in a panel wider by what they have over a tick box", () => {
    // 19rem until D345. At that width the switches took 27px from their
    // labels and a row or two grew by a line in three languages.
    assert.match(sheet, /\nbody \{\s*width: 20\.75rem;/, "the panel's width changed, and the rows' line counts were measured at 20.75rem");
  });
});

describe("the popup's fresh-install row (D345)", () => {
  it("wears a notice's dress, drawn inside the row and clear of its lines", () => {
    const row = bodyOf(".popup-setup");
    assert.match(row, /position: relative;\s*isolation: isolate;/, "the wash has no stacking context to stand behind the words in");
    // The words in the text's ink: amber on the light paper was 3.6:1.
    assert.match(row, /color: var\(--page-fg\);/, "the words are back in the accent");
    const wash = bodyOf(".popup-setup::before");
    assert.match(wash, /z-index: -1;\s*inset: 6px 0;/, "the wash meets the rows' lines");
    assert.match(wash, /border-left: 3px solid var\(--page-accent\);\s*border-radius: 0 var\(--ui-radius-m\) var\(--ui-radius-m\) 0;\s*background: color-mix\(in srgb, var\(--page-accent\) 10%, transparent\);/, "not the notices' bar and wash");
    assert.match(bodyOf(':root[data-reader-theme="eink"] .popup-setup::before'), /border-top-color: var\(--page-line\);/, "the box has no edge on e-ink, where a tenth of black is nothing");
    // The rows' hover turns a row's words amber; this row keeps its ink.
    const hover = sheet.indexOf("\n.popup-setup:hover {");
    assert.ok(hover > sheet.indexOf("\n.popup-action:hover {"), "the rows' hover is written after this row's, and wins");
    assert.match(bodyOf(".popup-setup:hover"), /color: var\(--page-fg\);/);
  });
});

describe("the settings page's card radius", () => {
  it("is the shared radius by its own name", () => {
    const settings = file("options/options.css");
    assert.match(settings, /--settings-card-radius: var\(--ui-radius-m\);/, "the card's radius is a number of its own again");
    assert.match(file("assets/page.css"), /--ui-radius-m: 8px;/, "the shared radius is no longer the 8px the cards had");
  });
});
