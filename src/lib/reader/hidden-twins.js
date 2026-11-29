/**
 * Text a page holds twice and shows once.
 *
 * A layout that changes with the width of the window can be built by writing
 * the same text into the page twice - one copy laid out for a narrow window,
 * one for a wide one - and letting the stylesheet show whichever fits:
 * Bootstrap's `d-md-none` beside `d-none d-md-block` (tovejansson.com, 2026:
 * every chapter of a story once in each of two columns). Somebody looking at
 * the page sees each paragraph once. Readability reads the markup and not the
 * stylesheet, so it finds both copies, and the reader showed every paragraph
 * of such a page twice - as does every reader view built the same way.
 *
 * Which copy the page was showing is something only the live page knows, so
 * the content script says it: an element the page did not display carries a
 * mark in the copy the reader is sent (`HIDDEN_ATTRIBUTE`, `page-html.js`).
 * The mark alone decides nothing. A page hides plenty that a reader wants -
 * a collapsed section, the rest of a text behind "read more", a second tab -
 * and all of that stays, as it always has. A hidden part goes only when
 * three things are true at once:
 *
 *   - the page shows its text elsewhere, all but a twentieth of it
 *     (`hiddenTwins`) - so it is a copy, and what it alone says is a
 *     correction somebody made in one copy and not the other;
 *   - the article Readability made of the page says some of that text more
 *     often than the page shows it (`saidTwice`) - so the part is doing harm,
 *     not just standing there;
 *   - Readability's answer for the page without the part still holds every
 *     text its first answer held (`keepsAll`) - the caller's rule, counted
 *     here.
 *
 * Without a mark there is no telling a copy from a refrain: a poem repeats a
 * stanza and means it. So a page with no marks is not looked at any further,
 * and neither is one whose article came out saying everything once.
 *
 * The two copies are not letter for letter the same, which is why the first
 * rule counts and does not compare. They are kept by hand in two fields of
 * one form, and they drift: of the three stories measured, one had a comma in
 * one copy and not the other and a year corrected in one copy alone, and one
 * opened a paragraph with a sentence that its other copy keeps in the block
 * above. So text is read by block - the text nodes that share a nearest
 * ancestor which is not an inline element: a paragraph with whatever is
 * emphasised or linked inside it, a heading, a caption, the bare text of a
 * `<section>` - and a block of a hidden part is held by the page when a shown
 * block says the same, or, for a block long enough to be searched for, as far
 * as stretches of it are found in what the page shows. All text is compared
 * with every whitespace taken out, which is all that two copies of one text
 * differ by where a template wrote them both.
 *
 * The DOM is touched through a handful of members - `body`,
 * `querySelectorAll`, `childNodes`, `nodeType`, `tagName`, `textContent`,
 * `hasAttribute`, `parentNode` and `removeChild` - so that a test can hand it
 * a small fake one. The pages this was written for are run through a real
 * parser in `tmp/dup-paragraphs/`, outside the gate.
 */

import { HIDDEN_ATTRIBUTE, HIDDEN_TEXT_MIN } from "./page-html.js";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * Elements that stand inside a line of text and never make a block of their
 * own. What is not listed is a block, which is the safe way to be wrong: an
 * unknown element then keeps its text to itself in both copies alike. Shared
 * with `lost-figures.js`, which reads a page into the same blocks.
 */
export const INLINE = new Set([
  "A", "ABBR", "B", "BDI", "BDO", "CITE", "CODE", "DATA", "DEL", "DFN", "EM", "FONT", "I", "INS",
  "KBD", "LABEL", "MARK", "Q", "RP", "RT", "RUBY", "S", "SAMP", "SMALL", "SPAN", "STRIKE",
  "STRONG", "SUB", "SUP", "TIME", "TT", "U", "VAR",
]);

/** Elements whose text is not the page's text. */
export const NOT_TEXT = new Set(["NOSCRIPT", "SCRIPT", "STYLE", "TEMPLATE"]);

