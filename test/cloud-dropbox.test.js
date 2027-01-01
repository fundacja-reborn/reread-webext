import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

import { asAccount, sameFolder, storageOf } from "../src/lib/cloud/account.js";
import { asConnection } from "../src/lib/cloud/connection.js";
import { DROPBOX_APP, dropboxOffered } from "../src/lib/cloud/dropbox-app.js";
import { accountOfCode, authorizeAddress, dropboxStorage, headerJson, newVerifier, revokeAccount } from "../src/lib/cloud/dropbox.js";
import { cloudNetwork, cloudPause } from "../src/lib/cloud/network.js";
import { FOLDER, StorageError, openFolder } from "../src/lib/cloud/storage.js";
import { faultSentence } from "../src/lib/cloud/words.js";
import { t } from "../src/lib/i18n.js";
import { dropboxAppsLink } from "../src/lib/sources.js";
import { ACCOUNT, API, CONTENT, dropboxServer, refusal, tagged, withAppKey } from "./dropbox-server.js";

/**
 * The reader's own Dropbox (D372): the requests, the sign-in, and what each
 * refusal is to the reader. Everything is asked of a Dropbox in memory
 * (`dropbox-server.js`).
 */

const PACKAGED_KEY = DROPBOX_APP.key;
withAppKey();

const NOW = Date.parse("Thu, 31 Dec 2026 12:00:00 GMT");
/** @param {string} text */
const bytes = (text) => new Uint8Array(new TextEncoder().encode(text));
/** @param {string} path */
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** @param {Parameters<typeof dropboxServer>[0]} [more] */
function dropbox(more = {}) {
  const at = dropboxServer({ how: { made: true, now: NOW }, ...more });
  /** Every wait, in milliseconds. @type {number[]} */
  const waits = [];
  const pause = async (/** @type {number} */ ms) => void waits.push(ms);
  const routes = () => at.asked.map((one) => one.route);
  return { ...at, waits, pause, routes, storage: dropboxStorage(ACCOUNT, at.fetcher, pause) };
}

/**
 * @param {Promise<unknown>} work
 * @param {string} fault
 * @param {string} [what]
 */
const failsAs = (work, fault, what) =>
  assert.rejects(work, (error) => error instanceof StorageError && error.fault === fault, what ?? fault);

