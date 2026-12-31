/**
 * A folder in the reader's own Dropbox (D372), in the place Dropbox gives
 * this app and no other (`dropbox-app.js`).
 *
 * Two addresses and no more: `api.dropboxapi.com` for what is asked,
 * `content.dropboxapi.com` for the files. The page where the reader allows
 * the connection is on a third one, and is a link they open themselves:
 * nothing here ever requests it.
 *
 * What a device keeps is a refresh token: Dropbox gives it once for a code
 * the reader pastes, and it holds until the reader takes the app out of
 * their Dropbox. It opens nothing by itself. For each press on a button it
 * is exchanged for an access token that lasts a few hours, and that one is
 * never written down.
 */

import { DROPBOX_APP, dropboxOffered } from "./dropbox-app.js";
import { FOLDER, StorageError, StorageFault, UNSAID_BYTES, request, wholeOf } from "./storage.js";

/**
 * @typedef {import("./storage.js").Storage} Storage
 * @typedef {import("./storage.js").StoredFile} StoredFile
 * @typedef {import("./storage.js").Bytes} Bytes
 * @typedef {{ refreshToken: string, accountId: string }} DropboxAccount
 *   `accountId` is Dropbox's own name for the account, and says nothing of whose it is
 * @typedef {(ms: number) => Promise<void>} Pause ends early when the reader stops the round
 * @typedef {{ ok: false, status: number, words: Set<string> }} Refused
 * @typedef {{ ok: true, answer: Response } | Refused} Answered
 */

const API = "https://api.dropboxapi.com";
const CONTENT = "https://content.dropboxapi.com";
/** The page the reader opens to allow the connection. A link, never a request. */
const AUTHORIZE = "https://www.dropbox.com/oauth2/authorize";
/** What the app may do in its folder: see what is there, read it and write it. */
const SCOPES = ["files.metadata.read", "files.content.read", "files.content.write"];

/** How many files one answer of the list may hold: the most Dropbox gives. */
const LISTED_AT_ONCE = 2000;

/** How often one request is put off because Dropbox says it is asked too much. */
const MOST_WAITS = 3;
/** The longest a request is put off. Asked for more, the round ends and says why. */
const LONGEST_WAIT_MS = 30_000;
/** How long it is put off when Dropbox does not say: its own default. */
const UNSAID_WAIT_S = 1;

/** @returns {string} the app's key, without which nothing here asks for anything */
function appKey() {
  if (!dropboxOffered()) throw new Error("This package has no key of a Dropbox app");
  return DROPBOX_APP.key;
}

/**
 * What a refusal says, as the words of Dropbox's own lists of errors, and
 * how long it asks to be left alone. The words are read from the tags of
 * the answer and from its summary, `path/not_found/...`, whichever is
 * there; the sentences beside them are for a developer and are not read.
 *
 * @param {Response} answer
 * @returns {Promise<{ words: Set<string>, wait: number }>}
 */
async function saidIn(answer) {
  /** @type {Set<string>} */
  const words = new Set();
  /** @type {unknown} */
  let body = null;
  try {
    body = JSON.parse(await answer.text());
  } catch {
    // Plain text, a page of a proxy's or nothing: the status is all there is.
  }
  const { error, error_summary: summary } = /** @type {Record<string, unknown>} */ (
    typeof body === "object" && body !== null ? body : {}
  );
  // The token's own address answers in OAuth's way: one word.
  if (typeof error === "string") words.add(error);
  /** @param {unknown} value @param {number} depth */
  const tagged = (value, depth) => {
    if (typeof value !== "object" || value === null || depth === 0) return;
    for (const [name, inner] of Object.entries(value)) {
      if (name === ".tag" && typeof inner === "string") words.add(inner);
      else tagged(inner, depth - 1);
    }
  };
  tagged(error, 5);
  if (typeof summary === "string") for (const word of summary.split("/")) words.add(word);
  const asked = [
    Number(answer.headers.get("Retry-After") ?? ""),
    Number(/** @type {{ retry_after?: unknown } | null} */ (typeof error === "object" ? error : null)?.retry_after),
  ].find((seconds) => seconds > 0);
  return { words, wait: (asked ?? UNSAID_WAIT_S) * 1000 };
}

