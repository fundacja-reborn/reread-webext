/**
 * A folder on the reader's own WebDAV server (D363): Nextcloud, a NAS,
 * Apache or Caddy on a machine of theirs.
 *
 * Five requests and no more: PROPFIND to list the folder, GET, PUT and
 * DELETE for a file in it, and MKCOL to make it. All of them to one
 * address the reader typed, under one folder this module names itself
 * (`FOLDER`), so that nothing here can touch what else the server holds.
 *
 * The password goes in a header on every request, which is only as private
 * as the connection: an address that is not `https:` is refused before
 * anything is sent. And it goes nowhere else: a server that answers with a
 * redirect gets an error instead of being followed, because the header
 * would travel to wherever it points.
 */

import { StorageError, StorageFault } from "./storage.js";

/**
 * @typedef {import("./storage.js").Storage} Storage
 * @typedef {import("./storage.js").StoredFile} StoredFile
 * @typedef {import("./storage.js").Bytes} Bytes
 * @typedef {{ address: string, user: string, password: string }} WebdavAccount
 */

/** The folder everything is kept in, made inside the one the reader named. */
export const FOLDER = "reread-copy";

/** How long a server may take over a request that carries nothing. */
const PATIENCE_MS = 60_000;
/** The slowest line a file is still waited for on: 32 KB a second. */
const SLOWEST_PER_MS = 32;
/** What a file is taken for when the list did not say how large it is: one full part. */
const UNSAID_BYTES = 32 * 1024 * 1024;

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
 * The address as the requests use it, or null for one a copy cannot be sent
 * to. A user and a password written into it are refused rather than taken:
 * they would end up on a page that shows the address.
 *
 * @param {string} typed
 * @returns {string | null} ending with a slash
 */
export function webdavAddress(typed) {
  /** @type {URL} */
  let url;
  try {
    url = new URL(typed.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  if (url.search !== "" || url.hash !== "") return null;
  return url.href.endsWith("/") ? url.href : `${url.href}/`;
}

/**
 * @param {WebdavAccount} account
 * @returns {string} the header's value; the two in UTF-8, as RFC 7617 lets a client send them
 */
function basic({ user, password }) {
  const bytes = new TextEncoder().encode(`${user}:${password}`);
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return `Basic ${btoa(text)}`;
}

/**
 * @param {number} status
 * @returns {import("./storage.js").StorageFaultCode}
 */
function faultOf(status) {
  if (status === 401) return StorageFault.DENIED;
  if (status === 403) return StorageFault.FORBIDDEN;
  if (status === 404 || status === 409 || status === 410) return StorageFault.MISSING;
  if (status === 413) return StorageFault.LARGE;
  if (status === 507) return StorageFault.FULL;
  return StorageFault.UNEXPECTED;
}

/** The characters XML writes by name; the rest it writes by number. */
const NAMED = new Map([["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"]]);

/**
 * @param {string} text the inside of an element
 * @returns {string}
 */
function plain(text) {
  const inner = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(text);
  if (inner !== null) return (inner[1] ?? "").trim();
  return text.trim().replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (decimal !== undefined) return String.fromCodePoint(Number.parseInt(decimal, 10));
    return NAMED.get(name.toLowerCase()) ?? whole;
  });
}

/**
 * The insides of every element of one name, whatever prefix the server
 * gives the namespace: `D:`, `d:`, `lp1:` or none.
 *
 * @param {string} xml
 * @param {string} name
 * @returns {string[]}
 */
function elements(xml, name) {
  const found = xml.matchAll(new RegExp(`<((?:[\\w.-]+:)?${name})(?:\\s[^>]*)?>([\\s\\S]*?)</\\1\\s*>`, "gi"));
  return Array.from(found, (match) => match[2] ?? "");
}

/**
 * The files a PROPFIND answer lists: the folder's own row and any folder in
 * it are left out, and a row that will not read is skipped. The answer is
 * one a machine wrote for a machine, a flat list of a dozen known elements;
 * it is read for those and for nothing else, and never put on a page.
 *
 * @param {string} xml
 * @returns {StoredFile[]}
 */
