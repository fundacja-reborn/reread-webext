import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import {
  BOLD_BY_NAME,
  INLINE_WEIGHT,
  ITALIC_BY_NAME,
  UNREADABLE_PIXELS,
  cascade,
  declarationsSay,
  hiddenBy,
  selectorWeight,
  sheetRules,
  shownInside,
  writeEmphasis,
} from "../src/lib/book/styles.js";

/** @typedef {import("../src/lib/book/styles.js").Said} Said */

/**
 * @param {boolean} value
 * @param {boolean} [important]
 */
const claim = (value, important = false) => ({ value, important });

describe("declarationsSay", () => {
  it("reads weight, slant and the three ways of showing nothing", () => {
    assert.deepEqual(declarationsSay("font-weight: bold; font-style: italic"), { bold: claim(true), italic: claim(true) });
    assert.deepEqual(declarationsSay("display:none"), { gone: claim(true) });
    assert.deepEqual(declarationsSay("visibility: hidden"), { unseen: claim(true) });
    assert.deepEqual(declarationsSay("visibility: collapse"), { unseen: claim(true) });
    assert.deepEqual(declarationsSay("font-size: 0"), { tiny: claim(true) });
  });

  it("says nothing of a block that names none of them", () => {
    assert.deepEqual(declarationsSay("margin: 0; text-indent: 1em; color: #fff; line-height: 0"), {});
    assert.deepEqual(declarationsSay(""), {});
    assert.deepEqual(declarationsSay("font-weight"), {});
    assert.deepEqual(declarationsSay("font-weight: ;"), {});
  });

  it("takes a weight by word and by number, and the plain values as plain", () => {
    for (const value of ["bold", "bolder", "600", "700", "900", "BOLD"]) {
      assert.deepEqual(declarationsSay(`font-weight: ${value}`), { bold: claim(true) }, value);
    }
    for (const value of ["normal", "lighter", "100", "400", "500"]) {
      assert.deepEqual(declarationsSay(`font-weight: ${value}`), { bold: claim(false) }, value);
    }
    // A value that names no weight says nothing, so what was said before stands.
    assert.deepEqual(declarationsSay("font-weight: inherit"), {});
    assert.deepEqual(declarationsSay("font-weight: bold; font-weight: var(--w)"), { bold: claim(true) });
  });

  it("takes italic and oblique as slanted", () => {
    assert.deepEqual(declarationsSay("font-style: oblique"), { italic: claim(true) });
    assert.deepEqual(declarationsSay("font-style: oblique 10deg"), { italic: claim(true) });
    assert.deepEqual(declarationsSay("font-style: normal"), { italic: claim(false) });
  });

  it("takes every other display and visibility as shown", () => {
    assert.deepEqual(declarationsSay("display: block"), { gone: claim(false) });
    assert.deepEqual(declarationsSay("display: inline-block; visibility: visible"), { gone: claim(false), unseen: claim(false) });
  });

  it("knows a size of nothing in any unit, and a size that is something", () => {
    for (const value of ["0", "0px", "0pt", "0em", "0%", "0.0em", ".0rem", "00"]) {
      assert.deepEqual(declarationsSay(`font-size: ${value}`), { tiny: claim(true) }, value);
    }
    for (const value of ["3px", "12px", "small", "1rem", "0.1rem", "2vw", "calc(1px + 0px)", "var(--size)"]) {
      assert.deepEqual(declarationsSay(`font-size: ${value}`), { tiny: claim(false) }, value);
    }
  });

  it("takes a length nobody can read as a size of nothing (the shop's mark set at 1px)", () => {
    assert.equal(UNREADABLE_PIXELS, 2);
    for (const value of ["1px", "2px", "2.0px", ".5px", "1pt", "1.5pt", "0.5mm", "0.05cm", "0.02in", "0.1pc", "2q", "1PX"]) {
      assert.deepEqual(declarationsSay(`font-size: ${value}`), { tiny: claim(true) }, value);
    }
    for (const value of ["2.1px", "3px", "2pt", "6pt", "1mm", "0.1cm", "0.1in", "1pc", "3q"]) {
      assert.deepEqual(declarationsSay(`font-size: ${value}`), { tiny: claim(false) }, value);
    }
    assert.deepEqual(declarationsSay("color:white; font-size:1px;"), { tiny: claim(true) });
    assert.deepEqual(declarationsSay("font: 1px/1 serif"), { bold: claim(false), italic: claim(false), tiny: claim(true) });
  });

  it("marks a size that is a share of the size around, and never calls a share above nothing unreadable", () => {
    const share = { value: false, important: false, share: true };
    for (const value of ["0.1em", "10%", "100%", "1.0em", "0.01em", "1%", "2ex", "1ch", "larger", "smaller", "inherit", "unset"]) {
      assert.deepEqual(declarationsSay(`font-size: ${value}`), { tiny: share }, value);
    }
    // Nothing is nothing, whatever it is a share of.
    assert.deepEqual(declarationsSay("font-size: 0em"), { tiny: claim(true) });
    assert.deepEqual(declarationsSay("font-size: 100% !important"), { tiny: { value: false, important: true, share: true } });
    assert.deepEqual(declarationsSay("font: 1em serif").tiny, share);
    // The later declaration is the one whose kind stands.
    assert.deepEqual(declarationsSay("font-size: 100%; font-size: 12px"), { tiny: claim(false) });
    assert.deepEqual(declarationsSay("font-size: 12px; font-size: 100%"), { tiny: share });
  });

  it("lets the later declaration of a property stand, unless the earlier one insists", () => {
    assert.deepEqual(declarationsSay("font-weight: bold; font-weight: normal"), { bold: claim(false) });
    assert.deepEqual(declarationsSay("display: none !important; display: block"), { gone: claim(true, true) });
    assert.deepEqual(declarationsSay("display: none ! important; display: block !important"), { gone: claim(false, true) });
  });

  it("reads the font shorthand up to its size, and sets what it does not name back to plain", () => {
    assert.deepEqual(declarationsSay('font: bold 12px/1.2 "Times New Roman", serif'), {
      bold: claim(true),
      italic: claim(false),
      tiny: claim(false),
    });
    assert.deepEqual(declarationsSay("font: italic small-caps 700 1em Georgia"), {
      bold: claim(true),
      italic: claim(true),
      tiny: { value: false, important: false, share: true },
    });
    assert.deepEqual(declarationsSay("font-weight: bold; font: 1em serif"), {
      bold: claim(false),
      italic: claim(false),
      tiny: { value: false, important: false, share: true },
    });
    // The words of the family come after the size and say nothing.
    assert.deepEqual(declarationsSay("font: 12px Bold Italic Display"), {
      bold: claim(false),
      italic: claim(false),
      tiny: claim(false),
    });
    assert.deepEqual(declarationsSay("font: 0/0 a"), { bold: claim(false), italic: claim(false), tiny: claim(true) });
  });

  it("says nothing for a font shorthand without a size", () => {
    assert.deepEqual(declarationsSay("font: inherit"), {});
    assert.deepEqual(declarationsSay("font: caption"), {});
    assert.deepEqual(declarationsSay("font-weight: bold; font: menu"), { bold: claim(true) });
  });

  it("does not cut a value at a semicolon inside a url or a string", () => {
    assert.deepEqual(
      declarationsSay('background: url(data:image/png;base64,AAAA;display:none); content: "a; display: none"; font-weight: bold'),
      { bold: claim(true) },
    );
  });
});

