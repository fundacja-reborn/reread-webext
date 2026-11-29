import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { bringsBack, freeFigures, lostFigures, pageFigures } from "../src/lib/reader/lost-figures.js";
import { HIDDEN_ATTRIBUTE } from "../src/lib/reader/page-html.js";
import { bodyOf } from "./openings.js";

/**
 * A page in as much of a DOM as the module reads: node type, tag name,
 * children, text summed up the tree, attributes, a parent, `insertBefore`
 * and `removeChild`. Nothing here parses - `node --test` has no DOM - so what
 * the test can pin down is the rule: what a figure is, when an article lost
 * one between texts it kept, what gives way to it, and what an answer made of
 * the mended page has to hold. The pages this was written for
 * (tovejansson.com, every chapter picture in four wrappers and a triangle in
 * its caption) are run through a real parser, the whole path of the reader,
 * in `tmp/caption-ornament/`, outside the gate.
 *
 * @typedef {{
 *   nodeType: number,
 *   tagName: string,
 *   parentNode: FakeNode | null,
 *   childNodes: FakeNode[],
 *   attributes: Map<string, string>,
 *   readonly textContent: string,
 *   hasAttribute: (name: string) => boolean,
 *   getAttribute: (name: string) => string | null,
 *   insertBefore: (child: FakeNode, before: FakeNode) => FakeNode,
 *   removeChild: (child: FakeNode) => FakeNode,
 * }} FakeNode
 */

/**
 * @param {string} tagName
 * @param {FakeNode[]} [children]
 * @param {Record<string, string>} [attributes]
 * @returns {FakeNode}
 */
function el(tagName, children = [], attributes = {}) {
  /** @type {FakeNode} */
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    parentNode: null,
    childNodes: [],
    attributes: new Map(Object.entries(attributes)),
    get textContent() {
      return node.childNodes.map((child) => child.textContent).join("");
    },
    hasAttribute: (name) => node.attributes.has(name),
    getAttribute: (name) => node.attributes.get(name) ?? null,
    insertBefore: (child, before) => {
      child.parentNode?.removeChild(child);
      const at = node.childNodes.indexOf(before);
      assert.notEqual(at, -1);
      node.childNodes.splice(at, 0, child);
      child.parentNode = node;
      return child;
    },
    removeChild: (child) => {
      const at = node.childNodes.indexOf(child);
      assert.notEqual(at, -1);
      node.childNodes.splice(at, 1);
      child.parentNode = null;
      return child;
    },
  };
  for (const child of children) {
    child.parentNode = node;
    node.childNodes.push(child);
  }
  return node;
}

/**
 * @param {string} data
 * @returns {FakeNode}
 */
function text(data) {
  return {
    nodeType: 3,
    tagName: "#text",
    parentNode: null,
    childNodes: [],
    attributes: new Map(),
    textContent: data,
    hasAttribute: () => false,
    getAttribute: () => null,
    insertBefore: (child) => child,
    removeChild: (child) => child,
  };
}

/**
 * A paragraph's worth of text, long enough to tell the surroundings of a
 * figure by, and unlike any other: the seed makes it.
 *
 * @param {string} seed
 */
function prose(seed) {
  return `${seed}: ${"a word ".repeat(8)}and a full stop.`;
}

/**
 * The same text as the module keeps it.
 *
 * @param {string} seed
 */
function bare(seed) {
  return prose(seed).replace(/\s+/g, "");
}

/** @param {string} seed */
function p(seed) {
  return el("p", [text(prose(seed))]);
}

/** A picture, by a name that tells it from another in an assertion. */
function img(name = "photo") {
  return el("img", [], { src: `https://example.org/${name}.jpg` });
}

/**
 * A figure as a page writes one: a picture and a caption under it.
 *
 * @param {string} caption
 * @param {FakeNode[]} [inCaption] what stands in the caption before its words
 */
function figure(caption, inCaption = []) {
  return el("figure", [img(), el("figcaption", [...inCaption, text(caption)])]);
}

/**
 * The page under a body, and a document that answers the two selectors the
 * module asks: every `<figure>` and every `<figcaption>`, in document order,
 * as the tree stands.
 *
 * @param {FakeNode[]} content
 */
