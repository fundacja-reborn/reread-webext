/**
 * Reading progress between a reader's own devices (D311): where they
 * stopped in a document and whether they marked it read, taken from a
 * backup of everything into the documents that are already here.
 *
 * The import adds and never overwrites, and a document already here keeps
 * everything it has - which is right for a file kept against a loss and
 * wrong for a file carried between a desktop and an e-reader: an article
 * finished on one stayed unread and half-way on the other. So a backup may
 * move two things in a document that is on both, and only when the reader
 * ticks the box for it:
 *
 * - the place: the file's, when it was left later than the one here - and
 *   only where the place means the same paragraph, which is an article with
 *   the same text (the page checks it; `progressPlan` hands it the text to
 *   compare) and a book cut the same way (its cut's version, its parts and
 *   its length);
 * - the read mark: the file's, where the document is unread here. Never the
 *   other way: a mark is a moment, and "unread" has none to compare;
 * - the tags (D333): the file's, added to the document's own. Never taken
 *   off: a tag has no moment either, so a tag missing from the file may be
 *   one that was put on here since.
 *
 * Nothing else about a document already here follows the file - not its
 * text, its title, its highlights' rule, nor whether a phrase is learned
 * (D224) - and a document deleted here is not known to be deleted there.
 *
 * The articles' progress is in the file already (`articles-file.js`: every
 * row carries its read mark and its position). The books' is not, unless
 * the books themselves were ticked into the file - so the backup of
 * everything carries one light entry more, `progress.json`: every book on
 * the shelf that has a place, a read mark or tags, named the way the
 * highlights' file names a book (title and author, D168) and with the
 * three numbers that say how it is cut. An older re/read skips an entry it
 * does not know, and in an entry a field it does not know (a book that has
 * only tags is, to it, a book with nothing to say, and is left out without
 * a word); this one reads a backup without the entry by its books' index.
 *
 * Everything here is a value in and a value out; the stores are the page's.
 */

import { asPosition } from "../reader/position.js";
import { addedTags, allTags, asTags } from "./tags.js";
import { identityTitle } from "./title.js";

/**
 * @typedef {import("../reader/position.js").ReadingPosition} ReadingPosition
 * @typedef {import("./book.js").BookMeta} BookMeta
 */

/** The entry's name inside the backup of everything. */
export const PROGRESS_ENTRY = "progress.json";

/** What the file says it is, and the first thing reading one checks. */
const FORMAT = "reread-progress";

/**
 * Written for whoever reads this file after the format grows. Reading
 * ignores it today: a book is decided entry by entry.
 */
const VERSION = 1;

