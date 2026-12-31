/**
 * A book imported again, taking the place of the copy the reading list
 * already holds (D355) - the rules, with no database and no DOM in sight,
 * so that every decision here runs under `node --test`. The reader page
 * reads the two copies and writes what these rules say (`reader.js`).
 *
 * Why at all: the file a book came from is not kept, so whatever the import
 * learned since - a footnote's text, the pictures, the file's own table of
 * contents, the publisher's emphasis - reaches a book only through a second
 * import, and until now that made a second copy, with the reader's
 * highlights, notes, tags and place left behind in the first.
 *
 * Which copy is "the same book" is settled in two steps, and the second is
 * the one that decides:
 *
 *   - the name: title and author as the file gives them (`sameNamed`) - the
 *     way a highlights file has found a book again since D168. Cheap, and
 *     not enough: two translations of one work carry the same two strings;
 *   - the text: how much of the older copy's prose stands word for word in
 *     the newer one (`sharedText`). Two translations share next to nothing,
 *     a corrected edition of the same book shares nearly all of it.
 *
 * A checksum of the file was weighed for this and left out. The books
 * already in a reading list have none - their files are gone - and they are
 * the very books the second import is for; and a corrected edition of the
 * same book has other bytes. The text is there for every copy, whenever it
 * was imported, and both texts are read anyway to move what is moved.
 *
 * Nothing here deletes or replaces by itself. The answer is an offer the
 * reader takes or leaves; left, the import is what it always was - one more
 * copy in the list.
 */

import { positionRecord } from "../reader/position.js";
import { laterChanges } from "../store/changed.js";
import { addedTags } from "../store/tags.js";
import { identityTitle, retitled } from "../store/title.js";

/** @typedef {import("../store/book.js").BookMeta} BookMeta */
/** @typedef {import("../reader/position.js").ReadingPosition} ReadingPosition */

/**
 * How long a paragraph has to be to say anything about which book it is
 * from, in characters. "Chapter One", a row of asterisks, "The End" stand
 * in every book ever printed; a sentence of this length stands in one.
 */
export const TELLING_LENGTH = 60;

/**
 * How much of the older copy's telling prose has to stand in the newer one
 * for the two to be the same text. Measured (2026-12-31) on five books of
 * a reading list against three files imported today, four months of import
 * changes later: the two books imported again from their own files gave
 * 1.0000 each, the thirteen pairs of different books 0.0004 at most. Four
 * fifths leaves room for an edition the publisher corrected - and a text
 * that shares less is also one where the highlights would not find their
 * words, which is the other thing a replacement promises.
 */
export const SAME_TEXT_SHARE = 0.8;

/**
 * @param {unknown} value
 * @returns {string | null} an author as the list and a file both spell
 *   "none": a name, or null - an empty string is no author either
 */
