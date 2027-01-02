import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { keysOf } from "../src/lib/cloud/key.js";
import { contentsOf, stateEntries } from "../src/lib/cloud/state.js";
import { Message, asRequest, fail, ok } from "../src/lib/protocol.js";
import { buildPhrase } from "../src/lib/store/phrase.js";
import { RemovedKind, articleIdentity, markIdentity, phraseIdentity, removalKey } from "../src/lib/store/removed.js";
import { openState, packed } from "../src/reader/cloud-contents.js";

/**
 * A deletion between three devices (D391). What one of them deleted reaches
 * the second in a copy that may have nothing else new in it, and has to hold
 * there against the older copy of the third, which still has the thing. The
 * reader's script runs only in a browser, so the functions that lay a copy
 * against the library are cut out by name and run here over stand-ins for
 * the databases.
 */

const fflate = await import(new URL("../vendor/fflate/browser.js", import.meta.url).href);
const SCRIPT = new URL("../src/reader/reader.js", import.meta.url);
const script = await readFile(SCRIPT, "utf8");
const KEY = new Uint8Array(32).fill(9);
const KEYS = await keysOf(KEY);
const DAY = 86_400_000;
const now = Date.now();

/** @param {string} name */
const cut = (name) => {
  const at = script.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
  assert.ok(at > 0, name);
  return script.slice(at + 1, script.indexOf("\n}\n", at) + 2);
};
const RUN = ["offerCloudCopy", "offerParts", "cloudNews", "keepDeletions", "removalsOf", "phraseRemovalsOf", "placesInSameText", "layBookMarks"].map(cut).join("\n");
/** What they use of the script's imports, out of the modules themselves. @type {Map<string, unknown>} */
const imported = new Map();
for (const [, names = "", path = ""] of script.matchAll(/^import \{([^}]*)\} from "([^"]+)";/gms)) {
  for (const one of names.split(",").map((name) => name.trim()).filter((name) => name.length > 0)) {
    const [from = "", as = from] = one.split(/\s+as\s+/);
    if (new RegExp(`\\b${as}\\b`).test(RUN)) imported.set(as, (await import(new URL(path, SCRIPT).href))[from]);
  }
}

/** @typedef {import("../src/lib/store/removed.js").Removal} Removal */
/** @typedef {import("../src/lib/cloud/state.js").Library} Library */

/** @param {string} url @param {string} title @returns {Library["articles"][number]} */
const article = (url, title) => ({ url, title, hostname: "a.example", savedAt: now - 9 * DAY, readAt: null, words: 100 });
const KEPT = article("https://a.example/kept", "Kept everywhere");
const DELETED = article("https://a.example/deleted", "Deleted on the phone");
/** @param {string} text */
const phrase = (text) => {
  const built = buildPhrase({ text, translations: ["x"], langFrom: "en", langTo: "pl", id: text, now: now - 9 * DAY });
  assert.ok(built.ok);
  return built.value;
};
const MARK = { segmentIndex: 0, color: "yellow", text: "a word of it", createdAt: now - 8 * DAY, start: { block: 0, offset: 0 }, end: { block: 0, offset: 12 } };

/** @param {Partial<Library>} more */
const copyOf = async (more) => {
  /** @type {Library} */
  const held = { app: "0", now: now - DAY / 2, device: "phone", articles: [KEPT], books: [], positions: new Map(), phrases: [], highlights: [], removed: [], ...more };
  const read = await openState(await packed(stateEntries(held, await contentsOf(KEYS, held)), fflate), fflate);
  assert.ok(read.ok);
  return read.copy;
};

/**
 * The device the copies come to: its rows, and what it was made to write.
 *
 * @param {{ articles?: Library["articles"], phrases?: Library["phrases"], answer?: unknown }} [here]
 */