/**
 * One book's progress as the file carries it: the name the book is found
 * by on another device - the title it came with, whatever the reader calls
 * it (D307), and its author - how it is cut, and what the reader did.
 *
 * @typedef {{
 *   id: string,
 *   title: string,
 *   author: string | null,
 *   cut: number,
 *   segmentCount: number,
 *   totalChars: number,
 *   readAt: number | null,
 *   position?: ReadingPosition,
 *   tags?: string[],
 * }} BookProgress
 */

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isCount(value) {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * @param {unknown} value
 * @returns {number | null} a moment, or nothing
 */
function momentOf(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * A book's row as its progress: the shape both the file and the books'
 * index are read into. A row from before the cut had a version reads as
 * the cut of 1 (`book.js`).
 *
 * @param {BookMeta} meta
 * @param {ReadingPosition | undefined} position
 * @returns {BookProgress}
 */
export function bookProgress(meta, position) {
  const tags = asTags(meta.tags);
  return {
    id: meta.id,
    title: identityTitle(meta),
    author: meta.author,
    cut: meta.cut ?? 1,
    segmentCount: meta.segmentCount,
    totalChars: meta.totalChars,
    readAt: meta.readAt,
    ...(position === undefined ? {} : { position }),
    ...(tags.length === 0 ? {} : { tags }),
  };
}

/**
 * Whether a book's progress says anything: a place, a read mark, or tags.
 *
 * @param {BookProgress} book
 * @returns {boolean}
 */
function saysSomething(book) {
  return book.position !== undefined || book.readAt !== null || book.tags !== undefined;
}

/**
 * The whole file, as one string: every book that has a place, a read mark
 * or tags, in the shelf's order. A book nobody opened or tagged says
 * nothing, and is left out. Indented like every file here, because the point of the files
 * is that somebody can open them and see their reading.
 *
 * @param {BookMeta[]} shelf every book in the list, whatever the export's box said
 * @param {Map<string, ReadingPosition>} positions each document's position, keyed by `docId`
 * @returns {string}
 */
export function toProgressFile(shelf, positions) {
  const books = shelf
    .map((meta) => bookProgress(meta, positions.get(meta.id)))
    .filter(saysSomething)
    .map(({ position, ...row }) => {
      if (position === undefined) return row;
      const { segmentIndex, blockIndex, updatedAt, percent, offset } = position;
      return {
        ...row,
        position: {
          segmentIndex,
          blockIndex,
          updatedAt,
          ...(percent === undefined ? {} : { percent }),
          ...(offset === undefined ? {} : { offset }),
        },
      };
    });
  return JSON.stringify({ format: FORMAT, version: VERSION, books }, null, 2) + "\n";
}

/**
 * One entry of the file as a book's progress, or null: a name to find the
 * book by, the three numbers of its cut, and at least one thing the reader
 * did - an entry with no place, no mark and no tags says nothing.
 *
 * @param {unknown} value
 * @returns {BookProgress | null}
 */
function asBookProgress(value) {
  if (typeof value !== "object" || value === null) return null;
  const { id, title, author, cut, segmentCount, totalChars, readAt, position, tags } =
    /** @type {Record<string, unknown>} */ (value);
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof title !== "string" || title.length === 0) return null;
  if (!isCount(cut) || !isCount(segmentCount) || !isCount(totalChars)) return null;
  const where =
    typeof position === "object" && position !== null
      ? asPosition({ .../** @type {Record<string, unknown>} */ (position), docId: id })
      : null;
  const read = momentOf(readAt);
  const named = asTags(tags);
  if (where === null && read === null && named.length === 0) return null;
  return {
    id,
    title,
    author: typeof author === "string" && author.length > 0 ? author : null,
    cut,
    segmentCount,
    totalChars,
    readAt: read,
    ...(where === null ? {} : { position: where }),
    ...(named.length === 0 ? {} : { tags: named }),
  };
}

/**
 * Reads what `toProgressFile` writes. A text that is not this file at all
 * holds no progress rather than throwing; a broken entry between good ones
 * is counted and dropped, the rule of every file here; the same id twice is
 * one book, the first.
 *
 * @param {string} text
 * @returns {{ books: BookProgress[], invalid: number }}
 */
export function fromProgressFile(text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { books: [], invalid: 0 };
  }
  if (typeof parsed !== "object" || parsed === null) return { books: [], invalid: 0 };
  const { format, books: list } = /** @type {Record<string, unknown>} */ (parsed);
  if (format !== FORMAT || !Array.isArray(list)) return { books: [], invalid: 0 };
  /** @type {BookProgress[]} */
  const books = [];
  const seen = new Set();
  let invalid = 0;
  for (const entry of list) {
    const book = asBookProgress(entry);
    if (book === null) {
      invalid += 1;
      continue;
    }
    if (seen.has(book.id)) continue;
    seen.add(book.id);
    books.push(book);
  }
  return { books, invalid };
}

/**
 * The books' progress read off the books' index, for a backup written
 * before `progress.json` existed: the books that were ticked into the file
 * carry their row and their position there. A book with nothing to say is
 * left out, as the file leaves it out.
 *
 * @param {{ meta: BookMeta, position?: ReadingPosition }[]} books the index's books
 * @returns {BookProgress[]}
 */
export function progressOfIndex(books) {
  return books
    .map(({ meta, position }) => bookProgress(meta, position))
    .filter(saysSomething);
}

/**
 * What the file knows of the reader's progress.
 *
 * @typedef {object} FileProgress
 * @property {{ url: string, readAt: number | null, content: string, position?: ReadingPosition, tags?: readonly string[] }[]} articles
 *   the file's articles, as `articles-file.js` reads them
 * @property {BookProgress[]} books
 */

/**
 * What the device holds, in the light rows alone.
 *
 * @typedef {object} ProgressLibrary
 * @property {{ url: string, readAt: number | null, tags?: readonly string[] }[]} articles
 * @property {BookMeta[]} books
 * @property {Map<string, ReadingPosition>} positions keyed by `docId`
 */

/**
 * What taking the file's progress would write.
 *
 * @typedef {object} ProgressPlan
 * @property {{ url: string, position: ReadingPosition, content: string }[]} articlePlaces
 *   later places for articles already here - each still owed the comparison
 *   of the file's text (`content`) with the one stored here, which the page
 *   makes as it reads the article
 * @property {ReadingPosition[]} bookPlaces later places for books cut the same way, under this
 *   device's own id for the book
 * @property {{ url: string, readAt: number }[]} articlesRead
 * @property {{ id: string, readAt: number }[]} booksRead under this device's own id
 * @property {number} recut books whose later place stays in the file, because the book is cut
 *   otherwise here
 * @property {{ url: string, tags: readonly string[] }[]} articleTags articles already here that
 *   the file has a tag more for - each with its whole set as it will stand (D333)
 * @property {{ id: string, tags: readonly string[] }[]} bookTags the same for books, under this
 *   device's own id
 */

