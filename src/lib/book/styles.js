/**
 * What a book's own stylesheet says that the reader must not lose (D323).
 *
 * The rebuild takes `class` and `style` off every element (`sanitize.js`):
 * the reader's typography is the reader's, and a book cannot bring its
 * layout in. But two things a book says in its stylesheet are not layout:
 *
 *   - **emphasis.** A file converted by a tool writes bold and italic as
 *     `<span class="bold">` as often as `<b>`, and the class means nothing
 *     once the stylesheet is gone - the words came out plain. A book's
 *     `<i>` kept its italics and its `<span class="b">` lost its bold,
 *     which is how the loss was first seen (report of 2026-12-11);
 *   - **what is not shown.** A shop marks the copy it sells with a string
 *     of characters in an element the stylesheet hides. Every reading
 *     system honours the stylesheet and shows nothing; the reader, having
 *     dropped the stylesheet, showed the string in the middle of the text.
 *     Another shop hides its string with no stylesheet at all: a `style`
 *     attribute that sets it in white, one pixel tall (report of
 *     2026-12-12). Of those two the size is the one read here - text two
 *     pixels tall or less has no room for the shape of a letter, whatever
 *     its colour, while white text is hidden only on a white page and a
 *     book may well print white on a dark box.
 *
 * So the import reads the stylesheets a chapter links - and its `<style>`
 * elements, and its `style` attributes - for exactly these: `font-weight`,
 * `font-style` (and the `font` shorthand), `display`, `visibility` and a
 * `font-size` too small to read. Emphasis is then written into the chapter as the
 * `<b>` and `<i>` the rebuild keeps, and what the book hides is taken out
 * before the rebuild. Nothing else of a stylesheet is read, and nothing of
 * it is stored: the text a book becomes is still elements from the allowed
 * list and no attribute of the book's.
 *
 * Everything here is decided without a stylesheet engine. A sheet is cut
 * into rules by a scanner (`sheetRules`), a selector is weighed by counting
 * (`selectorWeight`), and the cascade is the three steps that matter for
 * five properties: `!important` first, then the heavier selector, then the
 * later rule (`cascade`). Which elements a selector names is the parser's
 * own answer - `querySelectorAll` on the inert chapter, in the import
 * (`reader/book-styles.js`) - so no selector is interpreted here.
 *
 * What is left out, deliberately:
 *
 *   - rules inside `@media`, `@supports` and every other at-rule. Whether
 *     such a rule applies depends on a device this code knows nothing of
 *     (`@media amzn-kf8`), and a rule nobody is sure of is not applied;
 *   - `@import`: a sheet's rules are the ones written in it;
 *   - taking emphasis away. A heading the book wants in a light weight, a
 *     `<b>` the stylesheet turns plain - the text keeps the elements it
 *     has, and the reader's stylesheet decides how they look.
 */

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * What a declaration says of one thing, and whether it insists. A claim on
 * the size may add that the size is a `share` of the size around it (`em`,
 * `%`, `inherit`): such a size is something on its own and nothing inside
 * an element whose size is nothing.
 *
 * @typedef {{ value: boolean, important: boolean, share?: true }} Claim
 */

/**
 * The five things read off a declaration block, each said or not:
 * `bold` and `italic` are emphasis; `gone` is `display: none`, `unseen` is
 * `visibility: hidden` and `tiny` is a `font-size` too small to read - the
 * three ways a book shows no sign of an element.
 *
 * @typedef {"bold" | "italic" | "gone" | "unseen" | "tiny"} Mark
 * @typedef {Partial<Record<Mark, Claim>>} Said
 */

/** @type {Mark[]} */
const MARKS = ["bold", "italic", "gone", "unseen", "tiny"];

/**
 * A rule worth keeping: its selectors, one by one with the weight of each,
 * and what its declarations say.
 *
 * @typedef {{ selectors: { text: string, weight: number }[], says: Said }} StyleRule
 */

/**
 * The weight an inline `style` attribute is given: above any selector a
 * stylesheet could write, below nothing but `!important`.
 */
export const INLINE_WEIGHT = 1e9;

/**
 * Cuts text at a separator, leaving alone what stands inside quotes,
 * parentheses and brackets: the `;` in `url(data:image/png;base64,...)` and
 * the `,` in `:is(h1, h2)` separate nothing.
 *
 * @param {string} text
 * @param {string} separator one character
 * @returns {string[]}
 */
