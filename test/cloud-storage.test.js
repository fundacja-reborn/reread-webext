import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { keysOf } from "../src/lib/cloud/key.js";
import {
  PART_BYTES,
  UNCLAIMED_KEPT_MS,
  contentName,
  getContent,
  getState,
  newDevice,
  putContent,
  putState,
  removeContent,
  standingOf,
  stateName,
  unclaimed,
} from "../src/lib/cloud/layout.js";
import { seal } from "../src/lib/cloud/sealed.js";
import { StorageError, StorageFault } from "../src/lib/cloud/storage.js";
import { FOLDER, filesOf, webdavAddress, webdavStorage } from "../src/lib/cloud/webdav.js";

/**
 * The reader's own server (D363): the five WebDAV requests, and the files
 * above them. Everything is asked of a server in memory; the real ones are
 * Michał's to try.
 */

const ACCOUNT = { address: "https://dav.example.com/home", user: "a\u0142a", password: "p:\u0105ss" };
const BASE = `https://dav.example.com/home/${FOLDER}/`;
const NOW = Date.parse("Thu, 31 Dec 2026 12:00:00 GMT");

/**
 * A WebDAV server in memory, and what was asked of it.
 *
 * @param {{ folder?: boolean, answer?: (method: string, url: string) => Response | null }} [how]
 */
function server({ folder = true, answer = () => null } = {}) {
  /** @type {Map<string, { content: Uint8Array, modified: number }>} */
  const files = new Map();
  /** @type {{ method: string, url: string, init: RequestInit }[]} */
  const asked = [];
  const state = { folder, now: NOW };
  /** @type {typeof fetch} */
  const fetcher = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    asked.push({ method, url, init });
    const forced = answer(method, url);
    if (forced !== null) return forced;
    const headers = { Date: new Date(state.now).toUTCString() };
    if (method === "MKCOL") {
      if (state.folder) return new Response(null, { status: 405, headers });
      state.folder = true;
      return new Response(null, { status: 201, headers });
    }
    if (!state.folder) return new Response(null, { status: method === "PUT" ? 409 : 404, headers });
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
      files.set(name, { content: new Uint8Array(/** @type {Uint8Array} */ (init.body)), modified: state.now });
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
  return { files, asked, state, storage: webdavStorage(ACCOUNT, fetcher), fetcher };
}

/**
 * @param {Promise<unknown>} work
 * @param {string} fault
 * @param {string} [what]
 */
const failsAs = (work, fault, what) =>
  assert.rejects(work, (error) => error instanceof StorageError && error.fault === fault, what ?? fault);

/** @param {string} text */
const bytes = (text) => new Uint8Array(new TextEncoder().encode(text));
const KEYS = await keysOf(new Uint8Array(32).fill(9));

describe("the address of the reader's server (D363)", () => {
  it("is an https one, ending with a slash, and nothing that would carry a password onto a page", () => {
    assert.equal(webdavAddress(" https://dav.example.com/home "), "https://dav.example.com/home/");
    assert.equal(webdavAddress("https://dav.example.com:8443/a%20b/"), "https://dav.example.com:8443/a%20b/");
    for (const refused of ["", "dav.example.com", "http://dav.example.com/", "http://localhost/", "ftp://a.example/", "https://u:p@dav.example.com/", "https://u@dav.example.com/", "https://dav.example.com/?a=1", "https://dav.example.com/#a", "javascript:alert(1)"]) {
      assert.equal(webdavAddress(refused), null, refused);
      assert.throws(() => webdavStorage({ ...ACCOUNT, address: refused }, server().fetcher), (error) => error instanceof StorageError && error.fault === StorageFault.ADDRESS);
    }
  });
});

