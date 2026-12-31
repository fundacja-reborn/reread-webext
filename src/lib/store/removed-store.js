/**
 * The operations on a store of deletions (D359, D361), inside a transaction
 * its caller has open: the reading list's database has one such store and
 * the vocabulary's another, with the same rows (`removed.js`), because a
 * deletion is remembered by the transaction that makes it and no
 * transaction reaches across two databases.
 *
 * Apart from `removed-rows.js` so that the background, which writes the
 * vocabulary and never opens the reading list, does not carry the other's
 * code with it.
 */

import { DocPart, withChange } from "./changed.js";
import { promisify } from "./library-db.js";
import { REMOVED_KEPT_MS, asRemoval, lastBorn } from "./removed.js";

/**
 * @typedef {import("./removed.js").Removal} Removal
 * @typedef {{ removed: IDBObjectStore }} RemovedStores the one store these need, whichever
 *   database it is of
 */

/**
 * One deletion written, inside the caller's transaction. The later moment
 * stands when the key is already there: the reader's last word on the
 * document is the one a later change is weighed against.
 *
 * @param {RemovedStores} stores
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
 * @param {RemovedStores} stores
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
 * The rows older than twelve months, deleted inside the caller's
 * transaction (`sweepOrphanSegments` at every opening of the page, `sweepRemovedPhrases` at every start of the background). Decided by the moment alone: a row of a kind this version
 * does not know is another version's to read and is kept its twelve months
 * like any other; a row without a moment could never be weighed against
 * anything, and goes.
 *
 * @param {RemovedStores} stores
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