describe("selectorWeight", () => {
  it("counts ids over classes over names", () => {
    assert.equal(selectorWeight("p"), 1);
    assert.equal(selectorWeight("div p"), 2);
    assert.equal(selectorWeight(".bold"), 1000);
    assert.equal(selectorWeight("span.bold"), 1001);
    assert.equal(selectorWeight("#note"), 1_000_000);
    assert.equal(selectorWeight("div#note p.first > span"), 1_001_003);
  });

  it("counts an attribute and a pseudo-class as a class, and the universal selector as nothing", () => {
    assert.equal(selectorWeight('[epub|type~="footnote"]'), 1000);
    assert.equal(selectorWeight('aside[epub|type~="footnote"]'), 1001);
    assert.equal(selectorWeight("p:first-child"), 1001);
    assert.equal(selectorWeight("*"), 0);
    assert.equal(selectorWeight("* + p"), 1);
    assert.equal(selectorWeight("p::first-letter"), 2);
  });

  it("does not look into the parentheses of a pseudo-class", () => {
    assert.equal(selectorWeight("p:not(.plain)"), 1001);
    assert.equal(selectorWeight("li:nth-child(2n + 1)"), 1001);
  });

  it("puts any class above any number of names a stylesheet would write", () => {
    assert.ok(selectorWeight(".hidden") > selectorWeight("html body div section div p span"));
    assert.ok(INLINE_WEIGHT > selectorWeight("#a #b #c .d"));
  });
});

