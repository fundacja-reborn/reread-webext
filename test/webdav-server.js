/**
 * A WebDAV server in memory (D363), and what was asked of it.
 */

import { FOLDER } from "../src/lib/cloud/storage.js";

export const ACCOUNT = { address: "https://dav.example.com/home", user: "a\u0142a", password: "p:\u0105ss" };
export const BASE = `https://dav.example.com/home/${FOLDER}/`;

/**
 * @param {{
 *   how?: { made: boolean, now: number },
 *   answer?: (method: string, url: string) => Response | null,
 * }} [more] `answer` comes before the server's own; one that throws is a dead network
 */
export function webdavServer({ how = { made: true, now: 0 }, answer = () => null } = {}) {
  /** @type {Map<string, { content: import("../src/lib/cloud/key.js").Bytes, modified: number }>} */
  const files = new Map();
  /** @type {{ method: string, url: string, init: RequestInit }[]} */
  const asked = [];
  /** @type {typeof fetch} */
  const fetcher = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    asked.push({ method, url, init });
    const forced = answer(method, url);
    if (forced !== null) return forced;
    const headers = { Date: new Date(how.now).toUTCString() };
    if (method === "MKCOL") {
      if (how.made) return new Response(null, { status: 405, headers });
      how.made = true;
      return new Response(null, { status: 201, headers });
    }
    if (!how.made) return new Response(null, { status: method === "PUT" ? 409 : 404, headers });
    const name = decodeURIComponent(url.slice(BASE.length));
    if (method === "PROPFIND") {
      const rows = [...files].map(
        ([one, file]) =>
          `<D:response><D:href>/home/${FOLDER}/${encodeURIComponent(one)}</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>${file.content.length}</D:getcontentlength><D:getlastmodified>${new Date(file.modified).toUTCString()}</D:getlastmodified></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`,
      );
      const own = `<D:response><D:href>/home/${FOLDER}/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response>`;
      return new Response(`<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${own}${rows.join("")}</D:multistatus>`, { status: 207, headers });
    }
    if (method === "PUT") {
      files.set(name, { content: new Uint8Array(/** @type {Uint8Array} */ (init.body)), modified: how.now });
      return new Response(null, { status: 201, headers });
    }
    const file = files.get(name);
    if (file === undefined) return new Response("no", { status: 404, headers });
    if (method === "DELETE") {
      files.delete(name);
      return new Response(null, { status: 204, headers });
    }
    return new Response(new Uint8Array(file.content), { status: 200, headers });
  };
  return { files, asked, how, fetcher };
}
