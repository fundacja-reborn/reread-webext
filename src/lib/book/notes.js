/**
 * Footnotes as popups (mobileread request, accepted plan): the rules of
 * recognizing a footnote reference and of shaping its note's text, kept pure
 * so `node --test` can hold them. The DOM walk that applies them lives in
 * `reader/import-book.js`.
 *
 * The brief still stands: a book is prose to read, not a page to leave -
 * the import strips every href, and nothing here navigates. A footnote is
 * the one link whose whole meaning fits beside the sentence, so its text is
 * resolved AT IMPORT and rides in an attribute (`data-note`) the render
 * turns into a small popover. No store, no schema, no id kept in the DOM.
 *
 * The recognition is deliberately conservative: EPUB 3 says `noteref` out
 * loud, and everything else must look like a footnote mark - a short run of
 * digits or note symbols, optionally bracketed - AND point at a fragment
 * inside the book that actually holds text. The book's own table of
 * contents, "see chapter 5" cross-references and external links all fail
 * one of those and stay what they are today: plain words.
 */

/**
 * The most a note may carry, in characters. A belt at import
 * (`cleanNoteText`) and braces at render: the article rebuild caps the
 * attribute again (`reader/article.js`), so a hand-crafted page cannot ride
 * an oversized value through the sanitizer.
 */
export const NOTE_TEXT_LIMIT = 2000;

/**
 * Whether an anchor reads as a footnote reference, judged from what the
 * import can hand in as strings: the `epub:type` attribute and the link's
 * own text. EPUB 3 marks noterefs explicitly; older books are recognized by
 * the mark itself - `1`, `[2]`, `(3)`, `*`, `†` and their kin, at most four
 * characters. What this deliberately does not do is guess from position or
 * styling: a link that says "Chapter One" is never a footnote here.
 *
 * @param {string | null} epubType the anchor's `epub:type`, if any
 * @param {string} markerText the anchor's visible text
 * @returns {boolean}
 */
export function isNoteref(epubType, markerText) {
  if (typeof epubType === "string" && /(^|\s)noteref(\s|$)/.test(epubType)) return true;
  const marker = markerText.trim();
  if (marker.length === 0 || marker.length > 4) return false;
  // Digits and the classical note symbols (dagger, double dagger, section,
  // pilcrow, asterisk), optionally in one pair of brackets.
  return new RegExp("^[\\[(]?[0-9*\\u2020\\u2021\\u00a7\\u00b6]+[\\])]?$").test(marker);
}

/**
 * A footnote's mark in the reader's article, as a selector: the anchor an
 * import left with its note, or one the reader names after each render -
 * the bare number of an older import (`isBareNoteMark` below, D349) and the
 * numbered reference of an article from the web (`isReferenceLink`, D353).
 * The highlighter spells the same two out for itself (`content/select.js`
 * stays out of this module, so the content script does not carry the
 * import's rules to every page); a test holds the two spellings together.
 */
export const NOTE_MARK = "a[data-note], a[data-note-mark]";

/**
 * What a footnote mark stands glued to: a letter, a digit, or the
 * punctuation a clause closes or breaks off with - the full stop, the
 * closing quote, the closing bracket, the ellipsis, the long dash of a
 * sentence left unfinished (U+2014; one of the 122 marks of the book this
 * was measured on stands after one). Not the short dash and not the
 * hyphen: those join the two page numbers of a range in an index. Spelled
 * as codes where the character is a typographic one, so the diff shows
 * which.
 */
const GLUED_TO = new RegExp("[\\p{L}\\p{N}.,;:!?\"'\\u2019\\u201d\\u00bb\\u2026\\u2014)\\]]$", "u");

/**
 * Whether a bare anchor - no href, no note - is a footnote mark all the
 * same (D349). A book imported before the notes were resolved (2026-09-01)
 * kept its marks as anchors with a digit for their words and nothing else:
 * what tied a mark to its note is gone with the file (the note itself may
 * still stand in the book's own list of notes - `notesByOrder` below), but
 * the digit still stands in the sentence, and unraised it reads as a
 * misprint ("teeth.24").
 *
 * The mark alone is not enough here, because the import strips every href:
 * an index is a thousand bare anchors with a page number each. What tells
 * the two apart is the character before - a footnote mark is glued to the
 * word or the full stop it annotates, a page number follows a space.
 *
 * @param {string} markerText the anchor's visible text
 * @param {string} before the text right before the anchor, at least its
 *   last character; "" when the anchor opens its block
 * @returns {boolean}
 */
