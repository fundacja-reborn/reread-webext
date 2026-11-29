import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { freshTitle, pageHeadings } from "../src/lib/reader/page-title.js";
import { bodyOf } from "./openings.js";

/**
 * The extractor's title checked against the page (D309). The cases are
 * Michał's report (tovejansson.com, a site that moves between its pages
 * without loading them and leaves the front page's `og:title` behind) and
 * what a run over 147 saved pages of earlier extraction work found: the rule
 * changed four titles - two Ars Technica articles whose metadata title is
 * cut with an ellipsis, two Spiegel articles whose `og:title` is another
 * headline than the one on the page - and nothing else.
 */

/**
 * A parsed page as far as `pageHeadings` asks it.
 *
 * @param {string[]} texts
 * @returns {ParentNode}
 */
function pageWith(texts) {
  return /** @type {ParentNode} */ (
    /** @type {unknown} */ ({
      querySelectorAll: (/** @type {string} */ selector) => {
        assert.equal(selector, "h1");
        return texts.map((textContent) => ({ textContent }));
      },
    })
  );
}

describe("pageHeadings", () => {
  it("reads every h1's words, whitespace folded, and leaves the empty ones out", () => {
    assert.deepEqual(pageHeadings(pageWith(["  Signe Hammarsten\n   Jansson ", "", "  \n "])), ["Signe Hammarsten Jansson"]);
    assert.deepEqual(pageHeadings(pageWith([])), []);
  });
});

describe("freshTitle", () => {
  it("takes the page's heading over metadata left behind by the site's own navigation (Michał's report)", () => {
    assert.equal(
      freshTitle({
        found: "Tove Jansson • Tovejansson.com",
        tabTitle: "Signe Hammarsten Jansson • Tove Jansson's mother",
        headings: ["Signe Hammarsten Jansson"],
      }),
      "Signe Hammarsten Jansson",
    );
  });

  it("takes the whole heading over a metadata title cut with an ellipsis (Ars Technica)", () => {
    assert.equal(
      freshTitle({
        found: "Tesla workers balk at training Optimus humanoid robots as replacement…",
        tabTitle: "Tesla workers balk at training Optimus humanoid robots as replacements - Ars Technica",
        headings: ["Tesla workers balk at training Optimus humanoid robots as replacements"],
      }),
      "Tesla workers balk at training Optimus humanoid robots as replacements",
    );
  });

  it("leaves a metadata title that stands inside the tab's title - the cleaner of two that agree", () => {
    assert.equal(
      freshTitle({ found: "A story", tabTitle: "A story | The Site", headings: ["A story, at length"] }),
      "A story",
    );
    // The same, spelled with other quotes and dashes in the two places.
    assert.equal(
      freshTitle({
        found: "Tove’s mother – a story",
        tabTitle: "Tove's mother - a story | Site",
        headings: ["Something else entirely"],
      }),
      "Tove’s mother – a story",
    );
  });

  it("needs exactly one heading, and one the tab's title vouches for", () => {
    const stale = { found: "Front page • Site", tabTitle: "An article • Site" };
    assert.equal(freshTitle({ ...stale, headings: [] }), "Front page • Site");
    assert.equal(freshTitle({ ...stale, headings: ["An article", "Another"] }), "Front page • Site");
    // A heading the tab does not hold may be a logo or a section's name.
    assert.equal(freshTitle({ ...stale, headings: ["Site"] }), "Front page • Site");
    assert.equal(freshTitle({ ...stale, headings: ["Latest news"] }), "Front page • Site");
    assert.equal(freshTitle({ ...stale, headings: ["An article"] }), "An article");
  });

  it("leaves a metadata title that names the heading already", () => {
    assert.equal(
      freshTitle({ found: "An article: the long version", tabTitle: "An article • Site", headings: ["An article"] }),
      "An article: the long version",
    );
  });

  it("changes nothing where a witness is missing", () => {
    assert.equal(freshTitle({ found: "Title", tabTitle: "", headings: ["Other"] }), "Title");
    assert.equal(freshTitle({ found: "", tabTitle: "Other", headings: ["Other"] }), "");
  });
});

describe("the title check in the reader (D309)", () => {
  it("reads the heading off the first parse before Readability rewrites it, and checks the chosen article's title", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const extracting = bodyOf(script, "extractArticle");
    const parse = extracting.indexOf("const parsed = parsePage(page);");
    const read = extracting.indexOf("const headings = pageHeadings(parsed);");
    const whole = extracting.indexOf("const found = wholeArticle(page, parsed);");
    assert.ok(parse !== -1 && read > parse && whole > read, "the heading is not read before the extractor runs");
    assert.match(extracting, /found\.title = freshTitle\(\{ found: found\.title, tabTitle: page\.title, headings \}\);/);
    // The live render takes the checked title; the saved copy is written from what it shows.
    assert.match(bodyOf(script, "renderLive"), /const found = extractArticle\(page\);/);
  });
});