export function filesOf(xml) {
  /** @type {StoredFile[]} */
  const files = [];
  for (const row of elements(xml, "response")) {
    if (/<(?:[\w.-]+:)?collection[\s/>]/i.test(row)) continue;
    const href = plain(elements(row, "href")[0] ?? "");
    const last = href.split(/[?#]/)[0]?.split("/").pop() ?? "";
    /** @type {string} */
    let name;
    try {
      name = decodeURIComponent(last);
    } catch {
      continue;
    }
    if (name.length === 0) continue;
    const length = plain(elements(row, "getcontentlength")[0] ?? "");
    const modified = Date.parse(plain(elements(row, "getlastmodified")[0] ?? ""));
    files.push({
      name,
      size: /^\d+$/.test(length) ? Number(length) : null,
      modified: Number.isFinite(modified) ? modified : null,
    });
  }
  return files;
}

const ASKED =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/><D:getlastmodified/></D:prop></D:propfind>';

/**
 * @param {WebdavAccount} account
 * @param {typeof fetch} fetcher the way to the network, handed in by the page whose button was
 *   pressed: this module has none of its own, so the list of places that do
 *   (`test/network-sinks.test.js`, the README) names that page
 * @returns {Storage}
 */
export function webdavStorage(account, fetcher) {
  const address = webdavAddress(account.address);
  if (address === null) throw new StorageError(StorageFault.ADDRESS);
  const folder = `${address}${FOLDER}/`;
  const authorization = basic(account);

  /**
   * @param {string} method
   * @param {string} url
   * @param {{ headers?: Record<string, string>, body?: BodyInit, bytes?: number }} [more]
   *   `bytes` is how much travels with the request, for `patienceFor`
   * @returns {Promise<Response>} an answer of any status but a redirect
   */
  async function ask(method, url, more = {}) {
    /** @type {Response} */
    let answer;
    try {
      answer = await fetcher(url, {
        method,
        headers: { ...more.headers, Authorization: authorization },
        ...(more.body === undefined ? {} : { body: more.body }),
        // Seen rather than followed: the header must not travel.
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(patienceFor(more.bytes ?? 0)),
      });
    } catch (error) {
      throw new StorageError(StorageFault.UNREACHABLE, error instanceof Error ? error.name : "");
    }
    if (answer.type === "opaqueredirect" || (answer.status >= 300 && answer.status < 400)) {
      throw new StorageError(StorageFault.MOVED, method);
    }
    return answer;
  }

  /**
   * @param {Response} answer
   * @param {string} method
   * @returns {StorageError}
   */
  const failure = (answer, method) => new StorageError(faultOf(answer.status), `${method} ${answer.status}`);

  /** @param {string} name */
  const at = (name) => folder + encodeURIComponent(name);

  return {
    async prepare() {
      const answer = await ask("MKCOL", folder);
      // 405 is the server saying that something of this name is there.
      if (!answer.ok && answer.status !== 405) throw failure(answer, "MKCOL");
    },

    async list() {
      const answer = await ask("PROPFIND", folder, {
        headers: { Depth: "1", "Content-Type": "application/xml; charset=utf-8" },
        body: ASKED,
      });
      // 200 is an ordinary web server answering with a page: not a list.
      if (answer.status !== 207) {
        throw answer.ok ? new StorageError(StorageFault.UNEXPECTED, "PROPFIND 200") : failure(answer, "PROPFIND");
      }
      const now = Date.parse(answer.headers.get("Date") ?? "");
      return { files: filesOf(await answer.text()), now: Number.isFinite(now) ? now : null };
    },

    async get(name, size = null) {
      const answer = await ask("GET", at(name), { bytes: size ?? UNSAID_BYTES });
      if (answer.status !== 200) throw failure(answer, "GET");
      try {
        return new Uint8Array(await answer.arrayBuffer());
      } catch {
        throw new StorageError(StorageFault.UNREACHABLE, "GET cut off");
      }
    },

    async put(name, content) {
      const answer = await ask("PUT", at(name), {
        headers: { "Content-Type": "application/octet-stream" },
        body: content,
        bytes: content.length,
      });
      if (!answer.ok) throw failure(answer, "PUT");
    },

    async remove(name) {
      const answer = await ask("DELETE", at(name));
      // Gone already is gone.
      if (!answer.ok && answer.status !== 404 && answer.status !== 410) throw failure(answer, "DELETE");
    },
  };
}