function authorOf(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * A paragraph as it is compared: runs of whitespace are one space, so a
 * file wrapped otherwise, or a line break the import reads as a space
 * since, is the same paragraph.
 *
 * @param {string} text
 * @returns {string}
 */
function settled(text) {
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * The other copies in the list that go by the same name as a book: the
 * title each came with (`identityTitle` - whatever the reader has renamed
 * it to here) and the author, exactly equal, the rule a highlights file
 * finds a book by (`marks-copy.js`). The book itself is not its own copy.
 *
 * @template {{ id: string, title: string, originalTitle?: string, author: string | null }} B
 * @param {{ id: string, title: string, originalTitle?: string, author: string | null }} book
 * @param {B[]} books
 * @returns {B[]}
 */
export function sameNamed(book, books) {
  return books.filter(
    (other) =>
      other.id !== book.id &&
      identityTitle(other) === identityTitle(book) &&
      authorOf(other.author) === authorOf(book.author),
  );
}

/**
 * One line of a block's prose: where it starts in the block, and what it
 * says. The prose of a block holds a line break for every `<br>` and every
 * block nested in it (`prosePieces`), so its lines are what a reader would
 * call its paragraphs - and they, not the stored blocks, are what two
 * copies of one book have in common. A book imported before the import
 * took chapter wrappers apart (`lib/book/blocks.js`) holds a whole chapter
 * as one block; imported again, the same chapter is three hundred blocks.
 * Measured on such a book from the reading list: 42 telling blocks against
 * 2520, one of them equal - and every paragraph the same.
 *
 * @typedef {{ start: number, text: string }} Line
 */

/**
 * @param {string} block one block's prose
 * @returns {Line[]} the lines that say anything, in order
 */
function linesOf(block) {
  /** @type {Line[]} */
  const lines = [];
  let start = 0;
  for (const text of block.split("\n")) {
    if (text.trim().length > 0) lines.push({ start, text });
    start += text.length + 1;
  }
  return lines;
}

/**
 * @param {string[][]} book every part's prose, block by block
 * @returns {string[]} every line of the book as it is compared
 */
function settledLines(book) {
  return book.flatMap((blocks) => (blocks ?? []).flatMap((block) => linesOf(block).map((line) => settled(line.text))));
}

/**
 * The share of the older copy's telling paragraphs that stand word for word
 * in the newer copy, 0 to 1. Counted from the older side, because the
 * question is whether what the reader has can be found again: a new copy
 * that brings more - notes, a preface the old import dropped - is no less
 * the same book for it.
 *
 * A text too short to hold a telling paragraph is counted by every
 * paragraph it has; one with no words at all shares nothing with anything.
 *
 * @param {string[][]} older every part's prose of the copy the list held, block by block
 * @param {string[][]} newer the same of the copy just imported
 * @returns {number}
 */
export function sharedText(older, newer) {
  const all = settledLines(older);
  const telling = all.filter((text) => text.length >= TELLING_LENGTH);
  const asked = telling.length > 0 ? telling : all;
  if (asked.length === 0) return 0;
  const stands = new Set(settledLines(newer));
  return asked.filter((text) => stands.has(text)).length / asked.length;
}

/**
 * Whether two copies are the same text (`SAME_TEXT_SHARE`).
 *
 * @param {string[][]} older
 * @param {string[][]} newer
 * @returns {boolean}
 */
export function sameText(older, newer) {
  return sharedText(older, newer) >= SAME_TEXT_SHARE;
}

/**
 * The row of the new copy once it has taken the older one's place: the
 * book as the new import made it - its parts, its table of contents, its
 * pictures, its count of words - wearing what the reader put on the old
 * one.
 *
 *   - the day it was added and the read mark are the older copy's: it is
 *     the book the reader has had since then, and it stays where it stood
 *     in every order of the list;
 *   - the reader's own title stays (D307), with the name the new file came
 *     with kept beside it - the name the book is found by again;
 *   - the tags are the older copy's, with any the new file brought added
 *     after them (a Markdown text's front matter, D333);
 *   - the answer about the language pair (D327) is the older copy's;
 *   - when the title, the tags and the read mark were last changed (D356)
 *     is the later moment of the two copies, part by part: the new copy is
 *     the same book to another device, and what the reader did to it does
 *     not become older by the book being imported again.
 *
 * What the reader did to the new copy in the moment before the press wins
 * where it says anything: a read mark set there, an answer given there, a
 * title changed there.
 *
 * @param {BookMeta} newer
 * @param {BookMeta} older
 * @returns {BookMeta}
 */
export function carriedRow(newer, older) {
  /** @type {BookMeta} */
  let row = { ...newer, addedAt: older.addedAt, readAt: newer.readAt ?? older.readAt };
  const pair = newer.pair ?? older.pair;
  if (pair !== undefined) row.pair = pair;
  const tags = addedTags(older.tags ?? [], newer.tags ?? [], older.tags ?? []);
  if (tags.length > 0) row.tags = [...tags];
  else delete row.tags;
  if (older.originalTitle !== undefined && newer.originalTitle === undefined) {
    row = retitled(row, older.title) ?? row;
  }
  const changed = laterChanges(newer.changed, older.changed);
  if (changed !== undefined) row.changed = changed;
  return row;
}

/**
 * How many characters a part's blocks hold before one of them, and in all.
 *
 * @param {string[]} part
 * @param {number} blockIndex
 * @returns {{ before: number, total: number }}
 */
function partMeasure(part, blockIndex) {
  let before = 0;
  let total = 0;
  for (const [index, text] of part.entries()) {
    if (index < blockIndex) before += text.length;
    total += text.length;
  }
  return { before, total };
}

/**
 * How many characters a book holds before a place in it, and in all.
 *
 * @param {string[][]} book
 * @param {number} segmentIndex
 * @param {number} blockIndex
 * @param {number} offset into the block
 * @returns {{ before: number, total: number }}
 */
function bookMeasure(book, segmentIndex, blockIndex, offset) {
  let before = 0;
  let total = 0;
  for (const [segment, blocks] of book.entries()) {
    for (const [block, text] of (blocks ?? []).entries()) {
      if (segment < segmentIndex || (segment === segmentIndex && block < blockIndex)) before += text.length;
      else if (segment === segmentIndex && block === blockIndex) before += Math.min(offset, text.length);
      total += text.length;
    }
  }
  return { before, total };
}

/**
 * About how many characters a window shows at once - the allowance taken
 * off a place read from its `percent`, which is where the window's bottom
 * edge had reached, not its top. Generous on purpose (a phone shows half as
 * many): a place carried a screen too early is text the reader knows and
 * scrolls past, one carried a screen too late is a page they never read.
 */
const SCREENFUL = 2000;

/**
 * Where in its block the reader was, as an offset into the block's prose:
 * the first character of the first visible line where the place says it
 * (`offset`, D303); for a place kept before that, in a block of more than
 * one line, as far into the part as its `percent` says less a screenful,
 * held inside the block the place names - a chapter stored as one block
 * says nothing else about where in the chapter the reading stopped. The
 * top of the block otherwise.
 *
 * @param {string[]} part the prose of the place's part
 * @param {{ blockIndex: number, offset?: number, percent?: number }} place
 * @param {Line[]} lines the lines of the place's block
 * @returns {{ at: number, exact: boolean }} `exact` where the place said
 *   the character itself
 */
function readAt(part, place, lines) {
  const block = part[place.blockIndex] ?? "";
  if (typeof place.offset === "number" && place.offset >= 0 && place.offset < block.length) {
    return { at: place.offset, exact: true };
  }
  if (lines.length > 1 && typeof place.percent === "number") {
    const { before, total } = partMeasure(part, place.blockIndex);
    const reached = (place.percent / 100) * total - before - SCREENFUL;
    return { at: Math.max(0, Math.min(block.length - 1, Math.floor(reached))), exact: false };
  }
  return { at: 0, exact: false };
}

/**
 * The lines of a book before a place, from the nearest backwards: the rest
 * of the place's own block above it, then the blocks before, then the parts
 * before.
 *
 * @param {string[][]} book
 * @param {number} segmentIndex
 * @param {number} blockIndex
 * @param {number} start the place's line, as an offset into its block
 * @returns {Generator<string>}
 */
function* linesBefore(book, segmentIndex, blockIndex, start) {
  for (let segment = segmentIndex; segment >= 0; segment -= 1) {
    const blocks = book[segment] ?? [];
    for (let block = segment === segmentIndex ? blockIndex : blocks.length - 1; block >= 0; block -= 1) {
      const lines = linesOf(blocks[block] ?? "");
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        const line = lines[index];
        if (line === undefined) continue;
        if (segment === segmentIndex && block === blockIndex && line.start >= start) continue;
        yield line.text;
      }
    }
  }
}

/**
 * Where the place kept in the older copy stands in the newer one - or null
 * when the older copy has no such block, and the book opens at its start
 * as a book with no place does.
 *
 * A place is a block of a part (`position.js`), and a book imported again
 * is cut otherwise: a picture has had a weight since D183, the budget of a
 * part has moved, and a chapter that was one block is now its paragraphs.
 * So the place is carried by the paragraph that was being read:
 *
 *   - `same`: the part reads the same, block for block - the cut did not
 *     move, and the place is the place, as it was kept;
 *   - `found`: the paragraph stands in the new text - the block that holds
 *     it, and the line itself where the block holds more than that line.
 *     Where it stands more than once (a refrain, a repeated epigraph), the
 *     one nearest to how far into the book the old place was;
 *   - `near`: the paragraph is not in the new text (an edition the
 *     publisher corrected, a picture) - the last telling paragraph before
 *     it that both copies have: one the reader knows, with what they have
 *     not read right under it. How far into the book the place was is not
 *     asked while there is such a paragraph: a new copy that brings its
 *     notes at the end is longer by a tenth, and a tenth of a book is
 *     thirty pages. Only a place with nothing in common before it - the
 *     first lines of a book - goes by its share of the characters.
 *
 * `offset`, where the answer carries one, is the position's own (D303): the
 * first character of the line to put at the top, in the new block's prose.
 *
 * @param {string[][]} older every part's prose of the copy the place was kept in
 * @param {string[][]} newer the same of the copy that takes its place
 * @param {{ segmentIndex: number, blockIndex: number, offset?: number, percent?: number }} place
 * @returns {{ segmentIndex: number, blockIndex: number, offset?: number, how: "same" | "found" | "near" } | null}
 */
export function carriedPlace(older, newer, place) {
  const part = older[place.segmentIndex];
  const block = part?.[place.blockIndex];
  if (part === undefined || block === undefined) return null;
  // The whole part, not the block alone: a picture's empty prose or a
  // chapter's number reads the same in many places of a book.
  const there = newer[place.segmentIndex] ?? [];
  if (part.length === there.length && part.every((text, index) => there[index] === text)) {
    return { segmentIndex: place.segmentIndex, blockIndex: place.blockIndex, how: "same" };
  }

  const lines = linesOf(block);
  const read = readAt(part, place, lines);
  // The line the reading stood in: the last one that starts at or before it.
  let line = lines[0];
  for (const one of lines) {
    if (one.start <= read.at) line = one;
  }
  const stood = bookMeasure(older, place.segmentIndex, place.blockIndex, line === undefined ? 0 : line.start);
  const total = bookMeasure(newer, 0, 0, 0).total;
  if (total === 0) return null;
  const share = stood.total === 0 ? 0 : stood.before / stood.total;

  // Every line of the new copy by what it says, and the block the old
  // place falls in by characters - one walk for both.
  /** @typedef {{ segmentIndex: number, blockIndex: number, line: Line, at: number }} Standing */
  /** @type {Map<string, Standing[]>} */
  const standing = new Map();
  /** @type {{ segmentIndex: number, blockIndex: number } | null} */
  let byShare = null;
  let before = 0;
  for (const [segmentIndex, blocks] of newer.entries()) {
    for (const [blockIndex, text] of (blocks ?? []).entries()) {
      for (const one of linesOf(text)) {
        const key = settled(one.text);
        const hits = standing.get(key);
        const hit = { segmentIndex, blockIndex, line: one, at: before + one.start };
        if (hits === undefined) standing.set(key, [hit]);
        else hits.push(hit);
      }
      if (byShare === null && before + text.length > share * total) byShare = { segmentIndex, blockIndex };
      before += text.length;
    }
  }
  /**
   * @param {string} text
   * @returns {Standing | null} where the line stands, the nearest to the old place of several
   */
  const nearest = (text) => {
    /** @type {Standing | null} */
    let best = null;
    for (const hit of standing.get(settled(text)) ?? []) {
      if (best === null || Math.abs(hit.at / total - share) < Math.abs(best.at / total - share)) best = hit;
    }
    return best;
  };

  const found = line === undefined ? null : nearest(line.text);
  if (found !== null && line !== undefined) {
    // Inside the line the place means the same character only while the
    // line reads the same, leading space apart.
    const lead = (/** @type {string} */ text) => text.length - text.trimStart().length;
    const inner =
      read.exact && found.line.text.trim() === line.text.trim()
        ? Math.max(0, read.at - line.start - lead(line.text))
        : 0;
    const offset = found.line.start + (inner > 0 ? lead(found.line.text) + inner : 0);
    return {
      segmentIndex: found.segmentIndex,
      blockIndex: found.blockIndex,
      ...(offset > 0 ? { offset } : {}),
      how: "found",
    };
  }

  for (const earlier of linesBefore(older, place.segmentIndex, place.blockIndex, line === undefined ? 0 : line.start)) {
    // A telling one: "V" and "* * *" stand before every place of a book.
    if (settled(earlier).length < TELLING_LENGTH) continue;
    const hit = nearest(earlier);
    if (hit === null) continue;
    return {
      segmentIndex: hit.segmentIndex,
      blockIndex: hit.blockIndex,
      ...(hit.line.start > 0 ? { offset: hit.line.start } : {}),
      how: "near",
    };
  }
  return byShare === null ? null : { ...byShare, how: "near" };
}

/**
 * How far down its part a place stands, 0-100 - the garnish a position
 * carries for the list's "n% read" (`position.js`), counted anew for a
 * place that moved to another part or another block: the characters of the
 * part before the place over the part's own.
 *
 * @param {string[]} part the prose of the part, block by block
 * @param {number} blockIndex
 * @param {number} [offset] into the block
 * @returns {number}
 */
export function partPercent(part, blockIndex, offset = 0) {
  const { before, total } = partMeasure(part, blockIndex);
  const inBlock = Math.min(Math.max(0, offset), (part[blockIndex] ?? "").length);
  return total === 0 ? 0 : Math.min(100, Math.round((100 * (before + inBlock)) / total));
}

/**
 * The position row the new copy gets from the older copy's: the place
 * carried (`carriedPlace`), under the new copy's key and with the older
 * row's clock - it is still the day the reader last read this book, and
 * every order of the list that goes by that day keeps the book where it
 * stood. A place that did not move is the row as it was kept; one that
 * moved gets its share of the part counted anew.
 *
 * @param {string[][]} older every part's prose of the copy the place was kept in
 * @param {string[][]} newer the same of the copy that takes its place
 * @param {ReadingPosition} place the older copy's row
 * @param {string} docId the new copy's id
 * @returns {ReadingPosition | null} null where the place cannot be carried,
 *   and the new copy opens at its start
 */
export function carriedPosition(older, newer, place, docId) {
  const carried = carriedPlace(older, newer, place);
  if (carried === null) return null;
  if (carried.how === "same") return { ...place, docId };
  const record = positionRecord(
    docId,
    carried.segmentIndex,
    carried.blockIndex,
    place.updatedAt,
    partPercent(newer[carried.segmentIndex] ?? [], carried.blockIndex, carried.offset ?? 0),
    carried.offset ?? null,
  );
  // The same line of the same book: the reader moved to it when they did.
  return record === null || place.movedAt === undefined ? record : { ...record, movedAt: place.movedAt };
}
