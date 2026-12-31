/**
 * What a place in the reader's cloud is to the rest of the code (plan stage
 * C, D363): a folder of files that can be listed, read, written and
 * deleted. WebDAV is one such place (`webdav.js`), Dropbox another; neither
 * knows what the files are, and what is above them (`layout.js`) does not
 * know which of them it is talking to.
 *
 * Nothing here is ever called by itself. Every request is the consequence
 * of a press on a button that says it will talk to the reader's server.
 *
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {{ name: string, size: number | null, modified: number | null }} StoredFile
 *   `size` and `modified` as the server says them, null where it says nothing
 * @typedef {{
 *   prepare: () => Promise<void>,
 *   list: () => Promise<{ files: StoredFile[], now: number | null }>,
 *   get: (name: string, size?: number | null) => Promise<Bytes>,
 *   put: (name: string, content: Bytes) => Promise<void>,
 *   remove: (name: string) => Promise<void>,
 * }} Storage
 *   `prepare` makes the folder when there is none; `now` is the server's own clock, which is what
 *   its files are dated by; `get` is told the size the list gave, which is how long it waits
 */

/** What can go wrong with a server, as far as a reader can do something about it. */
export const StorageFault = Object.freeze({
  /** The address is not one a copy can be sent to: not https, or not an address. */
  ADDRESS: "address",
  /** No answer: no network, no such host, a certificate the browser refuses. */
  UNREACHABLE: "unreachable",
  /** The server does not accept the user or the password. */
  DENIED: "denied",
  /** The server accepts them, and does not allow this. */
  FORBIDDEN: "forbidden",
  /** The server sends the request to another address; the password does not follow. */
  MOVED: "moved",
  /** There is no such folder, or no such file. */
  MISSING: "missing",
  /** The server has no room left. */
  FULL: "full",
  /** The server, or what stands in front of it, takes no file this large. */
  LARGE: "large",
  /** An answer, and not one a server of this kind gives. */
  UNEXPECTED: "unexpected",
});

/** @typedef {(typeof StorageFault)[keyof typeof StorageFault]} StorageFaultCode */

/** A failure of the server, with the reason a page can say. */
export class StorageError extends Error {
  /**
   * @param {StorageFaultCode} fault
   * @param {string} [detail] for the console, never for the page: a status and nothing the
   *   server wrote
   */
  constructor(fault, detail = "") {
    super(detail.length === 0 ? `Cloud storage: ${fault}` : `Cloud storage: ${fault} (${detail})`);
    this.name = "StorageError";
    /** @type {StorageFaultCode} */
    this.fault = fault;
  }
}

/**
 * What stands in the folder, which is made when it is not there yet. Listed
 * first and made only when missing: a server may answer a request to make a
 * folder that exists in more ways than one.
 *
 * @param {Storage} storage
 * @returns {ReturnType<Storage["list"]>}
 */
export async function openFolder(storage) {
  try {
    return await storage.list();
  } catch (error) {
    if (!(error instanceof StorageError) || error.fault !== StorageFault.MISSING) throw error;
  }
  await storage.prepare();
  return storage.list();
}
