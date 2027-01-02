import assert from "node:assert/strict";
import { test } from "node:test";
import { appFetch, base64Of } from "../src/network.js";

const HERE = "https://localhost/reader/reader.html";

/** @param {(asked: any) => any} answer */
function side(answer) {
  /** @type {any[]} */
  const calls = [];
  const http = {
    request: async (/** @type {any} */ asked) => (calls.push(["request", asked]), answer(asked)),
    cancel: async (/** @type {any} */ asked) => void calls.push(["cancel", asked]),
    release: async (/** @type {any} */ asked) => void calls.push(["release", asked]),
  };
  const own = async (/** @type {any} */ url) => (calls.push(["own", String(url)]), new Response("the file"));
  return { calls, fetch: appFetch({ own, here: HERE, http, fileUrl: (path) => `https://localhost/_file_${path}` }) };
}

const answer = { status: 207, statusText: "Multi-Status", headers: { etag: "x" }, url: "https://dav.example/end", path: "/a" };

test("the app's own files never go through the native side", async () => {
  const { calls, fetch } = side(() => assert.fail("asked"));
  await fetch("../vendor/engine.wasm");
  await fetch("blob:https://localhost/1");
  assert.deepEqual(calls.map(([kind]) => kind), ["own", "own"]);
});

test("another host: method, headers, body and redirect go out; status, bytes and address come back", async () => {
  const { calls, fetch } = side(() => answer);
  const response = await fetch("https://dav.example/", {
    method: "propfind",
    headers: { Depth: "1" },
    body: new Uint8Array([1, 2, 3]),
    redirect: "manual",
  });
  const { id, ...asked } = calls[0][1];
  assert.equal(typeof id, "string");
  assert.deepEqual(asked, { url: "https://dav.example/", method: "PROPFIND", headers: { depth: "1" }, body: "AQID", follow: false });
  assert.equal(response.status, 207);
  assert.equal(response.headers.get("etag"), "x");
  assert.equal(response.url, "https://dav.example/end");
  assert.equal(await response.text(), "the file");
  assert.deepEqual(calls.at(-1), ["release", { path: "/a" }]);
});

test("a status without a body is not given one", async () => {
  const { fetch } = side(() => ({ ...answer, status: 204 }));
  assert.equal((await fetch("https://dav.example/")).body, null);
});

test("an abort cancels the request and is what the caller hears", async () => {
  const stop = new AbortController();
  const { calls, fetch } = side(() => new Promise((_resolve, reject) => setTimeout(() => reject(new Error("Canceled")), 5)));
  const asked = fetch("https://dav.example/", { signal: stop.signal });
  setTimeout(() => stop.abort(), 1);
  await assert.rejects(asked, { name: "AbortError" });
  assert.equal(calls.at(-1)[0], "cancel");
});

test("no answer is the failure fetch has for it", async () => {
  const { fetch } = side(() => Promise.reject(new Error("UnknownHostException")));
  await assert.rejects(fetch("https://dav.example/"), TypeError);
});

test("base64 in pieces is the base64 of the whole", () => {
  for (const size of [0, 1, 2, 3, 0x8000 * 3 - 1, 0x8000 * 3 + 1, 0x8000 * 7 + 5]) {
    const bytes = Uint8Array.from({ length: size }, (_, at) => at % 251);
    Object.defineProperty(bytes, "toBase64", { value: undefined });
    assert.equal(base64Of(bytes), Buffer.from(bytes).toString("base64"), `${size} bytes`);
  }
});
