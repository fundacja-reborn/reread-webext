import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { STYLE } from "../src/content/tooltip.js";
import { MAX_NOTE_LENGTH } from "../src/lib/reader/marks.js";

/**
 * The two marks this extension paints on a page it does not own - the underline
 * of a saved phrase and the wash under the phrase an open recall bubble is
 * about (D89) - and the tint gate on the bubble's dictionary lines. All three
 * are contracts between files that never import each other: a highlight name
 * lives once in `highlighter.js` and once in `highlight.css`, and a rename on
 * either side is not an error anywhere - the mark is simply, silently gone.
 * No browser runs in CI, so what can be held is the agreement itself.
 *
 * @param {string} path
 */
async function read(path) {
  return readFile(new URL(path, import.meta.url), "utf8");
}

describe("the marks on the page", () => {
  it("names the recall mark the same in the script and in the stylesheet", async () => {
    const script = await read("../src/content/highlighter.js");
    const sheet = await read("../src/content/highlight.css");

    // The underline's own names are the weights' (D130) and are held to this
    // same stylesheet in `test/underline.test.js`; this one is the mark under
    // the phrase an open bubble is about, which has no dial and one name.
    assert.ok(script.includes('"reread-active"'), 'highlighter.js no longer registers "reread-active"');
    assert.ok(
      sheet.includes("::highlight(reread-active)"),
      "highlight.css no longer styles ::highlight(reread-active)",
    );
  });

  it("washes the recalled phrase in the page's own ink, never in a colour of ours", async () => {
    const sheet = await read("../src/content/highlight.css");
    const start = sheet.indexOf("::highlight(reread-active)");
    const block = sheet.slice(sheet.indexOf("{", start) + 1, sheet.indexOf("}", start));

    // The same rule the underline lives by: a fixed colour has to be a
    // compromise between light pages and dark ones, and a compromise that
    // reads everywhere is loud somewhere. `currentColor` answers per page.
    assert.match(
      block,
      /background-color:\s*color-mix\(in srgb, currentColor \d+%, transparent\)/,
      "the recall mark stopped being a wash of currentColor",
    );
  });

  it("keeps the dictionary rows' hover away from the touch tier, and paints no wash for it", () => {
    // Innermost rules only, which every `.lookup-line` rule is - the media
    // query wrapping the dark theme never matches this shape itself. The
    // comments go first: a comment about hovers is not a hover rule.
    let found = 0;
    const rules = STYLE.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!(selector ?? "").includes(".lookup-line") || !(selector ?? "").includes(":hover")) continue;
      found += 1;
      // Under a finger :hover is an emulation: it paints the line a scroll is
      // passing through and sticks after the finger lifts. The gate is the
      // gesture's own attribute, because the pointer media query answers
      // wrong on an e-ink tablet (D84). And the hover says nothing with a
      // wash (the fifth brief): the text underlines, a wash is one of the
      // 16 greys an e-ink panel rounds back to paper.
      assert.ok(
        (selector ?? "").includes('.bubble:not([data-pointer="coarse"])'),
        `a hover on a dictionary row is not gated to the mouse: "${(selector ?? "").trim()}"`,
      );
      assert.doesNotMatch(body ?? "", /background/, "a hover on a dictionary row paints a wash");
    }
    assert.ok(found >= 1, "the hover rule went missing");
    assert.doesNotMatch(STYLE, /\.entry-sense|\.entry-label|\.entry-dict|\.entry \+ \.entry/, "the old dictionary section's dress is still there");
  });

  it("names the highlighter's strokes the same in the scripts and in reader.css", async () => {
    // The same contract one page over (D106): the wet stroke is registered in
    // select.js, the dried ones per colour in marks-view.js, and reader.css
    // dresses both - names again, agreed on by files that never import each
    // other, silently gone on any rename.
    const sheet = await read("../src/reader/reader.css");
    const gesture = await read("../src/content/select.js");
    const view = await read("../src/reader/marks-view.js");
    const rules = await read("../src/lib/reader/marks.js");

    assert.ok(gesture.includes('"reread-marker-draft"'), "select.js no longer registers the draft");
    assert.ok(
      sheet.includes("::highlight(reread-marker-draft)"),
      "reader.css no longer styles the draft stroke",
    );

    assert.ok(view.includes('"reread-marker-"'), "marks-view.js no longer prefixes colour names");
    for (const color of ["yellow", "green", "blue", "pink"]) {
      // Every colour the rules know is a registry name the stylesheet must
      // dress - a mark in an unstyled colour would paint invisibly.
      assert.ok(
        rules.includes(`"${color}"`),
        `lib/reader/marks.js no longer knows the colour "${color}"`,
      );
      assert.ok(
        sheet.includes(`::highlight(reread-marker-${color})`),
        `reader.css no longer styles ::highlight(reread-marker-${color})`,
      );
    }
  });

  it("stands a quote's acts in one line under the quote (D337)", async () => {
    // The list's row is one cell wide since D313, and a quote's row is that
    // row. Nothing told the acts so: they stayed a column and fell under the
    // quote, five 44px boxes tall. No test read the row, so a one-line quote
    // took most of a screen for a whole release.
    const sheet = await read("../src/reader/reader.css");
    const bare = sheet.replace(/\/\*[\s\S]*?\*\//g, "");
    /** @param {string} selector */
    const ruleOf = (selector) => {
      for (const match of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const members = String(match[1])
          .split(",")
          .map((member) => member.trim());
        if (members.includes(selector)) return String(match[2]);
      }
      return assert.fail(`reader.css has no rule for ${selector}`);
    };

    assert.match(
      ruleOf(".library-row"),
      /grid-template-columns:\s*minmax\(0, 1fr\);/,
      "the list's row is no longer one cell wide: the acts' line was laid out for one",
    );
    const acts = ruleOf(".marks-row-acts");
    assert.match(acts, /display:\s*flex;/);
    assert.doesNotMatch(acts, /flex-direction:\s*column/, "the acts are stacked again");
    assert.match(acts, /flex-wrap:\s*wrap;/, "an armed trash would widen a narrow row");
    assert.match(acts, /justify-content:\s*end;/, "the acts left the row's end");
    assert.match(ruleOf(".marks-act"), /min-height:\s*44px;/);
    // The note's act shares a class with the note's paragraph, and that
    // paragraph's margin stood the glyph under its neighbours in the line.
    assert.match(ruleOf(".marks-note"), /margin:\s*0\.7em 0 0;/, "the note's paragraph changed");
    assert.match(
      ruleOf(".marks-act.marks-note"),
      /margin:\s*0;[\s\S]*font-size:\s*inherit;/,
      "the note's act wears the note paragraph's margin and size again",
    );

    // The stripe stops where the acts' line starts, so the room the row
    // names has to be that line: 44px and the air on both sides of it.
    const air = /margin-block:\s*([\d.]+)rem ([\d.]+)rem;/.exec(acts);
    assert.ok(air, "the acts' line has no air of its own");
    const room = /--marks-acts-room:\s*calc\(44px \+ ([\d.]+)rem\);/.exec(ruleOf(".marks-row"));
    assert.ok(room, "the row no longer names the room its acts take");
    assert.equal(Number(room[1]), Number(air[1]) + Number(air[2]));
    assert.match(ruleOf(".marks-row::before"), /bottom:\s*var\(--marks-acts-room\);/);
  });

  it("holds the note box to the note cap (D118)", async () => {
    // The same agreement one layer up: the cap lives in lib/reader/marks.js,
    // the box in reader.html, and the two never import each other. A box
    // looser than the cap would take words the healer then cuts silently.
    const page = await read("../src/reader/reader.html");
    assert.ok(
      page.includes(`maxlength="${MAX_NOTE_LENGTH}"`),
      "reader.html's note box no longer wears MAX_NOTE_LENGTH as its maxlength",
    );
  });
});
