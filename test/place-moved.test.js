import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { keysOf } from "../src/lib/cloud/key.js";
import { contentsOf, stateEntries } from "../src/lib/cloud/state.js";
import { asPosition, openedAgain, placeMovedAt, positionRecord, samePlace, withMove } from "../src/lib/reader/position.js";
import { fromArticlesFile, toArticlesFile } from "../src/lib/store/articles-file.js";
import { fromBooksIndex, toBooksIndex } from "../src/lib/store/books-file.js";
import { asCopiedPosition, positionRow } from "../src/lib/store/library-backup.js";
import { fromProgressFile, progressPlan, toProgressFile } from "../src/lib/store/progress-file.js";
import * as removedRows from "../src/lib/store/removed.js";
import { openState, packed } from "../src/reader/cloud-contents.js";
import { bringsAnything } from "../src/reader/cloud-receive.js";
import { articleEntry, bookEntry } from "../src/reader/list-view.js";

/**
 * When the place itself last moved (D368): what tells a document the reader
 * read on in from one they only opened, between two devices and against a
 * deletion - and the import's frame, which names the documents (D369).
 */

const fflate = await import(new URL("../vendor/fflate/browser.js", import.meta.url).href);
const KEYS = await keysOf(new Uint8Array(32).fill(7));
/** @param {string} path */
const source = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const reader = await source("src/reader/reader.js");

/** @typedef {import("../src/lib/reader/position.js").ReadingPosition} ReadingPosition */

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;
const URL_A = "https://www.example.com/a";

/**
 * @param {number} block
 * @param {number} updatedAt
 * @param {Partial<ReadingPosition>} [more]
 * @returns {ReadingPosition}
 */
const at = (block, updatedAt, more = {}) => ({ docId: URL_A, segmentIndex: 0, blockIndex: block, updatedAt, percent: block, offset: 0, ...more });

describe("the moment a place moved (D368)", () => {
  it("is the row's own, and the row's clock where it has none - zero is a document only opened", () => {
    assert.equal(placeMovedAt({ updatedAt: 9 }), 9);
    assert.equal(placeMovedAt({ updatedAt: 9, movedAt: 4 }), 4);
    assert.equal(placeMovedAt({ updatedAt: 9, movedAt: 0 }), 0);
  });

  it("is now when the reader moved to another place, and stays for everything else", () => {
    const stood = at(20, 100, { movedAt: 40 });
    assert.equal(withMove(at(30, 500), stood, true).movedAt, 500);
    assert.equal(withMove(at(20, 500), stood, true).movedAt, 40, "a scroll back to the same line is a move");
    assert.equal(withMove(at(30, 500), stood, false).movedAt, 40, "a place measured anew is a move");
    // The place itself is always the measured one, and so is the clock.
    assert.deepEqual(withMove(at(30, 500), stood, false), at(30, 500, { movedAt: 40 }));
  });

  it("takes over a row from before the field with the date that row was weighed by", () => {
    assert.equal(withMove(at(20, 500), at(20, 100), false).movedAt, 100);
    assert.equal(withMove(at(30, 500), at(20, 100), true).movedAt, 500);
  });

  it("is none for a document opened for the first time and not moved in, and one for a move, wherever it ended", () => {
    assert.equal(withMove(at(0, 500), null, false).movedAt, 0);
    assert.equal(withMove(at(0, 500), null, true).movedAt, 500);
    assert.equal(withMove(at(0, 500), at(0, 100, { docId: "https://other.example/", movedAt: 90 }), false).movedAt, 0, "another document's row is taken for this one's");
  });

  it("knows a place by its line, and by its block and percent only where no line is known", () => {
    assert.ok(samePlace(at(3, 1), at(3, 2, { percent: 70 })), "the percent of another window makes another place");
    assert.ok(!samePlace(at(3, 1), at(3, 1, { offset: 9 })));
    assert.ok(!samePlace(at(3, 1), at(3, 1, { segmentIndex: 1 })));
    assert.ok(!samePlace(at(3, 1), at(4, 1)));
    const { offset: _, ...bare } = at(3, 1);
    assert.ok(samePlace(bare, { ...bare }));
    assert.ok(!samePlace(bare, { ...bare, percent: 70 }));
    assert.ok(!samePlace(bare, at(3, 1)));
  });

  it("does not move when a page is opened again from its site", () => {
    assert.deepEqual(openedAgain(at(20, 100, { movedAt: 40 }), URL_A, 500), at(20, 500, { movedAt: 40 }));
    assert.equal(openedAgain(null, URL_A, 500)?.movedAt, 0);
  });

  it("is read out of a row when it is a moment, and a broken one costs only itself", () => {
    for (const movedAt of [0, 40]) assert.deepEqual(asPosition(at(3, 9, { movedAt })), at(3, 9, { movedAt }));
    for (const broken of [-1, NaN, Infinity, "40", null]) assert.deepEqual(asPosition({ ...at(3, 9), movedAt: broken }), at(3, 9));
  });
});

