/**
 * As much of IndexedDB as the vocabulary asks for: stores with a key path,
 * indexes over fields, reads and writes by key. Keys are compared by value,
 * rows are copies in both directions, and a transaction is complete a turn
 * after the work on it was done - which is when the store starts to wait for
 * it.
 *
 * `any` throughout: the DOM's own types ask for the whole of the interface,
 * and what stands here is the part one module calls.
 *
 * @returns {any}
 */
export function fakeIndexedDB() {
  /** @type {Map<string, { version: number, stores: Map<string, any> }>} */
  const databases = new Map();

  /** @param {() => unknown} produce */
  const request = (produce) => {
    const pending = /** @type {any} */ ({ error: null });
    queueMicrotask(() => {
      pending.result = produce();
      pending.onsuccess?.();
    });
    return pending;
  };
  const same = (/** @type {unknown} */ one, /** @type {unknown} */ two) => JSON.stringify(one) === JSON.stringify(two);

  /** @param {string} keyPath */
  const newStore = (keyPath) => {
    /** @type {Map<string, any>} */
    const rows = new Map();
    /** @type {Map<string, string[]>} */
    const indexes = new Map();
    const reads = (/** @type {(row: any) => unknown} */ keyOf) => {
      const matching = (/** @type {unknown} */ key) => [...rows.values()].filter((row) => key === undefined || same(keyOf(row), key));
      return {
        get: (/** @type {unknown} */ key) => request(() => structuredClone(matching(key)[0])),
        getKey: (/** @type {unknown} */ key) => request(() => matching(key)[0]?.[keyPath]),
        getAll: (/** @type {unknown} */ key) => request(() => structuredClone(matching(key))),
        count: (/** @type {unknown} */ key) => request(() => matching(key).length),
      };
    };
    const store = {
      ...reads((row) => row[keyPath]),
      createIndex: (/** @type {string} */ name, /** @type {string[]} */ fields) => void indexes.set(name, fields),
      put: (/** @type {any} */ row) => request(() => void rows.set(row[keyPath], structuredClone(row))),
      delete: (/** @type {string} */ key) => request(() => void rows.delete(key)),
      clear: () => request(() => rows.clear()),
      index: (/** @type {string} */ name) => {
        const keyOf = (/** @type {any} */ row) => (indexes.get(name) ?? []).map((field) => row[field]);
        return {
          ...reads(keyOf),
          // `nextunique`, the one direction asked for: each key once, in order.
          openKeyCursor: () => {
            const keys = [...new Set([...rows.values()].map((row) => JSON.stringify(keyOf(row))))].sort();
            const pending = /** @type {any} */ ({ error: null });
            const step = () =>
              queueMicrotask(() => {
                const key = keys.shift();
                pending.result = key === undefined ? null : { key: JSON.parse(key), continue: step };
                pending.onsuccess?.();
              });
            step();
            return pending;
          },
        };
      },
    };
    return store;
  };

  return {
    open: (/** @type {string} */ name, version = 1) => {
      const pending = /** @type {any} */ ({ error: null });
      queueMicrotask(() => {
        const held = databases.get(name) ?? { version: 0, stores: new Map() };
        databases.set(name, held);
        pending.result = {
          close() {},
          objectStoreNames: { contains: (/** @type {string} */ store) => held.stores.has(store) },
          createObjectStore: (/** @type {string} */ store, /** @type {{ keyPath: string }} */ { keyPath }) => {
            held.stores.set(store, newStore(keyPath));
            return held.stores.get(store);
          },
          transaction: () => ({
            error: null,
            objectStore: (/** @type {string} */ store) => held.stores.get(store),
            set oncomplete(/** @type {() => void} */ done) {
              setTimeout(done, 0);
            },
          }),
        };
        if (held.version < version) pending.onupgradeneeded?.();
        held.version = version;
        pending.onsuccess?.();
      });
      return pending;
    },
  };
}