function splitOutside(text, separator) {
  /** @type {string[]} */
  const parts = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if (quote !== "") {
      if (char === "\\") at += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (char === separator && depth === 0) {
      parts.push(text.slice(from, at));
      from = at + 1;
    }
  }
  parts.push(text.slice(from));
  return parts;
}

/** A length of nothing, in any unit: `0`, `0px`, `0.0em`, `0%`. */
const NOTHING = /^(?:0+(?:\.0*)?|\.0+)(?:[a-z]+|%)?$/;

/**
 * CSS pixels in one of each unit that names a length by itself. A unit that
 * is not here either depends on the text around (`em`, `%`) or on a window
 * this code knows nothing of (`vw`).
 */
const PIXELS = new Map([
  ["px", 1],
  ["pt", 96 / 72],
  ["pc", 16],
  ["in", 96],
  ["cm", 96 / 2.54],
  ["mm", 96 / 25.4],
  ["q", 96 / 101.6],
]);

/**
 * The tallest text, in CSS pixels, that nobody can read: at two pixels a
 * lower-case letter is one pixel tall. A shop's mark is set at `1px`; the
 * smallest text a book means to be read (a note's number, a caption) is
 * several times this.
 */
export const UNREADABLE_PIXELS = 2;

/** Units that give a size as a share of the size around the element. */
const SHARE_UNITS = new Set(["em", "%", "ex", "ch"]);

/** Words that do the same. */
const SHARE_WORDS = new Set(["larger", "smaller", "inherit", "unset", "revert", "revert-layer"]);

/**
 * What a `font-size` comes to: `tiny` for a size of nothing in any unit and
 * for a length of `UNREADABLE_PIXELS` or less in a unit that names a length
 * by itself; `share` for a size that depends on the size around. A share
 * above nothing is never `tiny` by itself: `0.1em` of a heading is not
 * `0.1em` of a note, and a rule nobody is sure of is not applied.
 *
 * @param {string} value a `font-size`, lower case
 * @returns {{ tiny: boolean, share: boolean }}
 */
function sizeOf(value) {
  if (NOTHING.test(value)) return { tiny: true, share: false };
  if (SHARE_WORDS.has(value)) return { tiny: false, share: true };
  const length = /^(\d*\.?\d+)([a-z]+|%)$/.exec(value);
  if (length === null) return { tiny: false, share: false };
  const unit = length[2] ?? "";
  if (SHARE_UNITS.has(unit)) return { tiny: false, share: true };
  const pixels = PIXELS.get(unit);
  return { tiny: pixels !== undefined && Number(length[1]) * pixels <= UNREADABLE_PIXELS, share: false };
}

/** The sizes the `font` shorthand takes as words. */
const SIZE_WORDS = new Set([
  "xx-small", "x-small", "small", "medium", "large", "x-large", "xx-large", "xxx-large", "larger", "smaller",
]);

/**
 * @param {string} value a `font-weight`, lower case
 * @returns {boolean | null} null for a value that names no weight
 */
function weightOf(value) {
  if (value === "bold" || value === "bolder") return true;
  if (value === "normal" || value === "lighter") return false;
  // A number, as the property takes it: 600 and above is what a face
  // without a semibold draws as bold.
  if (/^\d{1,4}(?:\.\d+)?$/.test(value)) return Number(value) >= 600;
  return null;
}

/**
 * @param {string} value a `font-style`, lower case
 * @returns {boolean | null}
 */
function slantOf(value) {
  if (value === "italic" || value.startsWith("oblique")) return true;
  if (value === "normal") return false;
  return null;
}

/**
 * What a declaration block says of the five marks - the inside of a rule's
 * braces, or a `style` attribute. A later declaration of one property
 * replaces an earlier one unless the earlier one insists and it does not.
 *
 * The `font` shorthand sets every part it does not name back to normal, so
 * it says something of weight and slant whatever it names; a size of
 * nothing in it is read as `font-size` would be.
 *
 * @param {string} block
 * @returns {Said}
 */