/** @param {object} [more] */
const article = (more = {}) => /** @type {any} */ ({ url: URL_A, title: "Meditations", hostname: "www.example.com", savedAt: 5, readAt: null, words: 100, dir: null, lang: "en", content: "<p>x</p>", ...more });
/** @param {string} id @param {object} [more] */
const book = (id, more = {}) => /** @type {any} */ ({ id, title: "Meditations", author: "Marcus Aurelius", lang: "en", addedAt: 7, readAt: null, segmentCount: 2, totalChars: 900, cut: 2, toc: [], ...more });

/**
 * One device: its documents, where the reader stopped in each, and what
 * they deleted.
 *
 * @typedef {{ articles?: any[], books?: any[], positions?: ReadingPosition[], removed?: import("../src/lib/store/removed.js").Removal[] }} Device
 */

/** @param {ReadingPosition[]} rows */
const byDoc = (rows) => new Map(rows.map((row) => [row.docId, row]));

/** The two roads between devices: a backup's files, and the state a server keeps. */
const ROADS = {
  "a file": async (/** @type {Device} */ { articles = [], books = [], positions = [], removed = [] }) => ({
    articles: fromArticlesFile(toArticlesFile(articles, new Map(), byDoc(positions))).articles,
    books: fromProgressFile(toProgressFile(books, byDoc(positions))).books,
    filed: fromBooksIndex(toBooksIndex(books.map((meta) => ({ meta, position: byDoc(positions).get(meta.id), pictures: [] })))).books,
    removed: removedRows.fromRemovedFile(removedRows.toRemovedFile(removed)).removed,
  }),
  "the server": async (/** @type {Device} */ { articles = [], books = [], positions = [], removed = [] }) => {
    const rows = articles.map(({ content, dir, lang, ...row }) => (void content, void dir, void lang, row));
    const held = { app: "0.6", now: NOW, device: "mac", articles: rows, books, positions: byDoc(positions), phrases: [], highlights: [], removed };
    const read = await openState(await packed(stateEntries(held, await contentsOf(KEYS, held)), fflate), fflate);
    assert.ok(read.ok);
    const { copy } = read;
    return { articles: copy.articles.articles, books: copy.progress?.books ?? [], filed: copy.books.books, removed: copy.removed?.removed ?? [] };
  },
};

/**
 * What an import takes here of the other device's places.
 *
 * @param {Awaited<ReturnType<typeof ROADS["a file"]>>} came
 * @param {Device} here
 */
const placesTaken = (came, { articles = [], books = [], positions = [] }) => {
  const plan = progressPlan({ articles: came.articles, books: came.books }, { articles, books, positions: byDoc(positions) }, NOW);
  return [...plan.articlePlaces.map(({ position }) => position), ...plan.bookPlaces];
};

/**
 * `removalsOf` out of the page itself, over the stores of one device.
 *
 * @param {Awaited<ReturnType<typeof ROADS["a file"]>>} came
 * @param {Device} here
 */
async function removalsHere(came, { articles = [], books = [], positions = [], removed = [] }) {
  const from = reader.indexOf("async function removalsOf(");
  const body = reader.slice(from, reader.indexOf("\n}\n", from) + 2);
  const given = {
    ...removedRows,
    placeMovedAt,
    articleEntry,
    bookEntry,
    listRemoved: async () => removed,
    listArticles: async () => articles,
    listBooks: async () => books,
    allPositions: async () => byDoc(positions),
    allMarksRows: async () => ({ marks: new Map(), noteMoments: new Map() }),
    Date: { now: () => NOW },
  };
  const run = new Function(...Object.keys(given), `return ${body.trim()}`)(...Object.values(given));
  const plan = await run({ removed: came.removed, articles: came.articles, books: came.filed, highlights: [] });
  assert.ok(plan !== null);
  /** @param {any[]} docs */
  const named = (docs) => docs.map(({ docId, kind, title, hostname }) => ({ docId, kind, title, hostname }));
  return { deleted: named(plan.documents), staying: named(plan.staying) };
}

