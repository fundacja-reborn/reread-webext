/**
 * Where highlighter marks live: one row per document in the reading list's
 * database, holding every mark the document has. One row rather than one per
 * mark for the reason the position is one row: the marks of a document are
 * read together, written together, and leave together with it - and a list
 * of a few dozen small records rewritten whole costs nothing next to the
 * article standing beside it.
 *
 * The same row carries the reader's note on the whole document (D282), the
 * optional `note` - the reader's own words about the document the way a
 * mark's note is their words about a quote. It rides the marks row rather
 * than the document's own row because it is the same kind of thing the
 * marks are: the reader's work, which the copy in `storage.local` keeps
 * when the browser empties the database (`marks-backup.js`), which the
 * highlights' file carries out and back (`marks-copy.js`), and which a
 * fresh save of the same address must not throw away with the text
 * (`articles.js`). A row stands while the document has a mark or a note,
 * and leaves when it has neither: "nothing" keeps one shape, and only the
 * one that costs no row.
 *
 * Keyed by `docId` exactly as positions are - an article's `url`, a book's
 * own id - so the rows of one document can be deleted by one name in one
 * transaction (`articles.js`, `books.js` do that; this module never has to).
 *
 * Only the reader page opens this, like everything else in the database.
 */

import { asMark, asNote, compareMarks } from "../reader/marks.js";
import { asBookMeta } from "./book.js";
import { promisify, withLibrary } from "./library-db.js";
import {
  rebuildMarksBackup as rebuildWith,
  restoreMarks as restoreWith,
  storageDeps,
} from "./marks-backup.js";
import { asSavedMeta } from "./saved-article.js";
import { forgetMarks, markChanges, markKeysIfRemoved } from "./removed-rows.js";
import { rememberRemoval } from "./removed-store.js";

/** @typedef {import("../reader/marks.js").Mark} Mark */
/** @typedef {import("./marks-backup.js").DocTitle} DocTitle */

/**
 * One row as it is written: the document's marks in reading order, and its
 * note where it has one - the field absent otherwise, the mark's own rule.
 * `noteAt` is the moment the reader last wrote, changed or took off the
 * document's note (D358) - kept also when the note is gone, because "the
 * note was taken off then" is what stops an older file from bringing it
 * back. Absent on a row whose note was never touched since D358.
 *
 * @typedef {{ docId: string, marks: Mark[], note?: string, noteAt?: number }} MarksRow
 */

/**
 * @param {unknown} value
 * @returns {value is number} a finite moment after the epoch
 */
