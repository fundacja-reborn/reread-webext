import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { dropParts, hiddenTwins, keepsAll, saidTwice } from "../src/lib/reader/hidden-twins.js";
import { HIDDEN_ATTRIBUTE } from "../src/lib/reader/page-html.js";

/**
 * A page in as much of a DOM as the module reads: node type, tag name,
 * children, text summed up the tree, whether an attribute stands, a parent
 * and `removeChild`. Nothing here parses - `node --test` has no DOM - so what
 * the test can pin down is the rule: what a block of text is, when a hidden
 * part only repeats the page, when an article says a text twice, and what an
 * answer may not lose. The page this was written for (tovejansson.com, every
 * chapter once in `d-md-none` and once in `d-none d-md-block`) is run through
 * a real parser, both halves of the path, in `tmp/dup-paragraphs/`, outside
 * the gate.
 *
 * @typedef {{
 *   nodeType: number,
 *   tagName: string,
 *   parentNode: FakeNode | null,
 *   childNodes: FakeNode[],
 *   marks: Set<string>,
 *   readonly textContent: string,
 *   hasAttribute: (name: string) => boolean,
 *   removeChild: (child: FakeNode) => FakeNode,
 * }} FakeNode
 */

/**
 * @param {string} tagName
 * @param {FakeNode[]} [children]
 * @param {{ hidden?: boolean }} [how] `hidden` is the content script's mark
 * @returns {FakeNode}
 */
function el(tagName, children = [], how = {}) {
  /** @type {FakeNode} */
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    parentNode: null,
    childNodes: [],
    marks: new Set(how.hidden === true ? [HIDDEN_ATTRIBUTE] : []),
    get textContent() {
      return node.childNodes.map((child) => child.textContent).join("");
    },
    hasAttribute: (name) => node.marks.has(name),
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
 * @param {string} tagName
 * @param {FakeNode[]} [children]
 */
function hidden(tagName, children = []) {
  return el(tagName, children, { hidden: true });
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
    marks: new Set(),
    textContent: data,
    hasAttribute: () => false,
    removeChild: (child) => child,
  };
}

/**
 * A paragraph's worth of text, long enough to tell a copy by, and unlike any
 * other: the seed makes it.
 *
 * @param {string} seed
 */
function prose(seed) {
  return `${seed}: ${"a word ".repeat(8)}and a full stop.`;
}

/**
 * The same text as an article's text holds it once whitespace is nobody's
 * business.
 *
 * @param {string} seed
 */
function bare(seed) {
  return prose(seed).replace(/\s+/g, "");
}

/**
 * @param {string} seed
 * @param {string} [tagName]
 */
function p(seed, tagName = "p") {
  return el(tagName, [text(prose(seed))]);
}

/**
 * The page under a body, and a document that answers the one selector the
 * module asks: every marked element, in document order, as the tree stands.
 *
 * @param {FakeNode[]} content
 */