describe("sheetRules", () => {
  it("keeps the rules that say something, in order, a selector at a time", () => {
    const rules = sheetRules(`
      .calibre1 { margin: 0; text-indent: 1.5em }
      .bold, b.strong { font-weight: bold }
      p { display: block }
      .wm { display: none }
    `);
    assert.deepEqual(rules, [
      {
        selectors: [
          { text: ".bold", weight: 1000 },
          { text: "b.strong", weight: 1001 },
        ],
        says: { bold: claim(true) },
      },
      { selectors: [{ text: "p", weight: 1 }], says: { gone: claim(false) } },
      { selectors: [{ text: ".wm", weight: 1000 }], says: { gone: claim(true) } },
    ]);
  });

  it("drops comments, wherever they stand", () => {
    const rules = sheetRules("/* .a { display: none } */ .b /* really */ { font-style: /* yes */ italic } /* unclosed");
    assert.deepEqual(rules, [{ selectors: [{ text: ".b", weight: 1000 }], says: { italic: claim(true) } }]);
  });

  it("skips every at-rule, with its block or without one", () => {
    const rules = sheetRules(`
      @charset "utf-8";
      @import url("more.css");
      @namespace epub "http://www.idpf.org/2007/ops";
      @font-face { font-family: "A"; font-weight: bold; src: url(a.otf) }
      @media amzn-kf8 { .x { display: none } .y { font-weight: bold } }
      @media all { .z { display: none } }
      @page { margin: 1em }
      .kept { font-weight: bold }
    `);
    assert.deepEqual(
      rules.map((rule) => rule.selectors.map((one) => one.text)),
      [[".kept"]],
    );
  });

  it("does not cut a selector list inside parentheses, or a block at a brace inside a string", () => {
    const rules = sheetRules(':is(h1, h2) span, .b { font-weight: bold } .c::before { content: "}"; display: none } .d { display: none }');
    assert.deepEqual(
      rules.map((rule) => rule.selectors.map((one) => one.text)),
      [[":is(h1, h2) span", ".b"], [".c::before"], [".d"]],
    );
  });

  it("writes a namespaced attribute the way a chapter parsed as HTML holds it", () => {
    const rules = sheetRules('aside[epub|type~="footnote"], [ epub|type = "pagebreak" ] { display: none }');
    assert.deepEqual(
      rules[0]?.selectors.map((one) => one.text),
      ['aside[epub\\:type~="footnote"]', '[epub\\:type = "pagebreak" ]'],
    );
    assert.equal(rules[0]?.selectors[0]?.weight, 1001);
  });

  it("gets through a sheet that ends in the middle of a rule, and one with stray braces", () => {
    assert.deepEqual(sheetRules(".a { font-weight: bold"), [{ selectors: [{ text: ".a", weight: 1000 }], says: { bold: claim(true) } }]);
    assert.deepEqual(sheetRules(".a { font-weight: bold } } } .b { display: none }").length, 2);
    assert.deepEqual(sheetRules(""), []);
    assert.deepEqual(sheetRules("{ display: none }"), []);
  });
});

