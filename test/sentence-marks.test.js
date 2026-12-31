import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { sentenceAround } from "../src/lib/sentence.js";
import { bodyOf } from "./openings.js";

// The sentence shown with a phrase, without the footnote numbers that stand
// in it (D354). A number stands in the text hard against the full stop -
// "upper and lower teeth.24 To act against one another" - so the two
// sentences were one to `sentenceAround`: the sentence translated behind
// "More", and the one kept with a saved phrase, ran across the full stop
// with "24" in the middle. The text the sentence is cut from now leaves the
// marks out, and only that text: the pieces everything else counts by are
// the same as before.
//
// The stand-ins are a block, its text nodes and its anchors - what
// `blockTextAround` walks - and a range that names two of the text nodes.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

class FakeElement {
  /**
   * @param {string} tagName
   * @param {Array<FakeElement | FakeText>} children
   * @param {string[]} [attributes] the names of the attributes it carries
   */
  constructor(tagName, children, attributes = []) {
    this.nodeType = 1;
    this.tagName = tagName;
    this.isContentEditable = false;
    this.attributes = new Set(attributes);
    /** @type {FakeElement | null} */
    this.parentElement = null;
    /** @type {FakeElement | FakeText | null} */
    this.firstChild = children[0] ?? null;
    /** @type {FakeElement | FakeText | null} */
    this.nextSibling = null;
    children.forEach((child, index) => {
      child.nextSibling = children[index + 1] ?? null;
      child.parentElement = this;
    });
  }

  /**
   * `closest` for a list of `tag[attribute]` selectors - all the rule asks.
   *
   * @param {string} selectors
   * @returns {FakeElement | null}
   */
  closest(selectors) {
    const wanted = selectors.split(",").map((selector) => {
      const parts = /^\s*([a-z]+)\[([a-z-]+)\]\s*$/.exec(selector);
      assert.ok(parts, `a selector this stand-in does not read: ${selector}`);
      return { tag: String(parts[1]).toUpperCase(), attribute: String(parts[2]) };
    });
    for (let at = /** @type {FakeElement | null} */ (this); at !== null; at = at.parentElement) {
      const here = at;
      if (wanted.some(({ tag, attribute }) => here.tagName === tag && here.attributes.has(attribute))) return here;
    }
    return null;
  }
}

class FakeText {
  /** @param {string} data */
  constructor(data) {
    this.nodeType = 3;
    this.data = data;
    /** @type {FakeElement | null} */
    this.parentElement = null;
    /** @type {FakeElement | FakeText | null} */
    this.nextSibling = null;
  }
}

/** @type {Record<string, unknown>} */
const saved = {};
const GLOBALS = ["Node", "HTMLElement", "document"];

/** @type {typeof import("../src/content/scan.js")} */
let scan;

before(async () => {
  for (const name of GLOBALS) saved[name] = Reflect.get(globalThis, name);
  Reflect.set(globalThis, "Node", { ELEMENT_NODE: 1, TEXT_NODE: 3 });
  Reflect.set(globalThis, "HTMLElement", FakeElement);
  Reflect.set(globalThis, "document", { body: null });
  scan = await import("../src/content/scan.js");
});

after(() => {
  for (const name of GLOBALS) {
    if (saved[name] === undefined) Reflect.deleteProperty(globalThis, name);
    else Reflect.set(globalThis, name, saved[name]);
  }
});

/** The reader's question, as `reading.js` asks it. */
const NOTE_MARK = "a[data-note], a[data-note-mark]";

/** @param {FakeText} node */
const inNoteMark = (node) => (node.parentElement?.closest(NOTE_MARK) ?? null) !== null;

/**
 * The sentence around a stretch of one text node, the way the bubble asks
 * for it.
 *
 * @param {FakeText} node
 * @param {string} phrase a stretch of that node's text
 * @param {((node: FakeText) => boolean) | null} unsaid
 * @returns {string | null}
 */
function sentenceOf(node, phrase, unsaid) {
  const at = node.data.indexOf(phrase);
  assert.ok(at !== -1, `"${phrase}" is not in the node`);
  const range = { startContainer: node, startOffset: at, endContainer: node, endOffset: at + phrase.length };
  const block = scan.blockTextAround(
    /** @type {Range} */ (/** @type {unknown} */ (range)),
    /** @type {((node: Text) => boolean) | null} */ (/** @type {unknown} */ (unsaid)),
  );
  assert.ok(block !== null, "the selection was not placed in its block");
  return sentenceAround(block.text, block.start, block.end);
}

