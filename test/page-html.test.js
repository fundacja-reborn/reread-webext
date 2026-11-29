import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HIDDEN_ATTRIBUTE, HIDDEN_TEXT_MIN, pageHtml } from "../src/lib/reader/page-html.js";

/**
 * A page in as much of a DOM as the copy reads: a root that serializes, the
 * `noscript` elements under it, and an inert document to copy into. Nothing
 * here parses - `node --test` has no DOM - so what the test can pin down is
 * the shape of the work: which `noscript` gets re-read, from what text, into
 * which document, and that the live page is left exactly as it was. The real
 * page this was written for is reproduced with a real parser in
 * `tmp/goodereader-probe/verify-fix.mjs` (jsdom, outside the gate).
 */

/**
 * @param {{ text?: string, elements?: number }} [shape]
 */
function noscript({ text = "", elements = 0 } = {}) {
  /** @type {unknown[][]} */
  const replaced = [];
  return {
    tagName: "NOSCRIPT",
    textContent: text,
    childElementCount: elements,
    replaced,
    /** @param {unknown[]} nodes */
    replaceChildren: (...nodes) => {
      replaced.push(nodes);
    },
  };
}

/**
 * @param {{ noscripts?: ReturnType<typeof noscript>[], root?: boolean }} [shape]
 */
function fakePage({ noscripts = [], root = true } = {}) {
  /** The live root: serializes to a fixed string, so a result is traceable. */
  const liveRoot = { outerHTML: "<html live>" };
  /** The copies the inert document holds, one per live `noscript`. */
  const copied = noscripts.map((one) => noscript({ text: one.textContent, elements: one.childElementCount }));
  const copy = {
    documentElement: {
      outerHTML: "<html copy>",
      /** @param {unknown} node */
      replaceWith: (node) => {
        copy.replaced = node;
      },
    },
    /** @type {unknown} */
    replaced: null,
    imported: 0,
    /** @param {unknown} node @param {boolean} deep */
    importNode(node, deep) {
      this.imported += 1;
      assert.equal(node, liveRoot);
      assert.equal(deep, true);
      return { outerHTML: "<html imported>" };
    },
    /** @param {string} selector */
    querySelectorAll: (selector) => {
      assert.equal(selector, "noscript");
      return copied;
    },
  };
  const doc = {
    documentElement: root ? liveRoot : null,
    // No body and no window: nothing to ask what is displayed, so these
    // pages are copied for their `noscript` alone, as before D316.
    body: null,
    defaultView: null,
    /** @param {string} tag */
    getElementsByTagName: (tag) => {
      assert.equal(tag, "noscript");
      return noscripts;
    },
    implementation: { createHTMLDocument: () => copy },
  };
  /** What each copied noscript was given, in page order. */
  const given = () => copied.map((one) => one.replaced);
  // Cast: the fake is as much of a Document as the copy reads.
  return { doc: /** @type {Document} */ (/** @type {unknown} */ (doc)), copy, given };
}

/** A parser that remembers what it was asked and answers with named nodes. */
function fakeParser() {
  /** @type {string[]} */
  const asked = [];
  /** @param {string} html */
  const parse = (html) => {
    asked.push(html);
    return {
      head: { childNodes: [`head of ${asked.length}`] },
      body: { childNodes: [`body of ${asked.length}`, `more of ${asked.length}`] },
    };
  };
  return { asked, parse };
}

