import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { cloudState, docState, marksState, roomState } from "../src/lib/reader/history-state.js";
import { ErrorCode, fail, ok } from "../src/lib/protocol.js";
import { tab } from "./reader-views.js";

/**
 * A press made in another tab - Highlights, Offline library, the sync, a
 * page to read - while the settings or the saved phrases stand over the
 * reading (D397). The view used to change under the room, which stayed on
 * top, and the room's entry was left in the middle of the history.
 */

const DOC = "https://example.com/a";
const PAGE = { url: "https://example.com/live", title: "Live", html: "<p>Text</p>" };

/** What each press leaves as the reader's source. */
const PRESSES = /** @type {const} */ ({
  library: null,
  marks: { marks: true, at: 1 },
  cloud: { cloud: true, at: 1 },
  page: { tabId: 7, at: 1 },
});

/** A tab on a saved document opened from the list. */
async function onDocument() {
  const page = tab();
  await page.showPage(true);
  page.history.pushState(docState("article", DOC));
  await page.openSaved(DOC);
  return page;
}

/**
 * @param {Awaited<ReturnType<typeof onDocument>>} page
 * @param {keyof typeof PRESSES} what
 */
async function press(page, what) {
  page.pointed.at = PRESSES[what];
  page.answer.is = ok(PAGE);
  await page.showPage();
  await page.settle();
}

/** A download the room is in the middle of: the settings' own answer. */
const working = (/** @type {Event} */ event) => event.preventDefault();

describe("a press made elsewhere while a room stands over the reading (D397)", () => {
  for (const kind of /** @type {const} */ (["settings", "vocab"])) {
    it(`takes the ${kind} away and shows what was pressed, one step over the text`, async () => {
      for (const [what, view, depth] of /** @type {const} */ ([["marks", "marks", 2], ["cloud", "cloud", 2], ["page", "doc", 1], ["library", "list", 0]])) {
        const page = await onDocument();
        page.room(kind);
        assert.equal(page.depth(), 2);
        await press(page, what);
        assert.deepEqual([page.standing, page.view, page.depth()], [null, view, depth], what);
        assert.equal(page.url, what === "page" ? PAGE.url : null, what);
        if (what === "library" || what === "page") continue;
        // And Back is the text, not the room again.
        page.history.back();
        await page.settle();
        assert.deepEqual([page.standing, page.view, page.url], [null, "doc", DOC], `${what}, back`);
      }
    });
  }

  it("answers over the same view too, without a second copy of it", async () => {
    for (const what of /** @type {const} */ (["marks", "cloud"])) {
      const page = tab();
      await page.showPage(true);
      await press(page, what);
      page.room("settings");
      await press(page, what);
      assert.deepEqual([page.standing, page.view, page.depth()], [null, what, 1], what);
    }
  });

  it("says over the text that the page cannot be read, not under the room", async () => {
    const page = await onDocument();
    page.room("settings");
    page.pointed.at = PRESSES.page;
    page.answer.is = fail(ErrorCode.NO_PAGE);
    await page.showPage();
    assert.equal(page.standing, "settings", "the step back is not a step of the history");
    await page.settle();
    assert.deepEqual([page.standing, page.view, page.url, page.depth()], [null, "doc", DOC, 1]);
  });

  it("is one step back, pressed twice", async () => {
    for (const second of /** @type {const} */ (["marks", "cloud"])) {
      const page = await onDocument();
      page.room("settings");
      page.pointed.at = PRESSES.marks;
      await page.showPage();
      page.pointed.at = PRESSES[second];
      await page.showPage();
      await page.settle();
      // The later press is the one answered.
      assert.deepEqual([page.standing, page.view, page.depth()], [null, second, 2], second);
    }
  });

  it("works in the next room as it did in the first", async () => {
    const page = await onDocument();
    for (const what of /** @type {const} */ (["marks", "cloud"])) {
      page.room("settings");
      await press(page, what);
      assert.deepEqual([page.standing, page.view], [null, what]);
    }
  });

  it("takes away a room whose frame has not reported yet, with no step to take", async () => {
    const page = await onDocument();
    page.room("settings", false);
    assert.equal(page.depth(), 1);
    await press(page, "marks");
    assert.deepEqual([page.standing, page.view, page.depth()], [null, "marks", 2]);
  });

  it("leaves a room that is in the middle of a download, and shows the view when the room is left", async () => {
    for (const [what, view, depth] of /** @type {const} */ ([["marks", "marks", 2], ["cloud", "cloud", 2], ["library", "list", 0]])) {
      const page = await onDocument();
      page.room("settings").addEventListener("beforeunload", working);
      await press(page, what);
      assert.deepEqual([page.standing, page.view, page.depth()], ["settings", "doc", 2], `${what}: the download is cut short, or the history moved under it`);
      page.leaveRoom();
      await page.settle();
      assert.deepEqual([page.standing, page.view, page.depth()], [null, view, depth], `${what}, left`);
    }
  });

  it("answers a second press once the download is over", async () => {
    const page = await onDocument();
    const room = page.room("settings");
    room.addEventListener("beforeunload", working);
    await press(page, "marks");
    room.removeEventListener("beforeunload", working);
    await press(page, "cloud");
    assert.deepEqual([page.standing, page.view, page.depth()], [null, "cloud", 2]);
  });

  it("gives way to a row pressed in the room's own menu afterwards", async () => {
    const page = await onDocument();
    page.room("settings").addEventListener("beforeunload", working);
    await press(page, "marks");
    page.ask("library");
    await page.settle();
    assert.deepEqual([page.standing, page.view, page.depth()], [null, "list", 0]);
    // And nothing of the press is left for the next room.
    page.room("vocab");
    page.leaveRoom();
    await page.settle();
    assert.deepEqual([page.standing, page.view, page.depth()], [null, "list", 0]);
  });

  it("reads a page under a download at once, while its tab is there", async () => {
    const page = await onDocument();
    page.room("settings").addEventListener("beforeunload", working);
    await press(page, "marks");
    await press(page, "page");
    assert.deepEqual([page.standing, page.url, page.depth()], ["settings", PAGE.url, 2]);
    page.pointed.at = null;
    page.leaveRoom();
    await page.settle();
    assert.deepEqual([page.standing, page.view, page.url], [null, "doc", PAGE.url], "the page read is not what the room is left for");
  });

  it("asks nothing of a frame that is not ours to ask", async () => {
    const page = await onDocument();
    const room = page.room("settings");
    room.dispatchEvent = () => {
      throw new Error("SecurityError");
    };
    await press(page, "marks");
    assert.deepEqual([page.standing, page.view], [null, "marks"]);
  });

  it("is told of a download and of an import by the settings themselves", async () => {
    // The question is the browser's, for a tab about to close; the answer
    // covers a model on its way and a dictionary or a model being read in.
    const settings = await readFile(new URL("../src/options/options.js", import.meta.url), "utf8");
    assert.match(settings, /window\.addEventListener\("beforeunload", \(event\) => \{\s*if \(running === null && !importing\) return;\s*event\.preventDefault\(\);\s*\}\);/);
  });

  it("is promised in the user guide", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /from another tab or from the toolbar popup closes them and shows what you opened\. While a translation model or a dictionary is being downloaded or imported in the settings, they stay open/);
  });

  it("does not change what a press does with no room over the text", async () => {
    const page = await onDocument();
    await press(page, "marks");
    assert.deepEqual([page.view, page.depth(), page.history.state], ["marks", 2, marksState(null)]);
  });
});

