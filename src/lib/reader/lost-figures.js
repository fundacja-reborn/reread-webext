/**
 * Figures an article lost while it kept the text around them.
 *
 * Readability decides what of an article's container is junk by counting
 * (`_cleanConditionally`): a `<div>` with more than one picture and fewer
 * than half as many paragraphs goes, and so does one with little weight and a
 * fifth of its text in links. A `<figure>` is not asked - but the `<div>`s a
 * layout wraps it in are, and a wrapper holds nothing to count but the
 * figure. On tovejansson.com (2026) every chapter picture stands in four such
 * wrappers, and three different counts took all seven out of a story:
 *
 *   - the caption opens with a small triangle, itself a picture - two
 *     pictures and no paragraph in the wrapper;
 *   - a caption with a link in it is a third links, which the wrapper's
 *     parent, a class of no weight, is not forgiven;
 *   - in a wide window the text of a chapter is in the other column, so the
 *     column of its pictures is two pictures and no paragraph again.
 *
 * The text of every chapter came out whole, and nothing said that seven
 * photographs and their captions were missing.
 *
 * Nothing here decides what the article is - Readability does, once more when
 * it has to, as for a body cut into boxes (`split-body.js`) and for a text
 * the page holds twice (`hidden-twins.js`). This module reads the figures of
 * a page (`pageFigures`), tells which of them an extracted article lost
 * between two texts it kept (`lostFigures`), and mends a fresh parse of the
 * page for a second run (`freeFigures`): every element that holds nothing but
 * such figures gives way to them, so that a figure stands beside the text it
 * illustrates, where no count is taken of it. Whether the second answer may
 * replace the first is counted here too (`bringsBack`): it has to say every
 * text the first one said, bring back at least one of the figures, and bring
 * nothing else.
 *
 * Three things keep this from undoing what Readability does on purpose:
 *
 *   - a figure is looked at only when it has a picture and a caption. A
 *     caption is what a page writes under a picture of the article; the
 *     picture of a teaser, a logo or an advertisement has none;
 *   - the nearest text before the figure and the nearest text after it, long
 *     enough to tell by, both have to be in the article. A figure above the
 *     first paragraph or below the last one - beside the masthead, among the
 *     related stories - is left where Readability left it;
 *   - a figure the page was not displaying, and one inside an `<aside>`, a
 *     `<footer>` or a `<nav>`, is not looked at: those go by what they are,
 *     not by a count.
 *
 * A picture inside the caption of a figure that is brought back is taken out
 * on the way (D317). A caption is text about the picture above it, and a
 * picture standing in that text is an ornament of the layout: the triangle
 * here is twelve pixels wide. Left in, it would be one more picture the
 * article asks for. This is the only place a picture is ever taken out, and
 * only out of a figure that would otherwise not be there at all: told by its
 * address, its size or its `alt`, an ornament cannot be told from a diagram
 * (measured on 106 pages: a rule by address takes an infographic out of an
 * article, a rule by an empty `alt` every picture out of several).
 *
 * The DOM is touched through a handful of members - `body`,
 * `querySelectorAll`, `childNodes`, `nodeType`, `tagName`, `textContent`,
 * `hasAttribute`, `getAttribute`, `parentNode`, `insertBefore` and
 * `removeChild` - so that a test can hand it a small fake one. The pages this
 * was written for are run through a real parser in `tmp/caption-ornament/`,
 * outside the gate.
 */

import { INLINE, NOT_TEXT } from "./hidden-twins.js";
import { HIDDEN_ATTRIBUTE, HIDDEN_TEXT_MIN } from "./page-html.js";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * Where Readability takes everything out by the name of the element
 * (`aside`, `footer`) or of what it is for (`nav`): a figure in there is not
 * lost, it is left out.
 */
const APART = new Set(["ASIDE", "FOOTER", "NAV"]);

/**
 * What never gives way to a figure, and what no element that gives way may
 * hold beside its figures. The parts of a list and of a table, because a
 * figure in the place of an `<li>` or a `<td>` is no list and no table, and
 * Readability has rules of its own for a list of pictures. And everything
 * that is something to see or to use without being text: a wrapper with a
 * figure and a video is not a wrapper of the figure alone.
 */