export function declarationsSay(block) {
  /** @type {Said} */
  const said = {};
  /**
   * @param {Mark} mark
   * @param {boolean | null} value
   * @param {boolean} important
   * @param {boolean} [share] for the size: a share of the size around
   */
  const say = (mark, value, important, share = false) => {
    if (value === null) return;
    const before = said[mark];
    if (before !== undefined && before.important && !important) return;
    said[mark] = share ? { value, important, share: true } : { value, important };
  };

  for (const declaration of splitOutside(block, ";")) {
    const colon = declaration.indexOf(":");
    if (colon === -1) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    let value = declaration.slice(colon + 1).trim().toLowerCase();
    const important = /!\s*important$/.test(value);
    if (important) value = value.replace(/!\s*important$/, "").trim();
    if (value === "") continue;

    if (property === "font-weight") say("bold", weightOf(value), important);
    else if (property === "font-style") say("italic", slantOf(value), important);
    else if (property === "display") say("gone", value === "none", important);
    else if (property === "visibility") say("unseen", value === "hidden" || value === "collapse", important);
    else if (property === "font-size") {
      const size = sizeOf(value);
      say("tiny", size.tiny, important, size.share);
    }
    else if (property === "font") {
      // Weight and slant stand before the size, the family after it: the
      // words are read up to the size and no further, so a face named
      // "Bold Display" says nothing of weight.
      let bold = false;
      let italic = false;
      /** @type {{ tiny: boolean, share: boolean } | null} */
      let tiny = null;
      for (const word of value.split(/\s+/)) {
        const size = word.split("/")[0] ?? "";
        if (NOTHING.test(size) || /^[\d.]+(?:[a-z]+|%)$/.test(size) || SIZE_WORDS.has(size)) {
          tiny = sizeOf(size);
          break;
        }
        if (weightOf(word) === true) bold = true;
        if (slantOf(word) === true) italic = true;
      }
      // No size, no shorthand: `inherit`, a system font (`caption`), or a
      // value no browser would take either.
      if (tiny === null) continue;
      say("bold", bold, important);
      say("italic", italic, important);
      say("tiny", tiny.tiny, important, tiny.share);
    }
  }
  return said;
}

/**
 * How much a selector weighs against another: ids count most, then classes,
 * attributes and pseudo-classes, then element names - the specificity of
 * the cascade, as one number. Counted off the text, which is enough for
 * telling `.bold` from `p`: what a pseudo-class holds in its parentheses is
 * not looked into, and the class itself is counted.
 *
 * @param {string} selector one selector, no commas at the top
 * @returns {number}
 */
export function selectorWeight(selector) {
  let ids = 0;
  let classes = 0;
  let names = 0;
  let rest = selector.replace(/\[[^\]]*\]/g, () => {
    classes += 1;
    return " ";
  });
  // Innermost parentheses first, until none is left.
  for (let before = ""; before !== rest; ) {
    before = rest;
    rest = rest.replace(/\([^()]*\)/g, " ");
  }
  rest = rest.replace(/::[\w-]+/g, () => {
    names += 1;
    return " ";
  });
  rest = rest.replace(/#[\w-]+/g, () => {
    ids += 1;
    return " ";
  });
  rest = rest.replace(/[.:][\w-]+/g, () => {
    classes += 1;
    return " ";
  });
  for (const word of rest.split(/[\s>+~*|]+/)) {
    if (/^[\w-]+$/.test(word)) names += 1;
  }
  return ids * 1e6 + classes * 1e3 + names;
}

/**
 * A selector as `querySelectorAll` can take it over a chapter parsed as
 * HTML. A stylesheet written for XHTML names the `epub:type` attribute with
 * a namespace prefix (`[epub|type~="footnote"]`); the HTML parser knows no
 * namespaces and keeps the attribute under its whole name, colon and all,
 * and a selector reaches that name with the colon escaped.
 *
 * @param {string} selector
 * @returns {string}
 */
