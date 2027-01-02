import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { ErrorCode, fail, ok } from "../src/lib/protocol.js";
import { docState } from "../src/lib/reader/history-state.js";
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

  it("answers a press made while the tab was asleep", async () => {
    for (const [pressed, view, url, depth] of /** @type {const} */ ([[{ marks: true, at: 9 }, "marks", null, 2], [{ cloud: true, at: 9 }, "cloud", null, 2], [{ tabId: 7, at: 9 }, "doc", PAGE.url, 1]])) {
      const page = await onDocument();
      await press(page, MARKS);
      await back(page);
      page.pointed.at = pressed;
      const woken = await page.reload();
      assert.deepEqual([woken.view, woken.url, woken.depth()], [view, url, depth]);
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

  it("answers the press once more where the tab may keep nothing", async () => {
    const closed = Object.assign(new Map(), {
      get() { throw new Error("no storage"); },
      set() { throw new Error("no storage"); },
    });
    const page = tab([null], closed);
    page.pointed.at = MARKS;
    page.load();
    await page.settle();
    assert.equal(page.view, "marks");
    assert.equal((await page.reload()).view, "marks");
  });
});

describe("where the reader says that a press is answered (D400)", () => {
  it("is every view but a text, and a text that is not read live", () => {
    assert.match(bodyOf(reader, "enterView"), /\n  if \(room !== "doc"\) pressAnswered\(\);/);
    assert.match(reader, /\n  shown =\n    piece\.origin === "book"[\s\S]{0,420}?\n  if \(piece\.origin !== "live"\) pressAnswered\(\);/);
    assert.match(bodyOf(reader, "renderLive"), /showNotice\(t\("reader_no_article"\)\);\s*if \(shown === null\) void showLibrary\(\);\s*else pressAnswered\(\);/);
  });

  it("keeps the stamp alone, in the tab's own storage", () => {
    assert.match(bodyOf(reader, "pressAnswered"), /sessionStorage\.setItem\(ANSWERED_PRESS, String\(sourceAt\)\);/);
    assert.equal(reader.match(/ANSWERED_PRESS/g)?.length, 3);
  });
});
