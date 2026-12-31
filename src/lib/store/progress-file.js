/**
 * Reading progress between a reader's own devices (D311): where they
 * stopped in a document and whether they marked it read, taken from a
 * backup of everything into the documents that are already here.
 *
 * The import adds and never overwrites, and a document already here keeps
 * everything it has - which is right for a file kept against a loss and
 * wrong for a file carried between a desktop and an e-reader: an article
 * finished on one stayed unread and half-way on the other. So a backup may
 * move these things in a document that is on both, and only when the reader
 * ticks the box for it - each where the file's version is the later one:
 *
 * - the place: the file's, when the reader moved to it later than to the
 *   one here (D368: opening a document moves nothing) - and only where the
 *   place means the same paragraph, which is an article with the same text
 *   (the page checks it; `progressPlan` hands it the text to compare - or
 *   the same saving, in a copy whose texts are files of their own, D365)
 *   and a book cut the same way (its cut's version, its parts and its
 *   length);
 * - the read mark (D356): the file's, when it was put on or taken off later
 *   than the one here was last touched. A mark is a moment itself; taking
 *   one off is dated by the row's `changed` (`changed.js`). A row unread
 *   and never touched has no moment, so a file from before the moments
 *   were kept can only bring a mark, as it always did;
 * - the tags (D333, D356): the file's set, when it was changed later than
 *   the set here - a tag taken off there comes off here. Where neither
 *   side says when its tags were changed - a file or a row from before the
 *   moments were kept - the file's are added to the document's own and
 *   none is taken off, the rule tags had before;
 * - the title (D307, D356): the reader's own title there, or the name the
 *   document came with, when it was changed later than the title here.
 *
 * Nothing else about a document already here follows the file - not its
 * text, its highlights' rule, nor whether a phrase is learned (D224) - and
 * a document deleted here is not known to be deleted there.
 *
 * The articles' progress is in the file already (`articles-file.js`: every
 * row carries its read mark and its position). The books' is not, unless
 * the books themselves were ticked into the file - so the backup of
 * everything carries one light entry more, `progress.json`: every book on
 * the shelf that has a place, a read mark, tags, a title of the reader's
 * own or a moment one of these was changed at, named the way the
 * highlights' file names a book (title and author, D168) and with the
 * three numbers that say how it is cut. An older re/read skips an entry it
 * does not know, and in an entry a field it does not know (a book that has
 * only tags is, to it, a book with nothing to say, and is left out without
 * a word); this one reads a backup without the entry by its books' index.
 *
 * Everything here is a value in and a value out; the stores are the page's.
 */

import { asPosition, placeMovedAt, samePlace } from "../reader/position.js";
import { filePosition } from "./articles-file.js";
import { DOC_PARTS, DocPart, asChanged, changedAt, heldToNow, laterChanges, readChangedAt, renameMoment, titleChangedAt } from "./changed.js";
import { addedTags, allTags, asTags, sameTags, spelledAs } from "./tags.js";
import { cleanTitle, identityTitle, retitled } from "./title.js";

/**
 * @typedef {import("../reader/position.js").ReadingPosition} ReadingPosition
 * @typedef {import("./book.js").BookMeta} BookMeta
 * @typedef {import("./changed.js").Changed} Changed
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
 * `renamed` is the reader's own title, where they put one in place of the
 * name the book came with; `changed` is the book row's own field (D356):
 * when the title, the tags and the read mark were last changed.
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
 *   renamed?: string,
 *   changed?: Changed,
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
    ...(meta.originalTitle === undefined ? {} : { renamed: meta.title }),
    ...(meta.changed === undefined ? {} : { changed: meta.changed }),
  };
}

/**
 * Whether a book's progress says anything: a place, a read mark, tags, a
 * title of the reader's own - or a moment one of these was changed at,
 * which is how a book whose last tag was taken off, or whose read mark
 * was, says so (D356).
 *
 * @param {BookProgress} book
 * @returns {boolean}
 */