describe("cascade", () => {
  /** @param {Said} said */
  const one = (said) => said;

  it("answers null for what nothing spoke of", () => {
    const settled = /** @type {ReturnType<typeof cascade<string>>} */ (cascade());
    assert.deepEqual(settled.of("a"), { bold: null, italic: null, gone: null, unseen: null, tiny: null, share: false });
    settled.claim("a", one({ bold: claim(true) }), 1000);
    assert.deepEqual(settled.of("a"), { bold: true, italic: null, gone: null, unseen: null, tiny: null, share: false });
    assert.equal(settled.of("b").bold, null);
  });

  it("lets the later of two equal claims stand", () => {
    const settled = /** @type {ReturnType<typeof cascade<string>>} */ (cascade());
    settled.claim("a", one({ bold: claim(true) }), 1000);
    settled.claim("a", one({ bold: claim(false) }), 1000);
    assert.equal(settled.of("a").bold, false);
  });

  it("lets the heavier selector stand whatever the order", () => {
    const settled = /** @type {ReturnType<typeof cascade<string>>} */ (cascade());
    // `.hidden { display: none }` and, later in the sheet, `div { display: block }`.
    settled.claim("a", one({ gone: claim(true) }), selectorWeight(".hidden"));
    settled.claim("a", one({ gone: claim(false) }), selectorWeight("div"));
    assert.equal(settled.of("a").gone, true);
  });

  it("lets a claim that insists stand over a heavier and a later one, and over the style attribute", () => {
    const settled = /** @type {ReturnType<typeof cascade<string>>} */ (cascade());
    settled.claim("a", one({ gone: claim(true, true) }), 1);
    settled.claim("a", one({ gone: claim(false) }), 1_000_000);
    settled.claim("a", one({ gone: claim(false) }), INLINE_WEIGHT);
    assert.equal(settled.of("a").gone, true);
    // Two that insist are weighed like any two.
    settled.claim("a", one({ gone: claim(false, true) }), 1000);
    assert.equal(settled.of("a").gone, false);
  });

  it("settles every mark on its own", () => {
    const settled = /** @type {ReturnType<typeof cascade<string>>} */ (cascade());
    settled.claim("a", one({ bold: claim(true), italic: claim(true) }), 1000);
    settled.claim("a", one({ italic: claim(false) }), INLINE_WEIGHT);
    assert.deepEqual(settled.of("a"), { bold: true, italic: false, gone: null, unseen: null, tiny: null, share: false });
  });

  it("keeps the kind of the size that won: the mark's own 1px over a sheet's 100%, and the other way round", () => {
    const settled = /** @type {ReturnType<typeof cascade<string>>} */ (cascade());
    // The shop's sheet resets every span; the mark's own attribute sets it.
    settled.claim("mark", declarationsSay("font: inherit; font-size: 100%"), 1);
    settled.claim("mark", declarationsSay("color:white; font-size:1px;"), INLINE_WEIGHT);
    assert.equal(settled.of("mark").tiny, true);
    assert.equal(settled.of("mark").share, false);
    // A heavier share over a lighter nothing: the element is its parent's size.
    settled.claim("item", declarationsSay("font-size: 0"), 1);
    settled.claim("item", declarationsSay("font-size: 100%"), 1000);
    assert.equal(settled.of("item").tiny, false);
    assert.equal(settled.of("item").share, true);
    // A lighter share does not unseat a heavier size of its own.
    settled.claim("word", declarationsSay("font-size: 12px"), 1000);
    settled.claim("word", declarationsSay("font-size: 100%"), 1);
    assert.equal(settled.of("word").share, false);
  });
});

/**
 * A chapter in as much of a DOM as the walk reads and writes: node type,
 * local name, children, a text node's value, and `replaceChild` and
 * `appendChild` that move a node the way a browser's do. `says` stands for
 * what the cascade came to for the element.
 *
 * @typedef {{
 *   nodeType: number,
 *   localName: string,
 *   nodeValue: string | null,
 *   parentNode: FakeNode | null,
 *   childNodes: FakeNode[],
 *   says: boolean | null,
 *   ownerDocument: { createElement: (name: string) => FakeNode },
 *   appendChild: (child: FakeNode) => FakeNode,
 *   replaceChild: (next: FakeNode, old: FakeNode) => FakeNode,
 * }} FakeNode
 */