describe("pageHtml", () => {
  it("serializes the live root itself when the page has no noscript", () => {
    const { doc, copy } = fakePage();
    const { asked, parse } = fakeParser();
    assert.equal(pageHtml(doc, { parse }), "<html live>");
    assert.equal(copy.imported, 0);
    assert.deepEqual(asked, []);
  });

  it("re-reads the text a noscript holds into elements, in an inert copy", () => {
    const live = noscript({ text: '<img src="a"><noscript><img src="b"></noscript>' });
    const { doc, copy, given } = fakePage({ noscripts: [live] });
    const { asked, parse } = fakeParser();

    assert.equal(pageHtml(doc, { parse }), "<html copy>");
    // One deep import of the live root, stood up as the copy's root.
    assert.equal(copy.imported, 1);
    assert.deepEqual(copy.replaced, { outerHTML: "<html imported>" });
    // The text went to the parser whole, and what it spelled replaced the text
    // - the head's share first, then the body's.
    assert.deepEqual(asked, ['<img src="a"><noscript><img src="b"></noscript>']);
    assert.deepEqual(given(), [[["head of 1", "body of 1", "more of 1"]]]);
    // The live page's own noscript was never touched.
    assert.deepEqual(live.replaced, []);
  });

  it("leaves a noscript that already holds elements alone", () => {
    const built = noscript({ text: "built by a script", elements: 2 });
    const { doc, given } = fakePage({ noscripts: [built] });
    const { asked, parse } = fakeParser();

    pageHtml(doc, { parse });
    assert.deepEqual(asked, []);
    assert.deepEqual(given(), [[]]);
  });

  it("skips a blank noscript rather than spelling nothing", () => {
    const blank = noscript({ text: "  \n\t " });
    const { doc, given } = fakePage({ noscripts: [blank] });
    const { asked, parse } = fakeParser();

    pageHtml(doc, { parse });
    assert.deepEqual(asked, []);
    assert.deepEqual(given(), [[]]);
  });

  it("re-reads every text noscript on the page, each from its own text", () => {
    const first = noscript({ text: "<img src=1>" });
    const second = noscript({ text: "<iframe src=2></iframe>" });
    const { doc, given } = fakePage({ noscripts: [first, second] });
    const { asked, parse } = fakeParser();

    pageHtml(doc, { parse });
    assert.deepEqual(asked, ["<img src=1>", "<iframe src=2></iframe>"]);
    assert.deepEqual(given(), [
      [["head of 1", "body of 1", "more of 1"]],
      [["head of 2", "body of 2", "more of 2"]],
    ]);
  });

  it("has nothing to say for a document without a root element", () => {
    const { doc } = fakePage({ root: false });
    const { asked, parse } = fakeParser();
    assert.equal(pageHtml(doc, { parse }), "");
    assert.deepEqual(asked, []);
  });
});

/**
 * A live page in as much of a DOM as the marking reads (D316): elements with
 * a tag, text summed up the tree, element children reached the way the walk
 * reaches them, an answer to `checkVisibility` and a computed `display`. The
 * copy is the same tree built again, so that a live element's place leads to
 * its copy - and each copy remembers the attributes it was given, which is
 * all a mark is.
 *
 * @typedef {{
 *   tagName: string,
 *   own: string,
 *   display: string,
 *   boxed: boolean,
 *   kids: Shown[],
 *   parentElement: Shown | null,
 *   attributes: Record<string, string>,
 *   asked: { visibility: number, style: number },
 *   outerHTML: string,
 *   checkVisibility?: () => boolean,
 *   readonly children: Shown[],
 *   readonly firstElementChild: Shown | null,
 *   readonly nextElementSibling: Shown | null,
 *   readonly previousElementSibling: Shown | null,
 *   readonly textContent: string,
 *   setAttribute: (name: string, value: string) => void,
 * }} Shown
 */

/**
 * @param {string} tagName
 * @param {{ text?: string, display?: string, boxed?: boolean, check?: boolean }} [how]
 *   `display` is the element's own computed value; `boxed: false` says an
 *   ancestor keeps it from rendering though its own `display` is not `none`
 *   (a closed `<details>`); `check: false` is an engine without
 *   `checkVisibility`
 * @param {Shown[]} [kids]
 * @returns {Shown}
 */
function shownEl(tagName, how = {}, kids = []) {
  const { text = "", display = "block", boxed = true, check = true } = how;
  /** @type {Shown} */
  const node = {
    tagName: tagName.toUpperCase(),
    own: text,
    display,
    boxed,
    kids,
    parentElement: null,
    attributes: {},
    asked: { visibility: 0, style: 0 },
    outerHTML: `<${tagName}>`,
    get children() {
      return node.kids;
    },
    get firstElementChild() {
      return node.kids[0] ?? null;
    },
    get nextElementSibling() {
      const around = node.parentElement?.kids ?? [];
      return around[around.indexOf(node) + 1] ?? null;
    },
    get previousElementSibling() {
      const around = node.parentElement?.kids ?? [];
      return around[around.indexOf(node) - 1] ?? null;
    },
    get textContent() {
      return node.own + node.kids.map((kid) => kid.textContent).join("");
    },
    setAttribute: (name, value) => {
      node.attributes[name] = value;
    },
  };
  if (check) {
    node.checkVisibility = () => {
      node.asked.visibility += 1;
      // As an engine answers: no for an element that is not displayed
      // itself, and no for one inside something that is not.
      for (let up = /** @type {Shown | null} */ (node); up !== null; up = up.parentElement) {
        if (up.display === "none" || !up.boxed) return false;
      }
      return true;
    };
  }
  for (const kid of kids) kid.parentElement = node;
  return node;
}