function forHtml(selector) {
  return selector.replace(/\[\s*([a-z][\w-]*)\|([a-z][\w-]*)/gi, "[$1\\:$2");
}

/**
 * The rules of a stylesheet that say something of the five marks, in the
 * order written. Comments go first; an at-rule goes whole, to its `;` or to
 * the end of its block (see the header for why); a rule whose declarations
 * say nothing this module reads is not kept, so a stylesheet of nine
 * hundred rules costs the import a dozen.
 *
 * @param {string} css
 * @returns {StyleRule[]}
 */
export function sheetRules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  /** @type {StyleRule[]} */
  const rules = [];

  let at = 0;
  while (at < text.length) {
    // The prelude: up to the block's brace, or - for an at-rule without a
    // block - the semicolon.
    let quote = "";
    let end = at;
    for (; end < text.length; end += 1) {
      const char = text[end] ?? "";
      if (quote !== "") {
        if (char === "\\") end += 1;
        else if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === "{" || char === ";" || char === "}") break;
    }
    const prelude = text.slice(at, end).trim();
    const stop = text[end];
    if (stop !== "{") {
      // `@import "a.css";`, a stray brace, or the end of the sheet.
      at = end + 1;
      continue;
    }

    // The block: to its own closing brace, whatever it nests.
    let depth = 1;
    let close = end + 1;
    quote = "";
    for (; close < text.length && depth > 0; close += 1) {
      const char = text[close] ?? "";
      if (quote !== "") {
        if (char === "\\") close += 1;
        else if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
    }
    const block = text.slice(end + 1, depth === 0 ? close - 1 : close);
    at = close;

    if (prelude === "" || prelude.startsWith("@")) continue;
    const says = declarationsSay(block);
    if (Object.keys(says).length === 0) continue;
    const selectors = splitOutside(prelude, ",")
      .map((one) => one.trim())
      .filter((one) => one !== "")
      .map((one) => ({ text: forHtml(one), weight: selectorWeight(one) }));
    if (selectors.length > 0) rules.push({ selectors, says });
  }
  return rules;
}

/**
 * What the styles of a chapter come to for one element: each mark `true`,
 * `false`, or `null` where nothing said anything of it; and `share`, true
 * where the size that won is a share of the size around the element.
 *
 * @typedef {Record<Mark, boolean | null> & { share: boolean }} Settled
 */

/**
 * The cascade for the five marks, over keys of any kind - elements in the
 * import, anything in a test. Claims are made in the order the styles are
 * written; of two claims on one mark of one key the one that insists wins,
 * then the heavier, then the later.
 *
 * @template K
 * @returns {{
 *   claim: (key: K, said: Said, weight: number) => void,
 *   of: (key: K) => Settled,
 * }}
 */
export function cascade() {
  /** @type {Map<K, Partial<Record<Mark, { value: boolean, important: boolean, weight: number, share: boolean }>>>} */
  const held = new Map();
  return {
    claim(key, said, weight) {
      let marks = held.get(key);
      for (const mark of MARKS) {
        const claim = said[mark];
        if (claim === undefined) continue;
        if (marks === undefined) {
          marks = {};
          held.set(key, marks);
        }
        const before = marks[mark];
        if (before !== undefined) {
          if (before.important && !claim.important) continue;
          if (before.important === claim.important && before.weight > weight) continue;
        }
        marks[mark] = { value: claim.value, important: claim.important, weight, share: claim.share === true };
      }
    },
    of(key) {
      const marks = held.get(key);
      return {
        bold: marks?.bold?.value ?? null,
        italic: marks?.italic?.value ?? null,
        gone: marks?.gone?.value ?? null,
        unseen: marks?.unseen?.value ?? null,
        tiny: marks?.tiny?.value ?? null,
        share: marks?.tiny?.share ?? false,
      };
    },
  };
}

/**
 * Elements that begin a line of their own. One of them inside an element
 * means the element is a container, and emphasis is written inside the
 * blocks it holds rather than around them - a `<b>` around a paragraph is
 * not markup the rebuild or the packer should meet.
 */
const BLOCKS = new Set([
  "address", "article", "aside", "blockquote", "caption", "dd", "details", "div", "dl", "dt",
  "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li",
  "main", "nav", "ol", "p", "pre", "section", "table", "tbody", "td", "tfoot", "th", "thead",
  "tr", "ul",
]);

/** Elements the reader draws bold with no stylesheet's help. */
export const BOLD_BY_NAME = new Set(["b", "strong", "h1", "h2", "h3", "h4", "h5", "h6", "th"]);

/** Elements the reader draws slanted with no stylesheet's help. */
export const ITALIC_BY_NAME = new Set(["i", "em", "cite", "var", "dfn", "address"]);

/**
 * @param {Element} element
 * @returns {boolean}
 */
function holdsBlock(element) {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType !== ELEMENT_NODE) continue;
    const inner = /** @type {Element} */ (child);
    if (BLOCKS.has(inner.localName) || holdsBlock(inner)) return true;
  }
  return false;
}

/**
 * Whether the element holds a word anywhere inside: a `<span class="bold">`
 * around a space or a picture has nothing to draw bold.
 *
 * @param {Element} element
 * @returns {boolean}
 */
function holdsWords(element) {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === TEXT_NODE) {
      if ((child.nodeValue ?? "").trim() !== "") return true;
    } else if (child.nodeType === ELEMENT_NODE && holdsWords(/** @type {Element} */ (child))) {
      return true;
    }
  }
  return false;
}

/**
 * Whether anything inside the element is told `false` - a word set back to
 * plain in the middle of a bold run, which a wrapper around the whole run
 * would draw bold again.
 *
 * @param {Element} element
 * @param {(element: Element) => boolean | null} declared
 * @returns {boolean}
 */