function isMoment(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * A row as it came back from the database, narrowed field by field, or
 * null for a row that holds nothing readable - no mark that narrows, no
 * note and no moment of a note taken off. A mark that does not narrow drops
 * alone, the lean of `asMark`; the note narrows through the mark's own door
 * (`asNote`), so a hand-edited row reads by the rule the editor writes by.
 *
 * @param {unknown} value
 * @returns {MarksRow | null}
 */
function asRow(value) {
  if (typeof value !== "object" || value === null) return null;
  const { docId, marks, note, noteAt } = /** @type {Record<string, unknown>} */ (value);
  if (typeof docId !== "string" || docId.length === 0) return null;
  const kept = (Array.isArray(marks) ? marks : [])
    .map(asMark)
    .filter((mark) => mark !== null)
    .sort(compareMarks);
  const words = asNote(note);
  const at = isMoment(noteAt) ? noteAt : undefined;
  if (kept.length === 0 && words === undefined && at === undefined) return null;
  return {
    docId,
    marks: kept,
    ...(words === undefined ? {} : { note: words }),
    ...(at === undefined ? {} : { noteAt: at }),
  };
}

/**
 * The note a stored row carries, or nothing - for the writes in
 * `articles.js` that replace a document's text and must carry its note
 * across (D282) without knowing the row's shape.
 *
 * @param {unknown} row whatever `stores.marks.get` answered
 * @returns {string | undefined}
 */
export function noteOfRow(row) {
  return asRow(row)?.note;
}

/**
 * What a stored row says of the document's note, as the fields a row is
 * written with: the note and the moment it was last changed (D358), each
 * only when it stands. For the writes that replace a row and must carry
 * the note across with its moment - spread into the row they put.
 *
 * @param {unknown} row whatever `stores.marks.get` answered
 * @returns {{ note?: string, noteAt?: number }}
 */
export function notePartOf(row) {
  const kept = asRow(row);
  return {
    ...(kept?.note === undefined ? {} : { note: kept.note }),
    ...(kept?.noteAt === undefined ? {} : { noteAt: kept.noteAt }),
  };
}

/**
 * The row written as the fields stand - or taken out, when the document
 * has neither a mark nor a note, nor the moment of a note taken off: a row
 * saying "nothing" and no row must mean the same thing, and only one of
 * them costs nothing. A row left with the moment alone (D358) says one
 * thing still: when its note was taken off.
 *
 * @param {import("./library-db.js").LibraryStores} stores
 * @param {string} docId
 * @param {Mark[]} marks
 * @param {{ note?: string, noteAt?: number }} [words] the document's note and its moment
 */
async function writeRow(stores, docId, marks, words = {}) {
  const { note, noteAt } = words;
  if (marks.length === 0 && note === undefined && noteAt === undefined) {
    await promisify(stores.marks.delete(docId));
    return;
  }
  await promisify(
    stores.marks.put({
      docId,
      marks,
      ...(note === undefined ? {} : { note }),
      ...(noteAt === undefined ? {} : { noteAt }),
    }),
  );
}

/**
 * Every mark of one document, in reading order, however the row was written
 * or hand-edited. No row at all - or a row holding the document's note and
 * no mark - is simply a document nobody marked.
 *
 * @param {string} docId
 * @returns {Promise<Mark[]>}
 */
export async function getMarks(docId) {
  const row = await withLibrary("readonly", (stores) => promisify(stores.marks.get(docId)));
  return asRow(row)?.marks ?? [];
}

/**
 * The reader's note on one document (D282), or nothing.
 *
 * @param {string} docId
 * @returns {Promise<string | undefined>}
 */
export async function getDocNote(docId) {
  const row = await withLibrary("readonly", (stores) => promisify(stores.marks.get(docId)));
  return noteOfRow(row);
}

/**
 * The reader's note on one document with the moment it was last changed
 * (D358), each only when it stands - for a note that moves with its
 * document from one copy of a book to another.
 *
 * @param {string} docId
 * @returns {Promise<{ note?: string, noteAt?: number }>}
 */
export async function getDocNotePart(docId) {
  const row = await withLibrary("readonly", (stores) => promisify(stores.marks.get(docId)));
  return notePartOf(row);
}

/**
 * The notes of some documents and no others (D308): the reading list's
 * page of rows, each showing its note. One transaction, one `get` per row,
 * so the plain list pays for the rows it shows - fifty at most - and not
 * for every row the highlights store holds; `allDocNotes` is the search's,
 * which has to find a document by a note it has not shown yet.
 *
 * @param {string[]} docIds
 * @returns {Promise<Map<string, string>>} keyed by `docId`; a document
 *   without a note is not in it
 */
export async function docNotesFor(docIds) {
  if (docIds.length === 0) return new Map();
  const rows = await withLibrary("readonly", (stores) =>
    Promise.all(docIds.map((docId) => /** @type {Promise<unknown>} */ (promisify(stores.marks.get(docId))))),
  );
  return docNotesOf(rows);
}

/**
 * The document's marks, replaced whole - the latest word, like a position.
 * The document's note stands as it stood: a mark drawn, recoloured or taken
 * out says nothing about the words on the whole document, so the write
 * reads them off the row and puts them back. An empty list with no note
 * deletes the row rather than storing it.
 *
 * `at` is the moment of a press that may take highlights away (D360) - a
 * deletion, a stroke that absorbs what it covers, a handle that gives one
 * another shape: the highlights that stood and are not in the new list are
 * then remembered as deleted, in the same transaction. Not given - a new
 * colour, a note, a place healed - the list is the same highlights and
 * nothing is compared.
 *
 * @param {string} docId
 * @param {Mark[]} marks
 * @param {number} [at]
 * @returns {Promise<void>}
 */
export async function putMarks(docId, marks, at) {
  // Settled first, the copy's rule: a library the browser emptied gets its
  // marks back before this write, so the copy rebuilt below is never built
  // from this one row alone.
  await restoreMarks();
  const changes = at === undefined ? null : await markChanges(docId, await getMarks(docId), marks, at);
  await withLibrary("readwrite", async (stores) => {
    for (const removal of changes?.removals ?? []) await rememberRemoval(stores, removal);
    for (const key of changes?.fresh ?? []) await promisify(stores.removed.delete(key));
    await writeRow(stores, docId, marks, notePartOf(await promisify(stores.marks.get(docId))));
  });
  await rebuildMarksBackup();
}

/**
 * The document's note, replaced whole (D282) - the marks standing as they
 * stood, the mirror of `putMarks`. Whatever the text holds narrows through
 * `asNote`: an emptied box saved is the note removed. The moment of the
 * press is kept with the note (D358) when the note really changed - a
 * dialog saved over the words that stood dates nothing - and stays on the
 * row when the note is gone, so a document left with no note and no mark
 * keeps a row that says when the note was taken off.
 *
 * @param {string} docId
 * @param {string} text the note as the box holds it
 * @param {number} [at] the moment of the press
 * @returns {Promise<void>}
 */
export async function putDocNote(docId, text, at) {
  await restoreMarks();
  await withLibrary("readwrite", async (stores) => {
    const row = asRow(await promisify(stores.marks.get(docId)));
    const note = asNote(text);
    const noteAt = note !== row?.note && isMoment(at) ? at : row?.noteAt;
    await writeRow(stores, docId, row?.marks ?? [], {
      ...(note === undefined ? {} : { note }),
      ...(noteAt === undefined ? {} : { noteAt }),
    });
  });
  await rebuildMarksBackup();
}

/**
 * Several documents' rows replaced whole in one transaction - `putMarks`
 * for a list, the highlights import's write (D168): the copy's rule settled
 * once before, the copy rebuilt once after, and no document written while
 * another is not. A row marked `noted` writes the document's note as the
 * row says it - the words and their moment, or no words for a note taken
 * off (D358); a row not marked keeps the note standing under its key, as
 * `putMarks` does. A highlight of these rows that was deleted here is here
 * again by this write, and its deletion is forgotten (D360).
 *
 * @param {{ docId: string, marks: Mark[], noted?: boolean, note?: string, noteAt?: number }[]} rows
 * @returns {Promise<void>}
 */
export async function putMarksRows(rows) {
  await restoreMarks();
  const keys = await markKeysIfRemoved(rows);
  await withLibrary("readwrite", async (stores) => {
    for (const { docId, marks: listed, noted, note, noteAt } of rows) {
      const marks = await forgetMarks(stores, keys, listed, Date.now());
      if (noted !== true) {
        await writeRow(stores, docId, marks, notePartOf(await promisify(stores.marks.get(docId))));
        continue;
      }
      const words = asNote(note);
      await writeRow(stores, docId, marks, {
        ...(words === undefined ? {} : { note: words }),
        ...(isMoment(noteAt) ? { noteAt } : {}),
      });
    }
  });
  await rebuildMarksBackup();
}

/**
 * Every row at once, in two maps: each document's marks, and each
 * document's note where it has one - for the exports, the highlights page
 * and the import's plan. The article file carries each article's marks
 * beside it, the highlights file is nothing but these maps dressed in
 * titles. One `getAll` for the same reason the list reads positions in
 * bulk. Rows narrow like `getMarks` narrows, and a document stands in a
 * map only with something in it: no empty lists, no empty notes. The third
 * map holds the moment each document's note was last changed (D358), also
 * for a note that is gone.
 *
 * @returns {Promise<{ marks: Map<string, Mark[]>, notes: Map<string, string>, noteMoments: Map<string, number> }>} all keyed by `docId`
 */
export async function allMarksRows() {
  const rows = /** @type {unknown[]} */ (
    await withLibrary("readonly", (stores) => promisify(stores.marks.getAll()))
  );
  return narrowRows(rows);
}

/**
 * Every document's marks, for the callers that ask about nothing else.
 *
 * @returns {Promise<Map<string, Mark[]>>} keyed by `docId`
 */
export async function allMarks() {
  return (await allMarksRows()).marks;
}

/**
 * Every document's note and nothing else (D283) - the reading list's
 * search reads these at a press, to find a document by the words its
 * reader wrote about it. The same `getAll` as `allMarksRows` (IndexedDB
 * hands out whole rows either way), but the marks are not narrowed: the
 * list asks about no mark, and a library of many highlights should not
 * pay for reading them all to answer a search over notes.
 *
 * @returns {Promise<Map<string, string>>} keyed by `docId`
 */
export async function allDocNotes() {
  const rows = /** @type {unknown[]} */ (
    await withLibrary("readonly", (stores) => promisify(stores.marks.getAll()))
  );
  return docNotesOf(rows);
}

/**
 * The notes of the rows as they came back, narrowed by the note's own rule
 * and no other: a row without a readable key or without a note has nothing
 * to say here, whatever its marks hold. Pure, so the rule stands under
 * `node --test`.
 *
 * @param {unknown[]} rows
 * @returns {Map<string, string>} keyed by `docId`
 */
export function docNotesOf(rows) {
  /** @type {Map<string, string>} */
  const notes = new Map();
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const { docId, note } = /** @type {Record<string, unknown>} */ (row);
    if (typeof docId !== "string" || docId.length === 0) continue;
    const words = asNote(note);
    if (words !== undefined) notes.set(docId, words);
  }
  return notes;
}