/**
 * The same tree built again, as a deep copy is.
 *
 * @param {Shown} node
 * @returns {Shown}
 */
function copyOf(node) {
  return shownEl(node.tagName, { text: node.own }, node.kids.map(copyOf));
}

/**
 * @param {Shown[]} content what stands under the body
 * @param {{ noscripts?: ReturnType<typeof noscript>[] }} [shape]
 */
function shownPage(content, { noscripts = [] } = {}) {
  const body = shownEl("body", {}, content);
  const liveRoot = shownEl("html", {}, [shownEl("head"), body]);
  liveRoot.outerHTML = "<html live>";
  const copiedRoot = copyOf(liveRoot);
  copiedRoot.outerHTML = "<html imported>";
  const copied = noscripts.map((one) => noscript({ text: one.textContent, elements: one.childElementCount }));
  const copy = {
    documentElement: {
      outerHTML: "<html copy>",
      /** @param {unknown} node */
      replaceWith: (node) => {
        assert.equal(node, copiedRoot);
      },
    },
    imported: 0,
    /** @param {unknown} node @param {boolean} deep */
    importNode(node, deep) {
      this.imported += 1;
      assert.equal(node, liveRoot);
      assert.equal(deep, true);
      return copiedRoot;
    },
    /** @param {string} selector */
    querySelectorAll: (selector) => {
      assert.equal(selector, "noscript");
      return copied;
    },
  };
  const doc = {
    documentElement: liveRoot,
    body,
    defaultView: {
      /** @param {Shown} element */
      getComputedStyle: (element) => {
        element.asked.style += 1;
        return { display: element.display };
      },
    },
    /** @param {string} tag */
    getElementsByTagName: (tag) => {
      assert.equal(tag, "noscript");
      return noscripts;
    },
    implementation: { createHTMLDocument: () => copy },
  };
  /**
   * The copy of a live element, by the same steps down from the root.
   *
   * @param {number[]} steps
   */
  const copyAt = (...steps) => {
    let node = copiedRoot;
    for (const step of steps) node = /** @type {Shown} */ (node.kids[step]);
    return node;
  };
  /** Every element of the live page, for asking that none was written to. */
  const live = () => {
    /** @type {Shown[]} */
    const all = [];
    (function gather(/** @type {Shown} */ node) {
      all.push(node);
      node.kids.forEach(gather);
    })(liveRoot);
    return all;
  };
  return { doc: /** @type {Document} */ (/** @type {unknown} */ (doc)), copy, copyAt, live };
}

/** Text long enough for a hidden element to be worth a mark. */
const TOLD = "A paragraph of the page, long enough to tell a copy by.";

