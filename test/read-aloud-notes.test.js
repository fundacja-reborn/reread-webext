import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// A footnote's number is on the page and not in the voice (D351). The number
// stands in the sentence as text - "upper and lower teeth.24 To act against
// one another" - and the voice read it out: "teeth. twenty-four. To act".
// Worse, with the number hard against the full stop the two sentences were
// one utterance. The text the voice is given now has spaces where the mark
// stood, as many as the mark had characters, so nothing else moves: the
// sentence and the word being spoken are still painted where they stand.
//
// The stand-ins are the ones of `read-aloud-carry.test.js`, with two things
// added that this rule reads: a text node knows its parent, and an element
// answers `closest` for the two spellings of a mark.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The engine: what was handed over, in order. */
const engine = {
  /** @type {FakeUtterance[]} */
  spoken: [],
};

class FakeUtterance {
  /** @param {string} text */
  constructor(text) {
    this.text = text;
    this.lang = "";
    this.rate = 1;
    /** @type {unknown} */
    this.voice = null;
    /** @type {Map<string, Array<(event: object) => void>>} */
    this.listeners = new Map();
  }

  /**
   * @param {string} type
   * @param {(event: object) => void} listener
   */
  addEventListener(type, listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  /**
   * @param {string} type
   * @param {object} [event]
   */
  fire(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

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
   * `closest` for a list of `tag[attribute]` selectors - all this rule asks.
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

/** Timers the module sets, run by hand. */
/** @type {Array<(() => void) | null>} */
let timers = [];

/** Where the last range the module built starts and ends. */
/** @type {{ start: [unknown, number] | null, end: [unknown, number] | null }} */
let lastRange = { start: null, end: null };

/** @type {Record<string, unknown>} */
const saved = {};
const GLOBALS = ["speechSynthesis", "SpeechSynthesisUtterance", "Node", "HTMLElement", "document", "window"];

/** @type {typeof import("../src/reader/read-aloud.js")} */
let voice;

/** @type {{ article: FakeElement | null }} */
const page = { article: null };

before(async () => {
  for (const name of GLOBALS) saved[name] = Reflect.get(globalThis, name);
  Reflect.set(globalThis, "speechSynthesis", {
    speak: (/** @type {FakeUtterance} */ utterance) => engine.spoken.push(utterance),
    cancel() {},
    getVoices: () => [],
  });
  Reflect.set(globalThis, "SpeechSynthesisUtterance", FakeUtterance);
  Reflect.set(globalThis, "Node", { ELEMENT_NODE: 1, TEXT_NODE: 3 });
  Reflect.set(globalThis, "HTMLElement", FakeElement);
  Reflect.set(globalThis, "document", {
    createRange: () => {
      /** @type {typeof lastRange} */
      const range = { start: null, end: null };
      lastRange = range;
      return {
        setStart: (/** @type {unknown} */ node, /** @type {number} */ offset) => {
          range.start = [node, offset];
        },
        setEnd: (/** @type {unknown} */ node, /** @type {number} */ offset) => {
          range.end = [node, offset];
        },
        getBoundingClientRect: () => ({ top: 200, bottom: 220, width: 300, height: 20 }),
        getClientRects: () => [],
      };
    },
  });
  Reflect.set(globalThis, "window", {
    innerHeight: 800,
    scrollY: 0,
    scrollTo() {},
    setTimeout: (/** @type {() => void} */ run) => timers.push(run),
    clearTimeout: (/** @type {number} */ id) => {
      timers[id - 1] = null;
    },
  });

  voice = await import("../src/reader/read-aloud.js");
  voice.configureReading({
    article: () => /** @type {Element | null} */ (/** @type {unknown} */ (page.article)),
    fold: () => 60,
    onChange() {},
    onFail: () => assert.fail("the engine was said to have failed"),
    onNoVoice: () => assert.fail("no offline voice was said to be missing"),
    onFinished: () => false,
  });
});

after(() => {
  for (const name of GLOBALS) {
    if (saved[name] === undefined) Reflect.deleteProperty(globalThis, name);
    else Reflect.set(globalThis, name, saved[name]);
  }
});

beforeEach(() => {
  voice.forgetReading();
  engine.spoken.length = 0;
  timers = [];
  lastRange = { start: null, end: null };
});

/** What the engine was handed, trimmed the way a listener hears it. */
function heard() {
  return engine.spoken.map((utterance) => utterance.text.trim());
}

describe("a footnote's number and the voice", () => {
  it("is not read: the number of a note the import kept", () => {
    page.article = new FakeElement("ARTICLE", [
      new FakeElement("P", [
        new FakeText("They are pleasant folk to have a passing chat with."),
        new FakeElement("A", [new FakeText("[1]")], ["data-note"]),
        new FakeText(" You meet other boats there."),
      ]),
    ]);
    voice.startReading();
    assert.deepEqual(heard(), [
      "They are pleasant folk to have a passing chat with.",
      "You meet other boats there.",
    ]);
  });

  it("is not read: the bare number of an older import, named after the render", () => {
    page.article = new FakeElement("ARTICLE", [
      new FakeElement("P", [
        new FakeText("like the rows of the upper and lower teeth."),
        new FakeElement("A", [new FakeText("24")], ["data-note-mark"]),
        new FakeText(" To act against one another then is contrary to nature."),
      ]),
    ]);
    voice.startReading();
    assert.deepEqual(heard(), [
      "like the rows of the upper and lower teeth.",
      "To act against one another then is contrary to nature.",
    ]);
    assert.ok(!engine.spoken.some((utterance) => /\d/.test(utterance.text)), "a digit reached the engine");
  });

  it("is not read where the publisher wrapped the number: the mark is asked of the text's parents", () => {
    page.article = new FakeElement("ARTICLE", [
      new FakeElement("P", [
        new FakeText("The first clause"),
        new FakeElement("A", [new FakeElement("SUP", [new FakeText("3")])], ["data-note"]),
        new FakeText(" goes on to its end."),
      ]),
    ]);
    voice.startReading();
    assert.deepEqual(heard(), ["The first clause  goes on to its end."]);
  });

  it("is not read: the numbered references of an article from the web, named the same way (D353)", () => {
    // Wikipedia: two references in a row, each a link in its own <sup>,
    // hard against the full stop.
    page.article = new FakeElement("ARTICLE", [
      new FakeElement("P", [
        new FakeText("Darwin published his theory in 1859."),
        new FakeElement("SUP", [new FakeElement("A", [new FakeText("[12]")], ["data-note-mark"])]),
        new FakeElement("SUP", [new FakeElement("A", [new FakeText("[13]")], ["data-note-mark"])]),
        new FakeText(" It was received with interest."),
      ]),
    ]);
    voice.startReading();
    assert.deepEqual(heard(), ["Darwin published his theory in 1859.", "It was received with interest."]);
  });

  it("leaves every other number where it was: an anchor nobody named is text", () => {
    page.article = new FakeElement("ARTICLE", [
      new FakeElement("P", [
        new FakeText("Marcus Aurelius, "),
        new FakeElement("A", [new FakeText("24")]),
        new FakeText(" and elsewhere."),
      ]),
    ]);
    voice.startReading();
    assert.deepEqual(heard(), ["Marcus Aurelius, 24 and elsewhere."]);
  });

  it("keeps the offsets: the word being spoken is painted in the text node it stands in", () => {
    const after = new FakeText(" To act against one another.");
    page.article = new FakeElement("ARTICLE", [
      new FakeElement("P", [
        new FakeText("The upper and lower teeth."),
        new FakeElement("A", [new FakeText("24")], ["data-note-mark"]),
        after,
      ]),
    ]);
    voice.startReading();
    const [first, second] = engine.spoken;
    assert.equal(second?.text, "To act against one another.");
    // The first sentence ends, the second is the one in flight; its third
    // word starts seven characters in ("To act against").
    first?.fire("end");
    second?.fire("boundary", { name: "word", charIndex: 7, charLength: 7 });
    assert.deepEqual(lastRange.start, [after, 8], "the word did not start in the text after the mark");
    assert.deepEqual(lastRange.end, [after, 15]);
  });
});

describe("where the rule is wired", () => {
  const source = readFileSync(join(ROOT, "src/reader/read-aloud.js"), "utf8");

  it("asks for the marks by the one selector the reader and the highlighter go by", () => {
    assert.match(source, /import \{ NOTE_MARK \} from "\.\.\/lib\/book\/notes\.js";/);
    assert.match(source, /parent\.closest\(NOTE_MARK\)/);
  });

  it("is promised in the user guide", () => {
    const guide = readFileSync(join(ROOT, "docs/GUIDE.md"), "utf8");
    assert.ok(guide.includes("A footnote's number in the text is not read aloud."));
  });

  it("silences the pieces before the text is joined and cut, so sentences end where the page ends them", () => {
    const at = {
      pieces: source.indexOf("spokenPieces("),
      join: source.indexOf("joinPieces(said)"),
      cut: source.indexOf("chunkText(text)"),
    };
    assert.ok(at.pieces !== -1 && at.join !== -1 && at.cut !== -1, "the plan is not built the way this test reads it");
    assert.ok(at.pieces < at.join && at.join < at.cut);
  });
});