for (const [road, carry] of Object.entries(ROADS)) {
  describe(`two devices, over ${road} (D368)`, () => {
    // Read to 60% there an hour ago; here at 20% since the day before.
    const there = at(60, NOW - HOUR, { movedAt: NOW - HOUR });
    const here = at(20, NOW - 24 * HOUR, { movedAt: NOW - 24 * HOUR });

    it("takes the place read on to there, though the document was opened here since", async () => {
      const came = await carry({ articles: [article()], positions: [there] });
      const opened = withMove(at(20, NOW - 60_000), here, false);
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [opened] }), [
        // In the list's order the document stays where opening it put it.
        at(60, NOW - 60_000, { movedAt: NOW - HOUR }),
      ]);
      const again = openedAgain(here, URL_A, NOW - 60_000);
      assert.ok(again !== null);
      assert.equal(placesTaken(came, { articles: [article()], positions: [again] })[0]?.blockIndex, 60);
    });

    it("does the same for a book", async () => {
      const place = { ...there, docId: "b", segmentIndex: 1 };
      const came = await carry({ books: [book("b")], positions: [place] });
      const opened = withMove({ ...at(20, NOW - 60_000), docId: "b" }, { ...here, docId: "b" }, false);
      const expected = [{ ...place, updatedAt: NOW - 60_000 }];
      assert.deepEqual(placesTaken(came, { books: [book("b")], positions: [opened] }), expected);
      assert.equal(came.filed[0]?.position?.movedAt, NOW - HOUR, "a book that is new here comes without the moment");
    });

    it("sends back no place that was only opened", async () => {
      const opened = withMove(at(20, NOW - 60_000), here, false);
      const came = await carry({ articles: [article()], positions: [opened] });
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [there] }), []);
    });

    it("keeps the place the reader moved to here after the other device's", async () => {
      const came = await carry({ articles: [article()], positions: [there] });
      const moved = withMove(at(30, NOW - 60_000), here, true);
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [moved] }), []);
    });

    it("takes no place from a document only opened there, and gives one to a document only opened here", async () => {
      const only = withMove(at(0, NOW - 60_000), null, false);
      const came = await carry({ articles: [article()], positions: [only] });
      assert.equal(came.articles[0]?.position?.movedAt, 0, "a document only opened reads as an old row");
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [] }), []);
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [at(20, 5)] }), []);
      const read = await carry({ articles: [article()], positions: [there] });
      assert.equal(placesTaken(read, { articles: [article()], positions: [only] })[0]?.blockIndex, 60);
    });

    it("weighs a row from before the field by its clock, on either side", async () => {
      const old = (/** @type {number} */ block, /** @type {number} */ when) => at(block, when);
      const came = await carry({ articles: [article()], positions: [old(60, NOW - HOUR)] });
      assert.ok(!("movedAt" in (came.articles[0]?.position ?? {})), "the file gives an old row a moment it never had");
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [old(20, NOW - 2 * HOUR)] }), [at(60, NOW - HOUR, { movedAt: NOW - HOUR })]);
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [old(20, NOW - 60_000)] }), []);
      assert.deepEqual(placesTaken(came, { articles: [article()], positions: [] }), [at(60, NOW - HOUR, { movedAt: NOW - HOUR })]);
      assert.equal(placesTaken(came, { articles: [article()], positions: [at(20, NOW, { movedAt: NOW - 2 * HOUR })] }).length, 1);
      const fresh = await carry({ articles: [article()], positions: [there] });
      assert.deepEqual(placesTaken(fresh, { articles: [article()], positions: [old(20, NOW - 60_000)] }), []);
    });

    it("holds a clock set ahead to the present, and asks about one place once", async () => {
      const ahead = at(60, NOW + 9 * HOUR, { movedAt: NOW + 9 * HOUR });
      const came = await carry({ articles: [article()], books: [book("b")], positions: [ahead, { ...ahead, docId: "b" }] });
      const both = { articles: [article()], books: [book("b")] };
      const taken = placesTaken(came, { ...both, positions: [here, { ...here, docId: "b" }] });
      assert.deepEqual(taken.map(({ updatedAt, movedAt }) => [updatedAt, movedAt]), [[NOW, NOW], [NOW, NOW]]);
      // A move made here this very moment is not beaten by it.
      const just = at(20, NOW, { movedAt: NOW });
      assert.deepEqual(placesTaken(came, { ...both, positions: [just, { ...just, docId: "b" }] }), []);
      // The next import finds the place already here, a little later.
      const before = taken.map((row) => ({ ...row, updatedAt: NOW - 1, movedAt: NOW - 1 }));
      assert.deepEqual(placesTaken(came, { ...both, positions: before }), []);
      assert.deepEqual(placesTaken(came, { ...both, positions: [{ ...ahead, movedAt: NOW }, { ...ahead, docId: "b", movedAt: NOW }] }), []);
    });

    it("deletes here what was deleted there and only opened here since, and keeps and names what was read on in", async () => {
      const gone = { key: await removedRows.removalKey("article", removedRows.articleIdentity(URL_A)), kind: "article", at: NOW - HOUR };
      const lost = { key: await removedRows.removalKey("book", removedRows.bookIdentity(book("b"))), kind: "book", at: NOW - HOUR };
      const came = await carry({ removed: [gone, lost] });
      const documents = { articles: [article()], books: [book("b")] };
      const rows = (/** @type {boolean} */ moved) => [
        withMove(at(30, NOW - 60_000), here, moved),
        withMove({ ...at(30, NOW - 60_000), docId: "b" }, { ...here, docId: "b" }, moved),
      ];
      const named = [
        { docId: URL_A, kind: "article", title: "Meditations", hostname: "www.example.com" },
        { docId: "b", kind: "book", title: "Meditations", hostname: "Marcus Aurelius" },
      ];
      assert.deepEqual(await removalsHere(came, { ...documents, positions: rows(false) }), { deleted: named, staying: [] });
      assert.deepEqual(await removalsHere(came, { ...documents, positions: rows(true) }), { deleted: [], staying: named });
      // A row from before the field: its clock, as it always was.
      const old = [at(30, NOW - 60_000), { ...at(30, NOW - 60_000), docId: "b" }];
      assert.deepEqual(await removalsHere(came, { ...documents, positions: old }), { deleted: [], staying: named });
      assert.deepEqual(await removalsHere(came, documents), { deleted: named, staying: [] });
    });
  });
}