function device({ articles = [KEPT], phrases = [], answer = ok({}) } = {}) {
  /** @type {{ documents: Removal[], phrases: Removal[], sent: unknown[] }} */
  const kept = { documents: [], phrases: [], sent: [] };
  /** Called with what a frame would show. @type {(offer: any) => void} */
  let shown = () => {};
  /** @type {Record<string, unknown>} */
  const own = {
    pendingImport: null,
    pendingBackup: null,
    importBusy: false,
    listArticles: async () => articles,
    listBooks: async () => [],
    allPositions: async () => new Map(),
    allMarksRows: async () => ({ marks: new Map(), notes: new Map(), noteMoments: new Map() }),
    allPhrases: async () => phrases,
    listRemoved: async () => kept.documents,
    listRemovedPhrases: async () => kept.phrases,
    heldHere: async () => ({}),
    recordRemoved: async (/** @type {Removal[]} */ rows) => void kept.documents.push(...rows),
    webext: () => ({
      runtime: {
        sendMessage: async (/** @type {unknown} */ message) => {
          kept.sent.push(message);
          // What the background would make of it, by the protocol's own reading.
          const asked = asRequest(message);
          assert.ok(asked !== null && asked.kind === Message.RESTORE_VOCABULARY);
          kept.phrases.push(...(asked.removed ?? []));
          return answer;
        },
      },
    }),
    transferStatus() {},
    renderImportOffer: () => shown(own["pendingBackup"]),
    importReadingProgress: { checked: false },
    // A turn of its own (D407) goes on to the writing at once: what it is given to write.
    runBackup: async () => {
      const [offer, box] = /** @type {any[]} */ ([own["pendingBackup"], own["importReadingProgress"]]);
      offer.cloud.settle({ end: "written", offer, box: box.checked });
    },
  };
  const scope = new Proxy(own, {
    has: (_, key) => typeof key === "string" && (key in own || imported.has(key)),
    get: (_, key) => (typeof key !== "string" ? undefined : key in own ? own[key] : imported.get(key)),
  });
  const { offerCloudCopy } = new Function("scope", `with (scope) { ${RUN}\n return { offerCloudCopy }; }`)(scope);
  /** The folder holds every text whole. @param {import("../src/reader/cloud-contents.js").CloudState} copy */
  const turn = (copy, stopped = false, own = false) => {
    const contents = new Map(
      [...copy.named.values()].flatMap(({ text }) => (text === null ? [] : [[text, { whole: true, files: [{ name: text, size: 100, modified: now }] }]])),
    );
    return { at: 1, count: 2, kind: "webdav", storage: null, key: KEY, standing: { begun: null, states: [], contents }, stopped: () => stopped, waiting() {}, working() {}, show() {}, own };
  };
  return {
    kept,
    own,
    /**
     * A turn nobody pressed a button for: how it ended, and what it was given to write.
     *
     * @param {import("../src/reader/cloud-contents.js").CloudState} copy
     * @returns {Promise<any>}
     */
    async unasked(copy) {
      shown = () => assert.fail("a frame comes up that nobody asked for");
      const ending = await offerCloudCopy(copy, turn(copy, false, true));
      own["pendingBackup"] = null;
      return ending;
    },
    /**
     * One device's turn: how it ended, or what the frame asks about.
     *
     * @param {import("../src/reader/cloud-contents.js").CloudState} copy
     * @param {{ stopped?: boolean }} [how]
     */
    async offered(copy, { stopped = false } = {}) {
      const frame = new Promise((resolve) => (shown = resolve));
      const first = await Promise.race([offerCloudCopy(copy, turn(copy, stopped)), frame]);
      own["pendingBackup"] = null;
      if ("end" in first) return first.end;
      const { cloud: { news }, progress } = first;
      return {
        documents: news.coming.map((/** @type {{ title: string }} */ { title }) => title),
        phrases: news.phrases.length,
        highlights: news.highlights,
        leaving: progress?.removing.length ?? 0,
      };
    },
  };
}

/** @param {string} kind @param {string} identity @returns {Promise<Removal>} */
const removal = async (kind, identity, at = now - DAY) => ({ key: await removalKey(kind, identity), kind, at });

