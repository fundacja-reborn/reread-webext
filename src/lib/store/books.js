/**
 * Where imported books live: the books' half of the reading list's database
 * (`library-db.js` opens it and says why everything shares it).
 *
 * Metadata and text are separate stores for the reason articles split theirs:
 * the list must render without a single segment entering memory. Segments are
 * keyed `[bookId, index]`, so one book's text is one contiguous key range -
 * which is what lets a delete take all of it in one pass, and the orphan
 * sweep find strays without reading their content.
 *
 * The order of an import's writes is part of the contract here: segments
 * first, the book row **last**. An import interrupted by a closed tab then
 * leaves segments without a book - invisible to every reader of this module -
 * and `sweepOrphanSegments` removes them the next time the list opens. At no
 * point does a half-imported book exist as a row anybody can open.
 *
 * A book's pictures (D183) live where an article's do - the `pictures`
 * store, keyed `[id, index]`, the book's id standing where an article's
 * address stands - and are written under the same contract: before the
 * row, one by one as the import meets them, swept with the segments if the
 * row never comes. A segment names the rows its blocks show (`pictures`
 * on the segment row), so opening one part reads that part's pictures and
 * not the book's.
 */

import { carriedRow } from "../book/replace.js";
import { asPictureRow } from "../reader/pictures.js";
import { asBookMeta, asSegment } from "./book.js";
import { DocPart, laterChanges, withChange } from "./changed.js";
import { segmentsOf } from "./library-backup.js";
import {
  copyBook,
  dropBookCopy,
  dropPictureCopies,
  patchBookCopy,
  restoreLibrary,
  restorePictures,
} from "./library-copy.js";
import { promisify, withLibrary } from "./library-db.js";
import { rebuildMarksBackup, restoreMarks } from "./marks.js";
import { keyIfRemoved, removalOf } from "./removed-rows.js";
import { forgetRemoval, rememberRemoval, sweepRemoved } from "./removed-store.js";
import { RemovedKind, bookIdentity } from "./removed.js";
import { asTags, sameTags } from "./tags.js";
import { retitled } from "./title.js";

/**
 * @typedef {import("./book.js").BookMeta} BookMeta
 * @typedef {import("./book.js").StoredSegment} StoredSegment
 * @typedef {import("../reader/pictures.js").PictureRow} PictureRow
 * @typedef {import("../reader/pictures.js").PicturesSummary} PicturesSummary
 */

/**
 * Every key of one book's segments: from `[id, 0]` up to `[id, anything]` -
 * an empty array sorts above every number in IndexedDB's key order, which is
 * the standard way to say "all indexes of this id".
 *
 * @param {string} bookId
 * @returns {IDBKeyRange}
 */
function segmentRange(bookId) {
  return IDBKeyRange.bound([bookId, 0], [bookId, []]);
}

/**
 * Every key of one document's pictures, the same way (`articles.js` keeps
 * its own copy of this line, for its own rows).
 *
 * @param {string} docId
 * @returns {IDBKeyRange}
 */
function pictureRange(docId) {
  return IDBKeyRange.bound([docId, 0], [docId, []]);
}

/**
 * Writes one segment as the import produces it. Plain `put` - an import
 * writes each key once, and a re-import is a new book under a new id. The
 * pictures field is written only where the segment shows any, so a segment
 * without them is one shape with every segment from before pictures.
 *
 * @param {{ bookId: string, index: number } & StoredSegment} segment
 * @returns {Promise<void>}
 */
export async function putBookSegment(segment) {
  const { pictures, ...rest } = segment;
  const row = pictures === undefined || pictures.length === 0 ? rest : { ...rest, pictures };
  await withLibrary("readwrite", async (stores) => {
    await promisify(stores.bookSegments.put(row));
  });
}

/**
 * One picture of a book being imported, written as the import meets it
 * (D183) - into the database alone: the copy takes a picture only beside a
 * document it holds, and the book's row, which claims it there, is the
 * import's last write. `copyBook` sends the pictures after it.
 *
 * @param {PictureRow} row keyed by the book's id
 * @returns {Promise<void>}
 */