describe("where else the moment is kept (D368)", () => {
  it("is in the library's copy", () => {
    const row = at(20, 9, { movedAt: 4 });
    assert.deepEqual(asCopiedPosition(JSON.parse(JSON.stringify(positionRow(row)))), row);
  });

  it("does not move a document in the list: the order goes by the opening", () => {
    const first = articleEntry(article(), at(20, 900, { movedAt: 4 }));
    const second = articleEntry(article({ url: "https://b.example/" }), at(20, 800, { movedAt: 800, docId: "https://b.example/" }));
    assert.deepEqual([first.lastReadAt, second.lastReadAt], [900, 800]);
  });
});

/**
 * The page's own bookkeeping, run: the functions and the listeners around
 * the save, cut out of `reader.js`, over a window that is one number and a
 * text whose every block is 100 pixels high.
 */
function page() {
  const cut = (/** @type {string} */ from, /** @type {string} */ to) => {
    const start = reader.indexOf(from);
    const end = reader.indexOf(to, start);
    assert.ok(start !== -1 && end !== -1, `${from} is not in the page`);
    return reader.slice(start, end);
  };
  const moves = cut("let positionTimer = ", "/** The article's rebuilt root");
  const saves = cut("function savePositionNow() {", "/**\n * The line a position remembers");
  const layout = cut("function settleLayout() {", "\n}\n") + "\n}\n";
  /** @type {Map<string, () => void>} */
  const heard = new Map();
  const listen = { addEventListener: (/** @type {string} */ name, /** @type {() => void} */ run) => void heard.set(name, run) };
  const window = { ...listen, scrollY: 0 };
  /** @type {{ now: number, height: number, url: string, written: ReadingPosition[], timer: (() => void) | null }} */
  const state = { now: 1000, height: 100, url: URL_A, written: [], timer: null };
  const given = {
    window,
    document: { ...listen, visibilityState: "visible" },
    shown: { origin: "article" },
    withMove,
    POSITION_SAVE_DELAY: 1500,
    settlePage: () => undefined,
    positionNow: () => positionRecord(state.url, 0, Math.floor(window.scrollY / state.height), state.now, 1, 0),
    putPosition: async (/** @type {ReadingPosition} */ row) => void state.written.push(row),
    setTimeout: (/** @type {() => void} */ run) => ((state.timer = run), 1),
    clearTimeout: () => void (state.timer = null),
  };
  const made = new Function(
    ...Object.keys(given),
    `${moves}\n${saves}\n${layout}\nreturn { placeOpened, savePositionNow, flushPosition, settleLayout, windowStands, moved: (value) => { readerMoved = value; } };`,
  )(...Object.values(given));
  return {
    ...made,
    state,
    /** The window somewhere else, and the page hearing of it. @param {number} y */
    scroll(y) {
      window.scrollY = y;
      heard.get("scroll")?.();
    },
    /** The window put somewhere by the page or the browser, unheard as yet. @param {number} y */
    put: (y) => void (window.scrollY = y),
    hear: () => heard.get("scroll")?.(),
    leave: () => heard.get("pagehide")?.(),
    later: () => state.timer?.(),
    last: () => state.written.at(-1),
    /** An opening as `openSaved` does it. @param {ReadingPosition | null} row @param {number} y */
    open(row, y) {
      window.scrollY = 0;
      made.windowStands();
      made.placeOpened(state.url, row);
      window.scrollY = y;
      made.moved(false);
      made.savePositionNow();
      heard.get("scroll")?.();
    },
  };
}

