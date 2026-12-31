/**
 * The folder a copy stands in, in memory (D363): what is there, what was
 * asked of it, and a word before each answer for a test that wants one to
 * fail. Shared by the tests of a sending and of a download.
 */

import { StorageError, StorageFault } from "../src/lib/cloud/storage.js";

/** The clock of the folder's server, and of the tests that use it. */
export const NOW = Date.parse("2026-12-31T12:00:00Z");

export function folder() {
  /** @type {Map<string, { content: import("../src/lib/cloud/key.js").Bytes, modified: number }>} */
  const files = new Map();
  /** @type {string[]} */
  const asked = [];
  const how = {
    made: true,
    now: NOW,
    /** @type {(act: string, name: string) => void} */
    before: () => {},
  };
  /** @param {string} act @param {string} [name] */
  const ask = (act, name = "") => {
    asked.push(name === "" ? act : `${act} ${name}`);
    how.before(act, name);
    if (!how.made && act !== "prepare") throw new StorageError(StorageFault.MISSING);
  };
  /** @type {import("../src/lib/cloud/storage.js").Storage} */
  const storage = {
    async prepare() {
      ask("prepare");
      how.made = true;
    },
    async list() {
      ask("list");
      return { files: [...files].map(([name, file]) => ({ name, size: file.content.length, modified: file.modified })), now: how.now };
    },
    async get(name) {
      ask("get", name);
      const file = files.get(name);
      if (file === undefined) throw new StorageError(StorageFault.MISSING);
      return file.content;
    },
    async put(name, content) {
      ask("put", name);
      files.set(name, { content, modified: how.now });
    },
    async remove(name) {
      ask("remove", name);
      files.delete(name);
    },
  };
  return { storage, files, asked, how };
}
