/**
 * The connection to the reader's own folder, kept on this device (D364): the
 * account it is reached with (`account.js`) - for a server of theirs its
 * address, the user and the password - and the key the copy is sealed with.
 *
 * In a database of its own, `reread-cloud`, that no backup, no export and
 * no safety copy reads. Not in `storage.local`, where the settings are:
 * content scripts can read that, and they run inside every page. Not in the
 * reading list's database either, which has a version of its own to keep.
 * It is made when the reader connects and holds one row.
 *
 * The key is kept as it is and not as one the browser refuses to hand back:
 * the settings page shows the code again on a connected device, so that a
 * lost piece of paper does not lose the copy. Whoever can read this
 * database can read the reading list next to it as well.
 */

import { inPrivateContext } from "../browser.js";
import { asAccount, sameFolder } from "./account.js";
import { writeSwitches } from "./by-itself.js";
import { NOTHING_YET, changeCloudMark, readCloudMark } from "./mark.js";

const DB_NAME = "reread-cloud";
const DB_VERSION = 1;
const STORE = "connection";
/** The one row's id. Whatever kind of place it leads to, there is the one copy. */
const ROW = "copy";
const KEY_BYTES = 32;

/**
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {{ account: import("./account.js").Account, key: Bytes }} Connection
 */

/**
 * @template T
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest<T>} work
 * @returns {Promise<T>}
 */
async function withStore(mode, work) {
  /** @type {IDBDatabase} */
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Cannot open the connection's database"));
    request.onblocked = () => reject(new Error("The connection's database is in use by another page"));
  });
  try {
    const transaction = db.transaction(STORE, mode);
    const request = work(transaction.objectStore(STORE));
    await new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve(undefined);
      transaction.onerror = () => reject(transaction.error ?? new Error("The connection's transaction failed"));
      transaction.onabort = () => reject(transaction.error ?? new Error("The connection's transaction was aborted"));
    });
    return request.result;
  } finally {
    db.close();
  }
}

/**
 * The row as it came back, narrowed: a row that is not whole is no
 * connection, and the settings offer to set one up.
 *
 * @param {unknown} value
 * @returns {Connection | null}
 */
export function asConnection(value) {
  if (typeof value !== "object" || value === null) return null;
  const row = /** @type {Record<string, unknown>} */ (value);
  const { key } = row;
  const account = asAccount(row);
  if (account === null || !(key instanceof Uint8Array) || key.length !== KEY_BYTES) return null;
  return { account, key: new Uint8Array(key) };
}

/**
 * The connection this device has, or null. The mark is asked first, so a
 * device that never connected does not get an empty database for it. In a
 * private window there is none: the database there is the session's own.
 *
 * @returns {Promise<(Connection & { mark: import("./mark.js").CloudMark }) | null>}
 */
export async function connectionHere() {
  if (inPrivateContext()) return null;
  const mark = await readCloudMark();
  if (mark?.connected !== true) return null;
  const connection = asConnection(await withStore("readonly", (store) => store.get(ROW)));
  return connection === null ? null : { ...connection, mark };
}

/**
 * Keeps the connection. The days of the last sending and the last download
 * are this folder's: in another one, or with another key, there has been
 * neither yet, and nothing goes there without a press until the reader says
 * so again (D406). In the same one, what was wrong with the connection has
 * just been put right.
 *
 * @param {Connection} connection
 * @returns {Promise<void>}
 */
export async function keepConnection({ account, key }) {
  const before = await connectionHere();
  const same = before !== null && sameFolder(before.account, account) && before.key.every((byte, at) => byte === key[at]);
  if (!same) await writeSwitches({ send: false });
  await withStore("readwrite", (store) => store.put({ id: ROW, ...account, key }));
  await changeCloudMark({ connected: true, ...(same ? { trouble: null } : { ...NOTHING_YET, since: Date.now() }) });
}

/**
 * Forgets the account and the key. The files on the server are not touched:
 * they are the reader's copy, and another device of theirs may live off it.
 *
 * @returns {Promise<void>}
 */
export async function forgetConnection() {
  await withStore("readwrite", (store) => store.clear());
  await changeCloudMark({ connected: false, ...NOTHING_YET });
  await writeSwitches({ send: false });
}
