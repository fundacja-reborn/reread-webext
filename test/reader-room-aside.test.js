import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { docState } from "../src/lib/reader/history-state.js";
import { bodyOf } from "./openings.js";
import { tab } from "./reader-views.js";

/**
 * The settings left in the middle of a download or an import (D399). They
 * stand in a frame of the reader's page, and taking the frame away cut the
 * work short without a word. Now the frame is put out of sight, works on,
 * is shown again when the settings are opened again, and goes when the work
 * is over - which is when the reader says how it ended.
 */

/** @param {string} path */
const source = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const reader = await source("src/reader/reader.js");
const settings = await source("src/options/options.js");
const styles = await source("src/reader/reader.css");
const guide = await source("docs/GUIDE.md");

const DOC = "https://example.com/a";

/** The settings' own answer while they are at work. @param {Event} event */
const working = (event) => event.preventDefault();

/** A tab on a saved document, with the settings open over it and a download under way. */
async function downloading() {
  const page = tab();
  await page.showPage(true);
  page.history.pushState(docState("article", DOC));
  await page.openSaved(DOC);
  const frame = page.room("settings");
  frame.contentWindow.addEventListener("beforeunload", working);
  page.said.length = 0;
  return { page, frame };
}

describe("the settings left in the middle of a download (D399)", () => {
  it("are out of sight and not taken away, whichever way they are left", async () => {
    /** @type {[string, (page: Awaited<ReturnType<typeof downloading>>["page"]) => void, string, number][]} */
    const ways = [
      ["the arrow", (page) => page.leaveRoom(), "doc", 1],
      ["the browser's Back", (page) => page.history.back(), "doc", 1],
      ["a row of their own menu", (page) => page.ask("library"), "list", 0],
      ["a press in another tab", (page) => {
        page.pointed.at = { marks: true, at: 1 };
        void page.showPage();
      }, "marks", 2],
    ];
    for (const [name, leave, view, depth] of ways) {
      const { page, frame } = await downloading();
      leave(page);
      await page.settle();
      assert.deepEqual([page.standing, page.covered, page.view, page.depth()], [null, false, view, depth], name);
      assert.deepEqual([page.frames.includes(frame), frame.aside, frame.inert], [true, true, true], `${name}: the download is cut short, or the frame still takes presses`);
    }
  });

  it("are taken away at once with nothing under way", async () => {
    const { page, frame } = await downloading();
    frame.contentWindow.removeEventListener("beforeunload", working);
    page.leaveRoom();
    await page.settle();
    assert.deepEqual([page.standing, page.frames.length], [null, 0]);
  });

  it("are the same page when they are opened again, one step over the text", async () => {
    const { page, frame } = await downloading();
    page.leaveRoom();
    await page.settle();
    const again = page.room("settings", false);
    assert.equal(again, frame, "a second copy of the settings knows nothing of the download");
    assert.deepEqual([page.frames.length, frame.aside, frame.inert, frame.sent, page.depth()], [1, false, false, [], 2], "the entry waits for a report the frame gave long ago");
    page.leaveRoom();
    await page.settle();
    assert.deepEqual([page.standing, page.view, page.depth(), frame.aside], [null, "doc", 1, true]);
    // A step forward in the history is the same page too, with no entry added.
    page.history.go(1);
    await page.settle();
    assert.deepEqual([page.standing, page.frames.length, frame.aside, page.depth()], ["settings", 1, false, 2]);
  });

  it("are taken to the section asked for, without an entry of the frame's own", async () => {
    const { page, frame } = await downloading();
    page.leaveRoom();
    await page.settle();
    page.room("settings", false, "dictionaries");
    assert.deepEqual(frame.sent, ["settings#dictionaries"]);
  });

  it("work on behind the saved phrases, and come back from there", async () => {
    const { page, frame } = await downloading();
    page.tell(frame, { act: "room", room: "vocab" });
    const phrases = page.frames.find((/** @type {unknown} */ one) => one !== frame);
    assert.deepEqual([page.standing, page.frames.length, frame.aside], ["vocab", 2, true]);
    page.tell(phrases, { act: "ready" });
    page.tell(phrases, { act: "room", room: "settings" });
    assert.deepEqual([page.standing, page.frames, frame.aside, page.depth()], ["settings", [frame], false, 2], "one room over the reading is one step");
  });

  it("go when the work is over, and the reader says how it ended", async () => {
    const { page, frame } = await downloading();
    page.leaveRoom();
    await page.settle();
    page.said.length = 0;
    page.tell(frame, { act: "done", said: "Downloaded the model." });
    assert.deepEqual([page.frames.length, page.said], [0, ["Downloaded the model."]]);
    // And the next opening is a page of its own again.
    assert.notEqual(page.room("settings"), frame);
  });

  it("go without a word when they have none to say", async () => {
    const { page, frame } = await downloading();
    page.leaveRoom();
    await page.settle();
    page.said.length = 0;
    page.tell(frame, { act: "done" });
    assert.deepEqual([page.frames.length, page.said], [0, []]);
  });

  it("say it themselves while they are on screen", async () => {
    const { page, frame } = await downloading();
    page.tell(frame, { act: "done", said: "Downloaded the model." });
    assert.deepEqual([page.standing, page.frames.length, page.said], ["settings", 1, []]);
    // Also when they were put aside and opened again before the end.
    const second = await downloading();
    second.page.leaveRoom();
    await second.page.settle();
    second.page.room("settings", false);
    second.page.said.length = 0;
    second.page.tell(second.frame, { act: "done", said: "Downloaded the model." });
    assert.deepEqual([second.page.standing, second.page.frames, second.page.said], ["settings", [second.frame], []], "the settings vanish under the reader's eyes");
  });

  it("turn nothing while they are out of sight", async () => {
    const { page, frame } = await downloading();
    page.leaveRoom();
    await page.settle();
    for (const ask of [{ act: "view", view: "library" }, { act: "close" }, { act: "room", room: "vocab" }, { act: "ready" }]) page.tell(frame, ask);
    await page.settle();
    assert.deepEqual([page.standing, page.view, page.depth(), frame.aside], [null, "doc", 1, true]);
  });
});

