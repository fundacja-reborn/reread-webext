/**
 * The folder a copy stands in (D363, D372), of either kind: a WebDAV server
 * or a Dropbox in memory, behind the module that speaks to the real one.
 * What is there, what was asked of it, and a word before each answer for a
 * test that wants one to fail. Shared by the tests of a sending and of a
 * download, which run against both.
 */

import { describe } from "node:test";

import { dropboxStorage } from "../src/lib/cloud/dropbox.js";
import { StorageError, StorageFault } from "../src/lib/cloud/storage.js";
import { webdavStorage } from "../src/lib/cloud/webdav.js";
import * as dropbox from "./dropbox-server.js";
import * as webdav from "./webdav-server.js";

/** The clock of the folder's server, and of the tests that use it. */
export const NOW = Date.parse("2026-12-31T12:00:00Z");

/** @typedef {"webdav" | "dropbox"} Kind */

/** What each request is to a folder. The token's address and the pages of a list after the first are left out. */
const ACTS = new Map([
  ["MKCOL", "prepare"],
  ["PROPFIND", "list"],
  ["GET", "get"],
  ["PUT", "put"],
  ["DELETE", "remove"],
  ["create_folder_v2", "prepare"],
  ["list_folder", "list"],
  ["download", "get"],
  ["upload", "put"],
  ["delete_v2", "remove"],
]);

/** How a WebDAV server says each fault. @type {Map<string, number>} */
const STATUSES = new Map([
  [StorageFault.DENIED, 401],
  [StorageFault.FORBIDDEN, 403],
  [StorageFault.LARGE, 413],
  [StorageFault.FULL, 507],
  [StorageFault.UNEXPECTED, 500],
]);
/** How Dropbox does. @type {Map<string, string>} */
const TAGS = new Map([
  [StorageFault.DENIED, "invalid_access_token"],
  [StorageFault.FORBIDDEN, "path/no_write_permission"],
  [StorageFault.LARGE, "payload_too_large"],
  [StorageFault.FULL, "path/insufficient_space"],
  [StorageFault.UNEXPECTED, "other"],
]);

/** @param {Kind} [kind] */
export function folder(kind = "webdav") {
  /** @type {string[]} */
  const asked = [];
  const how = {
    made: true,
    now: NOW,
    /** Throws the `StorageError` the folder is to fail with. @type {(act: string, name: string) => void} */
    before: () => {},
  };
  /** @param {string} request @param {string} name @returns {Response | null} */
  const answer = (request, name) => {
    const act = ACTS.get(request);
    if (act === undefined) return null;
    asked.push(name === "" ? act : `${act} ${name}`);
    try {
      how.before(act, name);
      return null;
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      if (error.fault === StorageFault.UNREACHABLE) throw new TypeError("no network");
      const [status, tags] = [STATUSES.get(error.fault), TAGS.get(error.fault)];
      if (status === undefined || tags === undefined) throw new Error(`no answer of a server's says ${error.fault}`);
      return kind === "webdav" ? new Response(null, { status }) : dropbox.tagged(tags, { status: status === 401 ? 401 : 409, upload: act === "put" });
    }
  };
  if (kind === "dropbox") {
    dropbox.withAppKey();
    const { files, fetcher } = dropbox.dropboxServer({ how, answer });
    return { storage: dropboxStorage(dropbox.ACCOUNT, fetcher, async () => {}), files, asked, how };
  }
  const { files, fetcher } = webdav.webdavServer({
    how,
    answer: (method, url) => answer(method, decodeURIComponent(url.slice(webdav.BASE.length))),
  });
  return { storage: webdavStorage(webdav.ACCOUNT, fetcher), files, asked, how };
}

/**
 * A `describe` that is run once for each kind of folder.
 *
 * @param {string} title
 * @param {(folder: () => ReturnType<typeof import("./cloud-folder.js").folder>) => void} work
 */
export function describeFolders(title, work) {
  for (const kind of /** @type {Kind[]} */ (["webdav", "dropbox"])) describe(`${title}, ${kind}`, () => work(() => folder(kind)));
}