function page(content) {
  const body = el("body", content);
  const doc = {
    body,
    /** @param {string} selector */
    querySelectorAll: (selector) => {
      assert.ok(selector === "figure" || selector === "figcaption", selector);
      /** @type {FakeNode[]} */
      const found = [];
      (function gather(/** @type {FakeNode} */ node) {
        for (const child of node.childNodes) {
          if (child.nodeType !== 1) continue;
          if (child.tagName === selector.toUpperCase()) found.push(child);
          gather(child);
        }
      })(body);
      return found;
    },
  };
  // Cast: the fake is as much of a Document as the module reads.
  return { doc: /** @type {Document} */ (/** @type {unknown} */ (doc)), body };
}

/**
 * The tags under a node, nested as they stand: what a mended page looks like.
 *
 * @param {FakeNode} node
 * @returns {string}
 */
function shape(node) {
  const inner = node.childNodes.filter((child) => child.nodeType === 1).map(shape);
  const name = node.tagName.toLowerCase();
  return inner.length === 0 ? name : `${name}(${inner.join(" ")})`;
}

/**
 * The wrappers tovejansson.com stands a chapter picture in: a container, a
 * row, a column and a box, none of them with a word of its own.
 *
 * @param {FakeNode[]} figures
 */
function wrapped(figures) {
  return el("div", [el("div", [el("div", [el("div", figures)])])]);
}