export async function putBookPicture(row) {
  await withLibrary("readwrite", async (stores) => {
    await promisify(stores.pictures.put(row));
  });
}

/**
 * The pictures one part of a book shows, by the indexes its segment names -
 * or, when the database holds none of them and the book's row says there
 * are some, back from the copy first, the whole book's at once and once:
 * the text of a reading list comes back the moment the library is found
 * empty (`restoreLibrary`), its pictures one document at a time, the first
 * time each is opened - the same road an article's take (`getPictures`).
 *
 * @param {string} id
 * @param {number[]} indexes the segment's `pictures`
 * @param {PicturesSummary | null} promised the book row's account, or null for none
 * @returns {Promise<PictureRow[]>}
 */
export async function getBookPictures(id, indexes, promised) {
  if (indexes.length === 0) return [];
  const rows = await readBookPictures(id, indexes);
  if (rows.length > 0 || promised === null) return rows;
  const restored = await restorePictures(id, promised.count);
  if (restored.length === 0) return [];
  await withLibrary("readwrite", async (stores) => {
    for (const row of restored) await promisify(stores.pictures.put(row));
  });
  return readBookPictures(id, indexes);
}

/**
 * @param {string} id
 * @param {number[]} indexes
 * @returns {Promise<PictureRow[]>}
 */
async function readBookPictures(id, indexes) {
  const rows = await withLibrary("readonly", async (stores) => {
    /** @type {unknown[]} */
    const found = [];
    for (const index of indexes) found.push(await promisify(stores.pictures.get([id, index])));
    return found;
  });
  return rows.map(asPictureRow).filter((row) => row !== null);
}

/**
 * Every picture of a book out - the press of "Remove pictures" over one:
 * the rows, the copy's, and the account on the book's row. The segments
 * keep naming the rows that are gone; a name nothing answers is a picture
 * hidden, which is what the text looks like before any picture is shown.
 *
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function deleteBookPictures(id) {
  await withLibrary("readwrite", async (stores) => {
    await promisify(stores.pictures.delete(pictureRange(id)));
  });
  await dropPictureCopies(id);
  await setBookPictures(id, null);
}

/**
 * The book row's account of its pictures, settled after they are all out.
 * A no-op when the book is gone, like every patch of a light row: an
 * account is never a way to resurrect a row.
 *
 * @param {string} id
 * @param {PicturesSummary | null} pictures
 * @returns {Promise<BookMeta | null>} the row as it stands now
 */
export async function setBookPictures(id, pictures) {
  const updated = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    if (row === null) return null;
    /** @type {BookMeta} */
    const updated = { ...row };
    if (pictures === null || pictures.count === 0) delete updated.pictures;
    else updated.pictures = pictures;
    await promisify(stores.books.put(updated));
    return updated;
  });
  if (updated !== null) await patchBookCopy(updated);
  return updated;
}

/**
 * The last write of an import - the row that makes the book exist. Whatever
 * the browser deleted is asked back first (the highlights' copy, then the
 * reading list's - `library-copy.js` says why in that order), because this
 * write is one that fills an empty library and would shut the door on a
 * restore; and the book goes into the reading list's copy after, whole,
 * read back from the segments the import wrote before this row.
 *
 * A book the reader had deleted is here again by this write, and the
 * deletion is forgotten in the same transaction (D359); a book out of a
 * backup comes with the file's older date and is dated as brought back
 * (`forgetRemoval`).
 *
 * @param {BookMeta} book
 * @returns {Promise<void>}
 */
export async function putBook(book) {
  await restoreMarks();
  await restoreLibrary();
  const removedKey = await keyIfRemoved(RemovedKind.BOOK, bookIdentity(book));
  await withLibrary("readwrite", async (stores) => {
    const row = await forgetRemoval(stores, removedKey, book, book.addedAt, Date.now());
    await promisify(stores.books.put(row));
  });
  await copyBook(book.id);
}

/**
 * @param {string} id
 * @returns {Promise<BookMeta | null>}
 */
export async function getBook(id) {
  const row = await withLibrary("readonly", (stores) => promisify(stores.books.get(id)));
  return asBookMeta(row);
}