const STAYS = new Set([
  "AUDIO", "BODY", "BUTTON", "CANVAS", "CAPTION", "COL", "COLGROUP", "DD", "DL", "DT", "EMBED",
  "FIGURE", "FORM", "HTML", "IFRAME", "IMG", "INPUT", "LI", "MATH", "OBJECT", "OL", "PICTURE",
  "SELECT", "SVG", "TABLE", "TBODY", "TD", "TEXTAREA", "TFOOT", "TH", "THEAD", "TR", "UL",
  "VIDEO",
]);

/**
 * A figure of the page: its place among the page's `<figure>` elements, in
 * document order - the same on every parse of the same page, which is how a
 * figure read off one parse is found in the next; its caption, the longest
 * block of text its `<figcaption>` holds; how much text it holds in all; and
 * the nearest text before it and after it that is no figure's own, long
 * enough to tell by (`HIDDEN_TEXT_MIN`) and displayed by the page - or null
 * where there is none. All text is kept with every whitespace taken out, as
 * the texts of a page and of an article made of it are compared everywhere
 * (`hidden-twins.js`).
 *
 * @typedef {{
 *   place: number,
 *   caption: string,
 *   length: number,
 *   before: string | null,
 *   after: string | null,
 * }} Figure
 */

/**
 * What a page holds for figures, read off one parse of it and good for every
 * other: the figures with a picture and a caption, in document order, and
 * every text of the page, block by block - what an answer may not lose.
 *
 * @typedef {{ figures: Figure[], texts: string[] }} PageFigures
 */

/**
 * A block while the page is being read: the pieces of its text, whether it
 * stands in a caption, and whether the page displays it.
 *
 * @typedef {{ pieces: string[], caption: boolean, seen: boolean }} Block
 */

/**
 * A figure while the page is being read: its place, its blocks, and whether a
 * picture was met in it outside its caption.
 *
 * @typedef {{ place: number, blocks: Block[], pictured: boolean }} Draft
 */

/**
 * Where the reading stands: the figure it is inside, if any; whether inside
 * that figure's caption; whether the page displays what is being read; and
 * whether a figure met here may be looked at.
 *
 * @typedef {{ draft: Draft | null, caption: boolean, seen: boolean, apart: boolean }} Within
 */

/**
 * @param {string} text
 */
function bare(text) {
  return text.replace(/\s+/g, "");
}

/**
 * An element's name as HTML has it. An `<svg>` in a page is `svg`.
 *
 * @param {Element} element
 */
function nameOf(element) {
  return element.tagName.toUpperCase();
}

/**
 * Whether the page was not displaying this element, as far as markup tells:
 * the attributes Readability itself takes for hidden, and the content
 * script's mark of what the stylesheet hid (`page-html.js`).
 *
 * @param {Element} element
 */
function unseen(element) {
  return (
    element.hasAttribute("hidden") ||
    element.hasAttribute(HIDDEN_ATTRIBUTE) ||
    element.getAttribute("aria-hidden") === "true" ||
    /display\s*:\s*none/i.test(element.getAttribute("style") ?? "")
  );
}

/**
 * Reads the text under an element into blocks, in reading order, and the
 * figures into drafts. A block is the text nodes that share a nearest
 * ancestor which is not an inline element, exactly as `hidden-twins.js` reads
 * one. A block of a figure is kept with the figure; every other block, and
 * every figure, goes to `order` where its first text - or the figure - stands.
 *
 * @param {Element} element
 * @param {Element} block the block this element's own text belongs to
 * @param {Within} within
 * @param {{
 *   places: Map<Element, number>,
 *   blocks: Map<Element, Block>,
 *   order: (Block | Draft)[],
 * }} reading
 */
