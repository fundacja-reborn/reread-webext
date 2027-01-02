import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/** The one block of the reader's stylesheet that iOS alone reads, comments set aside. */
function iosBlock() {
  const css = readFileSync(new URL("../src/reader/reader.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const from = css.indexOf("@supports (-webkit-touch-callout: none) {");
  assert.ok(from >= 0, "the stylesheet has no block for iOS");
  return css.slice(from, css.indexOf("\n}\n", from));
}

describe("the article under a finger on iOS", () => {
  it("is deaf to it, so that a hold is the reader's own and not the system's", () => {
    assert.match(iosBlock(), /#article > \*,[^{]*\{[^}]*pointer-events: none;/);
  });

  it("gives back to links only what has an address: an unclosed <a> may hold a whole chapter (D403)", () => {
    const answering = /#article :is\(([^)]*)\) \{\s*pointer-events: auto;/.exec(iosBlock())?.[1];
    assert.ok(answering !== undefined, "nothing in the article answers a press");
    const names = answering.split(",").map((name) => name.trim());
    assert.ok(names.includes("a[href]"), "a live link no longer answers its press");
    assert.ok(!names.includes("a"), "an <a> without an address takes the finger away from the reader");
  });

  it("lays out an inline element that holds paragraphs as a block, so that the letter under the finger is found (D403)", () => {
    const rule = /#article\s+:is\(([^)]*)\):has\(([^)]*)\) \{\s*display: block;/.exec(iosBlock());
    assert.ok(rule !== null, "no rule for inline elements with blocks in them");
    const names = (/** @type {string | undefined} */ list) => (list ?? "").split(",").map((name) => name.trim());
    for (const name of ["a", "span", "b", "i"]) assert.ok(names(rule[1]).includes(name), `<${name}> around a paragraph stays inline`);
    for (const name of ["p", "div", "h2", "ul", "blockquote"]) assert.ok(names(rule[2]).includes(name));
  });
});
