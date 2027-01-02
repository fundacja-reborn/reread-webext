import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { ErrorCode, fail, ok } from "../src/lib/protocol.js";
import { docState, pressSeen } from "../src/lib/reader/history-state.js";
import { bodyOf } from "./openings.js";
import { tab } from "./reader-views.js";

/**
 * The reader loaded again - a reload, or a phone that had put the tab to
 * sleep (D400). The last press made in another tab is written down for the
 * whole browser session, and the load used to answer it once more: the
 * highlights pressed an hour ago stood up in place of the document being
 * read, with the document one step back under them.
 */

const reader = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");

const DOC = "https://example.com/a";
const OTHER = "https://example.com/b";
const PAGE = { url: "https://example.com/live", title: "Live", html: "<p>Text</p>" };

const MARKS = { marks: true, at: 5 };
const CLOUD = { cloud: true, at: 5 };
const TAB = { tabId: 7, at: 5 };
/** The reading list, pressed: a press at nothing (`clearReaderSource`). */
const LIST = { at: 5 };

/** @param {any} page @param {string} [url] */
async function open(page, url = DOC) {
  page.history.pushState(docState("article", url));
  await page.openSaved(url);
}

/** A press made in another tab. @param {any} page @param {object | null} what */
async function press(page, what) {
  page.pointed.at = what;
  page.answer.is = ok(PAGE);
  await page.showPage();
  await page.settle();
}

/** @param {any} page */
async function back(page) {
  page.history.back();
  await page.settle();
}

/** A tab on a saved document opened from the list. */
async function onDocument() {
  const page = tab();
  page.load();
  await page.settle();
  await open(page);
  return page;
}

/** What is on screen, and on which step of the tab's history. @param {any} page */
const stands = (page) => [page.standing, page.view, page.url, page.depth(), page.history.state];

describe("the reader loaded again (D400)", () => {
  /** @type {[string, (page: any) => Promise<unknown>, string, string | null][]} */
  const ROADS = [
    ["a document, back from the highlights pressed elsewhere", async (page) => (await press(page, MARKS), back(page)), "doc", DOC],
    ["a document, back from the sync pressed elsewhere", async (page) => (await press(page, CLOUD), back(page)), "doc", DOC],
    ["a document opened after a page read from its tab", async (page) => (await press(page, TAB), page.leaveToList(), await page.settle(), open(page, OTHER)), "doc", OTHER],
    ["a document opened from the highlights pressed elsewhere", async (page) => (await press(page, MARKS), open(page, OTHER)), "doc", OTHER],
    ["the list, back under everything a press opened", async (page) => (await press(page, MARKS), await back(page), back(page)), "list", null],
    ["the list, after a page read from its tab", async (page) => (await back(page), await press(page, TAB), page.leaveToList(), page.settle()), "list", null],
    ["a document opened from the list that was pressed", async (page) => (await press(page, LIST), open(page, OTHER)), "doc", OTHER],
    ["the list that was pressed", async (page) => press(page, LIST), "list", null],
    ["the highlights that were pressed", async (page) => press(page, MARKS), "marks", null],
    ["the sync that was pressed", async (page) => press(page, CLOUD), "cloud", null],
    ["the sync opened after the highlights were pressed", async (page) => (await press(page, MARKS), page.openCloud(), page.settle()), "cloud", null],
    ["a page read from its tab, which has no entry of its own", async (page) => (await back(page), press(page, TAB)), "doc", PAGE.url],
    ["a page read from its tab over a document's entry", async (page) => press(page, TAB), "doc", PAGE.url],
  ];
  for (const [name, road, view, url] of ROADS) {
    it(`stands on ${name}, and on the same step`, async () => {
      const page = await onDocument();
      await road(page);
      assert.deepEqual([page.view, page.url], [view, url], "the road leads elsewhere");
      const again = await page.reload();
      assert.deepEqual(stands(again), stands(page));
      assert.deepEqual(stands(await again.reload()), stands(page), "the second time");
    });
  }

  it("stands on the document under the settings, when they are left after a reload", async () => {
    const page = await onDocument();
    await press(page, MARKS);
    await back(page);
    page.room("settings");
    const again = await page.reload();
    assert.deepEqual([again.standing, again.depth()], ["settings", 2]);
    again.leaveRoom();
    await again.settle();
    assert.deepEqual([again.standing, again.view, again.url, again.depth()], [null, "doc", DOC, 1]);
  });

  it("does not forget what it has answered when the settings' menu leads elsewhere after a reload", async () => {
    // The press is read when the settings are left by their arrow. Left by a
    // row of their menu, nothing has read it, and there is no stamp to write.
    for (const [row, view] of /** @type {const} */ ([["library", "list"], ["cloud", "cloud"]])) {
      const page = await onDocument();
      await press(page, MARKS);
      await back(page);
      page.room("settings");
      const again = await page.reload();
      again.ask(row);
      await again.settle();
      assert.equal(again.view, view);
      assert.deepEqual(stands(await again.reload()), stands(again), row);
    }
  });

  it("answers the press that opened the tab, and one from before in a tab that never saw it", async () => {
    const page = tab();
    page.pointed.at = MARKS;
    page.load();
    await page.settle();
    assert.deepEqual([page.view, page.depth()], ["marks", 1]);
  });

  it("does not say twice that a page cannot be read", async () => {
    for (const answer of [fail(ErrorCode.NO_PAGE), ok({ not: "a page" }), ok({ ...PAGE, html: "" })]) {
      const page = await onDocument();
      page.pointed.at = TAB;
      page.answer.is = answer;
      await page.showPage();
      await page.settle();
      assert.deepEqual([page.view, page.url], ["doc", DOC]);
      const words = page.said.at(-1);
      const again = await page.reload();
      assert.deepEqual([...stands(again), again.said.includes(words)], [...stands(page), false], words);
      // And with nothing on screen to keep: the list, without the words.
      const fresh = tab();
      fresh.pointed.at = TAB;
      fresh.answer.is = answer;
      fresh.load();
      await fresh.settle();
      assert.deepEqual([fresh.view, fresh.said.includes(words)], ["list", true]);
      const next = await fresh.reload();
      assert.deepEqual([next.view, next.said.includes(words)], ["list", false]);
    }
  });

  it("stands on the same view in a browser started again, which knows of no press", async () => {
    const page = await onDocument();
    await press(page, MARKS);
    await back(page);
    page.pointed.at = null;
    assert.deepEqual(stands(await page.reload()), stands(page));
    page.room("settings");
    assert.deepEqual(stands(await page.reload()).slice(0, 1), ["settings"]);
  });
});