describe("the sentence around a phrase and a footnote's number", () => {
  it("ends at the full stop the number stands against, for a phrase after it", () => {
    const first = new FakeText("We are made for cooperation, like the rows of the upper and lower teeth.");
    const second = new FakeText(" To act against one another then is contrary to nature.");
    new FakeElement("P", [first, new FakeElement("A", [new FakeText("24")], ["data-note-mark"]), second]);

    assert.equal(
      sentenceOf(second, "contrary", inNoteMark),
      "To act against one another then is contrary to nature.",
    );
    // What it was: one sentence across the full stop, the number in it.
    assert.equal(
      sentenceOf(second, "contrary", null),
      "We are made for cooperation, like the rows of the upper and lower teeth.24 To act against one another then is contrary to nature.",
    );
  });

  it("ends there for a phrase before it too, and the number is not in it", () => {
    const first = new FakeText("We are made for cooperation, like the rows of the upper and lower teeth.");
    const second = new FakeText(" To act against one another then is contrary to nature.");
    new FakeElement("P", [first, new FakeElement("A", [new FakeText("24")], ["data-note"]), second]);

    assert.equal(
      sentenceOf(first, "cooperation", inNoteMark),
      "We are made for cooperation, like the rows of the upper and lower teeth.",
    );
  });

  it("leaves no gap where a number stood in the middle of a sentence", () => {
    const first = new FakeText("He names the ruling faculty");
    const second = new FakeText(", and then the body, in that order.");
    new FakeElement("P", [first, new FakeElement("A", [new FakeElement("SUP", [new FakeText("3")])], ["data-note"]), second]);

    assert.equal(
      sentenceOf(second, "the body", inNoteMark),
      "He names the ruling faculty, and then the body, in that order.",
    );
  });

  it("leaves out the numbered reference of an article too, named the same way", () => {
    const first = new FakeText("Darwin published his theory in 1859.");
    const second = new FakeText(" It was received with interest.");
    new FakeElement("P", [
      first,
      new FakeElement("SUP", [new FakeElement("A", [new FakeText("[12]")], ["data-note-mark"])]),
      new FakeElement("SUP", [new FakeElement("A", [new FakeText("[13]")], ["data-note-mark"])]),
      second,
    ]);

    assert.equal(sentenceOf(first, "theory", inNoteMark), "Darwin published his theory in 1859.");
    assert.equal(sentenceOf(second, "interest", inNoteMark), "It was received with interest.");
  });

  it("keeps the phrase where it stands: the offsets are counted in the text without the marks", () => {
    const first = new FakeText("One clause");
    const second = new FakeText(" and a second word after it.");
    new FakeElement("P", [first, new FakeElement("A", [new FakeText("[104]")], ["data-note"]), second]);

    const at = second.data.indexOf("second");
    const range = { startContainer: second, startOffset: at, endContainer: second, endOffset: at + "second".length };
    const block = scan.blockTextAround(
      /** @type {Range} */ (/** @type {unknown} */ (range)),
      /** @type {(node: Text) => boolean} */ (/** @type {unknown} */ (inNoteMark)),
    );
    assert.equal(block?.text, "One clause and a second word after it.");
    assert.equal(block?.text.slice(block.start, block.end), "second");
  });

  it("says nothing about a selection that is the number itself", () => {
    const digits = new FakeText("24");
    new FakeElement("P", [
      new FakeText("The upper and lower teeth."),
      new FakeElement("A", [digits], ["data-note-mark"]),
      new FakeText(" To act against one another."),
    ]);
    assert.equal(sentenceOf(digits, "24", inNoteMark), null);
  });

  it("leaves an anchor nobody named in the sentence: a page number is text", () => {
    const first = new FakeText("See Marcus Aurelius, ");
    const second = new FakeText(" and elsewhere in the book.");
    new FakeElement("P", [first, new FakeElement("A", [new FakeText("24")]), second]);

    assert.equal(sentenceOf(second, "elsewhere", inNoteMark), "See Marcus Aurelius, 24 and elsewhere in the book.");
  });

  it("changes nothing where nobody asks: the text is the block's own", () => {
    const first = new FakeText("The upper and lower teeth.");
    const second = new FakeText(" To act against one another.");
    new FakeElement("P", [first, new FakeElement("A", [new FakeText("24")], ["data-note-mark"]), second]);

    const range = { startContainer: second, startOffset: 1, endContainer: second, endOffset: 3 };
    const block = scan.blockTextAround(/** @type {Range} */ (/** @type {unknown} */ (range)));
    assert.equal(block?.text, "The upper and lower teeth.24 To act against one another.");
    assert.equal(block?.text.slice(block.start, block.end), "To");
  });
});

describe("where the rule is wired (D354)", () => {
  const reading = readFileSync(join(ROOT, "src/content/reading.js"), "utf8");

  it("is asked in the reader alone: on somebody else's page the attribute is theirs", () => {
    assert.ok(
      bodyOf(reading, "contextOf").includes("blockTextAround(range, root === null ? null : inNoteMark)"),
      "the sentence is no longer cut from the text without the marks, or is so on every page",
    );
  });

  it("asks for the marks by the selector the highlighter goes by", () => {
    assert.match(reading, /import \{ NOTE_MARK, [^}]+\} from "\.\/select\.js";/);
    assert.ok(bodyOf(reading, "inNoteMark").includes("closest(NOTE_MARK)"));
    const select = readFileSync(join(ROOT, "src/content/select.js"), "utf8");
    assert.ok(select.includes(`export const NOTE_MARK = "${NOTE_MARK}";`));
  });

  it("is promised in the user guide", () => {
    const guide = readFileSync(join(ROOT, "docs/GUIDE.md"), "utf8");
    assert.ok(
      guide.includes("In the reader the sentence is shown without the numbers of footnotes and references that stand in it."),
    );
  });
});