/** @param {Refused} refused */
const isBusy = ({ status, words }) => status === 429 || words.has("too_many_write_operations");

/**
 * @param {Refused} refused
 * @returns {import("./storage.js").StorageFaultCode}
 */
function faultOf(refused) {
  const { status, words } = refused;
  /** @param {string[]} any */
  const says = (...any) => any.some((word) => words.has(word));
  if (isBusy(refused)) return StorageFault.BUSY;
  if (status === 403 || says("missing_scope", "no_write_permission", "access_restricted", "upload_traffic_limit_reached")) {
    return StorageFault.FORBIDDEN;
  }
  if (status === 401) return StorageFault.DENIED;
  if (status === 413 || says("payload_too_large")) return StorageFault.LARGE;
  if (says("insufficient_space", "member_folder_insufficient_space", "team_folder_insufficient_space")) {
    return StorageFault.FULL;
  }
  if (says("not_found")) return StorageFault.MISSING;
  return StorageFault.UNEXPECTED;
}

/**
 * @param {Refused} refused
 * @param {string} what
 * @returns {StorageError}
 */
const failure = (refused, what) => new StorageError(faultOf(refused), `${what} ${refused.status}`);

/**
 * One request, asked again where that is what the answer calls for: after
 * the time Dropbox names when it is asked too much, and once when something
 * failed on its side. Everything asked here can be asked twice: a file is
 * written over itself, and one deleted or a folder made already is what was
 * wanted.
 *
 * @param {() => Promise<Response>} send
 * @param {Pause} pause
 * @returns {Promise<Answered>}
 */
async function patiently(send, pause) {
  let waits = 0;
  let failed = false;
  for (;;) {
    const answer = await send();
    if (answer.ok) return { ok: true, answer };
    const { words, wait } = await saidIn(answer);
    /** @type {Refused} */
    const refused = { ok: false, status: answer.status, words };
    if (wait > LONGEST_WAIT_MS) return refused;
    if (isBusy(refused)) {
      if (waits === MOST_WAITS) return refused;
      waits += 1;
    } else {
      if (answer.status < 500 || failed) return refused;
      failed = true;
    }
    await pause(wait);
  }
}

/**
 * @param {Response} answer
 * @param {string} what
 * @returns {Promise<Record<string, unknown>>}
 */
async function objectIn(answer, what) {
  const text = await wholeOf(answer.text(), what);
  /** @type {unknown} */
  let value = null;
  try {
    value = JSON.parse(text);
  } catch {
    // Said below, with everything else that is no answer of Dropbox's.
  }
  if (typeof value !== "object" || value === null) throw new StorageError(StorageFault.UNEXPECTED, `${what} answer`);
  return /** @type {Record<string, unknown>} */ (value);
}

/**
 * @param {Record<string, unknown>} from
 * @param {string} name
 * @param {string} what
 * @returns {string}
 */
function textIn(from, name, what) {
  const value = from[name];
  if (typeof value !== "string" || value === "") throw new StorageError(StorageFault.UNEXPECTED, `${what} answer`);
  return value;
}

/**
 * Tokens, for a code the reader pasted or for the refresh token kept here.
 * Refused, it is the code that is wrong, used or too old, or the connection
 * the reader has taken back; anything else has nothing to do with either.
 *
 * @param {Record<string, string>} what
 * @param {typeof fetch} fetcher
 * @param {Pause} pause
 * @returns {Promise<Record<string, unknown>>}
 */