describe("what the page counts as a move (D368)", () => {
  const stood = at(20, 100, { movedAt: 40 });

  it("is not the opening, nor its scroll's echo, nor leaving the page", () => {
    const view = page();
    view.open(stood, 2000);
    view.state.now = 2000;
    view.later();
    view.state.now = 3000;
    view.leave();
    assert.deepEqual(view.state.written.map((/** @type {ReadingPosition} */ row) => [row.blockIndex, row.updatedAt, row.movedAt]), [[20, 1000, 40], [20, 2000, 40], [20, 3000, 40]]);
  });

  it("is the reader's scroll, by the time it is saved, and only while it ends on another line", () => {
    const view = page();
    view.open(stood, 2000);
    view.state.now = 2000;
    view.scroll(3000);
    view.later();
    assert.deepEqual([view.last()?.blockIndex, view.last()?.movedAt], [30, 2000]);
    view.state.now = 3000;
    view.scroll(5000);
    view.scroll(3000);
    view.later();
    assert.deepEqual([view.last()?.updatedAt, view.last()?.movedAt], [3000, 2000]);
    // Each save starts the count anew.
    view.state.now = 4000;
    view.leave();
    assert.equal(view.last()?.movedAt, 2000);
    view.state.height = 150;
    view.settleLayout();
    view.leave();
    assert.deepEqual([view.last()?.blockIndex, view.last()?.movedAt], [20, 2000]);
  });

  it("is not another type size, though the first line is another one after it", () => {
    const view = page();
    view.open(stood, 2000);
    view.state.now = 2000;
    view.state.height = 150;
    view.put(2100);
    view.settleLayout();
    view.hear();
    view.later();
    assert.deepEqual([view.last()?.blockIndex, view.last()?.updatedAt, view.last()?.movedAt], [14, 2000, 40]);
    // Reading on from there is.
    view.state.now = 3000;
    view.scroll(3000);
    view.later();
    assert.deepEqual([view.last()?.blockIndex, view.last()?.movedAt], [20, 3000]);
  });

  it("is saved with the text that leaves the screen", () => {
    const view = page();
    view.open(stood, 2000);
    view.state.now = 2000;
    view.scroll(3000);
    view.flushPosition();
    assert.equal(view.last()?.movedAt, 2000);
  });

  it("is laid against the row the text itself wrote on its way out, not the older one just read", () => {
    const view = page();
    view.open(stood, 2000);
    view.state.now = 2000;
    view.scroll(3000);
    view.flushPosition();
    // Rendered again, its pictures fetched: `stood` was read before the flush.
    view.open(stood, 3000);
    assert.equal(view.last()?.movedAt, 2000);
    // Another document's row is nobody's here.
    view.state.url = "https://other.example/";
    view.open(null, 0);
    assert.equal(view.last()?.movedAt, 0);
    view.state.url = "https://third.example/";
    view.open(at(5, 100, { docId: "https://third.example/", movedAt: 70 }), 500);
    assert.equal(view.last()?.movedAt, 70);
  });
});

