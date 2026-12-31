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
  /** The server puts the request off: asked too much, or not at work at the moment. */
  BUSY: "busy",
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

/** The folder everything is kept in, made inside the one the reader named or the one Dropbox gives. */
export const FOLDER = "reread-copy";

/** How long a server may take over a request that carries nothing. */
const PATIENCE_MS = 60_000;
/** The slowest line a file is still waited for on: 32 KB a second. */
const SLOWEST_PER_MS = 32;
/** What a file is taken for when the list did not say how large it is: one full part. */
export const UNSAID_BYTES = 32 * 1024 * 1024;

/**
 * How long one request may take. The clock runs over the whole of it, the
 * file included, and a full part on a home line's way up takes minutes: a
 * minute for everything would end the same sending at the same place every
 * time.
 *
 * @param {number} bytes what travels with it, either way
 * @returns {number} milliseconds
 */
export function patienceFor(bytes) {
  return PATIENCE_MS + Math.ceil(bytes / SLOWEST_PER_MS);
}

/**
 * One request, the same way to every place: with nothing of the browser's
 * own about the reader, not waited for without end, and with a redirect seen
 * rather than followed - what opens the reader's folder is in a header, and
 * would travel with it.
 *
 * @param {typeof fetch} fetcher
 * @param {string} url
 * @param {{ method: string, headers: Record<string, string>, body?: BodyInit }} init
 * @param {number} [bytes] how much travels with it, for `patienceFor`
 * @returns {Promise<Response>} an answer of any status
 */
export async function request(fetcher, url, init, bytes = 0) {
  try {
    return await fetcher(url, {
      ...init,
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(patienceFor(bytes)),
    });
  } catch (error) {
    throw new StorageError(StorageFault.UNREACHABLE, error instanceof Error ? error.name : "");
  }
}

/**
 * What an answer carries, read to its end. One that breaks off on the way is
 * the line's failure, like one that never came.
 *
 * @template T
 * @param {Promise<T>} reading
 * @param {string} what for the console
 * @returns {Promise<T>}
 */
export async function wholeOf(reading, what) {
  try {
    return await reading;
  } catch {
    throw new StorageError(StorageFault.UNREACHABLE, `${what} cut off`);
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