describe("the requests to Dropbox (D372)", () => {
  it("write, list, read and delete a file, and make the folder when there is none", async () => {
    const { storage, files, how, routes } = dropbox({ how: { made: false, now: NOW } });
    await failsAs(storage.list(), "missing");
    assert.deepEqual(await openFolder(storage), { files: [], now: NOW });
    assert.ok(how.made);
    await storage.prepare();
    await storage.put("one", bytes("a longer text"));
    await storage.put("one", bytes("text"));
    assert.deepEqual(await storage.list(), { files: [{ name: "one", size: 4, modified: NOW }], now: NOW }, "the folder's own folder is taken for a file, or the server's day for the device's");
    assert.deepEqual(await storage.get("one"), bytes("text"));
    await failsAs(storage.get("two"), "missing");
    await storage.remove("one");
    await storage.remove("one");
    assert.equal(files.size, 0);
    assert.equal(routes().filter((route) => route === "oauth2/token").length, 1, "each request signs in anew");
  });

  it("go to Dropbox's two addresses and to one folder, with nothing of the reader's in an address", async () => {
    const { storage, asked } = dropbox();
    await storage.prepare();
    await storage.put("one", bytes("x"));
    await storage.list();
    await storage.get("one");
    await storage.remove("one");
    assert.deepEqual(asked.map((one) => one.url), [
      `${API}/oauth2/token`,
      `${API}/2/files/create_folder_v2`,
      `${CONTENT}/2/files/upload`,
      `${API}/2/files/list_folder`,
      `${CONTENT}/2/files/download`,
      `${API}/2/files/delete_v2`,
    ]);
    for (const { url, init } of asked) {
      const headers = new Headers(init.headers);
      assert.equal(headers.get("Authorization"), url.endsWith("/token") ? null : "Bearer access-1");
      assert.deepEqual([init.redirect, init.credentials, init.cache, init.referrerPolicy], ["manual", "omit", "no-store", "no-referrer"], url);
      assert.ok(init.signal instanceof AbortSignal, "a silent server is waited for without end");
    }
    for (const outside of ["", "../one", "a/b", "/one"]) {
      for (const work of [() => storage.get(outside), () => storage.put(outside, bytes("x")), () => storage.remove(outside)]) await assert.rejects(work(), /Not a file's name/);
    }
    assert.equal(asked.length, 6, "a file outside the folder is asked for");
  });

  it("read a long list to its end, each file once and as it stands last", async () => {
    const { storage, files, routes } = dropbox();
    const names = Array.from({ length: 9 }, (_, at) => `file-${at}`);
    for (const name of names) files.set(name, { content: bytes(name), modified: NOW });
    assert.deepEqual((await storage.list()).files.map((file) => file.name), names);
    assert.deepEqual(routes().slice(1), ["list_folder", ...Array(4).fill("list_folder/continue")]);

    const row = (/** @type {string} */ name, /** @type {object} */ more = {}) => ({ ".tag": "file", name, size: 1, server_modified: "2026-12-31T12:00:00Z", ...more });
    const pages = [
      { entries: [row("a"), row("b"), row("c", { size: "x", server_modified: "x" }), null, { ".tag": "file" }], has_more: true, cursor: "1" },
      { entries: [row("a", { size: 7 }), { ".tag": "deleted", name: "b" }], has_more: false, cursor: "2" },
    ];
    const clocks = [NOW, NOW + 5000];
    const changing = dropbox({
      answer: (route) => (route.startsWith("list_folder") ? new Response(JSON.stringify(pages.shift()), { headers: { Date: new Date(clocks.shift() ?? 0).toUTCString() } }) : null),
    });
    assert.deepEqual(await changing.storage.list(), {
      files: [{ name: "a", size: 7, modified: NOW }, { name: "c", size: null, modified: null }],
      now: NOW,
    }, "the clock is not the one of the list's beginning");
    const silent = dropbox({ answer: (route) => (route === "list_folder" ? new Response('{"entries":[],"has_more":false}') : null) });
    assert.deepEqual(await silent.storage.list(), { files: [], now: null });
  });

  it("take an answer that is none of Dropbox's for a fault, and never for an empty folder", async () => {
    for (const body of ["<html>Sign in</html>", "", "null", "5", "{}", '{"entries":{}}', '{"entries":[],"has_more":true}']) {
      const { storage } = dropbox({ answer: (route) => (route === "list_folder" ? new Response(body) : null) });
      await failsAs(storage.list(), "unexpected", body);
    }
    const cut = () => new Response(new ReadableStream({ start: (stream) => stream.error(new TypeError("cut")) }));
    for (const work of ["list", "get"]) {
      const { storage } = dropbox({ answer: (route) => (route === "oauth2/token" ? null : cut()) });
      await failsAs(work === "list" ? storage.list() : storage.get("one"), "unreachable", work);
    }
  });

  it("write a file's path into a header that holds plain letters only", () => {
    const odd = { path: "/a\u0105\u00e9\u007f\ud83d\ude00 \"b\"" };
    const text = headerJson(odd);
    assert.match(text, /^[\x20-\x7e]+$/);
    assert.ok(text.includes("\\u0105\\u00e9\\u007f\\ud83d\\ude00"), text);
    assert.deepEqual(JSON.parse(text), odd);
  });

  it("wait for a large file as long as a slow line needs", async () => {
    const real = AbortSignal.timeout;
    /** @type {number[]} */
    const waits = [];
    AbortSignal.timeout = (ms) => {
      waits.push(ms);
      return real.call(AbortSignal, ms);
    };
    try {
      const { storage } = dropbox();
      await storage.put("one", new Uint8Array(64_000));
      await storage.get("one", 320_000);
      await storage.get("one");
      await storage.list();
    } finally {
      AbortSignal.timeout = real;
    }
    assert.deepEqual(waits, [60_000, 62_000, 70_000, 60_000 + 1024 * 1024, 60_000]);
  });
});

describe("what a refusal of Dropbox's is to the reader (D372)", () => {
  /** Every request to the folder. @param {ReturnType<typeof dropbox>["storage"]} storage */
  const works = (storage) => ({
    create_folder_v2: () => storage.prepare(),
    list_folder: () => storage.list(),
    download: () => storage.get("a"),
    upload: () => storage.put("a", bytes("x")),
    delete_v2: () => storage.remove("a"),
  });
  const ROUTES = /** @type {(keyof ReturnType<typeof works>)[]} */ (["create_folder_v2", "list_folder", "download", "upload", "delete_v2"]);

  it("is the same for every request, whichever way the answer says it", async () => {
    /** @type {[string, () => Response][]} */
    const refusals = [
      ["denied", () => tagged("invalid_access_token", { status: 401 })],
      ["denied", () => tagged("user_suspended", { status: 401 })],
      ["denied", () => refusal(401, "")],
      ["forbidden", () => tagged("missing_scope", { status: 401 })],
      ["forbidden", () => refusal(403, { error_summary: "no_permission/..", error: { ".tag": "no_permission" } })],
      ["forbidden", () => tagged("path/no_write_permission")],
      ["forbidden", () => tagged("path/access_restricted")],
      ["forbidden", () => tagged("path/upload_traffic_limit_reached")],
      ["full", () => tagged("path/insufficient_space")],
      ["full", () => tagged("path/insufficient_space", { upload: true })],
      ["full", () => refusal(409, { error_summary: "path/insufficient_space/..." })],
      ["full", () => refusal(409, { error: { ".tag": "path", reason: { ".tag": "insufficient_space" } } })],
      ["full", () => tagged("path/member_folder_insufficient_space")],
      ["full", () => tagged("path/team_folder_insufficient_space")],
      ["large", () => tagged("payload_too_large")],
      ["large", () => refusal(413, "<html>413</html>")],
      ["unexpected", () => refusal(400, 'Error in call to API function "files/upload"')],
      ["unexpected", () => tagged("path/conflict/file")],
      ["unexpected", () => tagged("path/not_folder")],
      ["unexpected", () => refusal(404, "")],
      ["unexpected", () => refusal(409, "[]")],
      ["unexpected", () => refusal(302, "", { Location: "https://elsewhere.example/" })],
    ];
    for (const [fault, answer] of refusals) {
      for (const route of ROUTES) {
        const { storage, waits, routes } = dropbox({ answer: (asked) => (asked === route ? answer() : null) });
        const what = `${route} ${answer.toString()}`;
        await assert.rejects(works(storage)[route](), (error) => {
          assert.ok(error instanceof StorageError, what);
          assert.equal(error.fault, fault, what);
          // For the console: the request and the status, and no word of the server's.
          assert.match(error.message, /^Cloud storage: \w+ \((?:create_folder|list_folder|download|upload|delete) \d{3}\)$/);
          return true;
        });
        assert.deepEqual([waits, routes()], [[], ["oauth2/token", route]], `asked again: ${what}`);
      }
    }
  });

  it("is no refusal when the folder is there already, or the file is not", async () => {
    const there = dropbox({ answer: (route) => (route === "create_folder_v2" ? refusal(409, { error_summary: "path/conflict/folder/.." }) : null) });
    await there.storage.prepare();
    for (const answer of [() => tagged("path_lookup/not_found"), () => refusal(409, { error_summary: "path_lookup/not_found/" }), () => refusal(409, { error: { ".tag": "path_lookup", path_lookup: { ".tag": "not_found" } } })]) {
      await dropbox({ answer: (route) => (route === "delete_v2" ? answer() : null) }).storage.remove("a");
    }
    for (const route of /** @type {const} */ (["list_folder", "download"])) {
      const { storage } = dropbox({ answer: (asked) => (asked === route ? refusal(409, { error_summary: "path/not_found/.." }) : null) });
      await failsAs(works(storage)[route](), "missing");
    }
  });

  it("is a dead network when there was no answer, and says nothing of why", async () => {
    for (const dead of ["oauth2/token", "list_folder"]) {
      const { storage } = dropbox({
        answer: (route) => {
          if (route === dead) throw new TypeError("NetworkError: secret detail");
          return null;
        },
      });
      await assert.rejects(storage.list(), (error) => error instanceof StorageError && error.fault === "unreachable" && !error.message.includes("secret"));
    }
  });

  it("has a sentence of its own when a server puts the request off", () => {
    assert.equal(faultSentence("busy", "webdav"), "The server is not taking requests at the moment. Try again in a few minutes.");
  });
});

describe("a Dropbox that is asked too much, or fails (D372)", () => {
  const busy = (/** @type {Record<string, string>} */ headers = {}, /** @type {object | string} */ body = "") => refusal(429, body, headers);

  /** A listing that is answered so many times by these before Dropbox itself does. @param {(() => Response)[]} answers */
  const after = (answers) => {
    const left = [...answers];
    return dropbox({ answer: (route) => (route === "list_folder" ? (left.shift()?.() ?? null) : null) });
  };

  it("is asked again after the time it names, and otherwise after a second", async () => {
    const reason = { ".tag": "too_many_requests" };
    const at = after([() => busy({ "Retry-After": "7" }), () => busy({}, { error_summary: "too_many_requests/..", error: { reason, retry_after: 4 } }), () => busy()]);
    assert.deepEqual((await at.storage.list()).files, []);
    assert.deepEqual(at.waits, [7000, 4000, 1000]);
    // As a refusal of the folder's own, with no 429.
    const writing = after([() => tagged("too_many_write_operations"), () => tagged("path/too_many_write_operations"), () => busy({ "Retry-After": "Thu, 31 Dec 2026 12:00:10 GMT" })]);
    await writing.storage.list();
    assert.deepEqual(writing.waits, [1000, 1000, 1000]);
  });

  it("is left alone after a few times, or when it asks for more than a reader waits", async () => {
    const at = after(Array(9).fill(() => busy({ "Retry-After": "30" })));
    await failsAs(at.storage.list(), "busy");
    assert.deepEqual([at.waits, at.routes().length], [[30_000, 30_000, 30_000], 5]);
    const long = after([() => busy({ "Retry-After": "31" })]);
    await failsAs(long.storage.list(), "busy");
    assert.deepEqual([long.waits, long.routes().length], [[], 2], "asked again before the time it named");
  });

  it("is asked once more after a failure of its own", async () => {
    for (const status of [500, 502, 503]) {
      const once = after([() => refusal(status, "")]);
      await once.storage.list();
      assert.deepEqual(once.waits, [1000]);
      const twice = after([() => refusal(status, "", { "Retry-After": "3" }), () => refusal(status, "")]);
      await failsAs(twice.storage.list(), "unexpected");
      assert.deepEqual([twice.waits, twice.routes().length], [[3000], 3]);
    }
    const later = after([() => refusal(503, "", { "Retry-After": "120" })]);
    await failsAs(later.storage.list(), "unexpected");
    assert.deepEqual(later.waits, []);
    // The one does not use up the other.
    const both = after([() => refusal(500, ""), () => busy(), () => busy(), () => busy()]);
    await both.storage.list();
    assert.equal(both.waits.length, 4);
  });

  it("waits no longer than until the reader's Stop", async () => {
    const real = globalThis.fetch;
    const at = dropboxServer({ how: { made: true, now: NOW }, answer: (route) => (route === "list_folder" ? busy({ "Retry-After": "30" }) : null) });
    /** @type {string[]} */
    const refused = [];
    globalThis.fetch = async (input, init) => {
      if (init?.signal?.aborted) {
        refused.push(String(input));
        throw new DOMException("stopped", "AbortError");
      }
      return at.fetcher(input, init);
    };
    try {
      const stop = new AbortController();
      const began = performance.now();
      setTimeout(() => stop.abort(), 20);
      await failsAs(storageOf({ kind: "dropbox", ...ACCOUNT }, stop.signal).list(), "unreachable");
      assert.ok(performance.now() - began < 5000, "the Stop waits for the server's time");
      assert.deepEqual([at.asked.map((one) => one.route), refused], [["oauth2/token", "list_folder"], [`${API}/2/files/list_folder`]]);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("is waited for by the clock, once, and not at all after the Stop", async () => {
    const began = performance.now();
    await cloudPause()(30);
    assert.ok(performance.now() - began >= 25);
    const stop = new AbortController();
    await cloudPause(stop.signal)(1);
    stop.abort();
    const again = performance.now();
    await cloudPause(stop.signal)(10_000);
    assert.ok(performance.now() - again < 1000);
  });
});

describe("the connection to Dropbox (D372)", () => {
  it("proves itself with a verifier that is new each time and is shown to Dropbox as a digest", async () => {
    const [one, two] = [newVerifier(), newVerifier()];
    assert.match(one, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(one, two);
    // The example of RFC 7636, appendix B.
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const address = await authorizeAddress(verifier);
    assert.equal(
      address,
      "https://www.dropbox.com/oauth2/authorize?client_id=testappkey00001&response_type=code&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&token_access_type=offline&scope=files.metadata.read%20files.content.read%20files.content.write",
    );
    assert.ok(!address.includes(verifier), "the proof itself is in the address");
  });

  it("is made with a code once, and only by the device that asked for it", async () => {
    const { fetcher, tokens, pause, asked } = dropbox();
    const verifier = newVerifier();
    const challenge = new URL(await authorizeAddress(verifier)).searchParams.get("code_challenge") ?? "";
    tokens.codes.set("code-1", challenge).set("code-2", challenge);
    assert.deepEqual(await accountOfCode(" code-1\n", verifier, fetcher, pause), { refreshToken: "refresh-2", accountId: ACCOUNT.accountId });
    const sent = new URLSearchParams(String(asked[0]?.init.body));
    assert.deepEqual([...sent.keys()].sort(), ["client_id", "code", "code_verifier", "grant_type"]);
    await failsAs(accountOfCode("code-1", verifier, fetcher, pause), "denied", "a code already used");
    await failsAs(accountOfCode("code-2", newVerifier(), fetcher, pause), "denied", "a code another device asked for");
    await dropboxStorage({ refreshToken: "refresh-2", accountId: "" }, fetcher, pause).list();
  });

  it("does not take an answer without a token for a connection", async () => {
    for (const body of ["", "<html></html>", "{}", '{"refresh_token":"r"}', '{"account_id":"a"}', '{"refresh_token":5,"account_id":"a"}', '{"refresh_token":"","account_id":"a"}']) {
      const { fetcher, pause } = dropbox({ answer: () => new Response(body) });
      await failsAs(accountOfCode("code", "v", fetcher, pause), "unexpected", body);
      const { storage } = dropbox({ answer: () => new Response(body) });
      await failsAs(storage.list(), "unexpected", body);
    }
  });

  it("signs in again when a long sending outlasts the token, and repeats the request once", async () => {
    const at = dropbox();
    await at.storage.list();
    at.tokens.access.set("access-1", "expired");
    await at.storage.put("one", bytes("text"));
    assert.deepEqual(at.routes(), ["oauth2/token", "list_folder", "upload", "oauth2/token", "upload"]);
    assert.deepEqual(at.files.get("one")?.content, bytes("text"));
    const never = dropbox({ answer: (route) => (route === "list_folder" ? tagged("expired_access_token", { status: 401 }) : null) });
    await failsAs(never.storage.list(), "denied");
    assert.deepEqual(never.routes(), ["oauth2/token", "list_folder", "oauth2/token", "list_folder"]);
  });

  it("is over when the reader took it back at Dropbox, and only then", async () => {
    const at = dropbox();
    at.tokens.refresh.clear();
    await failsAs(at.storage.list(), "denied");
    assert.deepEqual(at.routes(), ["oauth2/token"]);
    /** @type {[string, () => Response][]} */
    const others = [
      ["unexpected", () => refusal(400, { error: "invalid_client_id" })],
      ["unexpected", () => refusal(401, { error: "invalid_client" })],
      ["unexpected", () => refusal(400, "")],
      ["unexpected", () => refusal(500, "")],
      ["busy", () => refusal(429, "")],
    ];
    for (const [fault, answer] of others) {
      const { storage } = dropbox({ answer: (route) => (route === "oauth2/token" ? answer() : null) });
      await assert.rejects(storage.list(), (error) => error instanceof StorageError && error.fault === fault && /\(token \d{3}\)$/.test(error.message), answer.toString());
    }
  });

  it("is taken back at Dropbox, with what the device keeps, and once is enough", async () => {
    const at = dropbox();
    await revokeAccount(ACCOUNT, at.fetcher, at.pause);
    assert.equal(at.tokens.refresh.size, 0);
    assert.deepEqual(at.routes(), ["oauth2/token", "auth/token/revoke"]);
    await failsAs(at.storage.list(), "denied");
    await revokeAccount(ACCOUNT, at.fetcher, at.pause);
    const dead = async () => Promise.reject(new TypeError("no network"));
    await failsAs(revokeAccount(ACCOUNT, dead, at.pause), "unreachable");
    const failing = dropbox({ answer: (route) => (route === "auth/token/revoke" ? refusal(500, "") : null) });
    await failsAs(revokeAccount(ACCOUNT, failing.fetcher, failing.pause), "unexpected");
  });
});

describe("what a device keeps of a connection of either kind (D372)", () => {
  const KEY = new Uint8Array(32).fill(9);
  const server = { address: "https://dav.example.com/home/", user: "a", password: "p" };

  it("is a WebDAV server when it says no kind, as every row before Dropbox does", () => {
    const account = { kind: "webdav", ...server };
    assert.deepEqual(asConnection({ id: "copy", ...server, key: KEY }), { account, key: KEY });
    assert.deepEqual(asConnection({ id: "copy", ...account, key: KEY }), { account, key: KEY });
    assert.equal(asConnection({ id: "copy", ...server, kind: "another", key: KEY }), null);
    assert.equal(asConnection({ id: "copy", ...server, kind: null, key: KEY }), null);
  });

  it("is a Dropbox account only when it is whole", () => {
    const row = { id: "copy", kind: "dropbox", ...ACCOUNT, key: KEY };
    assert.deepEqual(asConnection(row), { account: { kind: "dropbox", ...ACCOUNT }, key: KEY });
    for (const broken of [{ refreshToken: undefined }, { refreshToken: "" }, { accountId: 5 }, { key: new Uint8Array(31) }]) {
      assert.equal(asConnection({ ...row, ...broken }), null, JSON.stringify(broken));
    }
    assert.equal(asAccount({ kind: "dropbox", ...server }), null, "a server's row passes for a Dropbox account");
  });

  it("is the same folder by its address, or by the account at Dropbox whatever its token", () => {
    const one = /** @type {const} */ ({ kind: "webdav", ...server });
    const two = /** @type {const} */ ({ kind: "dropbox", ...ACCOUNT });
    assert.ok(sameFolder(one, { ...one, password: "new" }));
    assert.ok(!sameFolder(one, { ...one, address: "https://dav.example.com/other/" }));
    assert.ok(sameFolder(two, { ...two, refreshToken: "refresh-2" }));
    assert.ok(!sameFolder(two, { ...two, accountId: "dbid:other" }));
    assert.ok(!sameFolder(one, two) && !sameFolder(two, one));
  });

  it("opens the right folder, and neither page chooses which", async () => {
    const real = globalThis.fetch;
    /** @type {[string, unknown][]} */
    const asked = [];
    globalThis.fetch = async (input, init) => {
      asked.push([String(input), init?.redirect]);
      return refusal(400, "");
    };
    try {
      await failsAs(storageOf({ kind: "webdav", ...server }).list(), "unexpected");
      await failsAs(storageOf({ kind: "dropbox", ...ACCOUNT }).list(), "unexpected");
    } finally {
      globalThis.fetch = real;
    }
    assert.deepEqual(asked, [[`${server.address}${FOLDER}/`, "manual"], [`${API}/oauth2/token`, "manual"]]);
    for (const page of ["src/reader/cloud-copy.js", "src/options/cloud-copy.js"]) {
      assert.doesNotMatch(source(page), /webdavStorage|dropboxStorage|cloudNetwork/, page);
      assert.match(source(page), /storageOf\(/, page);
    }
  });
});

describe("a package without a key of a Dropbox app (D372)", () => {
  /** @param {() => Promise<void> | void} work */
  const without = async (work) => {
    const key = DROPBOX_APP.key;
    DROPBOX_APP.key = "";
    try {
      await work();
    } finally {
      DROPBOX_APP.key = key;
    }
  };

  it("can ask nothing of Dropbox, and has no connection to it", () =>
    without(async () => {
      const { asked, fetcher } = dropboxServer();
      const pause = async () => {};
      const none = /no key of a Dropbox app/;
      assert.equal(dropboxOffered(), false);
      assert.throws(() => dropboxStorage(ACCOUNT, fetcher, pause), none);
      assert.throws(() => storageOf({ kind: "dropbox", ...ACCOUNT }), none);
      await assert.rejects(authorizeAddress(newVerifier()), none);
      await assert.rejects(accountOfCode("code", newVerifier(), fetcher, pause), none);
      await assert.rejects(revokeAccount(ACCOUNT, fetcher, pause), none);
      assert.deepEqual(asked, []);
      assert.equal(asConnection({ id: "copy", kind: "dropbox", ...ACCOUNT, key: new Uint8Array(32) }), null);
      assert.notEqual(asConnection({ id: "copy", address: "https://dav.example.com/", user: "a", password: "p", key: new Uint8Array(32) }), null);
    }));

  it("speaks of Dropbox nowhere, and one with a key does in all three texts", () => {
    for (const text of ["README.md", "PRIVACY.md", "docs/GUIDE.md"]) assert.equal(/dropbox/i.test(source(text)), PACKAGED_KEY !== "", text);
  });
});

describe("what the public texts say of Dropbox", () => {
  const [readme = "", privacy = "", guide = ""] = ["README.md", "PRIVACY.md", "docs/GUIDE.md"].map(source);

  it("names every address the extension asks, and the two pages that are only links", async () => {
    for (const host of [API, CONTENT]) assert.ok(privacy.includes(`\`${new URL(host).host}\``), host);
    const { host, pathname } = new URL(await authorizeAddress(newVerifier()));
    for (const page of [host + pathname, dropboxAppsLink().label]) {
      for (const text of [privacy, guide]) assert.ok(text.includes(`\`${page}\``), page);
    }
    assert.match(privacy, /re\/read does not load that page: Settings shows its address as a link, and you open it\./);
  });

  it("offers two choices and no advice, and does not hide what the publisher of an app is shown", () => {
    assert.doesNotMatch(privacy, /re\/read suggests none, and we neither/);
    assert.ok(privacy.includes("Settings offers these two choices and selects neither for you."));
    for (const text of [readme, privacy, guide]) assert.match(text, /how many accounts use (?:it|re\/read there) and how active it is/);
    for (const text of [readme, guide]) assert.ok(text.includes("how active it is, in totals without names."));
    assert.ok(privacy.includes("These are totals, without names or e-mail addresses, so we do not know who uses it."));
  });

  it("asks Dropbox for the files only, so the promise about the name and the address holds", async () => {
    assert.ok(privacy.includes("re/read does not ask Dropbox for your name or your e-mail address either."));
    const scopes = new URL(await authorizeAddress(newVerifier())).searchParams.get("scope")?.split(" ") ?? [];
    assert.ok(scopes.length > 0);
    for (const scope of scopes) assert.match(scope, /^files\./);
  });

  it("tells of the requests that are made to give the permission back", () => {
    assert.ok(privacy.includes("when you press **Disconnect**, when you press **Cancel** after Dropbox has accepted your code, and when you connect the device again, to the same Dropbox or to another place"));
    assert.match(readme, /\*\*Disconnect\*\* makes one more request to Dropbox/);
  });

  it("calls everything by the name it has in the settings, and the folder by its own", () => {
    for (const key of /** @type {const} */ (["options_cloud_kind", "options_cloud_kind_webdav", "options_cloud_dropbox_access", "options_cloud_dropbox_code", "options_cloud_setup", "options_cloud_connect"])) {
      assert.ok(guide.includes(`**${t(key)}**`), key);
    }
    assert.ok(guide.includes(`\`${DROPBOX_APP.folder}/${FOLDER}\``));
    assert.ok(guide.includes(`re/read is named \`${DROPBOX_APP.folder}\` there.`));
  });
});

describe("the hosts of a copy in the cloud (D372)", () => {
  it("are Dropbox's two and the server the reader typed, and the page to allow the connection is only a link", () => {
    /** @type {Map<string, string[]>} */
    const found = new Map();
    for (const file of readdirSync(new URL("../src/lib/cloud/", import.meta.url)).filter((name) => name.endsWith(".js"))) {
      const hosts = [...source(`src/lib/cloud/${file}`).matchAll(/https?:\/\/[\w.-]+/g)].map(([host]) => host);
      if (hosts.length > 0) found.set(file, hosts);
    }
    assert.deepEqual([...found], [["dropbox.js", [API, CONTENT, "https://www.dropbox.com"]]]);
    const code = source("src/lib/cloud/dropbox.js");
    assert.equal(code.split("AUTHORIZE").length, 3, "the page's address is used for more than the link");
    assert.doesNotMatch(code, /client_secret/);
  });

  it("are reached with nothing of the browser's own about the reader", async () => {
    const real = globalThis.fetch;
    /** @type {RequestInit[]} */
    const inits = [];
    globalThis.fetch = async (_input, init = {}) => {
      inits.push(init);
      return new Response("");
    };
    try {
      await cloudNetwork()(API, { credentials: "include", redirect: "follow" });
    } finally {
      globalThis.fetch = real;
    }
    assert.deepEqual([inits[0]?.credentials, inits[0]?.redirect], ["omit", "manual"]);
  });
});