describe("where the page says the reader moved (D368)", () => {
  const body = (/** @type {string} */ name) => {
    const from = reader.search(new RegExp(`(?:async )?function ${name}\\(`));
    assert.notEqual(from, -1, name);
    return reader.slice(from, reader.indexOf("\n}\n", from));
  };

  it("at a jump, a page turned and a page the voice turned", () => {
    assert.match(body("landAt"), /^function landAt\(docY\) \{\n  readerMoved = true;/);
    assert.match(body("turnPage"), /if \(target !== null\) \{\s*readerMoved = true;\s*showPageOf\(/);
    assert.equal(body("revealOnPage").match(/readerMoved = true;\s*showPageOf\(pages, [^;]+, "speech"\);/g)?.length, 2);
  });

  it("at an opening only when a spot was asked for, or another part of the book", () => {
    assert.match(body("openSaved"), /readerMoved = landed;\s*savePositionNow\(\);/);
    assert.match(body("openBook"), /readerMoved = landed \|\| index !== remembered;\s*savePositionNow\(\);/);
    assert.match(body("openSaved"), /renderSaved\(saved, shownSet\.resolve\);\s*placeOpened\(url, position\);/);
    assert.match(body("openBook"), /placeOpened\(id, position\);\s*shownPictures = /);
  });

  it("and never where the page puts the window itself", () => {
    assert.match(body("renderArticle"), /scrollTo\(0, 0\);\s*windowStands\(\);/);
    assert.match(body("settlePage"), /showPageOf\(pages, page\);\s*windowStands\(\);/);
    assert.match(reader, /window\.addEventListener\("resize", \(\) => settleLayout\(\)\);/);
    assert.match(reader, /new ResizeObserver\(\(\) => settleLayout\(\)\)\.observe\(document\.body\);/);
    assert.match(body("applyAppearance"), /pagesStale = true;\s*settleLayout\(\);$/);
    // The bars standing up do not lay the text out anew, and the voice's
    // own scroll comes with its bar.
    assert.match(reader, /const barWatcher = new MutationObserver\(\(\) => settlePage\(\)\);/);
    assert.match(body("leaveDocView"), /flushPosition\(\);\s*keptPlace = null;\s*shown = null;/);
  });
});

/** As much of an element as the frame's lists ask for. */
class FakeElement {
  className = "";
  /** @type {FakeElement[]} */
  children = [];
  #text = "";
  /** @param {string} tag */
  constructor(tag) {
    this.tag = tag;
  }
  /** @returns {string} */
  get textContent() {
    return this.#text + this.children.map((child) => child.textContent).join("");
  }
  set textContent(text) {
    this.#text = text;
    this.children = [];
  }
  /** @param {...FakeElement} more */
  append(...more) {
    this.children.push(...more);
  }
  /** @param {...FakeElement} more */
  replaceChildren(...more) {
    this.#text = "";
    this.children = more;
  }
}

describe("the documents the frame names (D368, D369)", () => {
  /**
   * @param {any[]} documents
   * @returns {Promise<string[][]>} each row's parts, by class and text
   */
  const listed = async (documents) => {
    const facts = await import("../src/reader/row-facts.js");
    const { plural } = await import("../src/lib/i18n.js");
    const cut = (/** @type {string} */ name) => {
      const from = reader.indexOf(`function ${name}(`);
      return reader.slice(from, reader.indexOf("\n}\n", from) + 2);
    };
    const standing = /** @type {any} */ (globalThis).document;
    const document = { createElement: (/** @type {string} */ tag) => new FakeElement(tag) };
    /** @type {any} */ (globalThis).document = document;
    try {
      const list = new Function("document", "plural", "rowFacts", "originFacts", `${cut("titlesList")}\n${cut("documentsList")}\nreturn documentsList;`)(
        document,
        plural,
        facts.rowFacts,
        facts.originFacts,
      )(documents, 10);
      return list.children.map((/** @type {FakeElement} */ row) =>
        row.children.length === 0
          ? [`${row.className}: ${row.textContent}`]
          : row.children.map((part) => `${part.className}: ${part.children.length === 0 ? part.textContent : (part.children[0]?.children ?? []).map((fact) => fact.textContent).join(" | ")}`),
      );
    } finally {
      /** @type {any} */ (globalThis).document = standing;
    }
  };

  it("have what they are under their titles: the site of a page, the author of a book and the word", async () => {
    assert.deepEqual(
      await listed([
        { kind: "article", title: "Meditations", hostname: "www.standardebooks.org" },
        { kind: "book", title: "Meditations", hostname: "Marcus Aurelius" },
        { kind: "book", title: "Untitled", hostname: "" },
        { kind: "article", title: "No site", hostname: "" },
      ]),
      [
        ["import-doc-title: Meditations", "import-doc-detail: standardebooks.org"],
        ["import-doc-title: Meditations", "import-doc-detail: Marcus Aurelius | Book"],
        ["import-doc-title: Untitled", "import-doc-detail: Book"],
        ["import-doc-title: No site"],
      ],
    );
  });

  it("are ten at most, and a count of the rest", async () => {
    const rows = await listed(Array.from({ length: 12 }, (_, one) => ({ kind: "article", title: `T${one}`, hostname: "a.example" })));
    assert.equal(rows.length, 11);
    assert.deepEqual(rows[9], ["import-doc-title: T9", "import-doc-detail: a.example"]);
    assert.match(String(rows[10]?.[0]), /^import-more: .*2/);
  });

  it("stand under a line of their own, for the ones deleted and for the ones that stay", () => {
    const from = reader.indexOf("function renderBackupOffer(");
    const rendering = reader.slice(from, reader.indexOf("\n}\n", from));
    assert.match(rendering, /const stayingAt = staying\.length > 0 \? lines\.length : -1;\s*if \(staying\.length > 0\) lines\.push\(plural\(staying\.length, "reader_backup_part_kept"\)\);/);
    assert.match(rendering, /if \(index === stayingAt\) item\.append\(documentsList\(staying, REMOVAL_TITLES\)\);/);
    assert.match(reader, /removing: removal\?\.documents \?\? \[\],\s*staying: removal\?\.staying \?\? \[\],/);
    // Nothing to tick for them, so the box is not shown for them alone.
    assert.doesNotMatch(rendering, /offer\.progress\.staying\.length === 0/);
  });

  it("are no reason to ask when they only stay", () => {
    const none = { coming: [], phrases: [], counted: 0, highlights: 0, docNotes: 0 };
    const still = { documents: 0, tagged: 0, titled: 0, learned: 0, relearned: 0, meanings: 0, marks: 0, docNotes: 0, removing: [], removingMarks: [], removingPhrases: [] };
    const staying = [{ docId: URL_A }];
    assert.equal(bringsAnything(/** @type {any} */ (none), /** @type {any} */ ({ ...still, staying })), false);
    assert.equal(bringsAnything(/** @type {any} */ (none), /** @type {any} */ ({ ...still, staying, removing: staying })), true);
  });

  it("wear the list's own line, and the title the text's full ink", async () => {
    const bare = (await source("src/reader/reader.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(bare, /\.import-doc-title \{\s*color: var\(--page-fg\);\s*\}/);
    assert.match(bare, /\.library-item-detail,\s*\.import-doc-detail \{\s*display: block;\s*margin-top: 0\.15rem;\s*color: var\(--page-muted\);\s*font-size: 0\.85rem;/);
    assert.match(bare, /\.library-item-detail:has\(> \.library-item-facts\),\s*\.import-doc-detail \{\s*overflow: hidden;/);
  });

  it("are explained in the user guide, and the two dates in the privacy note", async () => {
    assert.match(await source("PRIVACY.md"), /reading positions, with the dates on which you last opened each document and last moved in it/);
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /Opening a document without moving in it does not count, and neither does changing the text size\./);
    assert.match(guide, /or changed its title, its tags or its read mark\. Opening it alone does not count\. The frame lists the documents that stay for this reason as well\./);
    assert.match(guide, /Under each title it says what the document is: the site of an article, or the author of a book and the word \*\*Book\*\*\./);
    assert.match(guide, /A copy in which the only news is a document you deleted there and used here later brings nothing, so no frame is shown for it\./);
  });
});