/**
 * A hidden cell, row or column is never taken out: a table that hides a
 * column in a narrow window would come out with its rows shifted, which is
 * worse than a column too many.
 */
const TABLE_PARTS = new Set(["CAPTION", "COL", "COLGROUP", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR"]);

/**
 * How much of a hidden part's text the page may show nowhere and the part
 * still be a copy: a twentieth. The copies measured differ by a hundredth of
 * that; a part with a paragraph of its own is far over it.
 */
const SPARE = 0.05;

/**
 * How many characters, whitespace not counted, are searched for at a time:
 * about three words, which no two unrelated texts share by chance. A block
 * shorter than this is held only by a shown block that says exactly the same.
 */
const SEED = 16;

/** The most of a found stretch that is kept to look for in an article. */
const PROBE = 80;

/**
 * How many characters of the page may be searched through, all searches
 * together, before the counting gives up - and a part not counted is a part
 * left alone, so giving up is always the answer the reader gave before. A
 * page of ordinary size is nowhere near it; it is there for a hidden part of
 * a hundred thousand characters on a page of a million.
 */
const WORK = 30_000_000;

/**
 * A stretch of a hidden part's text that the page shows, and how many times
 * the page shows it: an article that says it more often than that holds the
 * hidden part beside what it copies.
 *
 * @typedef {{ text: string, shown: number }} Probe
 */

/**
 * What a page holds twice, read off one parse of it and good for every
 * other. `parts` are the hidden parts that only repeat what the page shows,
 * each by its place among the marked elements of the page, in document
 * order, with its own texts and the stretches to tell it by; `texts` is every
 * other text of the page, hidden or shown.
 *
 * @typedef {{
 *   parts: { place: number, texts: string[], probes: Probe[] }[],
 *   texts: string[],
 * }} Twins
 */

/**
 * A block while the page is being read: the text of its own, piece by piece,
 * and the hidden part it stands in, if it stands in one.
 *
 * @typedef {{ pieces: string[], part: Element | null }} Block
 */

/**
 * The page as read: its blocks, and the hidden parts that are a piece of a
 * shown block - half a sentence in a hidden `<span>` - each with the text it
 * hides. Such a part is no copy of a paragraph, and its text is no text the
 * page shows.
 *
 * @typedef {{
 *   blocks: Map<Element, Block>,
 *   open: Map<Element, string[]>,
 * }} Reading
 */

/**
 * Text with every whitespace taken out: what two copies of one text share,
 * however each of them was broken into lines.
 *
 * @param {string} text
 */
function bare(text) {
  return text.replace(/\s+/g, "");
}

/**
 * How many times a text says another, one after the other.
 *
 * @param {string} haystack bare
 * @param {string} text bare, not empty
 */
function count(haystack, text) {
  let times = 0;
  for (let at = haystack.indexOf(text); at !== -1; at = haystack.indexOf(text, at + text.length)) {
    times += 1;
  }
  return times;
}

/**
 * Reads the text under an element into the blocks it belongs to.
 *
 * @param {Element} element
 * @param {Element} block the block this element's own text belongs to
 * @param {Element | null} part the hidden part this element stands in
 * @param {Reading} reading
 */
function read(element, block, part, reading) {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === TEXT_NODE) {
      const text = child.textContent ?? "";
      if (text.trim() === "") continue;
      let known = reading.blocks.get(block);
      if (known === undefined) {
        known = { pieces: [], part: null };
        reading.blocks.set(block, known);
      }
      // Text of a hidden part in a block that began outside it: kept apart,
      // so that the block says what the page shows of it and no more.
      if (part !== null && known.part !== part) {
        const pieces = reading.open.get(part);
        if (pieces === undefined) reading.open.set(part, [text]);
        else pieces.push(text);
        continue;
      }
      known.pieces.push(text);
      continue;
    }
    if (child.nodeType !== ELEMENT_NODE) continue;
    const inner = /** @type {Element} */ (child);
    if (NOT_TEXT.has(inner.tagName)) continue;

    // The outermost mark is the part; a mark inside one says nothing new.
    const within = part ?? (inner.hasAttribute(HIDDEN_ATTRIBUTE) ? inner : null);
    if (INLINE.has(inner.tagName)) {
      read(inner, block, within, reading);
      continue;
    }
    reading.blocks.set(inner, { pieces: [], part: within });
    read(inner, inner, within, reading);
  }
}