const factory = { createElement: (/** @type {string} */ name) => el(name) };

/**
 * @param {string} localName
 * @param {FakeNode[]} [children]
 * @param {boolean | null} [says]
 * @returns {FakeNode}
 */
function el(localName, children = [], says = null) {
  /** @type {FakeNode} */
  const node = {
    nodeType: 1,
    localName,
    nodeValue: null,
    parentNode: null,
    childNodes: [],
    says,
    ownerDocument: factory,
    appendChild: (child) => {
      const from = child.parentNode;
      if (from !== null) from.childNodes.splice(from.childNodes.indexOf(child), 1);
      child.parentNode = node;
      node.childNodes.push(child);
      return child;
    },
    replaceChild: (next, old) => {
      const at = node.childNodes.indexOf(old);
      assert.notEqual(at, -1);
      const from = next.parentNode;
      if (from !== null) from.childNodes.splice(from.childNodes.indexOf(next), 1);
      next.parentNode = node;
      node.childNodes.splice(node.childNodes.indexOf(old), 1, next);
      old.parentNode = null;
      return old;
    },
  };
  for (const child of children) node.appendChild(child);
  return node;
}

/**
 * @param {string} data
 * @returns {FakeNode}
 */
function text(data) {
  const node = el("#text");
  node.nodeType = 3;
  node.nodeValue = data;
  return node;
}

/**
 * The tree as markup, so that a test reads like the chapter it is about.
 *
 * @param {FakeNode} node
 * @returns {string}
 */
function markup(node) {
  if (node.nodeType === 3) return node.nodeValue ?? "";
  const inside = node.childNodes.map(markup).join("");
  return `<${node.localName}>${inside}</${node.localName}>`;
}

/**
 * @param {FakeNode} body
 * @param {Set<string>} [byName]
 * @param {string} [tag]
 */
function emphasized(body, byName = BOLD_BY_NAME, tag = "b") {
  const written = writeEmphasis(
    /** @type {Element} */ (/** @type {unknown} */ (body)),
    (element) => /** @type {FakeNode} */ (/** @type {unknown} */ (element)).says,
    byName,
    tag,
  );
  return { written, html: body.childNodes.map(markup).join("") };
}