/**
 * Every book's light row, unordered - the list merges, orders and filters
 * these together with the articles, where the rule is testable.
 *
 * @returns {Promise<BookMeta[]>}
 */
export async function listBooks() {
  const rows = /** @type {unknown[]} */ (
    await withLibrary("readonly", (stores) => promisify(stores.books.getAll()))
  );
  return rows.map(asBookMeta).filter((book) => book !== null);
}

/**
 * One segment's text, or null when it is not there to render - an index past
 * the end and a torn row read the same.
 *
 * @param {string} bookId
 * @param {number} index
 * @returns {Promise<StoredSegment | null>}
 */
export async function getBookSegment(bookId, index) {
  const row = await withLibrary("readonly", (stores) =>
    promisify(stores.bookSegments.get([bookId, index])),
  );
  return asSegment(row);
}

/**
 * Every segment of one book in index order, for the backup (D218) - or
 * null when the text is not all there, the copy's own rule (`segmentsOf`):
 * a book with a torn segment is left out of the file rather than written
 * as a book nobody could open.
 *
 * @param {BookMeta} book
 * @returns {Promise<StoredSegment[] | null>}
 */
export async function allBookSegments(book) {
  const rows = /** @type {unknown[]} */ (
    await withLibrary("readonly", (stores) => promisify(stores.bookSegments.getAll(segmentRange(book.id))))
  );
  return segmentsOf(book, rows);
}

/**
 * Every picture of one book by its index, for the backup (D218) - from the
 * database, or back from the copy when the database has lost them and the
 * row still promises some: the road `getBookPictures` takes for one part,
 * taken here for the whole book.
 *
 * @param {BookMeta} book
 * @returns {Promise<PictureRow[]>}
 */
export async function allBookPictures(book) {
  if (book.pictures === undefined) return [];
  const rows = await readPictureRange(book.id);
  if (rows.length > 0) return rows;
  const restored = await restorePictures(book.id, book.pictures.count);
  if (restored.length === 0) return [];
  await withLibrary("readwrite", async (stores) => {
    for (const row of restored) await promisify(stores.pictures.put(row));
  });
  return readPictureRange(book.id);
}

/**
 * @param {string} id
 * @returns {Promise<PictureRow[]>} in index order - the store's key order
 */
async function readPictureRange(id) {
  const rows = /** @type {unknown[]} */ (
    await withLibrary("readonly", (stores) => promisify(stores.pictures.getAll(pictureRange(id))))
  );
  return rows.map(asPictureRow).filter((row) => row !== null);
}

/**
 * Which pictures a book has, by their rows' indexes alone (D319) - the
 * keys, never the bytes: what a look through a book's pictures counts and
 * steps by, with one picture read at a time after it. In index order,
 * which is the order the text first shows them in (`pictureKeeper`).
 *
 * A database that has lost them while the row still promises some gets
 * them back from the copy first, the whole book's at once and once - the
 * road `allBookPictures` takes.
 *
 * @param {BookMeta} book
 * @returns {Promise<number[]>}
 */
export async function bookPictureIndexes(book) {
  if (book.pictures === undefined) return [];
  const held = await readPictureIndexes(book.id);
  if (held.length > 0) return held;
  const restored = await restorePictures(book.id, book.pictures.count);
  if (restored.length === 0) return [];
  await withLibrary("readwrite", async (stores) => {
    for (const row of restored) await promisify(stores.pictures.put(row));
  });
  return readPictureIndexes(book.id);
}

/**
 * @param {string} id
 * @returns {Promise<number[]>}
 */
async function readPictureIndexes(id) {
  const keys = /** @type {unknown[]} */ (
    await withLibrary("readonly", (stores) => promisify(stores.pictures.getAllKeys(pictureRange(id))))
  );
  /** @type {number[]} */
  const indexes = [];
  for (const key of keys) {
    const index = Array.isArray(key) ? key[1] : undefined;
    if (typeof index === "number" && Number.isInteger(index) && index >= 0) indexes.push(index);
  }
  return indexes;
}

