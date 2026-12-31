/**
 * The rows of what the reader deleted (D359), in the reading list's
 * database. The rules are `removed.js`; this is where they meet the store.
 *
 * A row is written in the transaction that deletes its document
 * (`rememberRemoval`, called by `deleteArticle` and `deleteBook`) and taken
 * away in the one that writes the document again (`forgetRemoval`, called
 * by every write that makes a document exist) - so "deleted" and "here"
 * are never both true of one document, and never neither by a crash
 * between two writes.
 *
 * The digest is asynchronous and an IndexedDB transaction does not wait
 * for anything but its own requests, so a key is always worked out before
 * the transaction that uses it is opened.
 *
 * Nothing is remembered in a private window (D171): its database is the
 * session's own and a deletion there is gone with it, while a row written
 * there could leave with a backup and delete the document on a device
 * where it was never deleted.
 */

import { DocPart, withChange } from "./changed.js";
import { promisify, withLibrary } from "./library-db.js";
import { copiesWritable } from "./private-copies.js";
import {
  REMOVED_KEPT_MS,
  RemovedKind,
  articleIdentity,
  asRemoval,
  bookIdentity,
  lastBorn,
  markIdentity,
  removalKey,
} from "./removed.js";
import { asBookMeta } from "./book.js";

/**
 * @typedef {import("./removed.js").Removal} Removal
 * @typedef {import("./library-db.js").LibraryStores} LibraryStores
 * @typedef {import("../reader/marks.js").Mark} Mark
 */

/** A book's `id`: `crypto.randomUUID()`, which no address looks like. */
const BOOK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-/;

/**
 * Whether this context keeps deletions at all.
 *
 * @returns {boolean}
 */
export function remembersRemovals() {
  return copiesWritable();
}

/**
 * The row a deletion writes, worked out before its transaction opens - or
 * nothing, when the deletion is not the reader's to remember: no moment
 * was given (a failed import tidied away, an older copy of a book replaced
 * by a newer one), or the window is private.
 *
 * @param {string} kind
 * @param {string} identity what the document is, across devices
 * @param {number | undefined} at when the reader deleted it
 * @returns {Promise<Removal | null>}
 */
export async function removalOf(kind, identity, at) {
  if (at === undefined || !remembersRemovals()) return null;
  return { key: await removalKey(kind, identity), kind, at };
}

/**
 * The key under which a document about to be written may stand deleted -
 * or nothing while no deletion is remembered at all, which is every
 * library until its reader deletes something: the digest is then not
 * worked out, and the write costs what it always did.
 *
 * @param {string} kind
 * @param {string} identity
 * @returns {Promise<string | undefined>}
 */
export async function keyIfRemoved(kind, identity) {
  return (await hasRemoved()) ? removalKey(kind, identity) : undefined;
}

/**
 * What a document is across devices, by the id its rows go by here - or
 * nothing for a book that is no longer in the list: its highlights may
 * still stand (D150), but nothing says any more which book they are of.
 *
 * @param {string} docId
 * @returns {Promise<string | null>}
 */
export async function identityOfDoc(docId) {
  if (!BOOK_ID.test(docId)) return articleIdentity(docId);
  const book = asBookMeta(await withLibrary("readonly", (stores) => promisify(stores.books.get(docId))));
  return book === null ? null : bookIdentity(book);
}

/**
 * What a write of a document's highlights means for the deletions (D360),
 * worked out before its transaction: the highlights that stood and stand
 * no more, each a deletion at `at` - pressed away, absorbed by a stroke
 * drawn over them, or given another shape - and the keys of those that are
 * new, whose own deletion, if one is remembered, is to be forgotten.
 *
 * A highlight is the same one by its moment and its words
 * (`markIdentity`): one healed to another place, recoloured or given a
 * note is neither gone nor new.
 *
 * @param {string} docId
 * @param {Mark[]} standing
 * @param {Mark[]} next
 * @param {number} at the moment of the press
 * @returns {Promise<{ removals: Removal[], fresh: string[] }>}
 */
export async function markChanges(docId, standing, next, at) {
  if (!remembersRemovals()) return { removals: [], fresh: [] };
  /** @param {Mark} mark */
  const self = (mark) => markIdentity("", mark);
  const before = new Set(standing.map(self));
  const after = new Set(next.map(self));
  const gone = standing.filter((mark) => !after.has(self(mark)));
  const came = next.filter((mark) => !before.has(self(mark)));
  if (gone.length === 0 && came.length === 0) return { removals: [], fresh: [] };
  const document = await identityOfDoc(docId);
  if (document === null) return { removals: [], fresh: [] };
  /** @param {Mark} mark */
  const keyOf = (mark) => removalKey(RemovedKind.MARK, markIdentity(document, mark));
  return {
    removals: (await Promise.all(gone.map(keyOf))).map((key) => ({ key, kind: RemovedKind.MARK, at })),
    fresh: (await hasRemoved()) ? await Promise.all(came.map(keyOf)) : [],
  };
}

