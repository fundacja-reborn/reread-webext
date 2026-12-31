import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, describe, it } from "node:test";

import { CONFIG_KEY, readConfig } from "../src/lib/config.js";
import { Message, asRequest } from "../src/lib/protocol.js";
import { MIRROR_KEY } from "../src/lib/store/mirror.js";
import { pairChoicesFor, shownPairFor } from "../src/vocab/list-view.js";
import { fakeIndexedDB } from "./fake-indexeddb.js";
import { bodyOf } from "./openings.js";

/**
 * The phrases of a pair the settings do not name (D366). A new device takes
 * a backup - without its settings, or before any pair is chosen - and its
 * phrases page shows them; what is pressed on a row there has to reach that
 * row. The road is run whole: the message through `asRequest`, the real
 * background module, the real store over a database in memory.
 */

/** @type {Record<string, unknown>} */
let stored = {};
const area = {
  get: async () => structuredClone(stored),
  set: async (/** @type {object} */ items) => void Object.assign(stored, structuredClone(items)),
  remove: async (/** @type {string | string[]} */ keys) => {
    for (const key of [keys].flat()) delete stored[key];
  },
};
const globals = /** @type {any} */ (globalThis);
globals.indexedDB = fakeIndexedDB();
globals.browser = {
  runtime: { id: "test", getManifest: () => ({ version: "1" }) },
  storage: {
    local: area,
    session: { get: async () => ({}), set: async () => undefined },
    onChanged: { addListener() {}, removeListener() {} },
  },
};
const background = await import("../src/background/vocabulary.js");
const store = await import("../src/lib/store/vocab.js");

const EN = { langFrom: "en", langTo: "pl" };
const DE = { langFrom: "de", langTo: "pl" };

/**
 * A message as it travels: over the wire, then to the door the router has
 * for it.
 *
 * @param {Record<string, unknown>} message
 * @returns {Promise<any>}
 */
async function send(message) {
  const request = asRequest(structuredClone(message));
  assert.ok(request !== null, `refused: ${JSON.stringify(message)}`);
  switch (request.kind) {
    case Message.SAVE_PHRASE:
      return await background.savePhrase(request);
    case Message.FORGET_PHRASE:
      return await background.forgetPhrase(request);
    case Message.UNLEARN_PHRASE:
      return await background.unlearnPhrase(request);
    case Message.DELETE_PHRASE:
      return await background.deletePhrase(request);
    case Message.DELETE_LEARNED:
      return await background.deleteLearned(request);
    case Message.RESTORE_VOCABULARY:
      return await background.restoreFromBackup(request);
    default:
      throw new Error(request.kind);
  }
}

/** @param {{ langFrom: string, langTo: string }} pair @returns {Promise<Record<string, string>>} each phrase with its meanings, "+" for one that is learned */
async function held(pair) {
  const rows = await store.listPhrases(pair);
  return Object.fromEntries(rows.map((row) => [row.phrase, `${row.learnedAt === undefined ? "" : "+"}${row.translations.join("; ")}`]));
}

/** @param {{ langFrom: string, langTo: string } | null} pair */
function choose(pair) {
  if (pair === null) delete stored[CONFIG_KEY];
  else stored[CONFIG_KEY] = { sourceLang: pair.langFrom, targetLang: pair.langTo };
}

const row = (/** @type {object} */ pair, /** @type {string} */ text, /** @type {string} */ meaning, rest = {}) => ({ ...pair, text, translations: [meaning], createdAt: 1000, ...rest });

beforeEach(async () => {
  stored = {};
  globals.indexedDB = fakeIndexedDB();
  // What an import of a backup without its settings sends: the phrases of
  // every pair, and nothing about which one is read.
  await send({
    kind: Message.RESTORE_VOCABULARY,
    rows: [
      row(EN, "bank", "brzeg", { context: "The bank was steep." }),
      row(EN, "castle", "zamek"),
      row(EN, "moat", "fosa", { learnedAt: 2000 }),
      row(DE, "bank", "ławka"),
      row(DE, "Burg", "gród", { learnedAt: 2000 }),
    ],
  });
});