/**
 * One picture of a book by its row's index (D319), or null for a row that
 * is not there or will not read - one picture in memory, whatever the book
 * holds.
 *
 * @param {string} id
 * @param {number} index
 * @returns {Promise<PictureRow | null>}
 */
export async function getBookPicture(id, index) {
  const row = await withLibrary("readonly", (stores) => promisify(stores.pictures.get([id, index])));
  return asPictureRow(row);
}

/**
 * Which stretches of a book show pictures, and which rows each names
 * (D319) - what tells where in the book a picture stands, read on demand
 * rather than written at import: every book has it already, the ones from
 * before this among them, and nothing new is stored. One transaction, one
 * stretch read at a time and let go; only the names are kept. Measured on a
 * book of 58 stretches and 3.4 MB of text: 4 ms in desktop Chrome.
 *
 * @param {BookMeta} book
 * @returns {Promise<Array<{ index: number, pictures: number[] }>>} the
 *   stretches that name any, in order
 */
export async function bookPictureSegments(book) {
  return withLibrary("readonly", async (stores) => {
    /** @type {Array<{ index: number, pictures: number[] }>} */
    const named = [];
    for (let index = 0; index < book.segmentCount; index += 1) {
      const segment = asSegment(await promisify(stores.bookSegments.get([book.id, index])));
      if (segment !== null && segment.pictures !== undefined) named.push({ index, pictures: segment.pictures });
    }
    return named;
  });
}

/**
 * Deletes the book whole: its row, every segment, its pictures, its reading
 * position and its highlighter marks, in one transaction - the copy is the
 * only copy, and nothing of it may survive as an orphan. Quiet when the
 * book is already gone.
 *
 * `removedAt` is when the reader deleted the book (D359), as for an
 * article (`deleteArticle`): given, the deletion is remembered under the
 * book's title and author. Not given - a failed import tidied away, the
 * older copy a newer one replaced (D355) - nothing is remembered. Nor is
 * anything while another copy of the same book stands in the list ("Keep
 * both"): the row would name both, and the reader deleted one.
 *
 * @param {string} id
 * @param {number} [removedAt]
 * @returns {Promise<void>}
 */
export async function deleteBook(id, removedAt) {
  const leaving = removedAt === undefined ? null : await getBook(id);
  const identity = leaving === null ? "" : bookIdentity(leaving);
  const removal = leaving === null ? null : await removalOf(RemovedKind.BOOK, identity, removedAt);
  await withLibrary("readwrite", async (stores) => {
    if (removal !== null) {
      const shelf = /** @type {unknown[]} */ (await promisify(stores.books.getAll()));
      const twin = shelf.some((value) => {
        const other = asBookMeta(value);
        return other !== null && other.id !== id && bookIdentity(other) === identity;
      });
      if (!twin) await rememberRemoval(stores, removal);
    }
    await promisify(stores.books.delete(id));
    await promisify(stores.bookSegments.delete(segmentRange(id)));
    await promisify(stores.pictures.delete(pictureRange(id)));
    await promisify(stores.positions.delete(id));
    await promisify(stores.marks.delete(id));
  });
  // The marks left with the book, and the copy that outlives the database
  // follows every write that touches a marks row (`marks-backup.js`); the
  // reading list's own copy lets the book go the same way, pictures and all.
  await rebuildMarksBackup();
  await dropBookCopy(id);
}

/**
 * Marks one book read, or unread again - by hand, from the book's view, the
 * same meaning the articles' toggle has. A no-op when the book is gone.
 * `at` is when the reader pressed (D356), as for an article (`setReadAt`).
 *
 * @param {string} id
 * @param {number | null} readAt
 * @param {number} at
 * @returns {Promise<BookMeta | null>} the row as it stands now
 */
export async function setBookReadAt(id, readAt, at) {
  const updated = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    if (row === null) return null;
    const updated = withChange({ ...row, readAt }, DocPart.READ, at);
    await promisify(stores.books.put(updated));
    return updated;
  });
  if (updated !== null) await patchBookCopy(updated);
  return updated;
}

/**
 * A book's row dated later than it was - an article's rule
 * (`setArticleMoments`, D365).
 *
 * @param {string} id
 * @param {import("./changed.js").Changed} moments
 * @returns {Promise<void>}
 */