function read(element, block, within, reading) {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === TEXT_NODE) {
      const text = child.textContent ?? "";
      if (text.trim() === "") continue;
      let known = reading.blocks.get(block);
      if (known === undefined) {
        known = { pieces: [], caption: within.caption, seen: within.seen };
        reading.blocks.set(block, known);
        if (within.draft === null) reading.order.push(known);
        else within.draft.blocks.push(known);
      }
      // A hidden piece of a shown block - half a sentence in a hidden
      // `<span>` - is left out, so that the block says what the page shows.
      if (known.seen && !within.seen) continue;
      known.pieces.push(text);
      continue;
    }
    if (child.nodeType !== ELEMENT_NODE) continue;
    const inner = /** @type {Element} */ (child);
    const name = nameOf(inner);
    if (NOT_TEXT.has(name)) continue;

    const seen = within.seen && !unseen(inner);
    const apart = within.apart || APART.has(name);
    let draft = within.draft;
    let caption = within.caption;
    if (draft !== null) {
      if (name === "FIGCAPTION") caption = true;
      else if (!caption && (name === "IMG" || name === "PICTURE")) draft.pictured = true;
    } else if (name === "FIGURE" && seen && !apart) {
      // The outermost figure is the figure; one inside it is a part of it.
      draft = { place: reading.places.get(inner) ?? -1, blocks: [], pictured: false };
    }

    const inside = { draft, caption, seen, apart };
    if (INLINE.has(name)) read(inner, block, inside, reading);
    else read(inner, inner, inside, reading);

    if (draft === null || within.draft !== null) continue;
    // The figure has been read: one with a picture and a caption is a figure
    // to ask about, any other is text like the text around it.
    if (draft.place !== -1 && draft.pictured && draft.blocks.some((one) => one.caption)) {
      reading.order.push(draft);
    } else {
      reading.order.push(...draft.blocks);
    }
  }
}

/**
 * @param {Block} block
 */
function textOf(block) {
  return bare(block.pieces.join(""));
}

/**
 * What the page holds for figures, or null when it holds none with a picture
 * and a caption - most pages, and for those nothing is read at all beyond the
 * question whether there is a caption anywhere.
 *
 * @param {Document} doc the page as parsed, before Readability has been at it
 * @returns {PageFigures | null}
 */
export function pageFigures(doc) {
  const body = doc.body;
  if (body === null || doc.querySelectorAll("figcaption").length === 0) return null;

  /** @type {Map<Element, number>} */
  const places = new Map();
  Array.from(doc.querySelectorAll("figure")).forEach((figure, place) => places.set(figure, place));

  /** @type {(Block | Draft)[]} */
  const order = [];
  read(body, body, { draft: null, caption: false, seen: true, apart: false }, { places, blocks: new Map(), order });

  /** @type {Figure[]} */
  const figures = [];
  /** @type {Set<string>} */
  const texts = new Set();
  /**
   * The nearest text that may stand for the surroundings, so far.
   *
   * @type {string | null}
   */
  let near = null;
  /**
   * The figures still waiting for the text after them.
   *
   * @type {Figure[]}
   */
  let waiting = [];
  for (const item of order) {
    if ("pieces" in item) {
      const text = textOf(item);
      if (text === "") continue;
      texts.add(text);
      if (!item.seen || text.length < HIDDEN_TEXT_MIN) continue;
      near = text;
      for (const figure of waiting) figure.after = text;
      waiting = [];
      continue;
    }

    let caption = "";
    let length = 0;
    for (const block of item.blocks) {
      const text = textOf(block);
      if (text === "") continue;
      texts.add(text);
      length += text.length;
      if (block.caption && text.length > caption.length) caption = text;
    }
    // A caption of no words is no caption to ask an article about.
    if (caption === "") continue;
    /** @type {Figure} */
    const figure = { place: item.place, caption, length, before: near, after: null };
    figures.push(figure);
    waiting.push(figure);
  }

  return figures.length === 0 ? null : { figures, texts: Array.from(texts) };
}

/**
 * The figures an extracted article lost between texts it kept: the article
 * does not say the figure's caption, and says both the text before the
 * figure and the text after it. A figure with no such text on one side - the
 * first thing or the last thing of a page - is not named, and neither is one
 * whose caption the article says: by its own figure, or by any other text
 * that happens to say the same, which for a caption of two words is left as
 * a figure nobody asks about.
 *
 * @param {PageFigures} page
 * @param {string} text an extracted article's text
 * @returns {Figure[]}
 */
export function lostFigures(page, text) {
  const article = bare(text);
  return page.figures.filter(
    (figure) =>
      figure.before !== null &&
      figure.after !== null &&
      !article.includes(figure.caption) &&
      article.includes(figure.before) &&
      article.includes(figure.after),
  );
}

/**
 * Whether an element holds nothing but the named figures: no text of its
 * own, and nothing that stays (`STAYS`). What is no text of a page - a
 * script, a `<noscript>` - is not counted.
 *
 * @param {Element} element
 * @param {Set<Element>} named
 * @returns {boolean}
 */
