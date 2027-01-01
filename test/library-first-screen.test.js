import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { bodyOf } from "./openings.js";

// The reading list's first screen on an e-ink reader (D315). A screenshot
// from a Boox Page after D313 measured the window at 463 by 616 CSS pixels:
// two whole rows under 351 pixels of furniture, a line of facts ending in a
// mark with nothing after it, and a title's last word alone on its second
// line. Three answers: the line with the box for the saved texts comes with
// the search, a row's facts are boxes that wrap whole, and a title's lines
// are balanced. The drawing was checked in a browser; these are the rules.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} path */
const file = (path) => readFileSync(join(ROOT, path), "utf8");

const page = file("src/reader/reader.html").replace(/<!--[\s\S]*?-->/g, "");
const script = file("src/reader/reader.js");
const bare = file("src/reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * The declarations of the first rule whose selector list holds `selector`.
 *
 * @param {string} selector
 * @returns {string}
 */
function ruleOf(selector) {
  for (const match of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const members = String(match[1])
      .split(",")
      .map((member) => member.trim());
    if (members.includes(selector)) return String(match[2]);
  }
  assert.fail(`no rule for ${selector}`);
}

describe("the line with the box for the saved texts", () => {
  it("is written into the page hidden, and holds the box", () => {
    assert.match(
      page,
      /<div class="search-line" id="library-search-options" hidden>\s*<label class="search-toggle">\s*<input type="checkbox" id="library-search-toggle" \/>/,
    );
  });

  it("is shown by the one rule, over the field's words, the box and the texts' results", () => {
    const show = bodyOf(script, "showSearchOptions");
    assert.match(
      show,
      /const standing = searchOptionsShown\(\{\s*entered: searchEntered,\s*query: libraryFilter\?\.value \?\? "",\s*texts: librarySearchToggle\?\.checked === true,\s*results: librarySearchShown\(\),\s*\}\);/,
    );
    // The line and the Search button come and go together (D382), and the
    // button is written into the page hidden, as the line is.
    assert.match(show, /librarySearchOptions\.hidden = !standing;/);
    assert.match(show, /librarySearchGo\.hidden = !standing;/);
    assert.match(page, /<button type="button" id="library-search-go" data-i18n="reader_search_go" disabled hidden>/);
    // Every road that moves the field's words, the box or the results ends
    // in the controls' refresh, which ends in the rule.
    assert.match(bodyOf(script, "updateSearchControls"), /showSearchOptions\(\);\s*\}$/);
  });

  it("comes when the field is entered - never while words are typed (D173)", () => {
    assert.match(
      script,
      /libraryFilter\?\.addEventListener\("focus", \(\) => \{\s*searchEntered = true;\s*showSearchOptions\(\);\s*\}\);/,
    );
    // Typing alone flips nothing the rule reads but the words themselves,
    // and by then the line stands: the field was entered to type in it.
    assert.doesNotMatch(script, /addEventListener\("input", \(\) => \{\s*searchEntered/);
  });

  it("is a visit's: a list opened from its top starts without it, a step back finds it as it was", () => {
    const show = bodyOf(script, "showLibrary");
    assert.match(show, /if \(visit\?\.keepPlace !== true\) searchEntered = false;/);
    // Decided before the place is set, so the rows stand where the kept
    // place says they do.
    const rule = show.indexOf("showSearchOptions();");
    const place = show.indexOf("scrollTo(0, place);");
    assert.ok(rule !== -1 && rule < place, "the line is decided after the list's place is set");
  });
});

describe("the facts on a row's line", () => {
  /** @type {unknown} */
  let before;

  /**
   * A document as far as `rowFacts` asks it: elements that hold a class,
   * their text and their children.
   */
  function fakeDocument() {
    return {
      createElement: (/** @type {string} */ tag) => {
        /** @type {{ tag: string, className: string, textContent: string, children: unknown[], append: (...nodes: unknown[]) => void }} */
        const element = {
          tag,
          className: "",
          textContent: "",
          children: [],
          append: (...nodes) => {
            element.children.push(...nodes);
          },
        };
        return element;
      },
    };
  }

  beforeEach(() => {
    before = /** @type {Record<string, unknown>} */ (globalThis)["document"];
    /** @type {Record<string, unknown>} */ (globalThis)["document"] = fakeDocument();
  });

  afterEach(() => {
    /** @type {Record<string, unknown>} */ (globalThis)["document"] = before;
  });

  it("are each a box of its own, in the order said, the empty ones left out", async () => {
    const { rowFacts } = await import("../src/reader/row-facts.js");
    const line = /** @type {any} */ (rowFacts(["wired.com", "", "29.11.2026", "about 4 min", ""]));
    assert.equal(line.className, "library-item-facts");
    assert.deepEqual(
      line.children.map((/** @type {any} */ fact) => [fact.tag, fact.className, fact.textContent]),
      [
        ["span", "library-item-fact", "wired.com"],
        ["span", "library-item-fact", "29.11.2026"],
        ["span", "library-item-fact", "about 4 min"],
      ],
    );
  });

  it("end with the place in the reading, a fact like the others in the text's own ink", async () => {
    const { rowFacts } = await import("../src/reader/row-facts.js");
    const line = /** @type {any} */ (rowFacts(["An Author", "about 4 min"], ["25% read"]));
    const last = line.children.at(-1);
    assert.equal(last.className, "library-item-fact library-item-progress");
    assert.equal(last.textContent, "25% read");
    assert.equal(line.children.length, 3);
    // A row with nothing but its place still says it.
    assert.equal(/** @type {any} */ (rowFacts(["", ""], ["7% read"])).children.length, 1);
  });

  it("hold no mark of their own: the stylesheet draws it in front of each, and clips a line's first", () => {
    const source = file("src/reader/row-facts.js").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(source, /DETAIL_JOIN|\\u00b7|0x00b7/, "the facts carry the mark as text");
    const facts = ruleOf(".library-item-facts");
    const fact = ruleOf(".library-item-fact");
    const mark = ruleOf(".library-item-fact::before");
    const width = /--fact-mark: ([\d.]+em);/.exec(facts)?.[1];
    assert.ok(width !== undefined, "the mark's box has no width of its own");
    // The facts move toward the line's start by exactly the mark's box, and
    // the line clips what stands before its edge.
    assert.match(facts, /margin-inline-start: calc\(-1 \* var\(--fact-mark\)\);/);
    assert.match(mark, /width: var\(--fact-mark\);/);
    assert.match(mark, /content: "\\00b7";/);
    assert.match(ruleOf(".library-item-detail:has(> .library-item-facts)"), /overflow: hidden;/);
    // A box that breaks whole, and inside itself only when it is longer
    // than the line.
    assert.match(fact, /display: inline-block;/);
    assert.match(fact, /max-width: 100%;/);
    // Its next lines start under its first word, clear of the clipped edge:
    // the mark's room is the fact's padding, and the mark is drawn into it
    // (D369; found in Chrome at 360 px - "Harrington" read "arrington").
    assert.match(fact, /box-sizing: border-box;/);
    assert.match(fact, /padding-inline-start: var\(--fact-mark\);/);
    assert.match(mark, /margin-inline-start: calc\(-1 \* var\(--fact-mark\)\);/);
    assert.doesNotMatch(fact, /white-space: nowrap/, "a fact longer than the line would be cut off");
  });

  it("stay plain text where the line is not the list's: a search result's row and a quote's", () => {
    assert.match(file("src/reader/library-search.js"), /\.join\(DETAIL_JOIN\);/);
    assert.match(bodyOf(script, "markRowElement"), /\.join\(DETAIL_JOIN\);/);
  });
});

describe("a title of more than one line", () => {
  it("is broken into lines of a like length", () => {
    assert.match(ruleOf(".library-open"), /text-wrap: balance;/);
  });
});

describe("the guide", () => {
  it("says when the box for the saved texts is shown", () => {
    assert.match(
      file("docs/GUIDE.md"),
      /The \*\*Search\*\* button and the box \*\*Search in the texts too\*\* are shown once you click or tap into the search box, and stay while a search is on screen/,
    );
  });
});