export async function setBookMoments(id, moments) {
  const updated = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    const changed = laterChanges(row?.changed, moments);
    if (row === null || changed === undefined) return null;
    const updated = { ...row, changed };
    await promisify(stores.books.put(updated));
    return updated;
  });
  if (updated !== null) await patchBookCopy(updated);
}

/**
 * What the reader answered when the book asked about the language pair
 * (D327, `pair-answer.js`), written to its row - or taken off it with null.
 * A no-op when the book is gone.
 *
 * @param {string} id
 * @param {import("./pair-answer.js").PairAnswer | null} answer
 * @returns {Promise<BookMeta | null>} the row as it stands now
 */
export async function setBookPair(id, answer) {
  const updated = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    if (row === null) return null;
    /** @type {import("./book.js").BookMeta} */
    const updated = { ...row };
    if (answer === null) delete updated.pair;
    else updated.pair = answer;
    await promisify(stores.books.put(updated));
    return updated;
  });
  if (updated !== null) await patchBookCopy(updated);
  return updated;
}

/**
 * The reader's tags on a book (D331, `tags.js`) - an article's rule
 * (`setArticleTags`): an empty list takes the field off, the names are
 * taken by the module's own rule, and nothing is written when the tags
 * would not change or the book is gone. `at` is when the reader made the
 * change (D356), or nothing for tags a file brings without a moment.
 *
 * @param {string} id
 * @param {readonly string[]} tags
 * @param {number} [at]
 * @returns {Promise<BookMeta | null>} the row as it stands now
 */
export async function setBookTags(id, tags, at) {
  const named = asTags(tags);
  const { row, changed } = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    if (row === null) return { row: null, changed: false };
    if (sameTags(row.tags ?? [], named)) return { row, changed: false };
    /** @type {import("./book.js").BookMeta} */
    const updated = withChange({ ...row }, DocPart.TAGS, at);
    if (named.length === 0) delete updated.tags;
    else updated.tags = named;
    await promisify(stores.books.put(updated));
    return { row: updated, changed: true };
  });
  if (row !== null && changed) await patchBookCopy(row);
  return row;
}

/**
 * The reader's own title on a book (D307), or the book's own back - an
 * article's rule (`setArticleTitle`), with the name it came with kept
 * beside it: that name, not the reader's, is what finds the book again in
 * a backup and in a highlights file (`identityTitle`). `at` is when the
 * reader changed the title (D356), as for an article.
 *
 * @param {string} id
 * @param {string} text what the reader typed
 * @param {number} at
 * @returns {Promise<BookMeta | null>} the row as it stands now
 */
export async function setBookTitle(id, text, at) {
  const { row, changed } = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    if (row === null) return { row: null, changed: false };
    const retitledRow = retitled(row, text);
    if (retitledRow === null) return { row, changed: false };
    const updated = withChange(retitledRow, DocPart.TITLE, at);
    await promisify(stores.books.put(updated));
    return { row: updated, changed: true };
  });
  if (row !== null && changed) {
    await patchBookCopy(row);
    await rebuildMarksBackup();
  }
  return row;
}

/**
 * One book's row taking the place of another's (D355, `lib/book/replace.js`):
 * the new copy of a book imported again wears what the reader put on the
 * older one - its tags, its own title, its read mark, the day it joined the
 * list. Both rows are read inside the one transaction that writes, because
 * the reader was asked first and the world may have moved while they
 * thought: a copy deleted meanwhile leaves nothing to carry and nothing is
 * written.
 *
 * The older row is left standing - taking it away is `deleteBook`, and the
 * caller's last step, after everything else of the older copy has reached
 * the new one.
 *
 * @param {string} newerId
 * @param {string} olderId
 * @returns {Promise<BookMeta | null>} the new copy's row as it stands now, or
 *   null when either copy is gone
 */
