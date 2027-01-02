import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext } from "../src/context.js";
import { createHub } from "../src/hub.js";
import { localeFor, messagesOf, plainCatalogue } from "../src/messages.js";

/** A store in memory. @returns {import("../src/hub.js").Store} */
function memory() {
  const held = new Map();
  return {
    read: async (keys) =>
      Object.fromEntries((keys ?? [...held.keys()]).filter((key) => held.has(key)).map((key) => [key, held.get(key)])),
    write: async (items, gone) => {
      gone.forEach((key) => held.delete(key));
      Object.entries(items).forEach(([key, value]) => held.set(key, value));
    },
  };
}

/** @param {ReturnType<typeof createHub>} hub @param {string} url */
function page(hub, url, background = false) {
  const made = createContext({
    hub,
    manifest: { version: "1" },
    root: "https://localhost/",
    os: "android",
    url,
    background,
    copy: (value) => (value === undefined ? undefined : structuredClone(value)),
    getMessage: (key) => key,
    tabs: {},
    shownUrl: () => "https://localhost/reader/reader.html",
  });
  hub.join(made.context);
  return made;
}

const fresh = (wait = 50) => createHub({ stores: { local: memory(), session: memory() }, wait });

test("a message waits for the background and comes back with its answer", async () => {
  const hub = fresh(1000);
  const reader = page(hub, "reader");
  const asked = reader.browser.runtime.sendMessage({ kind: "hello" });
  const background = page(hub, "background", true);
  background.browser.runtime.onMessage.addListener((message, sender, respond) => {
    setTimeout(() => respond({ ok: true, heard: message.kind, tab: sender.tab.id }), 5);
    return true;
  });
  hub.backgroundReady();
  assert.deepEqual(await asked, { ok: true, heard: "hello", tab: 1 });
});

test("a document never hears its own message, and nobody at all is an error", async () => {
  const hub = fresh(5);
  const reader = page(hub, "reader");
  reader.browser.runtime.onMessage.addListener(() => assert.fail("heard itself"));
  await assert.rejects(reader.browser.runtime.sendMessage({}), /Receiving end does not exist/);
});

test("listeners that answer nothing leave the sender with nothing, not waiting", async () => {
  const hub = fresh();
  page(hub, "background", true).browser.runtime.onMessage.addListener(() => false);
  hub.backgroundReady();
  assert.equal(await page(hub, "reader").browser.runtime.sendMessage({}), undefined);
});

test("storage tells every document what changed, and says nothing when nothing did", async () => {
  const hub = fresh();
  const [reader, settings] = [page(hub, "reader"), page(hub, "options")];
  /** @type {unknown[]} */
  const told = [];
  settings.browser.storage.onChanged.addListener((changes, area) => told.push([area, changes]));
  await reader.browser.storage.local.set({ a: { n: 1 } });
  await reader.browser.storage.local.set({ a: { n: 1 } });
  await Promise.all([reader.browser.storage.local.set({ a: 2 }), reader.browser.storage.local.set({ a: 3 })]);
  await reader.browser.storage.local.remove(["a", "never"]);
  assert.deepEqual(told, [
    ["local", { a: { newValue: { n: 1 } } }],
    ["local", { a: { oldValue: { n: 1 }, newValue: 2 } }],
    ["local", { a: { oldValue: 2, newValue: 3 } }],
    ["local", { a: { oldValue: 3 } }],
  ]);
});

test("storage.get takes one key, several, defaults and everything", async () => {
  const { storage } = page(fresh(), "reader").browser;
  await storage.local.set({ a: 1, b: 2 });
  assert.deepEqual(await storage.local.get("a"), { a: 1 });
  assert.deepEqual(await storage.local.get(["a", "c"]), { a: 1 });
  assert.deepEqual(await storage.local.get({ a: 0, c: 9 }), { a: 1, c: 9 });
  assert.deepEqual(await storage.local.get(null), { a: 1, b: 2 });
  await storage.local.clear();
  assert.deepEqual(await storage.local.get(null), {});
  assert.deepEqual(await storage.session.get(null), {});
});

test("what a document was given is its own, whatever the giver does with it later", async () => {
  const hub = fresh();
  const reader = page(hub, "reader");
  const given = { list: [1] };
  const kept = reader.browser.storage.local.set({ given });
  given.list.push(2);
  await kept;
  const read = await reader.browser.storage.local.get("given");
  read["given"].list.push(3);
  assert.deepEqual(await reader.browser.storage.local.get("given"), { given: { list: [1] } });
});

test("the toolbar button nobody has can be painted all the same", async () => {
  await page(fresh(), "reader").browser.action.setIcon();
});

test("a document that left is told nothing more", async () => {
  const hub = fresh();
  const [reader, settings] = [page(hub, "reader"), page(hub, "options")];
  settings.browser.storage.onChanged.addListener(() => assert.fail("still told"));
  hub.leave(settings.context);
  await reader.browser.storage.local.set({ a: 1 });
});

test("messages: placeholders, a literal dollar, a missing key, the locale", () => {
  const catalogues = {
    en: plainCatalogue({
      pair: { message: "$FROM$ to $to$", placeholders: { from: { content: "$1" }, to: { content: "$2" } } },
      price: { message: "$$5" },
      only: { message: "here" },
    }),
    pl: { pair: "$1 → $2" },
  };
  const polish = messagesOf(catalogues, localeFor(["sv-SE", "pl-PL", "en"], ["en", "pl"]));
  assert.equal(polish("pair", ["en", "pl"]), "en → pl");
  assert.equal(polish("only"), "here");
  assert.equal(polish("none"), "");
  assert.equal(messagesOf(catalogues, "en")("pair", ["a", "$2"]), "a to $2");
  assert.equal(messagesOf(catalogues, "en")("price"), "$5");
  assert.equal(localeFor(["sv"], ["en", "pl"]), "en");
});