describe("phrases on a device with no pair chosen", () => {
  it("are shown after an import that left the settings alone: the pair that holds the most", async () => {
    const config = await readConfig();
    assert.deepEqual([config.sourceLang, config.targetLang], [null, null], "the import chose a pair for the reader");
    const choices = pairChoicesFor(config, await store.listPairs());
    assert.deepEqual(Object.fromEntries(choices.map(({ pair, count }) => [pair, count])), { enpl: 3, depl: 2 });
    assert.equal(shownPairFor(config, choices)?.pair, "enpl");
  });

  it("are marked known, put back, edited and deleted in the pair the page names, and in no other", async () => {
    const german = await held(DE);
    assert.deepEqual(await send({ kind: Message.FORGET_PHRASE, text: "bank", ...EN }), { ok: true, value: null });
    assert.deepEqual(await held(EN), { bank: "+brzeg", castle: "zamek", moat: "+fosa" });
    await send({ kind: Message.UNLEARN_PHRASE, text: "bank", ...EN });
    assert.deepEqual(await held(EN), { bank: "brzeg", castle: "zamek", moat: "+fosa" });
    assert.deepEqual(await send({ kind: Message.SAVE_PHRASE, text: "bank", translations: ["skarpa", "brzeg"], ...EN }), { ok: true, value: null });
    assert.deepEqual(await held(EN), { bank: "skarpa; brzeg", castle: "zamek", moat: "+fosa" });
    assert.equal((await store.getPhrase({ ...EN, normalized: "bank" }))?.context, "The bank was steep.");
    assert.deepEqual(await store.listRemovedPhrases(), []);
    await send({ kind: Message.DELETE_PHRASE, text: "castle", remember: true, ...EN });
    assert.deepEqual(await held(EN), { bank: "skarpa; brzeg", moat: "+fosa" });
    assert.equal((await store.listRemovedPhrases()).length, 1, "the deletion is not remembered for the other devices");
    assert.deepEqual(await send({ kind: Message.DELETE_LEARNED, ...EN }), { ok: true, value: { deleted: 1 } });
    assert.deepEqual(await held(EN), { bank: "skarpa; brzeg" });
    assert.deepEqual(await held(DE), german);
    assert.equal(stored[CONFIG_KEY], undefined, "a press on a row chose a pair for the reader");
  });

  it("are left alone by a message that names no pair, as before", async () => {
    const before = [await held(EN), await held(DE)];
    for (const kind of [Message.FORGET_PHRASE, Message.UNLEARN_PHRASE, Message.DELETE_PHRASE]) {
      assert.deepEqual(await send({ kind, text: "bank" }), { ok: true, value: null });
    }
    assert.deepEqual(await send({ kind: Message.DELETE_LEARNED }), { ok: true, value: { deleted: 0 } });
    assert.deepEqual(await send({ kind: Message.SAVE_PHRASE, text: "bank", translations: ["x"] }), { ok: false, code: "model_missing" });
    assert.deepEqual([await held(EN), await held(DE)], before);
  });
});

describe("phrases of another pair than the chosen one", () => {
  it("are what a named pair acts on, while the mirror stays with the chosen one", async () => {
    choose(DE);
    await send({ kind: Message.FORGET_PHRASE, text: "bank", ...EN });
    await send({ kind: Message.SAVE_PHRASE, text: "castle", translations: ["zamczysko"], ...EN });
    assert.deepEqual(await send({ kind: Message.DELETE_LEARNED, ...EN }), { ok: true, value: { deleted: 2 } });
    assert.deepEqual(await held(EN), { castle: "zamczysko" });
    assert.deepEqual(await held(DE), { bank: "ławka", Burg: "+gród" });
    const mirror = /** @type {{ from: string, to: string }} */ (stored[MIRROR_KEY]);
    assert.deepEqual([mirror.from, mirror.to], ["de", "pl"]);
  });

  it("are out of reach of a message that names none: a bubble acts on the chosen pair", async () => {
    const english = await held(EN);
    choose(DE);
    await send({ kind: Message.FORGET_PHRASE, text: "bank" });
    await send({ kind: Message.SAVE_PHRASE, text: "Tor", translations: ["brama"] });
    assert.deepEqual(await held(DE), { bank: "+ławka", Burg: "+gród", Tor: "brama" });
    assert.deepEqual(await send({ kind: Message.DELETE_LEARNED }), { ok: true, value: { deleted: 2 } });
    assert.deepEqual(await held(DE), { Tor: "brama" });
    assert.deepEqual(await held(EN), english);
  });
});

