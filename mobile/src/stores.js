/**
 * Where the app keeps what an extension keeps in `storage`.
 *
 * `local` is a database of the app's own, beside the extension's three. For
 * the trial only: the copies of the phrases and highlights that `storage.local`
 * holds are there for the day the databases are gone, and a copy must not
 * live in the same place as what it is a copy of. Stage 2 moves it into a
 * file (`planning/aplikacje-mobilne.md`).
 *
 * @typedef {import("./hub.js").Store} Store
 */

const DATABASE = "reread-app";
const LOCAL = "local";
/** What does not fit `storage`: the page brought in to be read. */
const KEPT = "kept";

/** @type {Promise<IDBDatabase> | null} */
let opened = null;

/** @returns {Promise<IDBDatabase>} */
function database() {
  opened ??= new Promise((resolve, reject) => {
    const asked = indexedDB.open(DATABASE, 1);
    asked.onupgradeneeded = () => {
      asked.result.createObjectStore(LOCAL);
      asked.result.createObjectStore(KEPT);
    };
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
  });
  return opened;
}

/**
 * @template T
 * @param {IDBRequest<T>} request
 * @returns {Promise<T>}
 */
const answer = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** @param {IDBTransaction} transaction @returns {Promise<void>} */
const finished = (transaction) =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });

/** @type {Store} */
export const localStore = {
  async read(keys) {
    const store = (await database()).transaction(LOCAL).objectStore(LOCAL);
    const names = keys ?? /** @type {string[]} */ (await answer(store.getAllKeys()));
    const values = await Promise.all(names.map((name) => answer(store.get(name))));
    return Object.fromEntries(names.map((name, at) => [name, values[at]]).filter(([, value]) => value !== undefined));
  },
  async write(items, gone) {
    const transaction = (await database()).transaction(LOCAL, "readwrite");
    const store = transaction.objectStore(LOCAL);
    for (const key of gone) store.delete(key);
    for (const [key, value] of Object.entries(items)) store.put(value, key);
    await finished(transaction);
  },
};

/**
 * `storage.session`, over the window's own: it outlives a page and not the
 * app, which is what the extension's code expects of it.
 *
 * @param {Storage} held
 * @returns {Store}
 */
export function sessionStore(held) {
  const PREFIX = "browser.session.";
  return {
    async read(keys) {
      const names =
        keys ??
        Array.from({ length: held.length }, (_, at) => held.key(at) ?? "")
          .filter((name) => name.startsWith(PREFIX))
          .map((name) => name.slice(PREFIX.length));
      /** @type {Record<string, unknown>} */
      const found = {};
      for (const name of names) {
        const text = held.getItem(PREFIX + name);
        if (text !== null) found[name] = JSON.parse(text);
      }
      return found;
    },
    async write(items, gone) {
      for (const key of gone) held.removeItem(PREFIX + key);
      for (const [key, value] of Object.entries(items)) {
        if (value !== undefined) held.setItem(PREFIX + key, JSON.stringify(value));
      }
    },
  };
}

/** @param {string} key @returns {Promise<any>} */
export async function readKept(key) {
  return answer((await database()).transaction(KEPT).objectStore(KEPT).get(key));
}

/** @param {string} key @param {unknown} value */
export async function writeKept(key, value) {
  const transaction = (await database()).transaction(KEPT, "readwrite");
  transaction.objectStore(KEPT).put(value, key);
  await finished(transaction);
}