describe("pageFigures (D317)", () => {
  it("has nothing to say for a page without a caption, and for a document without a body", () => {
    const { doc } = page([p("one"), el("figure", [img()]), p("two")]);
    assert.equal(pageFigures(doc), null);
    const none = { body: null, querySelectorAll: () => [figure("A caption")] };
    assert.equal(pageFigures(/** @type {Document} */ (/** @type {unknown} */ (none))), null);
  });

  it("reads a figure with a picture and a caption, and the text on either side of it", () => {
    const { doc } = page([p("one"), wrapped([figure("Tove Jansson together with her mother.")]), p("two")]);
    assert.deepEqual(pageFigures(doc)?.figures, [
      {
        place: 0,
        caption: "ToveJanssontogetherwithhermother.",
        length: 33,
        before: bare("one"),
        after: bare("two"),
      },
    ]);
  });

  it("keeps every text of the page, block by block, for the answer that may not lose one", () => {
    const { doc } = page([el("h1", [text("A story")]), p("one"), figure("A caption"), p("two")]);
    assert.deepEqual([...(pageFigures(doc)?.texts ?? [])].sort(), ["Astory", "Acaption", bare("one"), bare("two")].sort());
  });

  it("takes the longest block of the caption for the caption, and counts all the figure says", () => {
    const { doc } = page([
      p("one"),
      el("figure", [
        img(),
        el("button", [text("Enlarge")]),
        el("figcaption", [el("div", [text("Ham at her desk in the studio.")]), el("div", [text("Photo: unknown")])]),
      ]),
      p("two"),
    ]);
    const [found] = pageFigures(doc)?.figures ?? [];
    assert.equal(found?.caption, "Hamatherdeskinthestudio.");
    assert.equal(found?.length, "Enlarge".length + "Hamatherdeskinthestudio.".length + "Photo:unknown".length);
  });

  it("reads a caption through what is linked or emphasised inside it", () => {
    const caption = el("figcaption", [
      el("p", [text("Ham drew almost all "), el("a", [text("Finnish stamps")]), text(" for "), el("em", [text("thirty")]), text(" years.")]),
    ]);
    const { doc } = page([p("one"), el("figure", [img(), caption]), p("two")]);
    assert.equal(pageFigures(doc)?.figures[0]?.caption, "HamdrewalmostallFinnishstampsforthirtyyears.");
  });

  it("does not take a figure without a picture for one, and reads its words as text", () => {
    // A quotation set as a figure: the words are the page's text.
    const quote = el("figure", [el("blockquote", [text(prose("quoted"))]), el("figcaption", [text("Somebody, 1950")])]);
    const { doc } = page([p("one"), quote, figure("A caption"), p("two")]);
    const found = pageFigures(doc);
    assert.deepEqual(found?.figures.map((one) => [one.place, one.before]), [[1, bare("quoted")]]);
    assert.ok(found?.texts.includes("Somebody,1950"));
  });

  it("does not take a figure whose only picture stands in its caption for one", () => {
    const { doc } = page([p("one"), el("figure", [el("figcaption", [img("icon"), text("A caption")])]), p("two")]);
    assert.equal(pageFigures(doc), null);
  });

  it("does not take a figure whose caption has no words for one", () => {
    const { doc } = page([p("one"), el("figure", [img(), el("figcaption", [text("  ")])]), p("two")]);
    assert.equal(pageFigures(doc), null);
  });

  it("takes a picture element for a picture", () => {
    const { doc } = page([p("one"), el("figure", [el("picture", [el("source")]), el("figcaption", [text("A caption")])]), p("two")]);
    assert.equal(pageFigures(doc)?.figures.length, 1);
  });

  it("takes the outermost figure for the figure, and counts places over every figure element", () => {
    const gallery = el("figure", [
      el("figure", [img("a"), el("figcaption", [text("The first of two")])]),
      el("figure", [img("b"), el("figcaption", [text("The second")])]),
      el("figcaption", [text("Two photographs of the studio in Helsinki")]),
    ]);
    const { doc } = page([p("one"), el("figure", [img()]), gallery, p("two"), figure("After them all"), p("three")]);
    // Places: the bare figure 0, the gallery 1, its two figures 2 and 3, the last one 4.
    assert.deepEqual(
      pageFigures(doc)?.figures.map((one) => [one.place, one.caption]),
      [[1, "TwophotographsofthestudioinHelsinki"], [4, "Afterthemall"]],
    );
  });

  it("does not look at a figure the page was not displaying", () => {
    /** @type {Record<string, string>[]} */
    const ways = [
      { hidden: "" },
      { [HIDDEN_ATTRIBUTE]: "" },
      { "aria-hidden": "true" },
      { style: "margin: 0; display : none" },
    ];
    for (const attributes of ways) {
      const lightbox = el("div", [figure("A caption")], attributes);
      const { doc } = page([p("one"), lightbox, p("two")]);
      assert.equal(pageFigures(doc), null, JSON.stringify(attributes));
    }
    const itself = el("figure", [img(), el("figcaption", [text("A caption")])], { hidden: "" });
    assert.equal(pageFigures(page([p("one"), itself, p("two")]).doc), null);
    // What says it is shown is shown.
    const shown = el("div", [figure("A caption")], { "aria-hidden": "false", style: "display: block" });
    assert.equal(pageFigures(page([p("one"), shown, p("two")]).doc)?.figures.length, 1);
  });

  it("does not look at a figure in an aside, a footer or a nav", () => {
    for (const tagName of ["aside", "footer", "nav"]) {
      const { doc } = page([p("one"), el(tagName, [el("div", [figure("A caption")])]), p("two")]);
      assert.equal(pageFigures(doc), null, tagName);
    }
  });

  it("takes for the surroundings the nearest text long enough to tell by", () => {
    const { doc } = page([
      p("one"),
      el("h2", [text("A heading")]),
      figure("A caption"),
      el("p", [text("Photo: AP")]),
      p("two"),
    ]);
    const [found] = pageFigures(doc)?.figures ?? [];
    assert.equal(found?.before, bare("one"));
    assert.equal(found?.after, bare("two"));
  });

  it("does not take another figure's words, or text the page was not displaying, for the surroundings", () => {
    const { doc } = page([
      p("one"),
      figure("The first caption, long enough to be told by"),
      el("div", [p("a hidden notice")], { hidden: "" }),
      figure("The second caption, long enough as well"),
      p("two"),
    ]);
    assert.deepEqual(
      pageFigures(doc)?.figures.map((one) => [one.before, one.after]),
      [[bare("one"), bare("two")], [bare("one"), bare("two")]],
    );
  });

  it("leaves a hidden piece of a shown paragraph out of what the paragraph says", () => {
    const paragraph = el("p", [
      text("A sentence the page shows in full, "),
      el("span", [text("and a tail it hides")], { hidden: "" }),
      text(" before the full stop."),
    ]);
    const { doc } = page([paragraph, figure("A caption"), p("two")]);
    assert.equal(pageFigures(doc)?.figures[0]?.before, "Asentencethepageshowsinfull,beforethefullstop.");
  });

  it("has no text before the first thing of a page, and none after the last", () => {
    const { doc } = page([figure("At the top of the page"), p("one"), figure("At the bottom of it")]);
    assert.deepEqual(
      pageFigures(doc)?.figures.map((one) => [one.before, one.after]),
      [[null, bare("one")], [bare("one"), null]],
    );
  });

  it("does not read a script, a style, a template or a noscript as text", () => {
    for (const tagName of ["script", "style", "template", "noscript"]) {
      const { doc } = page([p("one"), figure("A caption"), el(tagName, [text(prose("code"))]), p("two")]);
      assert.equal(pageFigures(doc)?.figures[0]?.after, bare("two"), tagName);
    }
  });
});