describe("the requests to a WebDAV server (D363)", () => {
  it("write, list, read and delete a file, and make the folder when there is none", async () => {
    const { storage, files, state } = server({ folder: false });
    await failsAs(storage.list(), StorageFault.MISSING);
    await failsAs(storage.put("a", bytes("x")), StorageFault.MISSING);
    await storage.prepare();
    assert.ok(state.folder);
    await storage.prepare();
    await storage.put("one two+\u0105", bytes("text"));
    assert.deepEqual(await storage.list(), { files: [{ name: "one two+\u0105", size: 4, modified: NOW }], now: NOW });
    assert.deepEqual(await storage.get("one two+\u0105"), bytes("text"));
    await storage.remove("one two+\u0105");
    await storage.remove("one two+\u0105");
    assert.equal(files.size, 0);
    await failsAs(storage.get("one two+\u0105"), StorageFault.MISSING);
  });

  it("go to one folder of our own and nowhere else, with the password in a header and never in the address", async () => {
    const { storage, asked } = server();
    await storage.prepare();
    await storage.put("../../etc", bytes("x"));
    await storage.list();
    await storage.get("../../etc");
    await storage.remove("../../etc");
    assert.equal(asked.length, 5);
    for (const { method, url, init } of asked) {
      assert.ok(url === BASE || (url.startsWith(BASE) && !url.slice(BASE.length).includes("/")), `${method} ${url}`);
      assert.doesNotMatch(url, /ss|@/);
      const headers = /** @type {Record<string, string>} */ (init.headers);
      assert.equal(headers["Authorization"], `Basic ${Buffer.from("a\u0142a:p:\u0105ss").toString("base64")}`);
      assert.equal(init.redirect, "manual", "the password would follow a redirect");
      assert.equal(init.credentials, "omit");
      assert.equal(init.referrerPolicy, "no-referrer");
      assert.ok(init.signal instanceof AbortSignal, "a silent server is waited for without end");
    }
  });

  it("say what is wrong in words a page can use", async () => {
    /** @type {[number, string][]} */
    const statuses = [[401, "denied"], [403, "forbidden"], [404, "missing"], [409, "missing"], [413, "large"], [507, "full"], [500, "unexpected"], [418, "unexpected"], [301, "moved"], [307, "moved"]];
    for (const [status, fault] of statuses) {
      const { storage } = server({ answer: () => new Response(null, { status }) });
      for (const work of [() => storage.prepare(), () => storage.list(), () => storage.get("a"), () => storage.put("a", bytes("x"))]) {
        await failsAs(work(), fault, String(status));
      }
      // A file gone already is what was asked for.
      if (status === 404) await storage.remove("a");
      else await failsAs(storage.remove("a"), fault, `DELETE ${status}`);
    }
    const page = server({ answer: () => new Response("<html>hello</html>", { status: 200 }) });
    await failsAs(page.storage.list(), StorageFault.UNEXPECTED, "a web page is taken for an empty folder");
    const dead = webdavStorage(ACCOUNT, async () => {
      throw new TypeError("NetworkError: secret detail");
    });
    await assert.rejects(dead.list(), (error) => error instanceof StorageError && error.fault === "unreachable" && !error.message.includes("secret"));
  });

  it("read a folder's list whichever server wrote it", () => {
    const apache =
      '<?xml version="1.0" encoding="utf-8"?>\n<D:multistatus xmlns:D="DAV:" xmlns:ns0="DAV:">\n<D:response xmlns:lp1="DAV:" xmlns:lp2="http://apache.org/dav/props/">\n<D:href>/dav/reread-copy/</D:href>\n<D:propstat>\n<D:prop>\n<lp1:resourcetype><D:collection/></lp1:resourcetype>\n<lp1:getlastmodified>Thu, 31 Dec 2026 10:00:00 GMT</lp1:getlastmodified>\n</D:prop>\n<D:status>HTTP/1.1 200 OK</D:status>\n</D:propstat>\n</D:response>\n<D:response xmlns:lp1="DAV:">\n<D:href>/dav/reread-copy/state-1</D:href>\n<D:propstat>\n<D:prop>\n<lp1:resourcetype/>\n<lp1:getcontentlength>120</lp1:getcontentlength>\n<lp1:getlastmodified>Thu, 31 Dec 2026 10:00:00 GMT</lp1:getlastmodified>\n</D:prop>\n<D:status>HTTP/1.1 200 OK</D:status>\n</D:propstat>\n</D:response>\n</D:multistatus>';
    const at = Date.parse("Thu, 31 Dec 2026 10:00:00 GMT");
    assert.deepEqual(filesOf(apache), [{ name: "state-1", size: 120, modified: at }]);
    const nextcloud =
      '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/remote.php/dav/files/ala/reread-copy/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype><d:getlastmodified>Thu, 31 Dec 2026 10:00:00 GMT</d:getlastmodified></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat><d:propstat><d:prop><d:getcontentlength/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response><d:response><d:href>/remote.php/dav/files/ala/reread-copy/a%20%26%20b&amp;c</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>7</d:getcontentlength><d:getlastmodified>Thu, 31 Dec 2026 10:00:00 GMT</d:getlastmodified></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>';
    assert.deepEqual(filesOf(nextcloud), [{ name: "a & b&c", size: 7, modified: at }]);
    const bare =
      '<multistatus xmlns="DAV:"><response><href><![CDATA[https://dav.example.com/x/one]]></href><propstat><prop><resourcetype></resourcetype></prop></propstat></response><response><href>/x/sub/</href><propstat><prop><resourcetype><collection></collection></resourcetype></prop></propstat></response><response><href>/x/folder-without-a-slash</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response><response><href>/x/%E0%A4%A</href></response></multistatus>';
    assert.deepEqual(filesOf(bare), [{ name: "one", size: null, modified: null }]);
    assert.deepEqual(filesOf(""), []);
    assert.deepEqual(filesOf("<html><body>Not here</body></html>"), []);
  });
});