/**
 * The keys under which highlights about to be written by an import may
 * stand deleted, before its transaction - an empty map while no deletion
 * is remembered at all.
 *
 * @param {{ docId: string, marks: Mark[] }[]} rows
 * @returns {Promise<Map<Mark, string>>}
 */
export async function markKeysIfRemoved(rows) {
  /** @type {Map<Mark, string>} */
  const keys = new Map();
  if (!(await hasRemoved())) return keys;
  for (const { docId, marks } of rows) {
    const document = await identityOfDoc(docId);
    if (document === null) continue;
    for (const mark of marks) keys.set(mark, await removalKey(RemovedKind.MARK, markIdentity(document, mark)));
  }
  return keys;
}

/**
 * Highlights an import writes, inside its transaction: the deletion of any
 * of them forgotten, and the highlight dated as brought back
 * (`forgetRemoval`) - which highlights a file may bring back is the
 * import's decision, made before this.
 *
 * @param {LibraryStores} stores
 * @param {Map<Mark, string>} keys
 * @param {Mark[]} marks
 * @param {number} now
 * @returns {Promise<Mark[]>} the highlights to write
 */
export async function forgetMarks(stores, keys, marks, now) {
  if (keys.size === 0) return marks;
  /** @type {Mark[]} */
  const written = [];
  for (const mark of marks) written.push(await forgetRemoval(stores, keys.get(mark), mark, mark.createdAt, now));
  return written;
}

/**
 * One deletion written, inside the caller's transaction. The later moment
 * stands when the key is already there: the reader's last word on the
 * document is the one a later change is weighed against.
 *
 * @param {LibraryStores} stores
 * @param {Removal} removal
 * @returns {Promise<void>}
 */
export async function rememberRemoval(stores, removal) {
  const standing = asRemoval(await promisify(stores.removed.get(removal.key)));
  if (standing !== null && standing.at >= removal.at) return;
  await promisify(stores.removed.put({ key: removal.key, kind: removal.kind, at: removal.at }));
}

/**
 * The deletion of a document that is being written again, taken away
 * inside the caller's transaction - and the row about to be written, dated
 * as brought back when its own dates do not say it came after the
 * deletion (`DocPart.RESTORED`): a document out of an older file would
 * otherwise still read as deleted later than it was made, on every device
 * the deletion reached.
 *
 * @template {{ changed?: import("./changed.js").Changed }} R
 * @param {LibraryStores} stores
 * @param {string | undefined} key the document's key, when one was worked out
 * @param {R} row the light row about to be written
 * @param {number} created when the row says the document was saved or imported
 * @param {number} now
 * @returns {Promise<R>} the row to write
 */
export async function forgetRemoval(stores, key, row, created, now) {
  if (key === undefined) return row;
  const standing = asRemoval(await promisify(stores.removed.get(key)));
  if (standing === null) return row;
  await promisify(stores.removed.delete(key));
  if (lastBorn({ created, changed: row.changed }) > standing.at) return row;
  return withChange({ ...row }, DocPart.RESTORED, now);
}

/**
 * Every deletion remembered here.
 *
 * @returns {Promise<Removal[]>}
 */
export async function listRemoved() {
  const rows = await withLibrary("readonly", (stores) => promisify(stores.removed.getAll()));
  /** @type {Removal[]} */
  const removed = [];
  for (const value of /** @type {unknown[]} */ (rows)) {
    const row = asRemoval(value);
    if (row !== null) removed.push(row);
  }
  return removed;
}

/**
 * Whether any deletion is remembered: what a write that makes documents
 * exist asks before it works out a key for each of them.
 *
 * @returns {Promise<boolean>}
 */
export async function hasRemoved() {
  const count = await withLibrary("readonly", (stores) => promisify(stores.removed.count()));
  return count > 0;
}

/**
 * The deletions a file brought, kept here (`removalPlan`'s `toRecord`).
 *
 * @param {Removal[]} removals
 * @returns {Promise<void>}
 */
export async function recordRemoved(removals) {
  if (removals.length === 0 || !remembersRemovals()) return;
  await withLibrary("readwrite", async (stores) => {
    for (const removal of removals) await rememberRemoval(stores, removal);
  });
}

/**
 * The rows older than twelve months, deleted inside the caller's
 * transaction (`sweepOrphanSegments`, at every opening of the page). Decided by the moment alone: a row of a kind this version
 * does not know is another version's to read and is kept its twelve months
 * like any other; a row without a moment could never be weighed against
 * anything, and goes.
 *
 * @param {LibraryStores} stores
 * @param {number} now
 * @returns {Promise<void>}
 */
export async function sweepRemoved(stores, now) {
  const rows = /** @type {unknown[]} */ (await promisify(stores.removed.getAll()));
  for (const value of rows) {
    const { key, at } = /** @type {{ key?: unknown, at?: unknown }} */ (value ?? {});
    if (typeof at === "number" && at > now - REMOVED_KEPT_MS) continue;
    if (typeof key === "string") await promisify(stores.removed.delete(key));
  }
}
