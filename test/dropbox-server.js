/**
 * A Dropbox in memory (D372): the token's address, the five routes of the
 * files and the one that takes a connection back, as Dropbox's reference and
 * its published spec describe them. It is as strict as the real one is said
 * to be about what a request looks like, so a test that passes has sent
 * nothing Dropbox would turn down for its form.
 */

import { createHash } from "node:crypto";

import { DROPBOX_APP } from "../src/lib/cloud/dropbox-app.js";
import { FOLDER } from "../src/lib/cloud/storage.js";

export const API = "https://api.dropboxapi.com";
export const CONTENT = "https://content.dropboxapi.com";
export const ACCOUNT = { refreshToken: "refresh-1", accountId: "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc" };

/** A key of the tests' own: the package has none yet, and without one nothing of Dropbox can be asked. */
export const withAppKey = () => void (DROPBOX_APP.key = "testappkey00001");

/** @param {number} status @param {object | string} body @param {Record<string, string>} [headers] */
export const refusal = (status, body, headers = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

/**
 * A refusal of a route's own, by the tags it is made of.
 *
 * @param {string} tags `path/not_found`
 * @param {{ status?: number, upload?: boolean }} [how] an upload's reason stands under a name of
 *   its own, any other's under the tag's
 */
export function tagged(tags, { status = 409, upload = false } = {}) {
  const [first = "", ...rest] = tags.split("/");
  /** @type {any} */
  const error = { ".tag": first };
  let to = error;
  let under = upload ? "reason" : first;
  for (const tag of rest) {
    to[under] = { ".tag": tag };
    to = to[under];
    under = tag;
  }
  return refusal(status, { error_summary: `${tags}/...`, error });
}

/**
 * @param {{
 *   how?: { made: boolean, now: number },
 *   page?: number,
 *   answer?: (route: string, name: string) => Response | null,
 * }} [more] `page` is how many files one answer of the list holds; `answer` comes before the
 *   server's own, for the token's address too, and one that throws is a dead network
 */
export function dropboxServer({ how = { made: true, now: 0 }, page = 2, answer = () => null } = {}) {
  /** @type {Map<string, { content: import("../src/lib/cloud/key.js").Bytes, modified: number }>} */
  const files = new Map();
  /** @type {{ route: string, name: string, url: string, init: RequestInit }[]} */
  const asked = [];
  const tokens = {
    refresh: new Set([ACCOUNT.refreshToken]),
    /** Every access token given out, and whether it still opens anything. @type {Map<string, "good" | "expired">} */
    access: new Map(),
    /** The codes Dropbox showed, with the challenge each was asked for with. @type {Map<string, string>} */
    codes: new Map(),
  };
  /** The permission each access token was given for. @type {Map<string, string>} */
  const permissions = new Map();
  let signIns = tokens.refresh.size;
  const root = `/${FOLDER}`;
  const cursors = /** @type {Map<string, object[]>} */ (new Map());

  /** @param {object} body */
  const json = (body) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json", Date: new Date(how.now).toUTCString() } });
  /** @param {string} refresh */
  const access = (refresh) => {
    const token = `access-${permissions.size + 1}`;
    tokens.access.set(token, "good");
    permissions.set(token, refresh);
    return { access_token: token, expires_in: 14400, token_type: "bearer" };
  };

  /** @param {RequestInit} init */
  const signIn = (init) => {
    const headers = new Headers(init.headers);
    if (headers.get("Content-Type") !== "application/x-www-form-urlencoded" || headers.has("Authorization")) return refusal(400, { error: "invalid_request" });
    const fields = Object.fromEntries(new URLSearchParams(String(init.body)));
    if (fields["client_id"] !== DROPBOX_APP.key || "client_secret" in fields) return refusal(400, { error: "invalid_client_id" });
    if (fields["grant_type"] === "refresh_token") {
      const refresh = fields["refresh_token"] ?? "";
      return tokens.refresh.has(refresh) ? json(access(refresh)) : refusal(400, { error: "invalid_grant", error_description: "refresh token is invalid or revoked" });
    }
    const challenge = tokens.codes.get(fields["code"] ?? "");
    // A code is good for one exchange, whatever comes of it.
    tokens.codes.delete(fields["code"] ?? "");
    const digest = createHash("sha256").update(fields["code_verifier"] ?? "").digest("base64url");
    if (fields["grant_type"] !== "authorization_code" || challenge !== digest) return refusal(400, { error: "invalid_grant", error_description: "code doesn't exist or has expired" });
    const refresh = `refresh-${(signIns += 1)}`;
    tokens.refresh.add(refresh);
    return json({ ...access(refresh), refresh_token: refresh, account_id: ACCOUNT.accountId, uid: "1", scope: "files.content.read" });
  };

  /** @param {object[]} rows */
  const listed = (rows) => {
    const rest = rows.slice(page);
    const cursor = `cursor-${cursors.size + 1}`;
    cursors.set(cursor, rest);
    return json({ entries: rows.slice(0, page), cursor, has_more: rest.length > 0 });
  };

  /** @type {typeof fetch} */
  const fetcher = async (input, init = {}) => {
    const url = String(input);
    const headers = new Headers(init.headers);
    const upload = url === `${CONTENT}/2/files/upload`;
    const content = upload || url === `${CONTENT}/2/files/download`;
    const route = url.replace(/^https:\/\/[^/]+\/(?:2\/)?(?:files\/)?/, "");
    const typed = headers.get("Dropbox-API-Arg") ?? "";
    /** @type {any} */
    let arg = null;
    try {
      if (route !== "oauth2/token") arg = JSON.parse(content ? typed : String(init.body));
    } catch {
      // Said below: a route that wants an argument turns it down.
    }
    const name = String(arg?.path ?? "").slice(root.length + 1);
    asked.push({ route, name, url, init });
    const forced = answer(route, name);
    if (forced !== null) return forced;
    if (init.method !== "POST") return refusal(400, "wrong method");
    if (url === `${API}/oauth2/token`) return signIn(init);

    const token = /^Bearer (\S+)$/.exec(headers.get("Authorization") ?? "")?.[1] ?? "";
    const standing = tokens.access.get(token);
    if (standing !== "good") return tagged(standing === "expired" ? "expired_access_token" : "invalid_access_token", { status: 401 });
    if (url === `${API}/2/auth/token/revoke`) {
      if (init.body !== undefined || headers.has("Content-Type")) return refusal(400, "no argument is taken");
      // This permission and nobody else's: another device at the same account
      // works on, as seen at Dropbox itself on 2027-01-01.
      const refresh = permissions.get(token) ?? "";
      tokens.refresh.delete(refresh);
      for (const [one, its] of permissions) if (its === refresh) tokens.access.delete(one);
      return new Response("null", { status: 200 });
    }
    if (content && !/^[\x20-\x7e]+$/.test(typed)) return refusal(400, "the header is not plain letters");
    const type = headers.get("Content-Type");
    if (type !== (upload ? "application/octet-stream" : content ? null : "application/json")) return refusal(400, `Content-Type ${type}`);
    /** @param {string[]} known */
    const only = (...known) => Object.keys(arg).every((one) => known.includes(one));

    if (url === `${API}/2/files/list_folder/continue`) {
      const rows = cursors.get(arg.cursor);
      return rows === undefined || !only("cursor") ? refusal(400, "no such cursor") : listed(rows);
    }
    if (typeof arg?.path !== "string" || (arg.path !== root && !/^\/[^/]+\/[^/]+$/.test(arg.path))) return refusal(400, "malformed path");
    if (url === `${API}/2/files/create_folder_v2`) {
      if (!only("path", "autorename") || arg.autorename !== false) return refusal(400, "argument");
      if (how.made) return tagged("path/conflict/folder");
      how.made = true;
      return json({ metadata: { name: FOLDER } });
    }
    if (url === `${API}/2/files/list_folder`) {
      if (!only("path", "limit") || !(arg.limit >= 1 && arg.limit <= 2000)) return refusal(400, "argument");
      if (!how.made) return tagged("path/not_found");
      return listed([
        { ".tag": "folder", name: "a folder", id: "id:1", path_lower: `${root}/a folder` },
        ...[...files].map(([one, file]) => ({
          ".tag": "file",
          name: one,
          id: `id:${one}`,
          client_modified: "2001-01-01T00:00:00Z",
          server_modified: new Date(file.modified).toISOString().replace(/\.\d+Z$/, "Z"),
          size: file.content.length,
        })),
      ]);
    }
    if (upload) {
      if (!only("path", "mode", "autorename", "mute") || arg.mode !== "overwrite" || arg.autorename !== false || arg.mute !== true) return refusal(400, "argument");
      // An upload makes the folders on its way.
      how.made = true;
      files.set(name, { content: new Uint8Array(/** @type {Uint8Array} */ (init.body)), modified: how.now });
      return json({ name, size: files.get(name)?.content.length });
    }
    if (!only("path")) return refusal(400, "argument");
    const file = files.get(name);
    if (url === `${CONTENT}/2/files/download`) {
      return file === undefined ? tagged("path/not_found") : new Response(new Uint8Array(file.content), { status: 200 });
    }
    if (url === `${API}/2/files/delete_v2`) {
      if (file === undefined) return tagged("path_lookup/not_found");
      files.delete(name);
      return json({ metadata: { name } });
    }
    return refusal(400, "no such route");
  };
  return { files, asked, how, tokens, fetcher };
}