describe("writeEmphasis", () => {
  it("wraps what a span the styles make bold holds", () => {
    const body = el("body", [el("p", [text("A "), el("span", [text("bold")], true), text(" word.")])]);
    assert.deepEqual(emphasized(body), { written: 1, html: "<p>A <span><b>bold</b></span> word.</p>" });
  });

  it("wraps everything a paragraph the styles make bold holds, in one wrapper", () => {
    const body = el("body", [el("p", [text("Chapter "), el("span", [text("One")]), text(".")], true)]);
    assert.deepEqual(emphasized(body), { written: 1, html: "<p><b>Chapter <span>One</span>.</b></p>" });
  });

  it("writes nothing where an element says so by its name already", () => {
    const body = el("body", [
      el("p", [el("b", [text("bold")], true), el("strong", [el("span", [text("too")], true)])]),
      el("h2", [el("span", [text("A heading")], true)]),
    ]);
    assert.deepEqual(emphasized(body), { written: 0, html: "<p><b>bold</b><strong><span>too</span></strong></p><h2><span>A heading</span></h2>" });
  });

  it("writes nothing where the styles say nothing, and never takes emphasis away", () => {
    const body = el("body", [el("p", [text("Plain, "), el("b", [text("plain by the stylesheet")], false), text(".")]), el("h1", [text("Light")], false)]);
    assert.deepEqual(emphasized(body), { written: 0, html: "<p>Plain, <b>plain by the stylesheet</b>.</p><h1>Light</h1>" });
  });

  it("goes inside a container the styles make bold, block by block", () => {
    const body = el("body", [
      el(
        "div",
        [text("\n  "), el("p", [text("One.")]), text("\n  "), el("p", [text("Two "), el("i", [text("slanted")]), text(".")]), text("\n")],
        true,
      ),
    ]);
    assert.deepEqual(emphasized(body), {
      written: 2,
      html: "<div>\n  <p><b>One.</b></p>\n  <p><b>Two <i>slanted</i>.</b></p>\n</div>",
    });
  });

  it("wraps a container's own text run by run, beside the blocks it holds", () => {
    const body = el("body", [el("div", [text("Bare words "), el("p", [text("A paragraph.")]), text(" and more.")], true)]);
    assert.deepEqual(emphasized(body), {
      written: 3,
      html: "<div><b>Bare words </b><p><b>A paragraph.</b></p><b> and more.</b></div>",
    });
  });

  it("keeps a word plain that the styles set back inside a bold run", () => {
    const body = el("body", [el("p", [text("Bold "), el("span", [text("plain")], false), text(" bold.")], true)]);
    assert.deepEqual(emphasized(body), { written: 2, html: "<p><b>Bold </b><span>plain</span><b> bold.</b></p>" });
  });

  it("carries emphasis back in under an element that set it aside", () => {
    const body = el("body", [el("p", [el("span", [text("plain "), el("span", [text("bold again")], true)], false)], true)]);
    assert.deepEqual(emphasized(body), { written: 1, html: "<p><span>plain <span><b>bold again</b></span></span></p>" });
  });

  it("writes no wrapper around nothing: a space, a picture, an empty element", () => {
    const body = el("body", [el("p", [el("span", [text(" ")], true), el("span", [el("img")], true), el("span", [], true), text("Words.")])]);
    assert.deepEqual(emphasized(body), { written: 0, html: "<p><span> </span><span><img></img></span><span></span>Words.</p>" });
  });

  it("takes the body's own style as where the text starts from", () => {
    const body = el("body", [el("p", [text("All of it.")]), el("h3", [text("A heading")])], true);
    assert.deepEqual(emphasized(body), { written: 1, html: "<p><b>All of it.</b></p><h3>A heading</h3>" });
  });

  it("writes slant the same way, with its own elements and its own names", () => {
    const body = el("body", [
      el("p", [el("span", [text("slanted")], true), text(" "), el("em", [text("already")], true), text(" "), el("b", [text("both")], true)]),
      el("blockquote", [el("p", [text("An epigraph.")])], true),
    ]);
    assert.deepEqual(emphasized(body, ITALIC_BY_NAME, "i"), {
      written: 3,
      html: "<p><span><i>slanted</i></span> <em>already</em> <b><i>both</i></b></p><blockquote><p><i>An epigraph.</i></p></blockquote>",
    });
  });

  it("gives every moved node its new parent", () => {
    const words = text("bold");
    const span = el("span", [words], true);
    const body = el("body", [el("p", [span])]);
    emphasized(body);
    const wrapper = span.childNodes[0];
    assert.equal(wrapper?.localName, "b");
    assert.equal(wrapper?.parentNode, span);
    assert.equal(words.parentNode, wrapper);
  });
});