describe("the phrases page (D366)", () => {
  const page = readFile(new URL("../src/vocab/vocab.js", import.meta.url), "utf8");

  it("names the pair of the row in every act on it, and the pair shown for the whole shelf", async () => {
    const script = await page;
    assert.match(script, /function pairOf\(\{ langFrom, langTo \}\) \{\s*return \{ langFrom, langTo \};/);
    for (const act of ["forget", "returnToLearning", "deleteOne", "saveEdit"]) {
      assert.match(bodyOf(script, act), /text: phrase\.phrase,[^}]*\.\.\.pairOf\(phrase\) \}/, `${act} does not say which pair it is about`);
    }
    assert.match(bodyOf(script, "deleteAllLearned"), /\{ kind: Message\.DELETE_LEARNED, langFrom: shownPair\.from, langTo: shownPair\.to \}/);
  });

  it("lists, sorts and exports the pair shown, stands the select on it, and offers it to a file that names none", async () => {
    const script = await page;
    const reload = bodyOf(script, "reload");
    assert.match(reload, /const pair = shownPairFor\(fresh, offered, shownPair\);\s*const list = pair === null \? \[\] : await listPhrases\(\{ langFrom: pair\.from, langTo: pair\.to \}\);/);
    assert.match(reload, /if \(pair\?\.pair !== shownPair\?\.pair\) \{[\s\S]*?page = 1;\s*\}\s*shownPair = pair;/, "page 7 of one pair is page 7 of another");
    assert.match(bodyOf(script, "renderPair"), /option\.selected = choice\.pair === shownPair\?\.pair;/);
    assert.match(bodyOf(script, "renderList"), /ordered\(rows, order, shownPair\?\.from \?\? "", segment\)/);
    assert.match(bodyOf(script, "exportPhrases"), /if \(shownPair === null\) return;\s*const pair = \{ langFrom: shownPair\.from, langTo: shownPair\.to \};/);
    assert.match(bodyOf(script, "renderImportPair"), /: shownPair\?\.pair;/);
  });

  it("writes the pair only where the reader chooses one: in the select, and for an import of a file", async () => {
    const script = await page;
    assert.equal(script.split("writeConfig({ sourceLang:").length - 1, 2);
    assert.match(script, /pairSelect\?\.addEventListener\("change", \(\) => \{[\s\S]{0,400}?writeConfig\(\{ sourceLang: choice\.from, targetLang: choice\.to \}\);/);
    assert.match(bodyOf(script, "runImport"), /writeConfig\(\{ sourceLang: choice\.from, targetLang: choice\.to \}\)/);
  });

  it("does not read the list again for a change of the settings that chose no other pair", async () => {
    const script = await page;
    const heard = script.slice(script.indexOf("if (changes[CONFIG_KEY] === undefined) return;"));
    assert.match(heard, /const chosen = chosenPair\(fresh\);[\s\S]*?if \(chosen !== null && `\$\{chosen\.from\}\$\{chosen\.to\}` !== shownPair\?\.pair\) void reload\(\);/);
    assert.match(bodyOf(script, "adoptConfig"), /if \(addFold !== null\) addFold\.hidden = chosenPair\(fresh\) === null;/, "a pair chosen elsewhere, the one shown, leaves the fold hidden");
  });
});