/**
 * A book's name for the identity rule (D168): the title it came with and
 * its author, exact.
 *
 * @param {{ title: string, author: string | null }} book
 * @returns {string}
 */
function nameOf(book) {
  return `${book.title}\n${book.author ?? ""}`;
}

/**
 * Whether the file's place is the later of the two - or the only one.
 *
 * @param {ReadingPosition} theirs
 * @param {ReadingPosition | undefined} mine
 * @returns {boolean}
 */
function isLater(theirs, mine) {
  return mine === undefined || theirs.updatedAt > mine.updatedAt;
}

/**
 * Which of the file's places, read marks and tags the device takes (the
 * rules are the module's opening). Pure, so the offer can say how many documents
 * the box is about before the press, and the press writes that plan made
 * again against the library as it then stands.
 *
 * An article is found by its address; a file naming one twice speaks with
 * its first row, as the import does. A book is found by its id - the file
 * came from this library, or the book came here from that one - or else by
 * its name, when exactly one book here answers to it: of two copies of one
 * book nobody can say which the reader meant.
 *
 * @param {FileProgress} file
 * @param {ProgressLibrary} library
 * @returns {ProgressPlan}
 */
export function progressPlan(file, library) {
  /** @type {ProgressPlan} */
  const plan = {
    articlePlaces: [],
    bookPlaces: [],
    articlesRead: [],
    booksRead: [],
    recut: 0,
    articleTags: [],
    bookTags: [],
  };
  // A tag the file spells in other letters than the list here is put on in
  // the list's spelling, like a tag typed in the window (D331).
  const known = allTags([...library.articles.map((article) => article.tags), ...library.books.map((book) => book.tags)]);

  const here = new Map(library.articles.map((article) => [article.url, article]));
  const spoken = new Set();
  for (const article of file.articles) {
    const mine = here.get(article.url);
    if (mine === undefined || spoken.has(article.url)) continue;
    spoken.add(article.url);
    if (article.position !== undefined && isLater(article.position, library.positions.get(article.url))) {
      plan.articlePlaces.push({ url: article.url, position: article.position, content: article.content });
    }
    if (article.readAt !== null && mine.readAt === null) {
      plan.articlesRead.push({ url: article.url, readAt: article.readAt });
    }
    const own = asTags(mine.tags);
    const tags = addedTags(own, article.tags, known);
    if (tags !== own) plan.articleTags.push({ url: article.url, tags });
  }

  const byId = new Map(library.books.map((book) => [book.id, book]));
  /** @type {Map<string, BookMeta[]>} */
  const byName = new Map();
  for (const book of library.books) {
    const name = nameOf({ title: identityTitle(book), author: book.author });
    byName.set(name, [...(byName.get(name) ?? []), book]);
  }
  const taken = new Set();
  for (const book of file.books) {
    const named = byName.get(nameOf(book)) ?? [];
    const mine = byId.get(book.id) ?? (named.length === 1 ? named[0] : undefined);
    if (mine === undefined || taken.has(mine.id)) continue;
    taken.add(mine.id);
    if (book.position !== undefined && isLater(book.position, library.positions.get(mine.id))) {
      const sameCut =
        (mine.cut ?? 1) === book.cut && mine.segmentCount === book.segmentCount && mine.totalChars === book.totalChars;
      if (sameCut) plan.bookPlaces.push({ ...book.position, docId: mine.id });
      else plan.recut += 1;
    }
    if (book.readAt !== null && mine.readAt === null) {
      plan.booksRead.push({ id: mine.id, readAt: book.readAt });
    }
    const own = asTags(mine.tags);
    const tags = addedTags(own, book.tags, known);
    if (tags !== own) plan.bookTags.push({ id: mine.id, tags });
  }
  return plan;
}

/**
 * How many documents a plan's places and read marks are about - a document
 * whose place and whose mark both move is one document. The number the
 * offer shows beside the box; the report counts what was actually written.
 * The tags are counted on their own (`plannedTagged`): the offer's line
 * speaks of reading progress, and a tag is not that.
 *
 * @param {Pick<ProgressPlan, "articlePlaces" | "bookPlaces" | "articlesRead" | "booksRead">} plan
 * @returns {number}
 */
export function plannedDocuments(plan) {
  return new Set([
    ...plan.articlePlaces.map((place) => place.url),
    ...plan.bookPlaces.map((place) => place.docId),
    ...plan.articlesRead.map((read) => read.url),
    ...plan.booksRead.map((read) => read.id),
  ]).size;
}

/**
 * How many documents already here a plan adds tags to (D333).
 *
 * @param {Pick<ProgressPlan, "articleTags" | "bookTags">} plan
 * @returns {number}
 */
export function plannedTagged(plan) {
  return plan.articleTags.length + plan.bookTags.length;
}