export async function carryBookRow(newerId, olderId) {
  const row = await withLibrary("readwrite", async (stores) => {
    const newer = asBookMeta(await promisify(stores.books.get(newerId)));
    const older = asBookMeta(await promisify(stores.books.get(olderId)));
    if (newer === null || older === null) return null;
    const carried = carriedRow(newer, older);
    await promisify(stores.books.put(carried));
    return carried;
  });
  if (row !== null) {
    await patchBookCopy(row);
    // The highlights' copy names a book by its titles.
    await rebuildMarksBackup();
  }
  return row;
}

/**
 * Writes the table of contents a backfill scan produced (D116) - for books
 * imported before the TOC existed, whose rows carry `toc: null`. One
 * readwrite transaction around a fresh read of the row, because the scan
 * took time and the world may have moved: a book deleted meanwhile must not
 * be resurrected by this put, and a scan another tab already landed is the
 * same list - first writer wins, quietly.
 *
 * @param {string} id
 * @param {import("../book/toc.js").TocEntry[]} toc
 * @returns {Promise<boolean>} whether this call's list is the one stored
 */
export async function setBookToc(id, toc) {
  const written = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    if (row === null || row.toc !== null) return null;
    const updated = { ...row, toc };
    await promisify(stores.books.put(updated));
    return updated;
  });
  if (written !== null) await patchBookCopy(written);
  return written !== null;
}

/**
 * The count of the book's words (D226), filled in for a row from before the
 * field by the reader that opened it - and only for such a row, the way the
 * table of contents is filled: an import writes the count with the row, so
 * a row that has one keeps it. A no-op when the book is gone.
 *
 * @param {string} id
 * @param {number} words
 * @returns {Promise<boolean>} whether the row was filled
 */
export async function setBookWords(id, words) {
  const written = await withLibrary("readwrite", async (stores) => {
    const row = asBookMeta(await promisify(stores.books.get(id)));
    if (row === null || row.words !== undefined) return null;
    const updated = { ...row, words };
    await promisify(stores.books.put(updated));
    return updated;
  });
  if (written !== null) await patchBookCopy(written);
  return written !== null;
}

/**
 * Removes segments and pictures whose book never came to exist - the
 * leavings of an import that a closed tab cut short (the book row is
 * written last). Run when the list opens, because this page is the only
 * one holding a key to the database; the keys are read, never the text.
 *
 * A picture is an orphan when no document stands under its key - no book
 * and no article, since the store holds both kinds' (D183). Only its own
 * rows go for it: a marks row under an address nobody saved can be the
 * copy's, put back for a page to return to (`marks-backup.js`), and no
 * picture is a reason to take it.
 *
 * @returns {Promise<void>}
 */
export async function sweepOrphanSegments() {
  await withLibrary("readwrite", async (stores) => {
    const bookIds = new Set(
      /** @type {IDBValidKey[]} */ (await promisify(stores.books.getAllKeys())).map(String),
    );
    const segmentKeys = /** @type {Array<[string, number]>} */ (
      await promisify(stores.bookSegments.getAllKeys())
    );
    /** @type {Set<string>} */
    const strays = new Set();
    for (const [bookId] of segmentKeys) {
      if (!bookIds.has(bookId)) strays.add(bookId);
    }
    for (const bookId of strays) {
      await promisify(stores.bookSegments.delete(segmentRange(bookId)));
      await promisify(stores.pictures.delete(pictureRange(bookId)));
      await promisify(stores.positions.delete(bookId));
      await promisify(stores.marks.delete(bookId));
    }

    const articleUrls = new Set(
      /** @type {IDBValidKey[]} */ (await promisify(stores.meta.getAllKeys())).map(String),
    );
    const pictureKeys = /** @type {Array<[string, number]>} */ (
      await promisify(stores.pictures.getAllKeys())
    );
    /** @type {Set<string>} */
    const unowned = new Set();
    for (const [docId] of pictureKeys) {
      if (!bookIds.has(docId) && !articleUrls.has(docId)) unowned.add(docId);
    }
    for (const docId of unowned) await promisify(stores.pictures.delete(pictureRange(docId)));
    // And what was deleted more than twelve months ago is forgotten (D359),
    // here because this runs at every opening of the page: the promise of
    // twelve months must not wait for the reader to import something.
    await sweepRemoved(stores, Date.now());
  });
}
