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
import { REMOVED_KEPT_MS, asRemoval, lastBorn, removalKey } from "./removed.js";

/**
 * @typedef {import("./removed.js").Removal} Removal
 * @typedef {import("./library-db.js").LibraryStores} LibraryStores
 */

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