describe("lostFigures (D317)", () => {
  /** A chapter: text, two pictures in their wrappers, text. */
  function chapter() {
    return page([
      p("one"),
      wrapped([figure("Tove Jansson together with her mother.")]),
      p("two"),
      wrapped([figure("Ham and a portrait relief.")]),
      p("three"),
    ]);
  }

  it("names a figure the article lacks between two texts it kept", () => {
    const found = pageFigures(chapter().doc);
    assert.ok(found !== null);
    const article = `${prose("one")}\n${prose("two")}\n${prose("three")}`;
    assert.deepEqual(lostFigures(found, article).map((one) => one.place), [0, 1]);
  });

  it("does not name a figure whose caption the article says", () => {
    const found = pageFigures(chapter().doc);
    assert.ok(found !== null);
    const article = `${prose("one")}\nTove Jansson together\n  with her mother.\n${prose("two")}\n${prose("three")}`;
    assert.deepEqual(lostFigures(found, article).map((one) => one.place), [1]);
  });

  it("does not name a figure when the text on one side of it is not in the article", () => {
    const found = pageFigures(chapter().doc);
    assert.ok(found !== null);
    // The article ends with the second paragraph: the second figure is past its end.
    assert.deepEqual(lostFigures(found, `${prose("one")} ${prose("two")}`).map((one) => one.place), [0]);
    // Somebody else's article holds neither side of either.
    assert.deepEqual(lostFigures(found, "Somebody else's article."), []);
  });

  it("does not name the first thing or the last thing of a page", () => {
    const { doc } = page([figure("At the top of the page"), p("one"), figure("At the bottom of it")]);
    const found = pageFigures(doc);
    assert.ok(found !== null);
    assert.deepEqual(lostFigures(found, prose("one")), []);
  });
});