function holdsOnly(element, named) {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === TEXT_NODE) {
      if ((child.textContent ?? "").trim() !== "") return false;
      continue;
    }
    if (child.nodeType !== ELEMENT_NODE) continue;
    const inner = /** @type {Element} */ (child);
    if (named.has(inner)) continue;
    const name = nameOf(inner);
    if (NOT_TEXT.has(name)) continue;
    if (STAYS.has(name) || !holdsOnly(inner, named)) return false;
  }
  return true;
}

/**
 * Takes the pictures out of the captions under an element, each with the
 * `<picture>` it stands in, if it stands in one.
 *
 * @param {Element} element
 * @param {boolean} caption whether the element is inside a caption
 * @returns {number} how many were taken out
 */
function dropOrnaments(element, caption) {
  let dropped = 0;
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType !== ELEMENT_NODE) continue;
    const inner = /** @type {Element} */ (child);
    const name = nameOf(inner);
    if (caption && (name === "IMG" || name === "PICTURE")) {
      element.removeChild(inner);
      dropped += 1;
      continue;
    }
    dropped += dropOrnaments(inner, caption || name === "FIGCAPTION");
  }
  return dropped;
}

/**
 * Mends the page for a second run: the pictures inside the captions of the
 * named figures go, and every element that holds nothing but named figures
 * gives way to them - the outermost such element is replaced by its figures,
 * in the order they stood in. A figure is then a child of something that
 * holds more than figures: the text it illustrates, as a rule. Nothing moves
 * past anything else, so the article reads in the order the page has it.
 * Runs over a fresh parse: Readability has rewritten the document the figures
 * were read from.
 *
 * @param {Document} doc
 * @param {Figure[]} lost the figures to free, as `lostFigures` named them
 * @returns {number} how many figures were mended; with none, the page is as
 *   it was and a second run would give the first answer again
 */
export function freeFigures(doc, lost) {
  const all = Array.from(doc.querySelectorAll("figure"));
  /** @type {Element[]} */
  const figures = [];
  for (const { place } of lost) {
    const figure = all[place];
    if (figure !== undefined) figures.push(figure);
  }
  const named = new Set(figures);
  /** @type {Set<Element>} */
  const mended = new Set();
  for (const figure of figures) {
    if (dropOrnaments(figure, false) > 0) mended.add(figure);
  }

  // The outermost element that holds nothing but named figures, for each
  // figure that stands in one; figures that share it leave it together.
  /** @type {Map<Element, Element[]>} */
  const wrappers = new Map();
  for (const figure of figures) {
    let top = figure;
    for (let parent = top.parentNode; parent !== null && parent.nodeType === ELEMENT_NODE; parent = top.parentNode) {
      const wrapper = /** @type {Element} */ (parent);
      if (STAYS.has(nameOf(wrapper)) || !holdsOnly(wrapper, named)) break;
      top = wrapper;
    }
    if (top === figure) continue;
    const together = wrappers.get(top);
    if (together === undefined) wrappers.set(top, [figure]);
    else together.push(figure);
  }
  for (const [wrapper, together] of wrappers) {
    const parent = wrapper.parentNode;
    if (parent === null) continue;
    for (const figure of together) {
      parent.insertBefore(figure, wrapper);
      mended.add(figure);
    }
    parent.removeChild(wrapper);
  }
  return mended.size;
}

/**
 * An answer of Readability as it is compared here: its text, and how many
 * pictures its markup holds.
 *
 * @typedef {{ text: string, pictures: number }} Answer
 */

/**
 * Whether the answer made of the mended page is the first answer with
 * figures brought back, and nothing else. Four things are asked of it: that
 * it says the caption of at least one of the lost figures; that it holds a
 * picture more for every figure it brought back; that it grew by no more
 * than the text of those figures - a second run that took a larger part of
 * the page for the article brings more than figures, and is not wanted; and
 * that it says every text of the page the first answer said.
 *
 * @param {PageFigures} page
 * @param {Figure[]} lost the figures the page was mended for
 * @param {Answer} first the article made of the page as it was
 * @param {Answer} second the article made of the mended page
 * @returns {boolean}
 */
export function bringsBack(page, lost, first, second) {
  const before = bare(first.text);
  const after = bare(second.text);
  const back = lost.filter((figure) => after.includes(figure.caption));
  if (back.length === 0) return false;
  if (second.pictures < first.pictures + back.length) return false;
  const room = back.reduce((sum, figure) => sum + figure.length, 0);
  if (after.length > before.length + room) return false;
  return page.texts.every((text) => !before.includes(text) || after.includes(text));
}