describe("hiddenBy and shownInside", () => {
  /** @param {Partial<import("../src/lib/book/styles.js").Settled>} [said] */
  const settled = (said = {}) => ({ bold: null, italic: null, gone: null, unseen: null, tiny: null, share: false, ...said });

  it("names the way an element is hidden, display first", () => {
    assert.equal(hiddenBy(settled()), null);
    assert.equal(hiddenBy(settled({ gone: false, unseen: false, tiny: false, bold: true })), null);
    assert.equal(hiddenBy(settled({ gone: true })), "gone");
    assert.equal(hiddenBy(settled({ unseen: true })), "unseen");
    assert.equal(hiddenBy(settled({ tiny: true })), "tiny");
    assert.equal(hiddenBy(settled({ gone: true, unseen: true, tiny: true })), "gone");
  });

  /**
   * @param {FakeNode} element
   * @param {"gone" | "unseen" | "tiny"} why
   * @param {Map<FakeNode, Partial<import("../src/lib/book/styles.js").Settled>>} said
   */
  const shown = (element, why, said) =>
    shownInside(/** @type {Element} */ (/** @type {unknown} */ (element)), why, (inner) =>
      settled(said.get(/** @type {FakeNode} */ (/** @type {unknown} */ (inner)))),
    );

  it("shows nothing inside display: none, whatever the inside says", () => {
    const item = el("span", [text("words")]);
    const row = el("div", [item]);
    assert.equal(shown(row, "gone", new Map([[item, { gone: false, unseen: false, tiny: false }]])), false);
  });

  it("shows an element that takes visibility back, however deep", () => {
    const item = el("span", [text("words")]);
    const row = el("div", [el("p", [item])]);
    assert.equal(shown(row, "unseen", new Map()), false);
    assert.equal(shown(row, "unseen", new Map([[item, { unseen: false }]])), true);
    // A size of its own does not make a hidden element visible.
    assert.equal(shown(row, "unseen", new Map([[item, { tiny: false }]])), false);
  });

  it("shows the items of a row whose own size is nothing", () => {
    const item = el("li", [text("An item.")]);
    const list = el("ul", [item, el("li", [text("Another.")])]);
    assert.equal(shown(list, "tiny", new Map()), false);
    assert.equal(shown(list, "tiny", new Map([[item, { tiny: false }]])), true);
  });

  it("shows nothing inside a size of nothing where the inside is only a share of it", () => {
    // A shop's stylesheet sets every element to `font-size: 100%`: one pixel
    // stays one pixel.
    const inner = el("span", [text("the mark")]);
    const mark = el("span", [inner]);
    assert.equal(shown(mark, "tiny", new Map([[inner, { tiny: false, share: true }]])), false);
    // A size of its own further in is still found.
    const deep = el("b", [text("An item.")]);
    const row = el("ul", [el("li", [deep])]);
    const said = new Map([
      [/** @type {FakeNode} */ (row.childNodes[0]), { tiny: false, share: true }],
      [deep, { tiny: false }],
    ]);
    assert.equal(shown(row, "tiny", said), true);
    // The share is a matter of size alone: visibility taken back is taken back.
    assert.equal(shown(mark, "unseen", new Map([[inner, { unseen: false, share: true }]])), true);
  });
});

describe("the book's styles in the import", () => {
  it("are read after the footnotes and before the rebuild", async () => {
    const script = await readFile(new URL("../src/reader/import-book.js", import.meta.url), "utf8");
    const notes = script.indexOf("annotateNoterefs(chapter, path, readNoteDoc);");
    const styles = script.indexOf("styleChapter(chapter, path, sheets);");
    const frames = script.indexOf("framePictures(chapter);", styles);
    const rebuild = script.indexOf("buildArticle(chapter.body, document, {");
    assert.ok(notes !== -1 && styles !== -1 && frames !== -1 && rebuild !== -1);
    assert.ok(notes < styles && styles < frames && frames < rebuild);
  });

  it("take out what is hidden before any emphasis is written", async () => {
    const script = await readFile(new URL("../src/reader/book-styles.js", import.meta.url), "utf8");
    const removal = script.indexOf("element.remove();");
    const emphasis = script.indexOf("writeEmphasis(body,");
    assert.ok(removal !== -1 && emphasis !== -1 && removal < emphasis);
    // The style attribute is the last to speak, the hidden attribute the first.
    assert.ok(script.indexOf('querySelectorAll("[hidden]")') < script.indexOf('querySelectorAll("link[href], style")'));
    assert.ok(script.indexOf('querySelectorAll("link[href], style")') < script.indexOf('querySelectorAll("[style]")'));
  });

  it("is promised in the user guide", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(
      guide,
      /Bold and italic text stays bold and italic, also where the book's stylesheet sets them and not the markup\. Text the book's stylesheet hides, such as the string of characters a shop marks its copy with, is left out/,
    );
    assert.match(guide, /So is text the book sets in a size too small to read \(2 pixels or less\)/);
  });
});
