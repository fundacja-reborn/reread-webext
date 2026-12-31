import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, describe, it } from "node:test";

import { bodyOf } from "./openings.js";

/**
 * The lists in the import's frame and the dialog that shows a long one whole
 * (D371): what `offer-lists.js` asks of a page fits in a few elements, one
 * dialog and a screen that is told when to draw.
 */

const ROOT = new URL("../", import.meta.url);
/** @param {string} path */
const source = (path) => readFile(new URL(path, ROOT), "utf8");

class FakeElement extends EventTarget {
  className = "";
  type = "";
  scrollTop = 0;
  /** @type {FakeElement[]} */
  children = [];
  /** @type {Record<string, string>} */
  attributes = {};
  #text = "";
  /** @param {string} tag */
  constructor(tag) {
    super();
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
  /** @param {string} name @param {string} value */
  setAttribute(name, value) {
    this.attributes[name] = value;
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
  /** @param {{ preventScroll?: boolean }} [how] */
  focus(how) {
    page.focused.push([this, how?.preventScroll === true]);
  }
}

class FakeDialog extends FakeElement {
  open = false;
  showModal() {
    this.open = true;
  }
  close() {
    if (!this.open) return;
    this.open = false;
    queueMicrotask(() => this.dispatchEvent(new Event("close")));
  }
}

const page = {
  /** @type {[FakeElement, boolean][]} */
  focused: [],
  /** @type {Map<number, () => void>} */
  frames: new Map(),
  /** @type {unknown[]} */
  scrolled: [],
};
const globals = /** @type {any} */ (globalThis);
globals.document = { createElement: (/** @type {string} */ tag) => new FakeElement(tag) };
let given = 0;
globals.requestAnimationFrame = (/** @type {() => void} */ draw) => {
  given += 1;
  page.frames.set(given, draw);
  return given;
};
globals.cancelAnimationFrame = (/** @type {number} */ which) => void page.frames.delete(which);
globals.scrollTo = (/** @type {unknown} */ where) => void page.scrolled.push(where);
globals.scrollY = 0;

const { FRAME_ROWS, armOfferLists, byPlace, byTitle } = await import("../src/reader/offer-lists.js");

/** Draws what the screen was asked for, once. */
const draw = () => {
  const due = [...page.frames.values()];
  page.frames.clear();
  for (const one of due) one();
};
const closed = () => new Promise((resolve) => setTimeout(resolve, 0));

const arm = () => {
  const dialog = new FakeDialog("dialog");
  const parts = { dialog, heading: new FakeElement("h2"), rows: new FakeElement("ul"), cross: new FakeElement("button") };
  return { ...parts, lists: armOfferLists(/** @type {any} */ (parts)) };
};
/** @param {number} count */
const many = (count) => Array.from({ length: count }, (_, at) => ({ title: `T${at + 1}`, facts: [`site${at + 1}.example`] }));
/** @param {unknown} row */
const said = (row) => /** @type {FakeElement} */ (row).children.map((part) => part.textContent);
/** @param {unknown} items */
const buttonOf = (items) => /** @type {FakeElement} */ (/** @type {FakeElement[]} */ (items).at(-1)?.children[0]);

beforeEach(() => {
  page.focused = [];
  page.frames.clear();
  page.scrolled = [];
  globals.scrollY = 0;
});

describe("a list in the import's frame (D371)", () => {
  it("is whole up to five rows, each with what tells it from another of its name", () => {
    const { lists } = arm();
    assert.equal(FRAME_ROWS, 5);
    assert.deepEqual(lists.items(many(5), "New articles").map(said), [1, 2, 3, 4, 5].map((at) => [`T${at}`, `site${at}.example`]));
    assert.deepEqual(lists.items([], "New articles"), []);
    // A phrase without a meaning, a site the page never gave: one line, not an empty second one.
    assert.deepEqual(lists.items([{ title: "Alone", facts: [""] }], "").map(said), [["Alone"]]);
  });

  it("ends after five in a button that says how many there are in all, and of what", () => {
    const { lists } = arm();
    const items = lists.items(many(1300), "Documents that stay here");
    assert.equal(items.length, 6);
    assert.deepEqual(said(items[4]), ["T5", "site5.example"]);
    const button = buttonOf(items);
    assert.equal(/** @type {any} */ (items[5]).className, "import-more");
    assert.deepEqual([button.tag, button.type, button.textContent], ["button", "button", `Show all (${(1300).toLocaleString()})`]);
    assert.deepEqual(button.attributes, {
      "aria-label": `Show all (${(1300).toLocaleString()}) - Documents that stay here`,
      "aria-haspopup": "dialog",
    });
  });
});

describe("the order of a list (D371)", () => {
  it("is the reading list's own by title, so that one of hundreds can be looked for", () => {
    const rows = ["ferry 10", "Ferry 2", "Émigré", "zebra", "Eel"].map((title) => ({ title, facts: [] }));
    assert.deepEqual(byTitle(rows).map(({ title }) => title), ["Eel", "Émigré", "Ferry 2", "ferry 10", "zebra"]);
  });

  it("is the text's own for highlights, one document after another", () => {
    /** @param {number} block @param {number} segmentIndex */
    const mark = (block, segmentIndex = 0) => /** @type {any} */ ({ segmentIndex, start: { block, offset: 0 }, end: { block, offset: 4 } });
    const marks = [
      { docId: "b", within: "Night train", mark: mark(3) },
      { docId: "c", within: "A map", mark: mark(9) },
      { docId: "a", within: "Night train", mark: mark(1) },
      { docId: "b", within: "Night train", mark: mark(1, 1) },
      { docId: "b", within: "Night train", mark: mark(1) },
      { docId: "c", within: "A map", mark: mark(10) },
    ];
    // Two documents of one name are not mixed.
    assert.deepEqual(byPlace(marks).map((one) => marks.indexOf(one)), [1, 5, 2, 4, 0, 3]);
  });

  it("is asked for by every list that has one", async () => {
    const reader = await source("src/reader/reader.js");
    for (const name of ["documentRows", "articleRows"]) assert.match(bodyOf(reader, name), /return byTitle\(/, name);
    assert.match(bodyOf(reader, "renderBackupOffer"), /const rows = byTitle\(removingPhrases\.map\(/);
  });
});

describe("the dialog with the whole of a list (D371)", () => {
  /** @param {number} count */
  const opened = (count) => {
    const all = arm();
    const button = buttonOf(all.lists.items(many(count), "New articles"));
    globals.scrollY = 640;
    all.rows.scrollTop = 99;
    button.dispatchEvent(new Event("click"));
    return { ...all, button };
  };

  it("says what the list is, holds every row in its order, and is moved by the keys at once", () => {
    const { dialog, heading, rows } = opened(6);
    assert.deepEqual([dialog.open, heading.textContent, rows.scrollTop], [true, "New articles", 0]);
    assert.deepEqual(rows.children.map(said), many(6).map(({ title, facts }) => [title, facts[0]]));
    assert.deepEqual(page.focused, [[rows, true]]);
    assert.equal(page.frames.size, 0);
  });

  it("lays out a long list a hundred rows a frame, to the last one and once each", () => {
    const { rows } = opened(250);
    assert.equal(rows.children.length, 100, "thousands of rows are laid out before the dialog is seen");
    draw();
    assert.equal(rows.children.length, 200);
    draw();
    assert.deepEqual(rows.children.map((row) => said(row)[0]), many(250).map(({ title }) => title));
    assert.equal(page.frames.size, 0, "it goes on drawing nothing");
  });

  it("closes with the cross, with Escape and with a press around it, and leaves the reader where they were", async () => {
    /** @type {((parts: ReturnType<typeof opened>) => void)[]} */
    const ways = [
      ({ cross }) => void cross.dispatchEvent(new Event("click")),
      // The engine's own answer to Escape.
      ({ dialog }) => dialog.close(),
      ({ dialog }) => void dialog.dispatchEvent(new Event("click")),
    ];
    for (const way of ways) {
      page.focused = [];
      page.scrolled = [];
      const parts = opened(250);
      way(parts);
      await closed();
      assert.equal(parts.dialog.open, false);
      assert.deepEqual(page.focused.at(-1), [parts.button, true], "the keyboard is not back at the button");
      assert.deepEqual(page.scrolled, [{ top: 640, behavior: "instant" }]);
      assert.deepEqual([parts.rows.children.length, page.frames.size], [0, 0], "rows are laid out into a closed dialog");
    }
  });

  it("is not closed by a press on a row", async () => {
    const { dialog, rows } = opened(6);
    const press = new Event("click");
    Object.defineProperty(press, "target", { value: rows });
    dialog.dispatchEvent(press);
    await closed();
    assert.equal(dialog.open, true);
  });

  it("goes away with the frame, and moves neither the page nor the keyboard then", async () => {
    const { dialog, lists } = opened(6);
    page.focused = [];
    lists.close();
    await closed();
    assert.deepEqual([dialog.open, page.focused, page.scrolled], [false, [], []]);
    lists.close();
  });

  it("shows another list after the first, without the first's rows", async () => {
    const { dialog, lists, rows, heading, cross } = opened(250);
    cross.dispatchEvent(new Event("click"));
    await closed();
    buttonOf(lists.items(many(7), "Highlights to be deleted here")).dispatchEvent(new Event("click"));
    draw();
    assert.deepEqual([dialog.open, heading.textContent, rows.children.length], [true, "Highlights to be deleted here", 7]);
  });
});

describe("the frame that holds them (D371)", () => {
  it("lists every one of the five kinds under its count, and the articles of a file of articles", async () => {
    const reader = await source("src/reader/reader.js");
    const rendering = bodyOf(reader, "renderBackupOffer");
    for (const key of ["new", "removed", "kept", "removed_marks", "removed_phrases"]) {
      assert.ok(rendering.includes(`t("reader_import_list_${key}")`), `no list called ${key}`);
    }
    assert.match(bodyOf(reader, "renderImportOffer"), /importSample\?\.replaceChildren\(\s*\.\.\.offerLists\.items\(articleRows\(pendingImport\.articles\), t\("reader_import_list_in_file"\)\),\s*\);/);
    // The rows are the ones the counts are of.
    const parts = bodyOf(reader, "offerParts");
    assert.match(parts, /newArticles: importPlan\(metas\.map\(\(meta\) => meta\.url\), articles\)\.toAdd,/);
    assert.match(parts, /removingMarks: byPlace\(removal\?\.marks \?\? \[\]\)\.map\(\(\{ docId, key, title, within = "" \}\) => \(\{ docId, key, title, within \}\)\)/);
    assert.match(parts, /title: phrase\.phrase,\s*meanings: phrase\.translations,/);
    assert.match(bodyOf(reader, "newsAlone"), /newArticles: articles,/);
    // Its parameter is taken apart in braces of its own, which `bodyOf` would take for the body.
    const from = reader.indexOf("async function removalsOf(");
    const held = reader.slice(from, reader.indexOf("\n}\n", from));
    assert.match(held, /const \{ title, hostname \} = articleEntry\(meta, null\);\s*await holdMarks\(meta\.url, articleIdentity\(meta\.url\), title\);/);
    assert.match(held, /const \{ title, hostname \} = bookEntry\(book, null\);\s*await holdMarks\(book\.id, bookIdentity\(book\), title\);/);
    assert.match(held, /kind: "mark", title: mark\.text, within, touched, mark \}/);
  });

  it("names nothing under a file whose articles are all here", async () => {
    const reader = await source("src/reader/reader.js");
    const from = reader.indexOf("function offerList(");
    const { lists } = arm();
    const offerList = new Function("offerLists", `${reader.slice(from, reader.indexOf("\n}\n", from) + 2)}\nreturn offerList;`)(lists);
    assert.deepEqual(offerList([], "New articles"), []);
    const [list] = offerList(many(2), "New articles");
    assert.deepEqual([list.tag, list.className, list.children.length], ["ul", "import-sample", 2]);
  });

  it("takes an open list away when it is drawn anew and when the reader leaves the page", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(bodyOf(reader, "renderImportOffer"), /^\{\s*if \(importConfirm === null\) return;\s*(?:\/\/[^\n]*\s*)*offerLists\.close\(\);/);
    assert.match(bodyOf(reader, "enterView"), /offerLists\.close\(\);/);
  });

  it("says no more that the rest of anything is articles", async () => {
    assert.doesNotMatch(await source("src/reader/reader.js"), /reader_import_more|REMOVAL_TITLES/);
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalog = await source(`src/_locales/${locale}/messages.json`);
      assert.doesNotMatch(catalog, /reader_import_more/, locale);
    }
  });

  it("has its buttons, and the bar of an import, at the window's foot while it is longer than the window", async () => {
    const markup = await source("src/reader/reader.html");
    assert.match(
      markup,
      /<div class="import-foot">\s*<p class="transfer">\s*<button type="button" id="library-import-run"[\s\S]*?id="library-import-cancel"[\s\S]*?<\/p>\s*<!--(?:(?!-->)[\s\S])*-->\s*<div id="library-import-progress"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*<p id="library-transfer-status"/,
    );
    const bare = (await source("src/reader/reader.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    const foot = bare.match(/\.import-foot \{([^}]*)\}/)?.[1] ?? "";
    assert.match(foot, /position: sticky;\s*bottom: env\(safe-area-inset-bottom, 0px\);/);
    assert.match(foot, /background: var\(--page-bg\);/, "the rows show through the buttons");
    assert.match(bare, /\.import-confirm :is\(\.import-all, \.transfer-option input\) \{\s*scroll-margin-bottom: \d/, "the keyboard stops under the buttons");
  });

  it("opens the dialog over the whole of a small window, and lets the list alone scroll", async () => {
    const markup = await source("src/reader/reader.html");
    assert.match(markup, /<dialog id="import-list-dialog" class="toc-dialog" aria-labelledby="import-list-title">/);
    assert.match(markup, /<ul id="import-list-rows" class="toc-rows import-rows" tabindex="0" aria-labelledby="import-list-title"><\/ul>/);
    const bare = (await source("src/reader/reader.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(bare, /@media \(max-width: 30rem\), \(max-height: 30rem\) \{\s*#import-list-dialog \{\s*inset: 0;[^}]*height: 100dvh;[^}]*\}/);
    assert.match(bare, /\.import-rows \{[^}]*overscroll-behavior: contain;/);
  });

  it("is promised in the user guide", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /A list with more than five rows shows the first five and a button, for example \*\*Show all \(300\)\*\*, which opens the whole list over the page\./);
    assert.match(guide, /When the frame is longer than the screen, its two buttons stay at the bottom of the screen\./);
    assert.match(guide, /first words of each highlight it would delete, with the title of its document\./);
    assert.match(guide, /names each phrase it would delete, with its meanings\./);
  });
});