function saysSomething(book) {
  return (
    book.position !== undefined ||
    book.readAt !== null ||
    book.tags !== undefined ||
    book.renamed !== undefined ||
    book.changed !== undefined
  );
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
    .map(({ position, ...row }) => (position === undefined ? row : { ...row, position: filePosition(position) }));
  return JSON.stringify({ format: FORMAT, version: VERSION, books }, null, 2) + "\n";
}

/**
 * One entry of the file as a book's progress, or null: a name to find the
 * book by, the three numbers of its cut, and at least one thing the reader
 * did - an entry with no place, no mark, no tags, no title of the reader's
 * own and no moment says nothing.
 *
 * @param {unknown} value
 * @returns {BookProgress | null}
 */
function asBookProgress(value) {
  if (typeof value !== "object" || value === null) return null;
  const { id, title, author, cut, segmentCount, totalChars, readAt, position, tags, renamed, changed } =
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
  // The reader's own title by the store's rule; one that says what the
  // book's own name says is no title of the reader's.
  const own = typeof renamed === "string" ? cleanTitle(renamed) : "";
  const retitledAs = own.length > 0 && own !== title ? own : undefined;
  const moments = asChanged(changed, DOC_PARTS);
  if (where === null && read === null && named.length === 0 && retitledAs === undefined && moments === undefined) {
    return null;
  }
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
    ...(retitledAs === undefined ? {} : { renamed: retitledAs }),
    ...(moments === undefined ? {} : { changed: moments }),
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
 * @property {{
 *   url: string,
 *   title: string,
 *   originalTitle?: string,
 *   readAt: number | null,
 *   content: string,
 *   savedAt?: number,
 *   position?: ReadingPosition,
 *   tags?: readonly string[],
 *   changed?: Changed,
 * }[]} articles the file's articles, as `articles-file.js` reads them; an empty `content` says the
 *   text is not in the copy (`lib/cloud/state.js`), which no article in a file can
 * @property {BookProgress[]} books
 */

/**
 * What the device holds, in the light rows alone.
 *
 * @typedef {object} ProgressLibrary
 * @property {{
 *   url: string,
 *   title: string,
 *   originalTitle?: string,
 *   savedAt?: number,
 *   readAt: number | null,
 *   tags?: readonly string[],
 *   changed?: Changed,
 * }[]} articles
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
 *   makes as it reads the article; an empty one is owed nothing, being the
 *   place of the same saving
 * @property {ReadingPosition[]} bookPlaces later places for books cut the same way, under this
 *   device's own id for the book
 * @property {{ url: string, readAt: number | null, at: number }[]} articlesRead read marks put
 *   on or taken off later in the file than here (D356), each with the moment the row is to say
 *   it was changed at
 * @property {{ id: string, readAt: number | null, at: number }[]} booksRead the same for books,
 *   under this device's own id
 * @property {number} recut books whose later place stays in the file, because the book is cut
 *   otherwise here - and articles of another saving, where the copy has no text to compare
 * @property {{ url: string, tags: readonly string[], at?: number }[]} articleTags articles already
 *   here whose tags the file changes - each with its whole set as it will stand: the file's set
 *   and its moment where the file's is the later one (D356), the two sets together and no
 *   moment where neither side has one (D333)
 * @property {{ id: string, tags: readonly string[], at?: number }[]} bookTags the same for books,
 *   under this device's own id
 * @property {{ url: string, title: string, at: number }[]} articleTitles articles already here
 *   whose title was changed later in the file (D356) - each with the reader's own title there,
 *   or "" for the name the document came with
 * @property {{ id: string, title: string, at: number }[]} bookTitles the same for books, under
 *   this device's own id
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
 * The book here a file's book is: by its id - the file came from this
 * library, or the book came here from that one - or else by its name, when
 * exactly one book here answers to it.
 *
 * @param {BookMeta[]} books this device's
 * @returns {(book: { id: string, title: string, author: string | null }) => BookMeta | undefined}
 */
function finderOf(books) {
  const byId = new Map(books.map((book) => [book.id, book]));
  /** @type {Map<string, BookMeta[]>} */
  const byName = new Map();
  for (const book of books) {
    const name = nameOf({ title: identityTitle(book), author: book.author });
    byName.set(name, [...(byName.get(name) ?? []), book]);
  }
  return (book) => {
    const named = byName.get(nameOf(book)) ?? [];
    return byId.get(book.id) ?? (named.length === 1 ? named[0] : undefined);
  };
}

/**
 * Whether the reader moved to the file's place later than to the one here
 * (D368) - or it is the only one. A document opened there and not moved in
 * has no place to give.
 *
 * @param {ReadingPosition} theirs
 * @param {ReadingPosition | undefined} mine
 * @param {number} now
 * @returns {boolean}
 */
function isLater(theirs, mine, now) {
  if (mine === undefined) return theirs.movedAt !== 0;
  return heldToNow(placeMovedAt(theirs), now) > placeMovedAt(mine);
}

/**
 * The file's place as the row here is to say it: its move with its own
 * date, and the clock the reading list stands in the order of at the later
 * of the two - a document opened here since does not go back in the list
 * because its place came from the other device. A place out of a file from
 * before the moves were dated gets the date it was weighed by, or the
 * clock here would become it.
 *
 * @param {ReadingPosition} theirs
 * @param {ReadingPosition | undefined} mine
 * @param {number} now
 * @returns {ReadingPosition}
 */
function takenPlace(theirs, mine, now) {
  return {
    ...theirs,
    updatedAt: Math.max(mine?.updatedAt ?? 0, heldToNow(theirs.updatedAt, now)),
    movedAt: heldToNow(placeMovedAt(theirs), now),
  };
}

/**
 * The read mark a document here takes from the file (D356), or nothing:
 * the file's state where it differs and was reached later than the state
 * here. A document read on both keeps its own mark - the moments differ and
 * the reader sees no difference.
 *
 * @param {{ readAt: number | null, changed?: Changed }} theirs
 * @param {{ readAt: number | null, changed?: Changed }} mine
 * @param {number} now
 * @returns {{ readAt: number | null, at: number } | null}
 */
function laterRead(theirs, mine, now) {
  if ((theirs.readAt === null) === (mine.readAt === null)) return null;
  const at = heldToNow(readChangedAt(theirs), now);
  return at > readChangedAt(mine) ? { readAt: theirs.readAt, at } : null;
}

/**
 * The tags a document here takes from the file, or nothing (the rules are
 * the module's opening). The file's names in the spelling the reading list
 * here has for them, like tags typed in the window (D331).
 *
 * @param {{ tags?: readonly string[], changed?: Changed }} theirs
 * @param {{ tags?: readonly string[], changed?: Changed }} mine
 * @param {readonly string[]} known every tag of the reading list here
 * @param {number} now
 * @returns {{ tags: readonly string[], at?: number } | null}
 */
function laterTags(theirs, mine, known, now) {
  const own = asTags(mine.tags);
  const at = heldToNow(changedAt(theirs, DocPart.TAGS), now);
  const mineAt = changedAt(mine, DocPart.TAGS);
  if (at === 0 && mineAt === 0) {
    const tags = addedTags(own, theirs.tags, known);
    return tags === own ? null : { tags };
  }
  if (at <= mineAt) return null;
  const tags = asTags(asTags(theirs.tags).map((name) => spelledAs(name, known)));
  return sameTags(own, tags) ? null : { tags, at };
}

/**
 * The title a document here takes from the file (D356), or nothing: the
 * reader's own title there - or "" for the name the document came with,
 * which is what `retitled` reads an empty title as - where it was changed
 * later than the title here and would change it.
 *
 * @param {string | undefined} renamed the reader's own title in the file, when there is one
 * @param {Changed | undefined} changed the file's moments for the document
 * @param {{ title: string, originalTitle?: string, changed?: Changed }} mine
 * @param {number} now
 * @returns {{ title: string, at: number } | null}
 */
function laterTitle(renamed, changed, mine, now) {
  const at = heldToNow(renameMoment(changed, renamed !== undefined), now);
  if (at <= titleChangedAt(mine)) return null;
  const title = renamed ?? "";
  return retitled(mine, title) === null ? null : { title, at };
}

/**
 * Which of the file's places, read marks, tags and titles the device takes
 * (the rules are the module's opening). Pure, so the offer can say how many
 * documents the box is about before the press, and the press writes that
 * plan made again against the library as it then stands.
 *
 * An article is found by its address; a file naming one twice speaks with
 * its first row, as the import does. A book is found by its id - the file
 * came from this library, or the book came here from that one - or else by
 * its name, when exactly one book here answers to it: of two copies of one
 * book nobody can say which the reader meant.
 *
 * `now` is this device's clock: a moment the file dates later than that is
 * held to it (`heldToNow`), so a device whose clock runs ahead does not win
 * every comparison there will ever be.
 *
 * @param {FileProgress} file
 * @param {ProgressLibrary} library
 * @param {number} now
 * @returns {ProgressPlan}
 */
export function progressPlan(file, library, now) {
  /** @type {ProgressPlan} */
  const plan = {
    articlePlaces: [],
    bookPlaces: [],
    articlesRead: [],
    booksRead: [],
    recut: 0,
    articleTags: [],
    bookTags: [],
    articleTitles: [],
    bookTitles: [],
  };
  const known = allTags([...library.articles.map((article) => article.tags), ...library.books.map((book) => book.tags)]);

  const here = new Map(library.articles.map((article) => [article.url, article]));
  const spoken = new Set();
  for (const article of file.articles) {
    const mine = here.get(article.url);
    if (mine === undefined || spoken.has(article.url)) continue;
    spoken.add(article.url);
    const place = library.positions.get(article.url);
    if (article.position !== undefined && isLater(article.position, place, now)) {
      if (article.content === "" && article.savedAt !== mine.savedAt) plan.recut += 1;
      // The place both have come to is no news: a clock that runs ahead
      // there is held to the present, which is a later one at every import.
      else if (place === undefined || !samePlace(article.position, place)) {
        const position = takenPlace(article.position, place, now);
        plan.articlePlaces.push({ url: article.url, position, content: article.content });
      }
    }
    const read = laterRead(article, mine, now);
    if (read !== null) plan.articlesRead.push({ url: article.url, ...read });
    const tags = laterTags(article, mine, known, now);
    if (tags !== null) plan.articleTags.push({ url: article.url, ...tags });
    const renamed = article.originalTitle === undefined ? undefined : article.title;
    const title = laterTitle(renamed, article.changed, mine, now);
    if (title !== null) plan.articleTitles.push({ url: article.url, ...title });
  }

  const taken = new Set();
  const bookHere = finderOf(library.books);
  for (const book of file.books) {
    const mine = bookHere(book);
    if (mine === undefined || taken.has(mine.id)) continue;
    taken.add(mine.id);
    const place = library.positions.get(mine.id);
    if (book.position !== undefined && isLater(book.position, place, now)) {
      const sameCut =
        (mine.cut ?? 1) === book.cut && mine.segmentCount === book.segmentCount && mine.totalChars === book.totalChars;
      if (!sameCut) plan.recut += 1;
      else if (place === undefined || !samePlace(book.position, place)) {
        plan.bookPlaces.push({ ...takenPlace(book.position, place, now), docId: mine.id });
      }
    }
    const read = laterRead(book, mine, now);
    if (read !== null) plan.booksRead.push({ id: mine.id, ...read });
    const tags = laterTags(book, mine, known, now);
    if (tags !== null) plan.bookTags.push({ id: mine.id, ...tags });
    const title = laterTitle(book.renamed, book.changed, mine, now);
    if (title !== null) plan.bookTitles.push({ id: mine.id, ...title });
  }
  return plan;
}

/**
 * The later of a copy's moments for what is the same on both devices
 * (D365): a title, a set of tags or a read mark that both have come to, and
 * a document brought back after a deletion. The values are here already;
 * the date is what tells a third device's older change from this one, and
 * without it that change would win here one round of sending longer. A file
 * is carried between two devices and does without.
 *
 * Asked after the progress has been taken: whatever differs then is this
 * device's own later word, and keeps its own date.
 *
 * @param {FileProgress} file
 * @param {Pick<ProgressLibrary, "articles" | "books">} library
 * @param {number} now
 * @returns {{ articles: { url: string, changed: Changed }[], books: { id: string, changed: Changed }[] }}
 *   the documents whose dates move, each with the parts that do
 */
export function momentsAlone(file, library, now) {
  /**
   * @param {{ title: string, renamed: boolean, readAt: number | null, tags?: readonly string[], changed?: Changed }} theirs
   * @param {{ title: string, originalTitle?: string, readAt: number | null, tags?: readonly string[], changed?: Changed }} mine
   * @returns {Changed | undefined}
   */
  const later = (theirs, mine) => {
    /** @type {Record<string, number>} */
    const parts = {};
    /** @param {string} part @param {number} at @param {number} mineAt */
    const take = (part, at, mineAt) => {
      if (heldToNow(at, now) > mineAt) parts[part] = heldToNow(at, now);
    };
    if (theirs.renamed === (mine.originalTitle !== undefined) && (!theirs.renamed || theirs.title === mine.title)) {
      take(DocPart.TITLE, changedAt(theirs, DocPart.TITLE), changedAt(mine, DocPart.TITLE));
    }
    if (sameTags(asTags(theirs.tags), asTags(mine.tags))) {
      take(DocPart.TAGS, changedAt(theirs, DocPart.TAGS), changedAt(mine, DocPart.TAGS));
    }
    if ((theirs.readAt === null) === (mine.readAt === null)) take(DocPart.READ, readChangedAt(theirs), readChangedAt(mine));
    take(DocPart.RESTORED, changedAt(theirs, DocPart.RESTORED), changedAt(mine, DocPart.RESTORED));
    return Object.keys(parts).length === 0 ? undefined : laterChanges(mine.changed, parts);
  };
  /** @type {ReturnType<typeof momentsAlone>} */
  const moved = { articles: [], books: [] };
  const here = new Map(library.articles.map((article) => [article.url, article]));
  for (const article of file.articles) {
    const mine = here.get(article.url);
    const changed = mine && later({ ...article, renamed: article.originalTitle !== undefined }, mine);
    if (changed !== undefined) moved.articles.push({ url: article.url, changed });
  }
  const bookHere = finderOf(library.books);
  for (const book of file.books) {
    const mine = bookHere(book);
    const changed = mine && later({ ...book, title: book.renamed ?? book.title, renamed: book.renamed !== undefined }, mine);
    if (mine !== undefined && changed !== undefined) moved.books.push({ id: mine.id, changed });
  }
  return moved;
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
 * How many documents already here a plan changes the tags of (D333, D356).
 *
 * @param {Pick<ProgressPlan, "articleTags" | "bookTags">} plan
 * @returns {number}
 */
export function plannedTagged(plan) {
  return plan.articleTags.length + plan.bookTags.length;
}

/**
 * How many documents already here a plan changes the title of (D356).
 *
 * @param {Pick<ProgressPlan, "articleTitles" | "bookTitles">} plan
 * @returns {number}
 */
export function plannedTitled(plan) {
  return plan.articleTitles.length + plan.bookTitles.length;
}