function takenBack(element, declared) {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType !== ELEMENT_NODE) continue;
    const inner = /** @type {Element} */ (child);
    if (declared(inner) === false || takenBack(inner, declared)) return true;
  }
  return false;
}

/**
 * Writes one kind of emphasis into a chapter as an element: wherever the
 * book's styles want the text emphasized and no element around it says so
 * already, the text is wrapped in `tag`. The wrapper goes as far out as it
 * can without holding a block - around everything a `<span class="bold">`
 * holds, around each run of text of a `<div class="bold">` that holds
 * paragraphs - and never around text an inner element sets back to plain.
 *
 * Emphasis is only ever added (see the header). The walk reads
 * `childNodes`, `nodeType`, `localName` and `nodeValue`, and writes through
 * `ownerDocument.createElement`, `appendChild` and `replaceChild`, so a
 * test can hand it a small fake tree.
 *
 * @param {Element} root the chapter's body
 * @param {(element: Element) => boolean | null} declared what the styles
 *   come to for this element and this kind of emphasis
 * @param {Set<string>} byName elements that carry it by their name alone
 * @param {string} tag the element that carries it into the rebuilt text
 * @returns {number} how many wrappers were written
 */
export function writeEmphasis(root, declared, byName, tag) {
  let written = 0;

  /**
   * @param {Element} parent
   * @param {Node[]} nodes children of `parent`, moved into a new wrapper
   *   standing where the first of them stood
   */
  const wrap = (parent, nodes) => {
    const [first] = nodes;
    if (first === undefined) return;
    const wrapper = parent.ownerDocument.createElement(tag);
    parent.replaceChild(wrapper, first);
    for (const node of nodes) wrapper.appendChild(node);
    written += 1;
  };

  /**
   * @param {Element} element
   * @param {boolean} wanted what the styles come to, inherited down to here
   * @param {boolean} shown whether an element around says so by its name
   */
  const walk = (element, wanted, shown) => {
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === TEXT_NODE) {
        // Whitespace between blocks is indentation, not text to emphasize.
        if (wanted && !shown && (child.nodeValue ?? "").trim() !== "") wrap(element, [child]);
        continue;
      }
      if (child.nodeType !== ELEMENT_NODE) continue;
      const inner = /** @type {Element} */ (child);
      const named = byName.has(inner.localName);
      const wants = declared(inner) ?? (named ? true : wanted);
      const shows = named || shown;
      if (wants && !shows && !holdsBlock(inner) && !takenBack(inner, declared)) {
        if (holdsWords(inner)) wrap(inner, Array.from(inner.childNodes));
        continue;
      }
      walk(inner, wants, shows);
    }
  };

  walk(root, declared(root) ?? false, false);
  return written;
}

/**
 * Whether the book shows no sign of an element, as far as the element's own
 * styles tell: `display: none`, `visibility: hidden`, a `font-size` too
 * small to read. The last two are inherited and an element inside may take them
 * back - the caller asks (`shownInside`) before taking the element out.
 *
 * @param {Settled} settled
 * @returns {"gone" | "unseen" | "tiny" | null} why, or null for a shown one
 */
export function hiddenBy(settled) {
  if (settled.gone === true) return "gone";
  if (settled.unseen === true) return "unseen";
  if (settled.tiny === true) return "tiny";
  return null;
}

/**
 * Whether something inside a hidden element is shown all the same: an
 * element that sets `visibility` back to visible inside a hidden one, or a
 * size of its own inside an element whose size is nothing (the old way of
 * closing the gaps in a row of inline blocks - the row's text is all in
 * its items). A size of its own is one that does not depend on the size
 * around: `100%` of nothing is nothing, and a shop's stylesheet that sets
 * every element to `font-size: 100%` takes nothing back. Nothing inside
 * `display: none` is ever shown.
 *
 * @param {Element} element
 * @param {"gone" | "unseen" | "tiny"} why
 * @param {(element: Element) => Settled} settledOf
 * @returns {boolean}
 */
export function shownInside(element, why, settledOf) {
  if (why === "gone") return false;
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType !== ELEMENT_NODE) continue;
    const inner = /** @type {Element} */ (child);
    const settled = settledOf(inner);
    const takesBack = settled[why] === false && !(why === "tiny" && settled.share);
    if (takesBack || shownInside(inner, why, settledOf)) return true;
  }
  return false;
}