describe("a tab reloaded with a room standing over the reading (D398)", () => {
  /** What lay under the room, by the entry it left in the history. */
  const UNDER = /** @type {const} */ ([
    ["the list", null, "list", null],
    ["a document", docState("article", DOC), "doc", DOC],
    ["the highlights", marksState(null), "marks", null],
    ["the page of the sync", cloudState("list"), "cloud", null],
  ]);

  for (const [name, entry, view, url] of UNDER) {
    it(`opens the room again, and ${name} when it is left`, async () => {
      const page = tab([null, entry, roomState("settings")].filter((one, at) => at === 0 || one !== null));
      const depth = page.depth();
      page.load();
      await page.settle();
      assert.deepEqual([page.standing, page.depth(), page.history.state], ["settings", depth, roomState("settings")]);
      page.leaveRoom();
      await page.settle();
      assert.deepEqual([page.standing, page.view, page.url, page.depth()], [null, view, url, depth - 1]);
    });
  }

  it("is left by one press of the arrow, whatever was pressed elsewhere before the reload", async () => {
    for (const what of /** @type {const} */ (["marks", "cloud"])) {
      const page = tab([null, what === "marks" ? marksState(null) : cloudState("list"), roomState("vocab")]);
      page.pointed.at = PRESSES[what];
      page.load();
      await page.settle();
      assert.equal(page.depth(), 2, `${what}: a second entry over the room's`);
      page.leaveRoom();
      await page.settle();
      assert.deepEqual([page.standing, page.view, page.depth()], [null, what, 1], what);
    }
  });

  it("answers a press made elsewhere, and a row of the room's menu, in place of what lay under it", async () => {
    const pressed = tab([null, docState("article", DOC), roomState("settings")]);
    pressed.load();
    await press(pressed, "marks");
    assert.deepEqual([pressed.standing, pressed.view, pressed.depth()], [null, "marks", 2]);
    const asked = tab([null, docState("article", DOC), roomState("settings")]);
    asked.load();
    asked.ask("library");
    await asked.settle();
    assert.deepEqual([asked.standing, asked.view, asked.depth()], [null, "list", 0]);
  });

  it("asks at once with no room standing", async () => {
    const page = tab([null, docState("article", DOC)]);
    page.load();
    await page.settle();
    assert.deepEqual([page.view, page.url, page.depth()], ["doc", DOC, 1]);
  });
});