describe("pageHtml and what the page was not displaying (D316)", () => {
  it("names the attribute and the length the reader side reads", () => {
    assert.equal(HIDDEN_ATTRIBUTE, "data-reread-hidden");
    assert.equal(HIDDEN_TEXT_MIN, 25);
  });

  it("marks the copy of an element the page hides, and writes nothing to the live page", () => {
    const narrow = shownEl("div", { display: "none" }, [shownEl("p", { text: TOLD })]);
    const wide = shownEl("div", {}, [shownEl("p", { text: TOLD })]);
    const { doc, copy, copyAt, live } = shownPage([narrow, wide]);
    const { parse } = fakeParser();

    assert.equal(pageHtml(doc, { parse }), "<html copy>");
    assert.equal(copy.imported, 1);
    // html > body (1) > first div (0).
    assert.deepEqual(copyAt(1, 0).attributes, { [HIDDEN_ATTRIBUTE]: "" });
    assert.deepEqual(copyAt(1, 1).attributes, {});
    for (const element of live()) assert.deepEqual(element.attributes, {});
  });

  it("marks the outermost hidden element and does not enter it", () => {
    const inner = shownEl("div", { display: "none" }, [shownEl("p", { text: TOLD })]);
    const outer = shownEl("section", { display: "none" }, [shownEl("p", { text: TOLD }), inner]);
    const { doc, copyAt } = shownPage([shownEl("main", {}, [outer])]);

    pageHtml(doc, { parse: fakeParser().parse });
    assert.deepEqual(copyAt(1, 0, 0).attributes, { [HIDDEN_ATTRIBUTE]: "" });
    assert.deepEqual(copyAt(1, 0, 0, 1).attributes, {});
    // Nothing inside a hidden element is asked anything.
    assert.deepEqual(inner.asked, { visibility: 0, style: 0 });
  });

  it("finds an element by its place among element siblings, however deep", () => {
    const hidden = shownEl("aside", { display: "none", text: TOLD });
    const { doc, copyAt } = shownPage([
      shownEl("header", { text: "Top" }),
      shownEl("main", {}, [shownEl("p", { text: "One." }), shownEl("div", {}, [shownEl("p", { text: "Two." }), hidden])]),
    ]);

    pageHtml(doc, { parse: fakeParser().parse });
    assert.deepEqual(copyAt(1, 1, 1, 1).attributes, { [HIDDEN_ATTRIBUTE]: "" });
  });

  it("leaves a hidden element with next to no text unmarked, and the page uncopied", () => {
    const { doc, copy } = shownPage([
      shownEl("div", { display: "none", text: "Menu" }),
      shownEl("div", { display: "none" }),
      shownEl("p", { text: TOLD }),
    ]);
    assert.equal(pageHtml(doc, { parse: fakeParser().parse }), "<html live>");
    assert.equal(copy.imported, 0);
  });

  it("counts the text without its whitespace", () => {
    const spaced = shownEl("div", { display: "none", text: "a  b \n c   d \t e    f      g       h" });
    const { doc, copy } = shownPage([spaced]);
    assert.equal(pageHtml(doc, { parse: fakeParser().parse }), "<html live>");
    assert.equal(copy.imported, 0);
  });

  it("never asks about a script, a style, a template, a noscript or a drawing", () => {
    const skipped = ["script", "style", "template", "noscript", "svg", "math"].map((tag) =>
      shownEl(tag, { display: "none", text: TOLD }),
    );
    // An inline SVG's tag name is lower case in an HTML document.
    const drawing = /** @type {Shown} */ (skipped[4]);
    drawing.tagName = "svg";
    const { doc, copy } = shownPage(skipped);

    assert.equal(pageHtml(doc, { parse: fakeParser().parse }), "<html live>");
    assert.equal(copy.imported, 0);
    for (const element of skipped) assert.deepEqual(element.asked, { visibility: 0, style: 0 });
  });

  it("asks for no style object where the engine says the element is displayed", () => {
    const shown = shownEl("div", {}, [shownEl("p", { text: TOLD })]);
    const { doc } = shownPage([shown]);
    pageHtml(doc, { parse: fakeParser().parse });
    assert.deepEqual(shown.asked, { visibility: 1, style: 0 });
  });

  it("does not take an ancestor's doing for the element's own: what a closed details holds is entered", () => {
    // `checkVisibility` says no for everything a closed `<details>` holds,
    // though none of it has `display: none` of its own.
    const copyInside = shownEl("div", { display: "none", boxed: false }, [shownEl("p", { text: TOLD })]);
    const held = shownEl("div", { boxed: false }, [shownEl("p", { text: TOLD, boxed: false }), copyInside]);
    const { doc, copyAt } = shownPage([shownEl("details", {}, [held])]);

    pageHtml(doc, { parse: fakeParser().parse });
    assert.deepEqual(copyAt(1, 0, 0).attributes, {});
    assert.deepEqual(copyAt(1, 0, 0, 1).attributes, { [HIDDEN_ATTRIBUTE]: "" });
    assert.deepEqual(held.asked, { visibility: 1, style: 1 });
  });

  it("reads the computed display where the engine has no checkVisibility", () => {
    const hidden = shownEl("div", { display: "none", check: false }, [shownEl("p", { text: TOLD, check: false })]);
    const shown = shownEl("div", { check: false }, [shownEl("p", { text: TOLD, check: false })]);
    const { doc, copyAt } = shownPage([hidden, shown]);

    pageHtml(doc, { parse: fakeParser().parse });
    assert.deepEqual(copyAt(1, 0).attributes, { [HIDDEN_ATTRIBUTE]: "" });
    assert.deepEqual(copyAt(1, 1).attributes, {});
    assert.deepEqual(shown.asked, { visibility: 0, style: 1 });
  });

  it("marks and re-reads noscript in one copy", () => {
    const live = noscript({ text: '<img src="a">' });
    const { doc, copy, copyAt } = shownPage(
      [shownEl("div", { display: "none" }, [shownEl("p", { text: TOLD })])],
      { noscripts: [live] },
    );
    const { asked, parse } = fakeParser();

    assert.equal(pageHtml(doc, { parse }), "<html copy>");
    assert.equal(copy.imported, 1);
    assert.deepEqual(copyAt(1, 0).attributes, { [HIDDEN_ATTRIBUTE]: "" });
    assert.deepEqual(asked, ['<img src="a">']);
  });
});