describe("freeFigures (D317)", () => {
  /** @param {number[]} places */
  const lost = (places) => places.map((place) => ({ place, caption: "", length: 0, before: "", after: "" }));

  it("lets every wrapper of nothing but the figure give way to it", () => {
    const { doc, body } = page([el("section", [p("one"), wrapped([figure("A caption")]), p("two")])]);
    assert.equal(freeFigures(doc, lost([0])), 1);
    assert.equal(shape(body), "body(section(p figure(img figcaption) p))");
  });

  it("lets a column of nothing but figures give way to them all, in their order", () => {
    // A wide window: the chapter's text is in the other column.
    const column = el("div", [wrapped([figure("The first")]), wrapped([figure("The second")])]);
    const { doc, body } = page([el("div", [column, el("div", [p("one"), p("two")])])]);
    assert.equal(freeFigures(doc, lost([0, 1])), 2);
    assert.equal(shape(body), "body(div(figure(img figcaption) figure(img figcaption) div(p p)))");
    const row = /** @type {FakeNode} */ (body.childNodes[0]);
    assert.deepEqual(row.childNodes.slice(0, 2).map((one) => one.textContent), ["The first", "The second"]);
  });

  it("stops at an element that holds a word, a picture or a figure of its own", () => {
    const withWord = el("div", [el("span", [text("Gallery")]), wrapped([figure("A caption")])]);
    const withPicture = el("div", [img("another"), el("div", [figure("A caption")])]);
    const withFigure = el("div", [el("div", [figure("A caption")]), el("figure", [el("blockquote")])]);
    const withVideo = el("div", [el("div", [figure("A caption")]), el("video")]);
    for (const [name, holder] of Object.entries({ withWord, withPicture, withFigure, withVideo })) {
      const { doc, body } = page([p("one"), holder, p("two")]);
      assert.equal(freeFigures(doc, lost([0])), 1, name);
      // The figure's own wrappers went; the element with something else stayed.
      const kept = /** @type {FakeNode} */ (body.childNodes[1]);
      assert.equal(kept, holder, name);
      assert.ok(kept.childNodes.some((child) => child.tagName === "FIGURE" && child.textContent === "A caption"), name);
    }
  });

  it("does not count a script or a noscript beside the figure", () => {
    const { doc, body } = page([p("one"), el("div", [el("noscript", [img("fallback")]), figure("A caption"), el("script", [text("load()")])]), p("two")]);
    assert.equal(freeFigures(doc, lost([0])), 1);
    assert.equal(shape(body), "body(p figure(img figcaption) p)");
  });

  it("leaves a list item and a table cell where they are", () => {
    const list = el("ul", [el("li", [el("div", [figure("In a list")])]), el("li", [el("div", [figure("In a list too")])])]);
    const table = el("table", [el("tr", [el("td", [figure("In a cell")])])]);
    const { doc, body } = page([p("one"), el("div", [list]), el("div", [table]), p("two")]);
    assert.equal(freeFigures(doc, lost([0, 1, 2])), 2);
    assert.equal(
      shape(body),
      "body(p div(ul(li(figure(img figcaption)) li(figure(img figcaption)))) div(table(tr(td(figure(img figcaption))))) p)",
    );
  });

  it("frees only the figures it was given, and leaves a wrapper they share with another", () => {
    const column = el("div", [el("div", [figure("Lost")]), el("div", [figure("Kept by the article")])]);
    const { doc, body } = page([p("one"), column, p("two")]);
    assert.equal(freeFigures(doc, lost([0])), 1);
    assert.equal(shape(body), "body(p div(figure(img figcaption) div(figure(img figcaption))) p)");
  });

  it("takes a picture out of the caption of a figure it was given, and of no other", () => {
    const triangle = () => el("img", [], { class: "triangle", src: "https://example.org/triangle.svg" });
    const first = figure("Lost", [triangle(), el("picture", [el("source"), triangle()])]);
    const second = figure("Kept by the article", [triangle()]);
    const { doc, body } = page([p("one"), first, p("two"), second, p("three")]);
    // Nothing gave way - the figure stands beside the text - and the figure is mended all the same.
    assert.equal(freeFigures(doc, lost([0])), 1);
    assert.equal(shape(body), "body(p figure(img figcaption) p figure(img figcaption(img)) p)");
    assert.equal(first.textContent, "Lost");
  });

  it("mends nothing where a figure stands beside the text already", () => {
    const { doc, body } = page([el("div", [p("one"), figure("A caption"), p("two")])]);
    const before = shape(body);
    assert.equal(freeFigures(doc, lost([0])), 0);
    assert.equal(freeFigures(doc, lost([7])), 0);
    assert.equal(freeFigures(doc, []), 0);
    assert.equal(shape(body), before);
  });

  it("never lets the body give way", () => {
    const { doc, body } = page([el("div", [figure("A page of one figure")])]);
    assert.equal(freeFigures(doc, lost([0])), 1);
    assert.equal(shape(body), "body(figure(img figcaption))");
  });
});