describe("a deletion between three devices (D391)", () => {
  it("holds against the third one's older copy, though the copy that brought it had nothing else new", async () => {
    const gone = await removal(RemovedKind.ARTICLE, articleIdentity(DELETED.url));
    const phone = await copyOf({ removed: [gone] });
    const ereader = await copyOf({ device: "e-reader", now: now - 2 * DAY, articles: [KEPT, DELETED] });
    const mac = device();
    assert.equal(await mac.offered(phone), "nothing");
    assert.deepEqual(mac.kept.documents, [gone]);
    assert.equal(await mac.offered(ereader), "nothing", "the deleted document is offered as new");
    // The same copy without the one before it does bring the document.
    assert.deepEqual(await device().offered(ereader), { documents: [DELETED.title], phrases: 0, highlights: 0, leaving: 0 });
  });

  it("holds for a highlight and for a saved phrase the same way, each in its own store", async () => {
    const word = phrase("bank");
    const removed = [
      await removal(RemovedKind.MARK, markIdentity(articleIdentity(KEPT.url), MARK)),
      await removal(RemovedKind.PHRASE, phraseIdentity(word)),
    ];
    const highlights = /** @type {any} */ ([{ kind: "article", url: KEPT.url, title: KEPT.title, marks: [MARK] }]);
    const phone = await copyOf({ removed });
    const ereader = await copyOf({ device: "e-reader", now: now - 2 * DAY, phrases: [word], highlights });
    assert.deepEqual(await device().offered(ereader), { documents: [], phrases: 1, highlights: 1, leaving: 0 }, "the copy brings neither, so nothing is shown here");
    const mac = device();
    assert.equal(await mac.offered(phone), "nothing");
    assert.deepEqual([mac.kept.documents, mac.kept.phrases], [[removed[0]], [removed[1]]]);
    assert.deepEqual(mac.kept.sent, [{ kind: Message.RESTORE_VOCABULARY, rows: [], newer: true, removed: [removed[1]] }], "the message does more than keep the deletion");
    assert.equal(await mac.offered(ereader), "nothing");
  });

  it("writes nothing where a frame asks, where there is nothing to keep, and after Stop", async () => {
    const gone = await removal(RemovedKind.ARTICLE, articleIdentity(DELETED.url));
    // The document is here: its deletion is news, and waits for the press.
    const holding = device({ articles: [KEPT, DELETED] });
    assert.deepEqual(await holding.offered(await copyOf({ removed: [gone] })), { documents: [], phrases: 0, highlights: 0, leaving: 1 });
    // Another document is news: the deletions wait for the same press.
    const asked = device();
    assert.deepEqual(await asked.offered(await copyOf({ articles: [KEPT, article("https://a.example/new", "New")], removed: [gone] })), { documents: ["New"], phrases: 0, highlights: 0, leaving: 0 });
    // Used here after it was deleted there: it stays, and its deletion is not kept.
    const used = device({ articles: [KEPT, { ...DELETED, savedAt: now - DAY / 4 }] });
    assert.equal(await used.offered(await copyOf({ removed: [gone] })), "nothing");
    const plain = device();
    assert.equal(await plain.offered(await copyOf({})), "nothing");
    const stopped = device();
    assert.equal(await stopped.offered(await copyOf({ removed: [gone] }), { stopped: true }), "cancelled");
    for (const { kept } of [holding, asked, used, plain, stopped]) assert.deepEqual([kept.documents, kept.phrases, kept.sent], [[], [], []]);
  });

  it("is written once, and a store that refuses it is not passed over in silence", async () => {
    const copy = await copyOf({ removed: [await removal(RemovedKind.PHRASE, phraseIdentity(phrase("bank")))] });
    const mac = device();
    assert.equal(await mac.offered(copy), "nothing");
    assert.equal(await mac.offered(copy), "nothing");
    assert.equal(mac.kept.sent.length, 1, "every download writes it again");
    await assert.rejects(device({ answer: fail("internal") }).offered(copy), /were not kept: internal/);
  });
});

describe("a download that nobody asked for (D407)", () => {
  it("writes what is new with no frame, as with the frame's box ticked", async () => {
    const mac = device();
    const ending = await mac.unasked(await copyOf({ articles: [KEPT, article("https://a.example/new", "New")] }));
    assert.deepEqual([ending.end, ending.box], ["written", true]);
    assert.deepEqual(ending.offer.cloud.news.coming.map((/** @type {{ title: string }} */ { title }) => title), ["New"]);
    assert.deepEqual(ending.offer.cloud.waiting, []);
  });

  it("deletes nothing that is here, says what waits, and does not remember it as deleted", async () => {
    const word = phrase("bank");
    const gone = await removal(RemovedKind.ARTICLE, articleIdentity(DELETED.url));
    const word_ = await removal(RemovedKind.PHRASE, phraseIdentity(word));
    const elsewhere = await removal(RemovedKind.ARTICLE, articleIdentity("https://a.example/never-here"));
    const mac = device({ articles: [KEPT, DELETED], phrases: [word] });
    const ending = await mac.unasked(await copyOf({ removed: [gone, word_, elsewhere] }));
    assert.deepEqual([ending.end, [...ending.waiting].sort()], ["nothing", [gone.key, word_.key].sort()]);
    // What is not here anyway is kept, as after any copy with nothing new (D391).
    assert.deepEqual([mac.kept.documents, mac.kept.phrases], [[elsewhere], []]);
    // And the press still asks about both.
    const asked = await mac.offered(await copyOf({ removed: [gone, word_, elsewhere] }));
    assert.equal(/** @type {any} */ (asked).leaving, 1);
  });

  it("adds what is new beside a deletion that waits, and hands the writing no deletion", async () => {
    const gone = await removal(RemovedKind.ARTICLE, articleIdentity(DELETED.url));
    const mac = device({ articles: [KEPT, DELETED] });
    const { end, offer } = await mac.unasked(await copyOf({ articles: [KEPT, article("https://a.example/new", "New")], removed: [gone] }));
    assert.equal(end, "written");
    assert.deepEqual([offer.progress.removing, offer.progress.removingMarks, offer.progress.removingPhrases, offer.cloud.waiting], [[], [], [], [gone.key]]);
    assert.deepEqual(mac.kept.documents, []);
  });

  it("gives way to a file whose frame stands in the list", async () => {
    const mac = device();
    mac.own["pendingImport"] = {};
    assert.equal((await mac.unasked(await copyOf({ articles: [KEPT, article("https://a.example/new", "New")] }))).end, "gone");
  });
});