async function tokens(what, fetcher, pause) {
  const body = new URLSearchParams({ ...what, client_id: appKey() }).toString();
  const answered = await patiently(
    () =>
      request(fetcher, `${API}/oauth2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      }),
    pause,
  );
  if (answered.ok) return objectIn(answered.answer, "token");
  if (answered.words.has("invalid_grant")) throw new StorageError(StorageFault.DENIED, `token ${answered.status}`);
  throw new StorageError(isBusy(answered) ? StorageFault.BUSY : StorageFault.UNEXPECTED, `token ${answered.status}`);
}

/**
 * The way to ask Dropbox in the reader's name, for the length of one press:
 * the access token is got with the first request and is in no variable but
 * this one's. A sending can outlast it, so once it runs out another is got
 * and the same request is made again.
 *
 * @param {DropboxAccount} account
 * @param {typeof fetch} fetcher
 * @param {Pause} pause
 */
function inTheNameOf({ refreshToken }, fetcher, pause) {
  let access = "";
  /**
   * @param {string} url
   * @param {{ headers?: Record<string, string>, body?: string | Bytes }} [more]
   * @param {number} [bytes] how much travels with it, for the time it may take
   * @returns {Promise<Answered>}
   */
  return async (url, { headers = {}, body } = {}, bytes = 0) => {
    for (let renewed = false; ; renewed = true) {
      if (access === "") {
        const got = await tokens({ grant_type: "refresh_token", refresh_token: refreshToken }, fetcher, pause);
        access = textIn(got, "access_token", "token");
      }
      const authorization = `Bearer ${access}`;
      const answered = await patiently(
        () =>
          request(
            fetcher,
            url,
            { method: "POST", headers: { ...headers, Authorization: authorization }, ...(body === undefined ? {} : { body }) },
            bytes,
          ),
        pause,
      );
      if (answered.ok || renewed || !answered.words.has("expired_access_token")) return answered;
      access = "";
    }
  };
}

/**
 * JSON for a header, which holds nothing but plain letters: the rest goes by
 * number, as Dropbox asks for it.
 *
 * @param {object} what
 * @returns {string}
 */
export function headerJson(what) {
  return JSON.stringify(what).replace(
    /[^\u0020-\u007e]/g,
    (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/**
 * @param {string} name
 * @returns {string} the file's path in the app's folder
 */
function at(name) {
  // A name is a path's last piece and is sent as it is: one with a slash in
  // it would be a file somewhere else.
  if (name === "" || name.includes("/")) throw new Error("Not a file's name");
  return `/${FOLDER}/${name}`;
}

/**
 * @param {DropboxAccount} account
 * @param {typeof fetch} fetcher the way to the network, handed in as `webdavStorage` is handed it
 * @param {Pause} pause
 * @returns {Storage}
 */
export function dropboxStorage(account, fetcher, pause) {
  appKey();
  const ask = inTheNameOf(account, fetcher, pause);
  /** @param {string} route @param {object} what */
  const call = (route, what) =>
    ask(`${API}/2/files/${route}`, { headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) });

  return {
    async prepare() {
      const answered = await call("create_folder_v2", { path: `/${FOLDER}`, autorename: false });
      if (answered.ok || (answered.words.has("conflict") && answered.words.has("folder"))) return;
      throw failure(answered, "create_folder");
    },

    async list() {
      /** By name: a file that changes while the list is read is in it twice. @type {Map<string, StoredFile>} */
      const files = new Map();
      /** @type {number | null} */
      let now = null;
      let answered = await call("list_folder", { path: `/${FOLDER}`, limit: LISTED_AT_ONCE });
      for (;;) {
        if (!answered.ok) throw failure(answered, "list_folder");
        const clock = Date.parse(answered.answer.headers.get("Date") ?? "");
        // The first answer's, which is the earliest: nothing listed later is taken for old.
        if (now === null && Number.isFinite(clock)) now = clock;
        const page = await objectIn(answered.answer, "list_folder");
        if (!Array.isArray(page["entries"])) throw new StorageError(StorageFault.UNEXPECTED, "list_folder answer");
        for (const entry of page["entries"]) {
          const { ".tag": tag, name, size, server_modified: modified } = Object(entry);
          if (typeof name !== "string") continue;
          if (tag !== "file") {
            files.delete(name);
            continue;
          }
          const when = Date.parse(String(modified));
          files.set(name, {
            name,
            size: typeof size === "number" ? size : null,
            modified: Number.isFinite(when) ? when : null,
          });
        }
        if (page["has_more"] !== true) return { files: [...files.values()], now };
        answered = await call("list_folder/continue", { cursor: textIn(page, "cursor", "list_folder") });
      }
    },

    async get(name, size = null) {
      const headers = { "Dropbox-API-Arg": headerJson({ path: at(name) }) };
      const answered = await ask(`${CONTENT}/2/files/download`, { headers }, size ?? UNSAID_BYTES);
      if (!answered.ok) throw failure(answered, "download");
      return new Uint8Array(await wholeOf(answered.answer.arrayBuffer(), "download"));
    },

    async put(name, content) {
      const how = { path: at(name), mode: "overwrite", autorename: false, mute: true };
      const headers = { "Dropbox-API-Arg": headerJson(how), "Content-Type": "application/octet-stream" };
      const answered = await ask(`${CONTENT}/2/files/upload`, { headers, body: content }, content.length);
      if (!answered.ok) throw failure(answered, "upload");
    },

    async remove(name) {
      const answered = await call("delete_v2", { path: at(name) });
      // Gone already is gone.
      if (!answered.ok && !answered.words.has("not_found")) throw failure(answered, "delete");
    },
  };
}

/**
 * @param {Uint8Array} bytes
 * @returns {string} base 64 as an address can carry it, without the padding
 */
function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * What proves that a sign-in is this device's own (PKCE, RFC 7636): 43
 * letters drawn at random, which stay here until the code comes back.
 * Dropbox is shown a digest of them first and the letters themselves with
 * the code, so a code seen by anybody else is worth nothing to them.
 *
 * @returns {string}
 */
export function newVerifier() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * The page of Dropbox's where the reader allows the connection. No address
 * to come back to is named in it, because there is none: Dropbox then shows
 * a code, and the reader brings it here.
 *
 * @param {string} verifier
 * @returns {Promise<string>}
 */
export async function authorizeAddress(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const query = new URLSearchParams({
    client_id: appKey(),
    response_type: "code",
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: "S256",
    token_access_type: "offline",
    scope: SCOPES.join(" "),
  });
  return `${AUTHORIZE}?${query.toString().replace(/\+/g, "%20")}`;
}

/**
 * The account a pasted code stands for. A code is good for one exchange.
 *
 * @param {string} code
 * @param {string} verifier the one the page's address was made with
 * @param {typeof fetch} fetcher
 * @param {Pause} pause
 * @returns {Promise<DropboxAccount>}
 */
export async function accountOfCode(code, verifier, fetcher, pause) {
  const got = await tokens({ grant_type: "authorization_code", code: code.trim(), code_verifier: verifier }, fetcher, pause);
  return { refreshToken: textIn(got, "refresh_token", "token"), accountId: textIn(got, "account_id", "token") };
}

/**
 * Takes the connection back at Dropbox: what this device keeps opens nothing
 * from then on. One that was taken back already is what was asked for.
 *
 * @param {DropboxAccount} account
 * @param {typeof fetch} fetcher
 * @param {Pause} pause
 * @returns {Promise<void>}
 */
export async function revokeAccount(account, fetcher, pause) {
  try {
    const answered = await inTheNameOf(account, fetcher, pause)(`${API}/2/auth/token/revoke`);
    if (!answered.ok) throw failure(answered, "revoke");
  } catch (error) {
    if (!(error instanceof StorageError) || error.fault !== StorageFault.DENIED) throw error;
  }
}