describe("bringsBack (D317)", () => {
  const found = pageFigures(
    page([
      el("h1", [text("A story")]),
      p("one"),
      wrapped([figure("Tove Jansson together with her mother.")]),
      p("two"),
      wrapped([figure("Ham and a portrait relief.")]),
      p("three"),
      el("div", [p("a comment")]),
    ]).doc,
  );
  assert.ok(found !== null);
  const lost = found.figures;
  const first = { text: `A story ${prose("one")} ${prose("two")} ${prose("three")}`, pictures: 1 };

  it("holds for the first answer with the figures brought back", () => {
    const second = {
      text: `A story\n${prose("one")}\nTove Jansson together with her mother.\n${prose("two")}\nHam and a portrait relief.\n${prose("three")}`,
      pictures: 3,
    };
    assert.equal(bringsBack(found, lost, first, second), true);
  });

  it("holds when some of the figures came back and not all", () => {
    const second = { text: `A story ${prose("one")} Ham and a portrait relief. ${prose("two")} ${prose("three")}`, pictures: 2 };
    assert.equal(bringsBack(found, lost, first, second), true);
  });

  it("fails when no figure came back", () => {
    assert.equal(bringsBack(found, lost, first, { ...first }), false);
  });

  it("fails when the second answer lost a text the first had, long or short", () => {
    const back = "Ham and a portrait relief.";
    assert.equal(bringsBack(found, lost, first, { text: `A story ${prose("one")} ${back} ${prose("three")}`, pictures: 2 }), false);
    assert.equal(bringsBack(found, lost, first, { text: `${prose("one")} ${back} ${prose("two")} ${prose("three")}`, pictures: 2 }), false);
  });

  it("fails when the second answer brought more than the figures", () => {
    // A larger part of the page taken for the article: the comment came too.
    const second = { text: `${first.text} Ham and a portrait relief. ${prose("a comment")}`, pictures: 2 };
    assert.equal(bringsBack(found, lost, first, second), false);
  });

  it("fails when a figure came back and a picture the first answer had did not", () => {
    const second = { text: `${first.text} Ham and a portrait relief.`, pictures: 1 };
    assert.equal(bringsBack(found, lost, first, second), false);
  });

  it("asks nothing about a text the first answer never held", () => {
    const short = { text: `A story ${prose("one")} ${prose("two")}`, pictures: 0 };
    const second = { text: `${short.text} Tove Jansson together with her mother.`, pictures: 1 };
    assert.equal(bringsBack(found, lost, short, second), true);
  });
});

describe("the figures check in the reader (D317)", () => {
  it("reads the figures of a page before Readability rewrites it, for every reading of it", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const reading = bodyOf(script, "readingOf");
    const figures = reading.indexOf("const figures = pageFigures(parsed);");
    const whole = reading.indexOf("wholeArticle(parsed, read)");
    assert.ok(figures !== -1 && whole > figures, "the figures are not read before the extractor runs");
    // Both readings of the copy check are such readings: the page as it came, and without its hidden copies.
    const saying = bodyOf(script, "articleSaidOnce");
    assert.match(saying, /const first = readingOf\(parsed, \(\) => parsePage\(page\)\);/);
    assert.match(saying, /const second = readingOf\(shown\(\), shown\);/);
  });

  it("asks about the figures last, over the reading that stands, and reads the page again only to mend it", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const mending = bodyOf(script, "articleWithFigures");
    assert.match(mending, /const \{ found, figures, read \} = articleSaidOnce\(page, parsed\);/);
    // No captioned figure, no article or no figure lost: the answer as it is, and no second parse.
    assert.match(mending, /if \(figures === null \|\| found === null \|\| typeof found\.textContent !== "string"\) return found;/);
    assert.match(mending, /const lost = lostFigures\(figures, found\.textContent\);\n\s+if \(lost\.length === 0\) return found;/);
    // A page there is nothing to mend on is not given to Readability again.
    assert.match(mending, /if \(freeFigures\(mended, lost\) === 0\) return found;/);
    // The mended page goes the whole way, with every later parse mended alike.
    assert.match(mending, /const doc = read\(\);\n\s+freeFigures\(doc, lost\);\n\s+return doc;/);
    assert.match(mending, /const second = wholeArticle\(mended, freed\);/);
    // And its answer stands only as the first one with figures brought back.
    assert.match(
      mending,
      /return bringsBack\(figures, lost, answerOf\(found, found\.textContent\), answerOf\(second, second\.textContent\)\)\s+\? second\s+: found;/,
    );
    assert.doesNotMatch(mending, /parsePage/);
    assert.match(bodyOf(script, "extractArticle"), /const found = articleWithFigures\(page, parsed\);/);
  });

  it("counts an answer's pictures in a parse of its own, never in the page", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    assert.match(
      bodyOf(script, "answerOf"),
      /new DOMParser\(\)\.parseFromString\(content, "text\/html"\)\.querySelectorAll\("img"\)\.length/,
    );
  });
});