/**
 * How much of a block the page does not show, and a stretch of it that the
 * page does. The block is walked from its start: the next `SEED` characters
 * are looked for in what the page shows, a find is followed for as long as
 * the two agree, and a miss is one character the page does not have. A
 * changed letter costs that letter; a sentence the other copy keeps in
 * another block costs nothing.
 *
 * @param {string} text a block of a hidden part, bare
 * @param {string} page the shown blocks of the page, bare, a line each
 * @param {number} spare how many characters may still be missed
 * @param {{ left: number }} work what is left of `WORK`
 * @returns {{ missed: number, probe: string | null }}
 */
function measure(text, page, spare, work) {
  let missed = 0;
  /** @type {string | null} */
  let probe = null;
  let at = 0;
  while (at < text.length && missed <= spare) {
    // An end too short to search for is not known to be anywhere.
    if (text.length - at < SEED) {
      missed += text.length - at;
      break;
    }
    if (work.left <= 0) return { missed: Number.POSITIVE_INFINITY, probe: null };
    work.left -= page.length;
    const found = page.indexOf(text.slice(at, at + SEED));
    if (found === -1) {
      missed += 1;
      at += 1;
      continue;
    }
    // A shown block ends in a line break, which no bare text holds: a find
    // never runs on from one block into the next.
    let length = SEED;
    while (at + length < text.length && text[at + length] === page[found + length]) length += 1;
    if (probe === null && length >= HIDDEN_TEXT_MIN) probe = text.slice(at, at + Math.min(length, PROBE));
    at += length;
  }
  return { missed, probe };
}

/**
 * What the page holds twice, or null when it holds nothing so: a page without
 * a mark, and a page whose every hidden part says something of its own.
 *
 * A hidden part is a copy when the page shows all of its text but a
 * twentieth, and some stretch of it long enough to tell a copy by. A short
 * block counts by its whole length when no shown block says the same: a
 * hidden menu repeats the shown one word for word and has no stretch to tell
 * it by, while a caption of three words beside a hidden paragraph is a part
 * of the copy and goes with it or keeps it.
 *
 * A part is measured only when one of its long blocks begins or ends the way
 * a shown block does. That is every copy there is to find, and it leaves
 * unmeasured the hidden parts most pages are full of - a menu, a dialog, a
 * form - whose text is nobody's twin.
 *
 * @param {Document} doc the page as parsed, before Readability has been at it
 * @returns {Twins | null}
 */