/**
 * @param {unknown[]} rows
 * @returns {{ marks: Map<string, Mark[]>, notes: Map<string, string>, noteMoments: Map<string, number> }} all keyed by `docId`
 */
function narrowRows(rows) {
  /** @type {Map<string, Mark[]>} */
  const marks = new Map();
  /** @type {Map<string, string>} */
  const notes = new Map();
  /** @type {Map<string, number>} */
  const noteMoments = new Map();
  for (const value of rows) {
    const row = asRow(value);
    if (row === null) continue;
    if (row.marks.length > 0) marks.set(row.docId, row.marks);
    if (row.note !== undefined) notes.set(row.docId, row.note);
    if (row.noteAt !== undefined) noteMoments.set(row.docId, row.noteAt);
  }
  return { marks, notes, noteMoments };
}

/**
 * The titles the library can still put to a marks row - every article's and
 * every book's - as the copy remembers them beside the row.
 *
 * @param {unknown[]} metas
 * @param {unknown[]} books
 * @returns {Map<string, DocTitle>}
 */
function titlesOf(metas, books) {
  /** @type {Map<string, DocTitle>} */
  const titles = new Map();
  for (const row of metas) {
    const meta = asSavedMeta(row);
    if (meta !== null) titles.set(meta.url, { kind: "article", title: meta.title });
  }
  for (const row of books) {
    const book = asBookMeta(row);
    if (book !== null) titles.set(book.id, { kind: "book", title: book.title });
  }
  return titles;
}

