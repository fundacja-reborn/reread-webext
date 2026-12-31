import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { NOTE_MARK } from "../src/lib/book/notes.js";
import { bodyOf } from "./openings.js";

/** @param {string} path */
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

/**
 * The declarations of the rule that opens with the given selector list.
 *
 * @param {string} sheet
 * @param {string} selectors as written, up to the opening brace
 * @returns {string}
 */
function ruleOf(sheet, selectors) {
  const at = sheet.indexOf(`${selectors} {`);
  if (at === -1) return "";
  return sheet.slice(at + selectors.length, sheet.indexOf("}", at) + 1);
}

describe("footnote marks in the reader (D349)", () => {
  it("raises a mark in the stylesheet, with or without its note", async () => {
    // A publisher that lifts its marks with its own stylesheet (Standard
    // Ebooks) and a Markdown footnote both arrive as a bare anchor: at full
    // size on the line the number read as a misprint, "teeth.24".
    const sheet = await read("../src/reader/reader.css");
    const rule = ruleOf(sheet, "#content a[data-note],\n#content a[data-note-mark]");
    assert.ok(rule.length > 0, "reader.css no longer has the rule that raises a footnote mark");
    assert.match(rule, /font-size:\s*0\.75em;/);
    assert.match(rule, /vertical-align:\s*super;/);
    // Without this a raised mark pushes its line apart from the others.
    assert.match(rule, /line-height:\s*0;/);
  });

  it("leaves a mark the book raised as the book made it", async () => {
    const sheet = await read("../src/reader/reader.css");
    const rule = ruleOf(
      sheet,
      [
        "#content sup a[data-note],",
        "#content sup a[data-note-mark],",
        "#content a[data-note]:has(sup),",
        "#content a[data-note-mark]:has(sup)",
      ].join("\n"),
    );
    assert.ok(rule.length > 0, "reader.css no longer steps aside for a mark inside a <sup>");
    assert.match(rule, /vertical-align:\s*baseline;/);
    assert.match(rule, /font-size:\s*inherit;/);
    assert.match(rule, /line-height:\s*inherit;/);
  });

  it("names the bare marks after each render by what they are glued to", async () => {
    const reader = await read("../src/reader/reader.js");
    const body = bodyOf(reader, "applyNoteMarks");
    assert.ok(
      body.includes('querySelectorAll("a:not([href]):not([data-note])")'),
      "applyNoteMarks no longer looks at the anchors that came without a note",
    );
    assert.ok(
      body.includes('isBareNoteMark(anchor.textContent ?? "", textBefore(anchor))'),
      "the bare marks are no longer told from page numbers by what stands before them",
    );
    assert.ok(body.includes('setAttribute("data-note-mark", "")'));
    // A bare mark has no note to open: the role and the tab stop stay with
    // the marks that do.
    assert.equal(body.split('"tabindex"').length - 1, 1);
    assert.equal(body.split('"role"').length - 1, 1);
  });

  it("is named the same in the highlighter, which never ends a stroke on one", async () => {
    // The content script spells the selector out for itself, so it does
    // not carry the import's rules to every page: the two spellings are
    // held together here.
    const select = await read("../src/content/select.js");
    assert.equal(NOTE_MARK, "a[data-note], a[data-note-mark]");
    assert.ok(
      select.includes(`const NOTE_MARK = "${NOTE_MARK}";`),
      "select.js no longer knows both kinds of footnote mark",
    );
    assert.ok(!select.includes('from "../lib/book/notes.js"'), "select.js now imports the book's note rules");
    assert.ok(bodyOf(select, "onNoteMark").includes("inNoteMarkAt(word.geo, token.start)"));
    assert.ok(bodyOf(select, "inNoteMarkAt").includes("closest(NOTE_MARK)"));

    const stroke = bodyOf(select, "inkRange");
    // The end steps back to the word the mark is glued to, the start steps
    // on to the word after it, and the stroke is built from the stepped words.
    assert.ok(stroke.includes("const tail = offNoteMark(later, -1);"), "the end of a stroke no longer steps off a mark");
    assert.ok(stroke.includes("offNoteMark(earlier, 1)"), "the start of a stroke no longer steps off a mark");
    assert.ok(stroke.includes("head.geo.tokens[head.index]") && stroke.includes("tail.geo.tokens[tail.index]"));
    // A stroke of the mark alone is the word before it, not an empty range
    // turned inside out.
    assert.ok(stroke.includes("earlier.geo === later.geo && earlier.index === later.index ? tail"));
    assert.ok(stroke.includes("stepped.index > tail.index ? tail : stepped"));
  });

  it("does not follow the glued punctuation into a mark written in brackets (D353)", async () => {
    // "Abbey.[8]": the full stop is the sentence's, the bracket is the
    // mark's. The rule itself is held in `words.test.js`; this is where the
    // highlighter hands it the question.
    const select = await read("../src/content/select.js");
    const stroke = bodyOf(select, "inkRange");
    assert.ok(
      stroke.includes("gluedEnd(tail.geo.text, tailToken.end, (at) => inNoteMarkAt(tail.geo, at))"),
      "the end of a stroke takes the punctuation of a mark again",
    );
    assert.ok(
      stroke.includes("gluedStart(head.geo.text, headToken.start, (at) => inNoteMarkAt(head.geo, at))"),
      "the start of a stroke takes the punctuation of a mark again",
    );
  });

  it("is promised in the user guide", async () => {
    const guide = await read("../docs/GUIDE.md");
    assert.ok(
      guide.includes("A footnote's number is raised above the line"),
      "the guide no longer says that a footnote's number is raised",
    );
  });
});
