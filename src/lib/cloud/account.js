/**
 * What it takes to reach the reader's folder (D372), of either kind: their
 * own WebDAV server, or their Dropbox. The one module that knows there are
 * two: the connection keeps an account, the pages ask here for the folder it
 * opens, and neither has to choose.
 */

import { dropboxOffered } from "./dropbox-app.js";
import { accountOfCode, dropboxStorage, revokeAccount } from "./dropbox.js";
import { cloudNetwork, cloudPause } from "./network.js";
import { webdavAddress, webdavStorage } from "./webdav.js";

/**
 * @typedef {{ kind: "webdav" } & import("./webdav.js").WebdavAccount} ServerAccount
 * @typedef {{ kind: "dropbox" } & import("./dropbox.js").DropboxAccount} DropboxConnection
 * @typedef {ServerAccount | DropboxConnection} Account
 * @typedef {Account["kind"]} AccountKind
 */

/**
 * An account out of the row it was kept in, or null for what is not a whole
 * one. A row that names no kind is from before there were two: a WebDAV one.
 *
 * @param {Record<string, unknown>} row
 * @returns {Account | null}
 */
export function asAccount(row) {
  if (row["kind"] === "dropbox") {
    const { refreshToken, accountId } = row;
    if (!dropboxOffered() || typeof refreshToken !== "string" || typeof accountId !== "string") return null;
    return refreshToken === "" ? null : { kind: "dropbox", refreshToken, accountId };
  }
  if (row["kind"] !== undefined && row["kind"] !== "webdav") return null;
  const { address, user, password } = row;
  if (typeof address !== "string" || typeof user !== "string" || typeof password !== "string") return null;
  const folder = webdavAddress(address);
  return folder === null ? null : { kind: "webdav", address: folder, user, password };
}

/**
 * Whether two accounts open the same folder: the same address, or the same
 * account at Dropbox, whose refresh token is a new one after each sign-in.
 *
 * @param {Account} one
 * @param {Account} other
 * @returns {boolean}
 */
export function sameFolder(one, other) {
  if (one.kind === "dropbox") return other.kind === "dropbox" && one.accountId === other.accountId;
  return other.kind === "webdav" && one.address === other.address;
}

/**
 * The folder an account opens, for the length of one press.
 *
 * @param {Account} account
 * @param {AbortSignal} [stop] the page's own: the reader's Stop
 * @returns {import("./storage.js").Storage}
 */
export function storageOf(account, stop) {
  const network = cloudNetwork(stop);
  return account.kind === "dropbox"
    ? dropboxStorage(account, network, cloudPause(stop))
    : webdavStorage(account, network);
}

/**
 * The account at Dropbox that a pasted code stands for (D373). A code is
 * good for one exchange, so what comes of it is the caller's to keep.
 *
 * @param {string} code
 * @param {string} verifier
 * @param {AbortSignal} stop
 * @returns {Promise<Account>}
 */
export async function signInWith(code, verifier, stop) {
  return { kind: "dropbox", ...(await accountOfCode(code, verifier, cloudNetwork(stop), cloudPause(stop))) };
}

/**
 * Gives back what the reader allowed at Dropbox, for an account this device
 * no longer uses. A server of the reader's own has nothing to take back: the
 * password was typed here and is forgotten here.
 *
 * @param {Account} account
 * @returns {Promise<void>}
 */
export async function giveBack(account) {
  if (account.kind === "dropbox") await revokeAccount(account, cloudNetwork(), cloudPause());
}