export function hiddenTwins(doc) {
  const marked = Array.from(doc.querySelectorAll(`[${HIDDEN_ATTRIBUTE}]`));
  const body = doc.body;
  if (marked.length === 0 || body === null) return null;

  /** @type {Reading} */
  const reading = { blocks: new Map(), open: new Map() };
  reading.blocks.set(body, { pieces: [], part: null });
  read(body, body, null, reading);

  /** @type {string[]} */
  const shownTexts = [];
  /** @type {Map<Element, string[]>} */
  const hidden = new Map();
  for (const block of reading.blocks.values()) {
    const text = bare(block.pieces.join(""));
    if (text === "") continue;
    if (block.part === null) {
      shownTexts.push(text);
      continue;
    }
    const texts = hidden.get(block.part);
    if (texts === undefined) hidden.set(block.part, [text]);
    else texts.push(text);
  }

  const shown = new Set(shownTexts);
  /** How the long shown blocks begin and end. */
  const ends = new Set();
  for (const text of shownTexts) {
    if (text.length < HIDDEN_TEXT_MIN) continue;
    ends.add(text.slice(0, SEED));
    ends.add(text.slice(-SEED));
  }
  /** @param {string} text */
  const anchored = (text) =>
    text.length >= HIDDEN_TEXT_MIN &&
    (shown.has(text) || ends.has(text.slice(0, SEED)) || ends.has(text.slice(-SEED)));

  // What the page shows, a block to a line - made when the first part is
  // measured, which on most pages is never.
  /** @type {string | null} */
  let page = null;
  const work = { left: WORK };

  /** @type {Twins["parts"]} */
  const parts = [];
  /** @type {string[]} */
  const others = [];
  marked.forEach((part, place) => {
    const texts = hidden.get(part) ?? [];
    const loose = reading.open.get(part);
    if (loose !== undefined) {
      others.push(bare(loose.join("")), ...texts);
      return;
    }
    if (TABLE_PARTS.has(part.tagName) || !texts.some(anchored)) {
      others.push(...texts);
      return;
    }

    page ??= shownTexts.join("\n");
    const spare = Math.floor(texts.reduce((sum, text) => sum + text.length, 0) * SPARE);
    let missed = 0;
    /** @type {string[]} */
    const found = [];
    for (const text of texts) {
      if (shown.has(text)) {
        if (text.length >= HIDDEN_TEXT_MIN) found.push(text.slice(0, PROBE));
        continue;
      }
      if (text.length < SEED) {
        missed += text.length;
      } else {
        const measured = measure(text, page, spare - missed, work);
        missed += measured.missed;
        if (measured.probe !== null) found.push(measured.probe);
      }
      if (missed > spare) break;
    }
    if (missed > spare || found.length === 0) {
      others.push(...texts);
      return;
    }
    const whole = page;
    parts.push({ place, texts, probes: found.map((text) => ({ text, shown: count(whole, text) })) });
  });

  if (parts.length === 0) return null;
  return { parts, texts: Array.from(new Set([...shownTexts, ...others])) };
}

/**
 * The hidden parts an extracted article holds beside what they copy, by
 * their places: the article says a stretch of the part more often than the
 * page shows it. A part the article holds no more of than the page shows -
 * Readability took one copy and left the other, or took neither - is doing no
 * harm and is not named; nor is a sentence the page itself shows twice, in
 * the text and as a quote pulled out of it.
 *
 * @param {Twins} twins
 * @param {string} text an extracted article's text
 * @returns {number[]}
 */
export function saidTwice(twins, text) {
  const haystack = bare(text);
  return twins.parts
    .filter((part) => part.probes.some((probe) => count(haystack, probe.text) > probe.shown))
    .map((part) => part.place);
}

/**
 * Takes the named parts out of a page. Runs over a fresh parse: Readability
 * has rewritten the document the parts were read from, and the same page
 * parsed again has the same marked elements in the same places.
 *
 * @param {Document} doc
 * @param {number[]} places
 * @returns {number} how many parts were taken out
 */
export function dropParts(doc, places) {
  const marked = Array.from(doc.querySelectorAll(`[${HIDDEN_ATTRIBUTE}]`));
  let dropped = 0;
  for (const place of places) {
    const part = marked[place];
    const parent = part?.parentNode ?? null;
    if (part === undefined || parent === null) continue;
    parent.removeChild(part);
    dropped += 1;
  }
  return dropped;
}

/**
 * Whether the answer made without the named parts holds every text the first
 * answer held. Of a part taken out it is asked by the stretches the page
 * shows elsewhere: the words of the copy that went may differ by a letter
 * from the words of the copy that stayed, and it is the copy that stayed
 * which has to be there.
 *
 * @param {Twins} twins
 * @param {number[]} places the parts taken out
 * @param {string} first the text of the article made of the page as it came
 * @param {string} second the text of the article made without the parts
 */
export function keepsAll(twins, places, first, second) {
  const before = bare(first);
  const after = bare(second);
  /** @param {string} text */
  const kept = (text) => !before.includes(text) || after.includes(text);

  const gone = new Set(places);
  return (
    twins.texts.every(kept) &&
    twins.parts.every((part) =>
      gone.has(part.place) ? part.probes.every((probe) => kept(probe.text)) : part.texts.every(kept),
    )
  );
}