function page(content) {
  const body = el("body", content);
  const doc = {
    body,
    /** @param {string} selector */
    querySelectorAll: (selector) => {
      assert.equal(selector, `[${HIDDEN_ATTRIBUTE}]`);
      /** @type {FakeNode[]} */
      const found = [];
      (function gather(/** @type {FakeNode} */ node) {
        for (const child of node.childNodes) {
          if (child.nodeType !== 1) continue;
          if (child.marks.has(HIDDEN_ATTRIBUTE)) found.push(child);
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
 * The layout the fix was written for: a chapter's text once in a column for
 * a narrow window and once in a column for a wide one, the page displaying
 * the wide one.
 */
function twoColumns() {
  return page([
    el("h1", [text("A story")]),
    el("div", [
      hidden("div", [p("one"), p("two")]),
      el("div", [p("one"), p("two")]),
    ]),
  ]);
}

/**
 * A stretch as the module keeps one: the text, and how often the page shows it.
 *
 * @param {string} seed
 * @param {number} [shown]
 */
function probe(seed, shown = 1) {
  return { text: bare(seed), shown };
}

describe("hiddenTwins (D316)", () => {
  it("has nothing to say for a page without a mark", () => {
    const { doc } = page([el("div", [p("one")]), el("div", [p("one")])]);
    assert.equal(hiddenTwins(doc), null);
  });

  it("has nothing to say for a document without a body", () => {
    const doc = { body: null, querySelectorAll: () => [hidden("div", [p("one")])] };
    assert.equal(hiddenTwins(/** @type {Document} */ (/** @type {unknown} */ (doc))), null);
  });

  it("names a hidden part whose text the page shows elsewhere", () => {
    const { doc } = twoColumns();
    const twins = hiddenTwins(doc);
    assert.deepEqual(twins?.parts, [
      { place: 0, texts: [bare("one"), bare("two")], probes: [probe("one"), probe("two")] },
    ]);
    // Every other text of the page, the heading included: what an answer may not lose.
    assert.deepEqual([...(twins?.texts ?? [])].sort(), ["Astory", bare("one"), bare("two")].sort());
  });

  it("leaves a hidden part that says something of its own: a collapsed section stays", () => {
    const { doc } = page([
      el("div", [p("one")]),
      hidden("div", [p("one"), p("only here")]),
    ]);
    assert.equal(hiddenTwins(doc), null);
  });

  it("lets a part differ from what the page shows by a twentieth of its text, and no more", () => {
    const copy = ["one", "two", "three", "four", "five", "six", "seven", "eight"];
    const caption = () => el("figcaption", [text("Tap to enlarge")]);
    // Eight paragraphs and a caption of the part's own: 13 characters in 475.
    const within = page([
      el("div", copy.map((seed) => p(seed))),
      hidden("div", [...copy.map((seed) => p(seed)), caption()]),
    ]);
    assert.equal(hiddenTwins(within.doc)?.parts.length, 1);
    // One paragraph and the same caption: 13 characters in 70.
    const over = page([el("div", [p("one")]), hidden("div", [p("one"), caption()])]);
    assert.equal(hiddenTwins(over.doc), null);
    // The text of a part that is no copy is a text an answer may not lose.
    const kept = page([el("div", [p("one")]), hidden("div", [p("one"), caption()]), hidden("div", [p("one")])]);
    assert.ok(hiddenTwins(kept.doc)?.texts.includes("Taptoenlarge"));
  });

  it("does not take a hidden part of short texts alone for a copy", () => {
    const { doc } = page([
      el("nav", [el("li", [text("Home")]), el("li", [text("About")])]),
      hidden("nav", [el("li", [text("Home")]), el("li", [text("About")])]),
    ]);
    assert.equal(hiddenTwins(doc), null);
  });

  it("wants the text shown: two hidden copies of one text are no copy of anything", () => {
    const { doc } = page([hidden("div", [p("one")]), hidden("div", [p("one")])]);
    assert.equal(hiddenTwins(doc), null);
  });

  it("compares text with its whitespace taken out", () => {
    const { doc } = page([
      el("p", [text("  A line of a poem,\n   and one more line of it,\n and a third.  ")]),
      hidden("div", [el("p", [text("A line of a poem,"), el("br"), text("and one more line of it,"), el("br"), text("and a third.")])]),
    ]);
    assert.deepEqual(hiddenTwins(doc)?.parts[0]?.probes, [
      { text: "Alineofapoem,andonemorelineofit,andathird.", shown: 1 },
    ]);
  });

  it("reads a block through what is emphasised or linked inside it", () => {
    const plain = el("p", [text("She lived with her brother, whom she loved deeply.")]);
    const marked = el("p", [
      text("She lived with "),
      el("a", [el("strong", [text("her brother")])]),
      el("span", [text(", whom she loved "), el("em", [text("deeply")]), text(".")]),
    ]);
    const { doc } = page([el("div", [marked]), hidden("div", [plain])]);
    assert.equal(hiddenTwins(doc)?.parts.length, 1);
  });

  it("takes the bare text of a container for a block, apart from the blocks inside it", () => {
    // tovejansson.com's chapter intro: text straight in a `<section>`, with
    // a rule after it in one copy and outside it in the other.
    const { doc } = page([
      el("div", [el("section", [text(prose("intro"))]), el("hr"), p("one")]),
      hidden("section", [text(prose("intro")), el("hr")]),
      hidden("div", [el("div", [el("div", [p("one")])])]),
    ]);
    assert.deepEqual(hiddenTwins(doc)?.parts, [
      { place: 0, texts: [bare("intro")], probes: [probe("intro")] },
      { place: 1, texts: [bare("one")], probes: [probe("one")] },
    ]);
  });

  it("does not let a wrapper's stray text swallow the blocks inside it", () => {
    const { doc } = page([
      el("div", [text("|"), p("one"), p("two")]),
      hidden("div", [p("one"), p("two")]),
    ]);
    assert.equal(hiddenTwins(doc)?.parts.length, 1);
  });

  it("takes a copy with a letter changed for the copy it is", () => {
    // The two fields of one form, kept by hand: a comma in one, a year
    // corrected in the other.
    const sentence = "She went to Stockholm (1945-49) to study engraving, before moving to Paris, as told in the book of 2002.";
    const drifted = "She went to Stockholm (1945-49) to study engraving before moving to Paris, as told in the book of 1998.";
    const { doc } = page([
      el("div", [p("one"), el("p", [text(sentence)]), p("two")]),
      hidden("div", [p("one"), el("p", [text(drifted)]), p("two")]),
    ]);
    const twins = hiddenTwins(doc);
    assert.equal(twins?.parts.length, 1);
    // The changed block is told by a stretch both copies share.
    const told = twins?.parts[0]?.probes[1]?.text ?? "";
    assert.equal(told, "ShewenttoStockholm(1945-49)tostudyengraving");
    assert.ok(sentence.replace(/\s+/g, "").includes(told));
  });

  it("finds a sentence that the other copy keeps in the block above", () => {
    // One copy opens the paragraph with the quote; the other shows the
    // quote as the chapter's intro and starts the paragraph after it.
    const quote = "“My father was a melancholy man but when a storm threatened he became a different person.”";
    const rest = "This is her description of her father, the sculptor, and of the adventures he took his children on.";
    const joined = el("p", [text(`${quote} ${rest}`)]);
    const apart = [el("section", [text(quote)]), el("p", [text(rest)])];

    const narrowHidden = page([el("div", apart), hidden("div", [joined])]);
    assert.equal(hiddenTwins(narrowHidden.doc)?.parts.length, 1);
    const wideHidden = page([el("div", [joined]), hidden("div", apart)]);
    assert.equal(hiddenTwins(wideHidden.doc)?.parts.length, 1);
  });

  it("does not measure a part none of whose long blocks begins or ends as a shown one does", () => {
    const shown = "The page shows this sentence in the middle of nothing else at all.";
    const { doc } = page([
      el("p", [text(shown)]),
      hidden("div", [el("p", [text(`A start of its own. ${shown} And an end of its own.`)])]),
    ]);
    assert.equal(hiddenTwins(doc), null);
  });

  it("gives up counting on a page too large to search, and leaves the part alone", () => {
    const copy = ["one", "two", "three", "four", "five", "six", "seven", "eight"];
    // Twenty characters of its own, then a text the page shows: twenty
    // searches that find nothing before the one that does.
    const late = () => el("p", [text(`Qqqqqqqqqqqqqqqqqqqq${prose("nine")}`)]);
    const content = () => [el("div", [...copy, "nine"].map((seed) => p(seed))), hidden("div", [...copy.map((seed) => p(seed)), late()])];

    assert.equal(hiddenTwins(page(content()).doc)?.parts.length, 1);
    // The same page with two million characters more to search through.
    const huge = el("p", [text("ab".repeat(1_000_000))]);
    assert.equal(hiddenTwins(page([...content(), huge]).doc), null);
  });

  it("leaves a hidden piece of a paragraph where it is", () => {
    const { doc } = page([
      p("one"),
      el("p", [text("Shown words, then "), hidden("span", [text(prose("one"))])]),
    ]);
    assert.equal(hiddenTwins(doc), null);
  });

  it("does not take what a hidden piece of a paragraph says for shown", () => {
    // A menu's description, once in a hidden `<span>` inside the shown link
    // and once in a hidden `<div>` beside it: the page shows neither.
    const lone = page([
      el("a", [text("Art"), hidden("span", [text(prose("described"))])]),
      hidden("div", [text(prose("described"))]),
    ]);
    assert.equal(hiddenTwins(lone.doc), null);

    // Beside a real copy, the piece's text is one more text an answer may
    // not lose, and the block around it says what the page shows of it.
    const beside = page([
      el("p", [text("Shown words, then "), hidden("span", [text("some hidden ones")]), text(" and more.")]),
      el("div", [p("one")]),
      hidden("div", [p("one")]),
    ]);
    const twins = hiddenTwins(beside.doc);
    assert.deepEqual(twins?.parts.map((part) => part.place), [1]);
    assert.deepEqual([...(twins?.texts ?? [])].sort(), ["Shownwords,thenandmore.", bare("one"), "somehiddenones"].sort());
  });

  it("never names a cell, a row or a column of a table", () => {
    for (const tagName of ["td", "th", "tr", "tbody", "thead", "tfoot", "caption", "colgroup", "col"]) {
      const { doc } = page([el("div", [p("one")]), hidden(tagName, [p("one")])]);
      assert.equal(hiddenTwins(doc), null, tagName);
    }
    // A whole table hidden is a part like any other.
    const whole = page([el("div", [p("one")]), hidden("table", [el("tr", [el("td", [text(prose("one"))])])])]);
    assert.equal(hiddenTwins(whole.doc)?.parts.length, 1);
  });

  it("takes the outermost mark for the part, and counts places over every marked element", () => {
    const { doc } = page([
      hidden("aside", [p("elsewhere")]),
      hidden("div", [p("one"), hidden("div", [p("two")])]),
      el("div", [p("one"), p("two")]),
    ]);
    // Places: aside 0, outer div 1, inner div 2. The inner one is a part of
    // the outer and no part of its own.
    const twins = hiddenTwins(doc);
    assert.deepEqual(twins?.parts.map((part) => [part.place, part.texts]), [[1, [bare("one"), bare("two")]]]);
    assert.ok(twins?.texts.includes(bare("elsewhere")));
  });

  it("does not read a script, a style, a template or a noscript as text", () => {
    for (const tagName of ["script", "style", "template", "noscript"]) {
      const { doc } = page([
        el("div", [p("one")]),
        hidden("div", [p("one"), el(tagName, [text(prose("code"))])]),
      ]);
      assert.equal(hiddenTwins(doc)?.parts.length, 1, tagName);
    }
  });

  it("is not fooled by a refrain: a text the page shows twice has no mark", () => {
    const { doc } = page([
      el("div", [p("verse"), p("refrain"), p("another verse"), p("refrain")]),
      hidden("div", [p("a menu of its own")]),
    ]);
    assert.equal(hiddenTwins(doc), null);
  });

  it("counts how often the page shows what a part repeats", () => {
    // A sentence in the text and once more as a quote pulled out of it.
    const { doc } = page([
      el("div", [p("quote"), el("blockquote", [text(prose("quote"))])]),
      hidden("div", [p("quote")]),
    ]);
    assert.deepEqual(hiddenTwins(doc)?.parts[0]?.probes, [probe("quote", 2)]);
  });
});

describe("saidTwice (D316)", () => {
  const twins = {
    parts: [
      { place: 0, texts: [bare("intro")], probes: [probe("intro")] },
      { place: 3, texts: [bare("one"), bare("two")], probes: [probe("one"), probe("two")] },
    ],
    texts: [bare("intro"), bare("one"), bare("two")],
  };

  it("names the parts whose text the article says more often than the page shows it", () => {
    const article = `${prose("intro")}\n${prose("one")}\n${prose("two")}\n${prose("one")}\n${prose("two")}`;
    assert.deepEqual(saidTwice(twins, article), [3]);
  });

  it("names a part by any one of its stretches", () => {
    const article = `${prose("one")} ${prose("two")} ${prose("two")} ${prose("intro")} ${prose("intro")}`;
    assert.deepEqual(saidTwice(twins, article), [0, 3]);
  });

  it("names nothing for an article that says everything once, or not at all", () => {
    assert.deepEqual(saidTwice(twins, `${prose("intro")} ${prose("one")} ${prose("two")}`), []);
    assert.deepEqual(saidTwice(twins, "Somebody else's article."), []);
  });

  it("reads the article's text with its whitespace taken out", () => {
    const broken = prose("intro").replaceAll(" ", "\n  ");
    assert.deepEqual(saidTwice(twins, `${prose("intro")}${broken}`), [0]);
  });

  it("does not take a quote the page itself shows twice for a copy", () => {
    const pulled = { parts: [{ place: 0, texts: [bare("quote")], probes: [probe("quote", 2)] }], texts: [] };
    assert.deepEqual(saidTwice(pulled, `${prose("quote")} ${prose("quote")}`), []);
    assert.deepEqual(saidTwice(pulled, `${prose("quote")} ${prose("quote")} ${prose("quote")}`), [0]);
  });
});

describe("dropParts (D316)", () => {
  it("takes the named parts out of a fresh parse, by their places", () => {
    const { doc, body } = twoColumns();
    assert.equal(dropParts(doc, [0]), 1);
    const row = /** @type {FakeNode} */ (body.childNodes[1]);
    assert.equal(row.childNodes.length, 1);
    assert.equal(row.textContent, prose("one") + prose("two"));
  });

  it("takes out a place that is not there no more than nothing", () => {
    const { doc, body } = twoColumns();
    const before = body.textContent;
    assert.equal(dropParts(doc, [5]), 0);
    assert.equal(dropParts(doc, []), 0);
    assert.equal(body.textContent, before);
  });

  it("counts the places as they stood before anything was taken out", () => {
    const { doc, body } = page([
      hidden("div", [p("one")]),
      hidden("div", [p("two")]),
      hidden("div", [p("three")]),
    ]);
    assert.equal(dropParts(doc, [0, 2]), 2);
    assert.equal(body.textContent, prose("two"));
  });
});

describe("keepsAll (D316)", () => {
  const twins = {
    parts: [
      // A copy with a letter of its own: told by the stretch both copies share.
      { place: 0, texts: [`${bare("one")}!`], probes: [probe("one")] },
      { place: 1, texts: [bare("two")], probes: [probe("two")] },
    ],
    texts: [bare("intro"), bare("one"), bare("two"), "Aheading", bare("a comment")],
  };

  it("holds when the second answer has every text the first had", () => {
    const first = `A heading ${prose("intro")} ${prose("one")}! ${prose("one")} ${prose("two")} ${prose("two")}`;
    const second = `A heading\n${prose("intro")}\n${prose("one")}\n${prose("two")}`;
    assert.equal(keepsAll(twins, [0, 1], first, second), true);
  });

  it("fails when the second answer lost a text the first had, long or short", () => {
    const first = `A heading ${prose("intro")} ${prose("one")} ${prose("one")}`;
    assert.equal(keepsAll(twins, [0], first, `A heading ${prose("one")}`), false);
    assert.equal(keepsAll(twins, [0], first, `${prose("intro")} ${prose("one")}`), false);
  });

  it("asks nothing about a text the first answer never held", () => {
    // The comment under the article was in neither answer.
    const first = `A heading ${prose("intro")} ${prose("one")} ${prose("one")}`;
    assert.equal(keepsAll(twins, [0], first, `A heading ${prose("intro")} ${prose("one")}`), true);
  });

  it("asks a part taken out by what the page shows of it, and a part left in by its own words", () => {
    // The first answer held the hidden copy of "one" alone - a letter of its
    // own and all. Taken out, its shown twin has to be there instead...
    const first = `${prose("one")}! ${prose("two")} ${prose("two")}`;
    assert.equal(keepsAll(twins, [0, 1], first, `${prose("one")} ${prose("two")}`), true);
    assert.equal(keepsAll(twins, [0, 1], first, prose("two")), false);
    // ...and left in, its own words are what may not go.
    assert.equal(keepsAll(twins, [1], first, `${prose("one")} ${prose("two")}`), false);
    assert.equal(keepsAll(twins, [1], first, `${prose("one")}! ${prose("two")}`), true);
  });
});

/**
 * The text of a function in a source file, from its name to the next
 * top-level declaration.
 *
 * @param {string} source
 * @param {string} name
 */
function bodyOf(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} is not in the file`);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start, end);
}

describe("the copy check in the reader (D316)", () => {
  it("reads the hidden parts before Readability rewrites the page, and reads the page again only for a text said twice", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const saying = bodyOf(script, "articleSaidOnce");
    const twins = saying.indexOf("const twins = hiddenTwins(parsed);");
    const first = saying.indexOf("const first = readingOf(parsed, () => parsePage(page));");
    assert.ok(twins !== -1 && first > twins, "the hidden parts are not read before the extractor runs");
    // No mark, no article or nothing said twice: the first reading, untouched.
    assert.match(saying, /if \(twins === null \|\| found === null \|\| typeof found\.textContent !== "string"\) return first;/);
    assert.match(saying, /const twice = saidTwice\(twins, found\.textContent\);\n\s+if \(twice\.length === 0\) return first;/);
    // Every parse of the second reading has the same parts taken out.
    assert.match(saying, /const doc = parsePage\(page\);\n\s+dropParts\(doc, twice\);\n\s+return doc;/);
    assert.match(saying, /const second = readingOf\(shown\(\), shown\);/);
    // And its answer stands only when nothing the first held is gone.
    assert.match(saying, /return keepsAll\(twins, twice, found\.textContent, second\.found\.textContent\) \? second : first;/);
    // A reading is the whole article over the page it was given, and how to parse that page again.
    assert.match(bodyOf(script, "readingOf"), /return \{ found: wholeArticle\(parsed, read\), figures, read \};/);
  });

  it("gives the body's mending a fresh parse of whichever page it is reading", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const whole = bodyOf(script, "wholeArticle");
    assert.match(whole, /const again = read\(\);/);
    assert.doesNotMatch(whole, /parsePage/);
  });

  it("is promised in the user guide", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(
      guide,
      /Some pages hold their text twice, once laid out for a narrow window and once for a wide one, and display one of the two\. The reader shows such a text once/,
    );
  });
});