export function isBareNoteMark(markerText, before) {
  return isNoteref(null, markerText) && GLUED_TO.test(before);
}

/**
 * A label in square brackets, as an encyclopedia writes the marks of its
 * explanatory notes: `[a]`, `[note 1]`, `[II]`, `[uwaga 2]`. Sixteen
 * characters between the brackets is past the longest one met and short of
 * anything that is a clause.
 */
const BRACKETED_LABEL = /^\[[^[\]]{1,16}\]$/u;

/** A number in square brackets and nothing else: `[12]`, `[1234]`. */
const BRACKETED_NUMBER = /^\[[0-9]{1,4}\]$/u;

/** What opens a bracket: a mark right after one has its brackets outside the link. */
const AFTER_OPENING_BRACKET = /[[(]$/u;

/**
 * Whether a link of an article from the web is a numbered reference - the
 * `[12]` an encyclopedia sends its reader to the list of sources with, the
 * raised `3` of a journal or a blog (D353). Such a link is a pointer and not
 * the author's words: the reader treats it as a footnote's mark of a book
 * (`NOTE_MARK`) - not read aloud, not part of the sentence shown with a
 * phrase, not what a highlight ends on.
 *
 * The class that says "reference" on the page is gone by the time the reader
 * has the text (the rebuild keeps no class), so the link is known by three
 * things it can still be asked: it points into a document (its address
 * carries a fragment), its whole text is a mark, and it stands the way a
 * mark stands -
 *
 *   - raised (inside a `<sup>` or around one): a number or a note symbol,
 *     bracketed or not, or a short label in square brackets;
 *   - on the line: a number in square brackets;
 *   - on the line and bare: a number or a note symbol glued to the word or
 *     the full stop before it (`isBareNoteMark`).
 *
 * Measured on fifteen pages of eight sites (2026-12-31; seven Wikipedia
 * articles in six languages, two Substack posts, Nature, gwern.net, Wolne
 * Lektury, arXiv, Paul Graham, the Stanford Encyclopedia): on the twelve
 * pages of the first five sites the rule names 3856 links, every one a
 * reference's number or a note's label, and no other link. What it leaves
 * as text on purpose, each met there: the number of a figure or a section
 * after a space (`Fig. 2`, `section 3.2`), the bare numbers and the arrows
 * a list of sources links back to the text with, a citation by name
 * (`Browne 1995`), and a number whose brackets stand outside the link
 * (`[<a>13</a>]`, the last three sites) - silencing the digits alone would
 * leave an empty pair of brackets hard against the full stop, which no
 * longer ends a sentence.
 *
 * @param {{ text: string, href: string, raised: boolean, before: string }} link
 *   `text`: the link's visible text; `href`: its address; `raised`: it
 *   stands in a `<sup>` or holds one; `before`: the text right before it in
 *   its block (`textBefore`)
 * @returns {boolean}
 */
export function isReferenceLink(link) {
  const hash = link.href.indexOf("#");
  if (hash === -1 || hash === link.href.length - 1) return false;
  const text = link.text.trim();
  // Its own brackets say it wherever it stands - on the line, raised, after
  // a space, opening its note in the list.
  if (BRACKETED_NUMBER.test(text)) return true;
  const number = markNumber(text) !== null || isNoteref(null, text);
  if (link.raised) {
    if (BRACKETED_LABEL.test(text)) return true;
    return number && !AFTER_OPENING_BRACKET.test(link.before);
  }
  return number && GLUED_TO.test(link.before);
}

/**
 * The inline wrappers the look behind an anchor may climb out of: a mark is
 * often the only child of a `sup` or of a `span` the publisher dressed it
 * in, and what it is glued to stands before that wrapper.
 */
const INLINE_WRAPPERS = new Set(["SUP", "SUB", "SPAN", "SMALL", "I", "EM", "B", "STRONG", "CITE", "U"]);

/**
 * The text standing right before a node inside its own block - what
 * `isBareNoteMark` asks about. Read off the node's earlier siblings, and off
 * the earlier siblings of the inline wrappers around it; a line break, or
 * anything that is not such a wrapper, ends the look: a mark that opens a
 * paragraph, a list item or a table cell is glued to nothing, whatever the
 * block before it ends with.
 *
 * Written against the four members it reads, so `node --test` can hand it
 * plain objects; a DOM node has them all.
 *
 * @typedef {{ nodeName: string, textContent: string | null, previousSibling: Behind | null, parentNode: Behind | null }} Behind
 * @param {Behind} node
 * @returns {string}
 */
export function textBefore(node) {
  /** @type {Behind | null} */
  let at = node;
  while (at !== null) {
    for (let earlier = at.previousSibling; earlier !== null; earlier = earlier.previousSibling) {
      if (earlier.nodeName.toUpperCase() === "BR") return "";
      const text = earlier.textContent ?? "";
      if (text.length > 0) return text;
    }
    at = at.parentNode;
    if (at === null || !INLINE_WRAPPERS.has(at.nodeName.toUpperCase())) return "";
  }
  return "";
}

/**
 * An href taken apart as a target inside the book, or null when it is not
 * one: no fragment means a jump to a file (navigation, not a note), and a
 * scheme or protocol-relative prefix means the world outside.
 *
 * @param {string | null} href as the book wrote it
 * @returns {{ path: string | null, id: string } | null} `path` null when the
 *   fragment names this same file
 */
export function internalTarget(href) {
  if (typeof href !== "string") return null;
  const hash = href.indexOf("#");
  if (hash === -1) return null;
  const id = href.slice(hash + 1);
  if (id.length === 0) return null;
  const path = href.slice(0, hash);
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("//")) return null;
  return { path: path.length === 0 ? null : path, id };
}

/**
 * A note's text as the popover will show it: whitespace collapsed the way
 * the store collapses everything, the backlink arrow most books close a
 * note with taken off the end (it points at a place this popover makes
 * meaningless), and the cap applied with an honest ellipsis. Variation
 * selectors ride with the arrows, spelled as codes - a literal invisible
 * character in the source is a character nobody would see in a diff.
 *
 * @param {string} raw the target block's textContent
 * @returns {string} "" when nothing readable is left
 */
export function cleanNoteText(raw) {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  const trimmed = collapsed
    .replace(new RegExp("[\\s]*[\\u2190\\u21a9\\u21b5\\u21e6]+[\\ufe0e\\ufe0f]?$"), "")
    .trimEnd();
  if (trimmed.length <= NOTE_TEXT_LIMIT) return trimmed;
  return trimmed.slice(0, NOTE_TEXT_LIMIT - 1).trimEnd() + "…";
}

/**
 * Whether an anchor's words are the arrow a note sends its reader back with,
 * and nothing else: the same arrows `cleanNoteText` takes off a note's end,
 * with the variation selector that rides with them. In a book imported
 * before the notes were kept this arrow is the one thing that still says
 * "this list item is a note" (D352) - the href it had is gone, the arrow is
 * not.
 *
 * @param {string} text the anchor's visible text
 * @returns {boolean}
 */
export function isBacklink(text) {
  return new RegExp("^[\\u2190\\u21a9\\u21b5\\u21e6]+[\\ufe0e\\ufe0f]?$").test(text.trim());
}

/**
 * The number a mark stands for - `24`, `[24]`, `(24)` - or null for a mark
 * that is not a plain number (an asterisk, a dagger): only a number can be
 * counted against the order of a list.
 *
 * @param {string} markerText
 * @returns {number | null}
 */
export function markNumber(markerText) {
  const digits = /^[[(]?([0-9]{1,4})[\])]?$/.exec(markerText.trim());
  return digits === null ? null : Number(digits[1]);
}

/**
 * Whether the marks met so far count from one without a gap: 1, 2, 3 - the
 * numbering of a book whose notes are one list at its end. Asked after every
 * part of a book that is being read through for its notes, so a book that
 * numbers its notes anew in every chapter is put down at its second chapter
 * and not at its last.
 *
 * @param {string[]} marks in reading order
 * @returns {boolean}
 */
export function countFromOne(marks) {
  return marks.every((mark, index) => markNumber(mark) === index + 1);
}

/**
 * The notes of a book that was imported before the notes were kept, read
 * back out of the book's own text (D352) - or null when that cannot be done
 * with certainty.
 *
 * Such a book (imported before 2026-09-01) has its marks as bare numbers
 * and nothing that says which note a mark belongs to: the import stripped
 * every href and every id. What it still has, where the publisher set the
 * notes as one list at the end of the book (Standard Ebooks, Pandoc and the
 * tools built on them do), is the list itself - every item closed by the
 * arrow back to the text. A list keeps its order, so the mark numbered 24
 * is the 24th item. That is the whole inference, and it is only made when
 * the book confirms it from both sides: the marks of the text, in reading
 * order, are exactly 1, 2, 3 ... K, and the notes are exactly K. One mark
 * out of line, one note more or less, a note with no words - and the answer
 * is null: the numbers stay raised and silent, as they were, and importing
 * the file again is what brings the notes.
 *
 * A wrong note is worse than no note; a book whose notes start again in
 * every chapter, or stand as paragraphs with no arrow, is deliberately not
 * guessed at.
 *
 * @param {string[]} marks the text of every bare mark outside the notes, in
 *   reading order (`isBareNoteMark`)
 * @param {string[]} notes the text of every note - a list item holding a
 *   backlink - in reading order
 * @returns {Map<number, string> | null} a note's text, as `cleanNoteText`
 *   shapes it, by the number of its mark
 */
export function notesByOrder(marks, notes) {
  if (notes.length === 0 || marks.length !== notes.length || !countFromOne(marks)) return null;
  /** @type {Map<number, string>} */
  const table = new Map();
  for (const [index, note] of notes.entries()) {
    const text = cleanNoteText(note);
    if (text.length === 0) return null;
    table.set(index + 1, text);
  }
  return table;
}

/**
 * What `gatherNoteParts` has to know about one anchor of a stored block.
 * `item` is the list item the anchor stands in, if any: its identity tells
 * two anchors of one item from two items, and its text is the note's. A DOM
 * element answers for it; `node --test` hands in a plain object.
 *
 * @typedef {{
 *   text: string,
 *   href: boolean,
 *   kept: boolean,
 *   before: string,
 *   item: { textContent: string | null } | null,
 * }} AnchorFacts
 *   `href`: the anchor still links somewhere (a link to the web a Markdown
 *   text kept); `kept`: it carries a note of its own (`data-note`);
 *   `before`: the text right before it in its block (`textBefore`)
 */

/**
 * The marks and the notes of one stored block, added to what the earlier
 * blocks gave (D352) - the walk `notesByOrder` is fed by.
 *
 * A note is a list item that holds the arrow back, counted once however
 * many arrows it holds. A mark is a bare number glued to its word
 * (`isBareNoteMark`) outside every such item: a number inside a note is a
 * reference from that note to another place of the book, and counting it
 * would put every mark after it one note out.
 *
 * @param {AnchorFacts[]} anchors every anchor of the block, in document order
 * @param {{ marks: string[], notes: string[] }} into
 * @returns {boolean} false when the block holds a note the import kept: the
 *   book is not one of the old ones, and there is nothing to read back
 */
export function gatherNoteParts(anchors, into) {
  if (anchors.some((anchor) => anchor.kept)) return false;

  // The notes first: a reference inside a note comes before the arrow that
  // says the item is one.
  /** @type {Set<object>} */
  const items = new Set();
  for (const anchor of anchors) {
    if (anchor.href || anchor.item === null || items.has(anchor.item) || !isBacklink(anchor.text)) continue;
    items.add(anchor.item);
    into.notes.push(anchor.item.textContent ?? "");
  }
  for (const anchor of anchors) {
    if (anchor.href || (anchor.item !== null && items.has(anchor.item))) continue;
    if (isBareNoteMark(anchor.text, anchor.before)) into.marks.push(anchor.text);
  }
  return true;
}