describe("the files of a copy (D363)", () => {
  it("go from one device to another through a server that can read none of it", async () => {
    const { storage, files } = server();
    const [one, two] = [newDevice(), newDevice()];
    assert.match(one, /^[0-9a-f]{32}$/);
    assert.notEqual(one, two);
    const name = await contentName(KEYS, "article", "https://example.com/secret", [5]);
    await putContent(storage, KEYS, name, bytes("the text of the article"));
    await putState(storage, KEYS, one, bytes("what device one knows"));
    await putState(storage, KEYS, two, bytes("what device two knows"));
    const { files: listed } = await storage.list();
    const standing = standingOf(listed);
    assert.deepEqual(standing.states.map((state) => state.device).sort(), [one, two].sort());
    assert.equal(standing.contents.get(name)?.whole, true);
    assert.deepEqual(await getContent(storage, KEYS, name), { ok: true, content: bytes("the text of the article") });
    assert.deepEqual(await getState(storage, KEYS, one), { ok: true, content: bytes("what device one knows") });
    for (const [file, { content }] of files) {
      assert.doesNotMatch(file, /example|secret/);
      assert.doesNotMatch(Buffer.from(content).toString("latin1"), /example|secret|article|device one/);
    }
    // Another code opens nothing, and a state is not taken for another device's.
    const others = await keysOf(new Uint8Array(32).fill(8));
    assert.deepEqual(await getState(storage, others, one), { ok: false, fault: "sealed" });
    assert.deepEqual(await getContent(storage, others, name), { ok: false, fault: "unsure" });
    files.set(stateName(two), /** @type {any} */ (files.get(stateName(one))));
    assert.deepEqual(await getState(storage, KEYS, two), { ok: false, fault: "name" });
  });

  it("name a content by the document and its saving, the same on each device", async () => {
    const name = await contentName(KEYS, "article", "https://example.com/a", [5]);
    assert.match(name, /^content-[0-9a-f]{64}$/);
    assert.equal(await contentName(await keysOf(new Uint8Array(32).fill(9)), "article", "https://example.com/a", [5]), name);
    for (const other of [contentName(KEYS, "article", "https://example.com/a", [6]), contentName(KEYS, "article", "https://example.com/b", [5]), contentName(KEYS, "article-pictures", "https://example.com/a", [5]), contentName(KEYS, "article", "https://example.com/a", ["5"])]) {
      assert.notEqual(await other, name);
    }
  });

  it("split a large content, and count it as there only when its first part is, which is written last", async () => {
    const { storage, files, asked } = server();
    const name = await contentName(KEYS, "book-pictures", "id", [1]);
    const large = new Uint8Array(PART_BYTES + 5).fill(3);
    large[PART_BYTES + 4] = 9;
    await putContent(storage, KEYS, name, large);
    assert.deepEqual([...files.keys()], [`${name}-1`, name]);
    assert.deepEqual(asked.map((one) => one.method), ["PUT", "PUT"]);
    const back = await getContent(storage, KEYS, name);
    assert.ok(back.ok && Buffer.compare(back.content, large) === 0);
    // The second part damaged on the server: nothing is handed over, not even the first.
    const second = files.get(`${name}-1`);
    assert.ok(second !== undefined);
    files.set(`${name}-1`, { ...second, content: second.content.map((byte, at) => (at === second.content.length - 1 ? byte ^ 1 : byte)) });
    assert.deepEqual(await getContent(storage, KEYS, name, (await storage.list()).files), { ok: false, fault: "damaged" });
    files.delete(name);
    assert.equal(standingOf((await storage.list()).files).contents.get(name)?.whole, false);
    await putContent(storage, KEYS, name, new Uint8Array(0));
    assert.deepEqual(await getContent(storage, KEYS, name), { ok: true, content: new Uint8Array(0) });
  });

  it("are called damaged only when they can be nothing else, and never by a guess (D367)", async () => {
    const { storage, files } = server();
    const name = await contentName(KEYS, "article", "https://example.com/a", [5]);
    await putContent(storage, KEYS, name, bytes("the text of the article"));
    const whole = files.get(name)?.content ?? new Uint8Array();
    /**
     * What is said of a file that stands on the server as these bytes.
     *
     * @param {Uint8Array} content
     * @param {number | null} [size] as the server's list says it, when that is not how long it is
     */
    const said = async (content, size = content.length) => {
      files.set(name, /** @type {any} */ ({ content, modified: NOW }));
      const read = await getContent(storage, KEYS, name, [{ name: `${name}-1`, size: content.length, modified: NOW }, { name, size, modified: NOW }]);
      return read.ok ? "opens" : read.fault;
    };
    const flipped = (/** @type {number} */ at) => whole.map((byte, n) => (n === at ? byte ^ 1 : byte));
    assert.equal(await said(whole), "opens");
    assert.equal(await said(new Uint8Array(0)), "damaged", "the empty file a full disk leaves");
    assert.equal(await said(whole.slice(0, -1)), "damaged");
    assert.equal(await said(flipped(whole.length - 1)), "damaged");
    assert.equal(await said(flipped(0)), "damaged", "not a sealed file at all");
    assert.equal(await said(new Uint8Array(await seal(KEYS, "content-of-another", bytes("x")))), "damaged", "another file under this one's name");
    // The version's byte: written by a later re/read, or changed on the server.
    assert.equal(await said(flipped(8)), "unsure");
    // Not what the server's list says it keeps: a page of a proxy's, a file cut off on its way.
    assert.equal(await said(bytes("<html>Sign in</html>"), whole.length), "unsure");
    assert.equal(await said(whole.slice(0, -1), whole.length), "unsure");
    assert.equal(await said(new Uint8Array(0), null), "unsure", "a server that does not say how long its files are");
    // Sealed whole, and not laid out as this version lays one out.
    assert.equal(await said(new Uint8Array(await seal(KEYS, name, bytes("x")))), "unsure");
  });

  it("are taken off the first part first, and gone once that one is", async () => {
    const { storage, asked } = server();
    const name = `content-${"a".repeat(64)}`;
    const listed = [`${name}-10`, `${name}-1`, name].map((file) => ({ name: file, size: 1, modified: NOW }));
    assert.equal(await removeContent(storage, listed), true);
    assert.deepEqual(asked.map((one) => [one.method, decodeURIComponent(one.url.split("/").pop() ?? "")]), [["DELETE", name], ["DELETE", `${name}-1`], ["DELETE", `${name}-10`]]);
    /** @param {number} refusedAt */
    const refusing = (refusedAt) => {
      let at = 0;
      return { ...storage, remove: async () => { if ((at += 1) === refusedAt) throw new StorageError(StorageFault.FORBIDDEN); } };
    };
    assert.equal(await removeContent(refusing(1), listed), false);
    assert.equal(await removeContent(refusing(2), listed), true, "without its first part it is not whole: a sending writes all of it");
    assert.equal(await removeContent(storage, []), false);
    await assert.rejects(removeContent({ ...storage, remove: async () => Promise.reject(new TypeError("ours")) }, listed), TypeError);
  });

  it("know their own by name, and leave anything else in the folder alone", () => {
    const device = "0".repeat(32);
    const content = `content-${"a".repeat(64)}`;
    /** @param {string} name */
    const file = (name) => ({ name, size: 1, modified: 1 });
    const strangers = ["holiday.jpg", "state-", `state-${device}x`, "state-XYZ", "content-", `${content}-x`, `${content}.bak`, `x${content}`];
    const standing = standingOf([stateName(device), content, `${content}-1`, ...strangers].map(file));
    assert.deepEqual(standing.states.map((state) => state.device), [device]);
    assert.deepEqual([...standing.contents.keys()], [content]);
    const clearing = unclaimed(standing, new Set(), { now: 1 + 2 * UNCLAIMED_KEPT_MS, readAll: true });
    assert.deepEqual(clearing, [content, `${content}-1`], "the first part is not the first to go, or a stranger's file goes");
    assert.throws(() => stateName("../x"));
  });

  it("clear away what nobody refers to, but never in doubt", () => {
    const content = `content-${"a".repeat(64)}`;
    /** @param {number | null} modified */
    const standing = (modified) => standingOf([{ name: content, size: 1, modified }]);
    const old = NOW - UNCLAIMED_KEPT_MS;
    const sure = { now: NOW, readAll: true };
    assert.deepEqual(unclaimed(standing(old), new Set(), sure), [content]);
    assert.deepEqual(unclaimed(standing(old), new Set([content]), sure), [], "a document somebody still has");
    assert.deepEqual(unclaimed(standing(old + 1), new Set(), sure), [], "sent a moment ago, before the state that refers to it");
    assert.deepEqual(unclaimed(standing(null), new Set(), sure), [], "no date");
    assert.deepEqual(unclaimed(standing(old), new Set(), { now: null, readAll: true }), [], "no clock");
    assert.deepEqual(unclaimed(standing(old), new Set(), { now: NOW, readAll: false }), [], "a state that did not open may refer to it");
  });
});

describe("the modules of the reader's server (D363)", () => {
  it("make no request by themselves", () => {
    for (const file of ["storage", "webdav", "layout", "join", "send", "state", "connection", "network", "consent"]) {
      const text = readFileSync(new URL(`../src/lib/cloud/${file}.js`, import.meta.url), "utf8");
      assert.doesNotMatch(text, /setInterval|setTimeout|alarms|onStartup|addEventListener/, file);
    }
  });
});