/**
 * The copy's view of this database (`marks-backup.js` holds the rules; this
 * is the IndexedDB half of them): the snapshot the copy is rebuilt from, the
 * emptiness the restore asks about, and the rows written back - into an
 * empty library only, checked again inside the transaction that writes them,
 * because the count outside it is a gate, not a lock.
 *
 * @returns {import("./marks-backup.js").MarksBackupDeps}
 */
function backupDeps() {
  /** @param {import("./library-db.js").LibraryStores} stores */
  const isEmpty = async (stores) => {
    const [metas, books, marks] = await Promise.all([
      promisify(stores.meta.count()),
      promisify(stores.books.count()),
      promisify(stores.marks.count()),
    ]);
    return metas === 0 && books === 0 && marks === 0;
  };
  return {
    ...storageDeps(),
    snapshot: async () => {
      const { rows, metas, books } = await withLibrary("readonly", async (stores) => ({
        rows: /** @type {unknown[]} */ (await promisify(stores.marks.getAll())),
        metas: /** @type {unknown[]} */ (await promisify(stores.meta.getAll())),
        books: /** @type {unknown[]} */ (await promisify(stores.books.getAll())),
      }));
      return { ...narrowRows(rows), titles: titlesOf(metas, books) };
    },
    empty: () => withLibrary("readonly", isEmpty),
    putRows: async (docs) => {
      await withLibrary("readwrite", async (stores) => {
        if (!(await isEmpty(stores))) return;
        for (const doc of docs) {
          await writeRow(stores, doc.docId, doc.marks, {
            ...(doc.note === undefined ? {} : { note: doc.note }),
            ...(doc.noteAt === undefined ? {} : { noteAt: doc.noteAt }),
          });
        }
      });
    },
  };
}

/**
 * Whatever the browser deleted, back from the copy - the library empty and
 * the copy not being the one shape that means. Asked by every write to the
 * marks and by the pages before they read, and quiet on every failure: the
 * copy is insurance, and a write must not fail because its insurance did.
 *
 * @returns {Promise<number>} how many documents' marks came back
 */
export async function restoreMarks() {
  try {
    return await restoreWith(backupDeps());
  } catch {
    return 0;
  }
}

/**
 * The copy rebuilt from the whole store, after every write that touched a
 * marks row - here, in `articles.js` and in `books.js`. Quiet on failure
 * for the same reason `restoreMarks` is; the next write rebuilds it again.
 *
 * @returns {Promise<boolean>} whether the copy was written
 */
export async function rebuildMarksBackup() {
  try {
    await rebuildWith(backupDeps());
    return true;
  } catch {
    return false;
  }
}