describe("a press made while the tab was asleep (D401)", () => {
  /** What each press leaves on screen over a document, and how deep in the history. */
  const ANSWERS = /** @type {const} */ ([
    [{ at: 9 }, "list", null, 0],
    [{ marks: true, at: 9 }, "marks", null, 2],
    [{ cloud: true, at: 9 }, "cloud", null, 2],
    [{ tabId: 7, at: 9 }, "doc", PAGE.url, 1],
  ]);

  it("is answered over the document the tab had stood on, the list too, and once", async () => {
    for (const [pressed, view, url, depth] of ANSWERS) {
      const page = await onDocument();
      await press(page, MARKS);
      await back(page);
      page.pointed.at = pressed;
      const woken = await page.reload();
      assert.deepEqual([woken.view, woken.url, woken.depth()], [view, url, depth]);
      assert.deepEqual(stands(await woken.reload()), stands(woken), `${view}, loaded again`);
    }
  });

  it("walks to the list from under everything that stood over it", async () => {
    const page = await onDocument();
    await press(page, MARKS);
    await open(page, OTHER);
    assert.equal(page.depth(), 3);
    page.pointed.at = { at: 9 };
    const woken = await page.reload();
    assert.deepEqual([woken.view, woken.depth(), woken.said.includes("doc"), woken.said.includes("marks")], ["list", 0, false, false]);
  });

  for (const kind of /** @type {const} */ (["settings", "vocab"])) {
    it(`takes the ${kind} away that the tab had been left in`, async () => {
      for (const [pressed, view, url, depth] of ANSWERS) {
        const page = await onDocument();
        await press(page, MARKS);
        await back(page);
        page.room(kind);
        page.pointed.at = pressed;
        const woken = await page.reload();
        assert.deepEqual([woken.standing, woken.covered, woken.frames.length], [null, false, 0], view);
        assert.deepEqual([woken.view, woken.url, woken.depth()], [view, url, depth]);
      }
    });
  }

  it("leaves the settings standing when there was none", async () => {
    /** @type {[string, (page: any) => Promise<unknown>][]} */
    const roads = [
      ["over a document", async (page) => (await press(page, MARKS), await back(page), page.room("settings"))],
      ["over a page read from its tab", async (page) => (await press(page, TAB), page.room("settings"))],
      ["from the saved phrases, after a reload before", async (page) => (await press(page, MARKS), await back(page), page.room("vocab"), page.settle())],
      ["by a step forward, over a page read since", async (page) => (page.room("settings"), await back(page), await press(page, TAB), page.history.go(1), page.settle())],
    ];
    for (const [name, road] of roads) {
      const page = await onDocument();
      await road(page);
      let again = await page.reload();
      if (name.startsWith("from")) {
        again.room("settings");
        again = await again.reload();
      }
      assert.deepEqual([again.standing, again.depth()], ["settings", 2], name);
    }
  });

  it("is not taken for answered by what the settings were opened over", async () => {
    // Read live, the page has no entry of its own: under the settings lies
    // an entry that has not seen the press, and the page is read again.
    const page = await onDocument();
    await press(page, TAB);
    page.room("settings");
    const again = await page.reload();
    again.leaveRoom();
    await again.settle();
    assert.deepEqual([again.standing, again.view, again.url], [null, "doc", PAGE.url]);
  });
});

describe("where the reader says that a press is answered (D400)", () => {
  it("is every view but a text, and a text that is not read live", () => {
    assert.match(bodyOf(reader, "enterView"), /\n  if \(room !== "doc"\) pressAnswered\(\);/);
    assert.match(reader, /\n  shown =\n    piece\.origin === "book"[\s\S]{0,420}?\n  if \(piece\.origin !== "live"\) pressAnswered\(\);/);
    assert.match(bodyOf(reader, "renderLive"), /showNotice\(t\("reader_no_article"\)\);\s*if \(shown === null\) void showLibrary\(\);\s*else pressAnswered\(\);/);
  });

  it("keeps the stamp on the entry the tab stands on, and once (D401)", async () => {
    const page = await onDocument();
    await press(page, MARKS);
    assert.deepEqual([pressSeen(page.history.state), page.depth()], [5, 2]);
    await back(page);
    assert.equal(pressSeen(page.history.state), 5, "an entry stepped back onto has not seen the press");
    // Browsers limit how often a page may write its history.
    let writes = 0;
    page.history.replaceState = () => void (writes += 1);
    await page.openSaved(DOC);
    assert.equal(writes, 0, "every turn of a book writes the same stamp again");
  });
});