describe("what the reader says and shows meanwhile (D399)", () => {
  it("says the outcome the way its own fetch ends, and never under a room", () => {
    assert.match(bodyOf(reader, "roomWorkDone"), /if \(said !== ""\) endInstalling\(said, false\);/);
    assert.match(bodyOf(reader, "installMaySpeak"), /return roomShown === null && !bubbleOpen\(\)/, "the sentence is said under the saved phrases, where nobody sees it come");
    assert.match(bodyOf(reader, "closeRoom"), /awaitInstallCalm\(\);\s*\}$/, "a sentence that waited for the room to go is never said");
  });

  it("hides the frame without taking its box away", () => {
    // `display: none` throws a frame's layout away in Gecko, its place on
    // the page included; and the sheet's own `[hidden]` is `!important`.
    assert.match(styles, /\n\.room iframe\[data-aside\] \{\s*position: absolute;\s*inset: 0;\s*visibility: hidden;\s*\}/);
    assert.match(styles, /\n\.room\[hidden\]:has\(> iframe\[data-aside\]\) \{\s*display: block !important;\s*visibility: hidden;\s*\}/);
    assert.match(bodyOf(reader, "putRoomAway"), /frame\.blur\(\);\s*frame\.inert = true;/, "a frame nobody sees keeps the keys that turn the pages");
  });

  it("is promised in the user guide", () => {
    assert.match(guide, /While a translation model or a dictionary is being downloaded or imported in the settings, you can leave them: the work goes on/);
  });
});

describe("the settings' account of their work (D399)", () => {
  /** The functions that keep it, run over a page that only remembers what it was told. */
  function work() {
    /** @type {object[]} */
    const asked = [];
    const cut = ["noteWork", "startWork", "say"].map((name) => {
      const from = settings.search(new RegExp(`\\nfunction ${name}\\(`));
      return settings.slice(from, settings.indexOf("\n}\n", from) + 3);
    });
    const page = new Function(
      "askReader",
      `let atWork = 0, workSaid = "", held = 0; const wake = { letGo() {} }; const document = { getElementById: () => null };
      const holdScreen = () => { held += 1; return () => { held -= 1; }; };
      ${cut.join("")}
      return { startWork, say, get atWork() { return atWork; }, get held() { return held; } };`,
    )((/** @type {object} */ ask) => void asked.push(ask));
    return Object.assign(Object.create(page), { asked });
  }

  it("tells the reader the last line that was not a step on the way", () => {
    const page = work();
    page.say("status", "Before.");
    const finished = page.startWork();
    page.say("status", "Downloading...", "busy");
    page.say("status", "Downloaded.");
    assert.deepEqual([page.atWork, page.held, page.asked], [1, 1, []]);
    finished();
    assert.deepEqual([page.atWork, page.held, page.asked], [0, 0, [{ act: "done", said: "Downloaded." }]]);
  });

  it("does not take a step, or a line of an earlier work, for the outcome", () => {
    const page = work();
    const first = page.startWork();
    page.say("status", "Downloaded.");
    first();
    const second = page.startWork();
    page.say("status", "Reading...", "busy");
    second();
    assert.deepEqual(page.asked.at(-1), { act: "done", said: "" });
  });

  it("is over when the last of two works is", () => {
    const page = work();
    const one = page.startWork();
    const two = page.startWork();
    one();
    assert.deepEqual([page.atWork, page.held, page.asked], [1, 1, []]);
    two();
    assert.deepEqual([page.atWork, page.held, page.asked.length], [0, 0, 1]);
  });

  it("covers every download, import and deletion to its last write", () => {
    for (const name of ["download", "addSelectedModel", "removeDictionary", "downloadDictionary", "resumeImport", "addSelectedDictionary", "downloadFromLink"]) {
      const body = bodyOf(settings, name);
      assert.match(body, /const finished = startWork\(\);/, name);
      assert.match(body, /finally \{\s*(?:if \(row !== null\) \{[^}]*\}\s*)?finished\(\);/, `${name} is not over when it fails`);
    }
    assert.equal(settings.match(/= startWork\(\);/g)?.length, 7, "a work of the settings is not listed here");
    assert.equal(settings.match(/holdScreen\(\)/g)?.length, 2, "a work holds the screen on its own account");
    // The model is written to the database after `running` is let go of.
    assert.match(bodyOf(settings, "download"), /try \{\s*await fetchAndKeep\(row, model, controller\);\s*\} finally/);
    assert.match(bodyOf(settings, "fetchAndKeep"), /running = null;[\s\S]*await putModel\(/);
    assert.match(settings, /window\.addEventListener\("beforeunload", \(event\) => \{\s*if \(atWork === 0\) return;\s*event\.preventDefault\(\);\s*\}\);/);
  });
});
