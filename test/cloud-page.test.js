import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { asCloudState, asDocState, asMarksState, asPictureState, asRoomState, cloudState, docState, marksState, underPicture } from "../src/lib/reader/history-state.js";
import { bodyOf } from "./openings.js";

/**
 * The page of the copy in the reader's cloud as a view of the reader (D370):
 * its place in the tab's history, its two doors, and what a download must
 * not take from a reader who reads on meanwhile. The reader's script runs
 * only in a browser, so its functions are cut out by name and run here over
 * a history that behaves like one.
 */

/** @param {string} path */
const source = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const reader = await source("src/reader/reader.js");
const markup = await source("src/reader/reader.html");
const styles = await source("src/reader/reader.css");
const guide = await source("docs/GUIDE.md");
const privacy = await source("PRIVACY.md");

/**
 * A tab with the reader in it: the functions that turn its views, over a
 * history whose steps arrive later, the way a browser's do. The views of
 * others - the list, the highlights, a document - only say that they stand.
 *
 * @param {unknown[]} entries what the tab's history holds, the last one on top
 */
function tab(entries = [null]) {
  /** @type {string[]} */
  const said = [];
  const doors = { menu: node("menu"), line: node("line"), title: node("title") };
  /** @param {string} name */
  function node(name) {
    return { hidden: false, title: "", name, focus: () => void said.push(`focus ${name}`), setAttribute() {}, querySelector: () => null };
  }
  /** What the background points the reader at; nothing is the list. @type {{ at: unknown }} */
  const pointed = { at: null };
  const stack = [...entries];
  let at = stack.length - 1;
  /** @type {(event: { state: unknown }) => void} */
  let step = () => {};
  const history = {
    get state() {
      return stack[at] ?? null;
    },
    pushState(/** @type {unknown} */ state) {
      stack.splice(++at, stack.length, structuredClone(state));
    },
    replaceState(/** @type {unknown} */ state) {
      stack[at] = structuredClone(state);
    },
    back: () => history.go(-1),
    go(/** @type {number} */ by) {
      setTimeout(() => {
        if (stack[at + by] === undefined) return void said.push("left the reader");
        at += by;
        step({ state: history.state });
      }, 0);
    },
  };
  const window = { addEventListener: (/** @type {string} */ _name, /** @type {typeof step} */ listener) => void (step = listener) };
  const document = { body: { dataset: /** @type {Record<string, string>} */ ({}) }, title: "" };
  const stepping = reader.slice(reader.indexOf('window.addEventListener("popstate"'));
  const popstate = stepping.slice(0, stepping.indexOf("\n});\n") + 5);
  const cut = ["ownEntry", "onBackPress", "walkToList", "leaveToList", "showCloud", "openCloud", "keepListPlace", "showPage", "setBackDoor", "afterRoom"]
    .map((name) => {
      const from = reader.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
      assert.ok(from > 0, name);
      return reader.slice(from, reader.indexOf("\n}\n", from) + 3);
    })
    .join("");
  const names = {
    asCloudState, asDocState, asMarksState, asPictureState, asRoomState, cloudState, docState, marksState, underPicture,
    history, window, document, said, doors,
    t: (/** @type {string} */ key) => key,
    cloudCopy: { refresh: async () => void said.push("asked") },
    followCloudCopy: () => void said.push("followed"),
    readReaderSource: async () => pointed.at,
    menuButton: doors.menu,
    galleryOpen: () => false,
    closePicture() {},
    openRoom() {},
    hideNotice() {},
  };
  const page = new Function(
    ...Object.keys(names),
    `let shown = null, marksShown = null, unwindToList = false, pictureStep = false, roomShown = null, roomLeavingTo = null, epoch = 0, listPlace = 0, sourceAt = 0, cloudOpener = null, scrollY = 0;
    const library = { hidden: true }, marksSection = { hidden: true }, navLibrary = {}, navMarks = {}, navSearch = {}, toLibraryEndButton = null, cloudTitle = doors.title;
    const toLibraryButton = { hidden: true, title: "", setAttribute() {} };
    const cloudOnScreen = () => document.body.dataset.view === "cloud";
    const scrollTo = (x, y) => { scrollY = y; };
    const enterView = (room) => { document.body.dataset.view = room; said.push(room); };
    const leaveDocView = () => { shown = null; };
    const startListOver = () => said.push("search taken back");
    const showLibrary = async (visit) => { leaveDocView(); enterView("list"); marksShown = null; library.hidden = false; marksSection.hidden = true; toLibraryButton.hidden = true; if (visit?.keepPlace) { scrollTo(0, listPlace); said.push("at " + listPlace); } };
    const showMarks = async (scope) => { keepListPlace(); leaveDocView(); enterView("marks"); marksShown = { scope }; library.hidden = true; marksSection.hidden = false; };
    const openSaved = async (url) => { keepListPlace(); enterView("doc"); shown = { url, origin: "saved" }; marksShown = null; library.hidden = true; marksSection.hidden = true; };
    const openBook = openSaved;
    ${cut}
    ${popstate}
    return {
      showPage, onBackPress, leaveToList, afterRoom, openCloud, showMarks, openSaved, showLibrary,
      live: () => { enterView("doc"); shown = { url: "live", origin: "live" }; library.hidden = true; },
      scroll: (y) => { scrollY = y; },
      get view() { return document.body.dataset.view; },
      get back() { return toLibraryButton.hidden ? null : toLibraryButton.title; },
      get list() { return !library.hidden; },
      get quotes() { return !marksSection.hidden; },
      get rows() { return [navLibrary.hidden, navMarks.hidden, navSearch.hidden]; },
    };`,
  )(...Object.values(names));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 25));
  return Object.assign(page, { said, doors, pointed, history, document, settle, depth: () => at });
}

const DOC = "https://example.com/a";

describe("the copy's page as a view of the reader (D370)", () => {
  it("is a step of the tab's own: Back leads to what it was opened over, forward to it again", async () => {
    const page = tab();
    await page.showPage(true);
    page.scroll(900);
    page.openCloud(page.doors.line);
    assert.deepEqual([page.view, page.list, page.quotes, page.back, page.document.title], ["cloud", false, false, "reader_back_to_list", "cloud_title - re/read"]);
    assert.deepEqual(page.rows, [false, false, true], "the menu lacks a way out of the page, or searches in it");
    page.said.length = 0;
    page.onBackPress();
    await page.settle();
    assert.deepEqual([page.view, page.depth(), page.said], ["list", 0, ["list", "at 900", "focus line"]], "the list is not where it was left, or the keyboard is lost");
    page.history.go(1);
    await page.settle();
    assert.deepEqual([page.view, page.list], ["cloud", false]);
    // Back from a document later on is not a return from here.
    page.onBackPress();
    await page.settle();
    page.history.pushState(docState("article", DOC));
    await page.openSaved(DOC);
    page.said.length = 0;
    page.onBackPress();
    await page.settle();
    assert.deepEqual(page.said, ["list", "at 900"]);
  });

  it("puts the keyboard at its heading when it is opened by a door, and leaves it alone on a step of the history", async () => {
    const page = tab();
    await page.showPage(true);
    page.openCloud(page.doors.menu);
    assert.ok(page.said.includes("focus title"));
    page.said.length = 0;
    page.history.back();
    await page.settle();
    page.history.go(1);
    await page.settle();
    assert.deepEqual(page.said.filter((/** @type {string} */ one) => one.startsWith("focus")), ["focus menu"]);
  });

  it("names the way back by what lies under it, after a reload too", async () => {
    for (const [over, back] of /** @type {const} */ ([["doc", "back_to_reading"], ["marks", "reader_marks_back"], ["list", "reader_back_to_list"]])) {
      const page = tab();
      await page.showPage(true);
      if (over === "doc") {
        page.history.pushState(docState("article", DOC));
        await page.openSaved(DOC);
      } else if (over === "marks") {
        page.history.pushState(marksState(null));
        await page.showMarks(null);
      }
      page.openCloud(page.doors.menu);
      assert.deepEqual([page.view, page.back], ["cloud", back], over);
      const again = tab([null, page.history.state]);
      await again.showPage(true);
      assert.deepEqual([again.view, again.back, again.said.filter((/** @type {string} */ one) => one === "list")], ["cloud", back, []], `${over}, reloaded`);
      page.onBackPress();
      await page.settle();
      assert.equal(page.view, over);
    }
    // A page read live has no entry of its own: Back from here is the list.
    const live = tab();
    live.live();
    live.openCloud(live.doors.menu);
    assert.equal(live.back, "reader_back_to_list");
  });

  it("is walked through by every door named for the list, which starts the list over", async () => {
    const page = tab();
    await page.showPage(true);
    page.history.pushState(docState("article", DOC));
    await page.openSaved(DOC);
    page.openCloud(page.doors.menu);
    page.history.pushState(marksState(null));
    await page.showMarks(null);
    page.openCloud(page.doors.menu);
    page.said.length = 0;
    page.leaveToList();
    await page.settle();
    assert.deepEqual([page.view, page.depth(), page.said], ["list", 0, ["search taken back", "list"]], "the walk stops at the page, or shows a view on its way");
    // The popup's row asks for the same from outside.
    page.openCloud(page.doors.menu);
    await page.showPage();
    await page.settle();
    assert.deepEqual([page.view, page.depth()], ["list", 0]);
  });

  it("is opened by the menus of the settings and the saved phrases, one step over what stood there (D393)", async () => {
    // A reader opened by the press, and one that stands over a document.
    for (const over of ["list", "doc"]) {
      const page = tab();
      if (over === "doc") {
        await page.showPage(true);
        page.history.pushState(docState("article", DOC));
        await page.openSaved(DOC);
      }
      const depth = page.depth();
      page.pointed.at = { cloud: true, at: 1 };
      await page.showPage(over === "list");
      assert.deepEqual([page.view, page.depth()], ["cloud", depth + 1], over);
      // Pressed again, and after a reload: the same page, not a second one over it.
      await page.showPage();
      await page.showPage(true);
      assert.deepEqual([page.view, page.depth()], ["cloud", depth + 1], `${over}, pressed again`);
      page.onBackPress();
      await page.settle();
      assert.equal(page.view, over);
    }
  });

  it("is opened when a room over the reading is left for it, and not twice when the room stood over it (D393)", async () => {
    const page = tab();
    await page.showPage(true);
    assert.equal(page.afterRoom(null), false);
    assert.equal(page.afterRoom("cloud"), true);
    assert.deepEqual([page.view, page.depth()], ["cloud", 1]);
    page.said.length = 0;
    assert.equal(page.afterRoom("cloud"), true);
    assert.deepEqual([page.view, page.depth(), page.said], ["cloud", 1, ["followed", "asked"]], "a connection ended in the room is not heard of");
  });

  it("reads back its own entry and no other", () => {
    for (const over of /** @type {const} */ (["list", "marks", "doc"])) assert.deepEqual(asCloudState(cloudState(over)), { over });
    for (const other of [null, undefined, 1, "cloud", {}, { over: "list" }, { reread: "marks", over: "list" }, { reread: "cloud" }, { reread: "cloud", over: "settings" }, docState("article", DOC), marksState(null)]) {
      assert.equal(asCloudState(other), null);
    }
    assert.deepEqual([asDocState(cloudState("doc")), asMarksState(cloudState("marks")), asRoomState(cloudState("list")), asPictureState(cloudState("list"))], [null, null, null, null]);
  });

  it("follows the view, and the files being written or read - and no selection", () => {
    assert.match(bodyOf(reader, "enterView"), /document\.body\.dataset\["view"\] = room;\s*followCloudCopy\(\);/);
    assert.match(bodyOf(reader, "followCloudCopy"), /cloudCopy\.follow\(\{ here: cloudOnScreen\(\), covered: roomShown !== null, busy: exportBusy !== null \|\| importBusy \}\);/);
    assert.match(bodyOf(reader, "setImportBusy"), /followCloudCopy\(\);/);
    // The settings and the saved phrases stand over the page without turning it (D396).
    assert.match(bodyOf(reader, "openRoom"), /roomShown = kind;\s*followCloudCopy\(\);/);
    // Closed, they uncover it only where the reader stays on it: on the way
    // to another view it would count as seen, and its report would go unread.
    assert.doesNotMatch(bodyOf(reader, "closeRoom"), /followCloudCopy/);
    assert.match(bodyOf(reader, "leaveRoom"), /closeRoom\(\);\s*if \(!afterRoom\(leavingFor\)\) followCloudCopy\(\);/);
    assert.match(reader, /closeRoom\(\);\s*if \(afterRoom\(leavingFor\)\) return;\s*if \(!unwindToList\) \{\s*(?:\/\/[^\n]*\n\s*)*followCloudCopy\(\);\s*return;/);
    assert.match(bodyOf(reader, "renderExportControls"), /followCloudCopy\(\);/);
  });

  it("opens by the menu's row, which puts the menu away, and by the list's two doors", () => {
    assert.match(reader, /navCloud\?\.addEventListener\("click", \(\) => \{\s*setPanel\(menuButton, menuPanel, false\);\s*openCloud\(menuButton\);\s*\}\);/);
    // The doors stand without a connection too (D383): then there is no
    // page to open, and they lead to the settings where one is made.
    for (const door of ["libraryCloudLink", "libraryCloudDoor"]) {
      assert.ok(reader.includes(`${door}?.addEventListener("click", () => onCloudDoor(${door}));`), door);
    }
  });

  it("is where a door leads on a connected device, and the settings on any other", () => {
    for (const [here, leads] of /** @type {[boolean | null, string][]} */ ([[true, "page"], [false, "settings"], [null, "settings"]])) {
      /** @type {string[]} */
      const went = [];
      new Function("cloudHere", "door", "openCloud", "setUpCloud", bodyOf(reader, "onCloudDoor").slice(1, -1))(
        here, "the door", (/** @type {unknown} */ door) => went.push("page", String(door)), () => went.push("settings"),
      );
      assert.equal(went[0], leads, String(here));
      if (leads === "page") assert.equal(went[1], "the door", "the keyboard does not know where to go back to");
    }
  });
});

describe("where the copy stands on the page (D370)", () => {
  /** @param {string} id */
  const section = (id) => {
    const from = markup.indexOf(`<section id="${id}"`);
    assert.ok(from > 0, id);
    let depth = 0;
    for (const tag of markup.slice(from).matchAll(/<(\/?)section\b/g)) {
      depth += tag[1] === "/" ? -1 : 1;
      if (depth === 0) return markup.slice(from, from + tag.index);
    }
    return assert.fail(id);
  };

  it("is a view beside the list, with the ids and the class it had under it (D176)", () => {
    const page = section("cloud-copy");
    assert.match(page, /^<section id="cloud-copy" class="cloud-copy" aria-labelledby="cloud-copy-title" hidden>\s*<h1 id="cloud-copy-title" tabindex="-1" data-i18n="cloud_title">/);
    for (const id of ["cloud-send", "cloud-receive", "cloud-last-sent", "cloud-last-received", "cloud-progress", "cloud-progress-bar", "cloud-stage", "cloud-keep-open", "cloud-stop", "cloud-status"]) {
      assert.equal(page.split(`id="${id}"`).length, 2, id);
    }
    assert.match(page, /<p id="cloud-status" class="status report cloud-report" role="status"><\/p>/);
    // A line of the bar that grows by a long title pushes the hint under the window's edge, not Stop (D373).
    assert.match(page, /<p id="cloud-stage" class="export-stage"><\/p>\s*<p class="transfer">\s*<button type="button" id="cloud-stop"[^>]*>[^<]*<\/button>\s*<\/p>\s*<!--[^>]*-->\s*<p class="hint" id="cloud-keep-open"/);
    assert.match(styles, /\.cloud-copy > :is\(\.export-progress, \.cloud-report\) \{\s*scroll-margin-bottom: 0\.75rem;/);
    // The two sentences about grey buttons stand over them.
    assert.ok(page.indexOf('id="cloud-none"') < page.indexOf('id="cloud-send"') && page.indexOf('id="cloud-waits"') < page.indexOf('id="cloud-send"'));
  });

  it("says under the buttons how the data is protected, in the words of the part under the list, and once (D389)", async () => {
    const page = section("cloud-copy");
    assert.match(page, /<p id="cloud-status"[^>]*><\/p>\s*<!--[^>]*-->\s*<p class="hint cloud-safe" data-i18n="reader_cloud_safe">[^<]*<\/p>\s*$/);
    for (const [locale, sealed] of Object.entries({ en: "end-to-end", pl: "end-to-end", de: "Ende-zu-Ende", fr: "de bout en bout", es: "de extremo a extremo", uk: "наскрізне" })) {
      const catalog = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      assert.ok(catalog.reader_cloud_safe.message.includes(sealed) && !catalog.reader_cloud_hint.message.includes(sealed), `${locale}: the page says it twice`);
    }
    assert.match(guide, /and under them a paragraph on how your data is protected\./);
  });

  it("leaves the list its two doors and nothing of the page: a cloud beside the title, and a part after Import and export (D383)", () => {
    const list = section("library");
    assert.doesNotMatch(section("transfer"), / id="[^"]*cloud/, "the files' part still holds a door of the sync");
    assert.match(
      section("library-cloud"),
      /^<section id="library-cloud" class="transfer-section library-cloud" aria-labelledby="library-cloud-title" hidden>\s*<h2 id="library-cloud-title" data-i18n="cloud_title">[^<]*<\/h2>\s*<p class="hint" id="library-cloud-about" data-i18n="reader_cloud_about">[^<]*<\/p>\s*<p class="hint" data-i18n="reader_cloud_safe">[^<]*<\/p>\s*<p class="transfer">\s*<button type="button" id="library-cloud-link" aria-labelledby="library-cloud-title library-cloud-link" data-i18n="options_cloud_setup">[^<]*<\/button>\s*<\/p>\s*$/,
    );
    assert.ok(list.indexOf('id="transfer"') < list.indexOf('id="library-cloud"'));
    assert.deepEqual(
      [...list.matchAll(/ id="([^"]*cloud[^"]*)"/g)].map((match) => match[1]),
      ["library-cloud-door", "cloud-off-gap", "library-cloud", "library-cloud-title", "library-cloud-about", "library-cloud-link"],
    );
  });

  it("is a cloud whole or struck through, and its place empty until the device has been asked (D383)", () => {
    const door = markup.slice(markup.indexOf('id="library-cloud-door"'), markup.indexOf("</button>", markup.indexOf('id="library-cloud-door"')));
    assert.match(door, /data-i18n-title="cloud_title"[\s\S]*data-i18n-aria-label="cloud_title"/);
    assert.doesNotMatch(door.slice(0, door.indexOf(">")), /hidden|data-cloud/, "the markup answers for the device");
    // One shape in both, or the button would change its drawing with its state.
    const shapes = [...door.matchAll(/d="(M4\.75 12\.5[^"]+)"/g)].map((match) => match[1]);
    assert.equal(shapes.length, 2);
    assert.equal(shapes[0], shapes[1]);
    assert.match(door, /class="reader-icon cloud-on"[\s\S]*class="reader-icon cloud-off"[\s\S]*mask="url\(#cloud-off-gap\)"[\s\S]*d="M2\.75 2\.75l10\.5 10\.5"/);
    const bare = styles.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(bare, /\.cloud-door:not\(\[data-cloud\]\) \{\s*visibility: hidden;\s*\}/);
    assert.match(bare, /\.cloud-door\[data-cloud="on"\] > \.cloud-off,\s*\.cloud-door\[data-cloud="off"\] > \.cloud-on \{\s*display: none;\s*\}/);
  });

  it("wears the list's column, the colophon, and the paper's row of the Aa panel alone", () => {
    assert.match(styles, /body\.reader:has\(#library:not\(\[hidden\]\)\),\s*body\.reader\[data-view="cloud"\] \{\s*max-width: 46rem;/);
    assert.match(styles, /body\.reader\[data-view="cloud"\] \.page-end \{\s*display: block;/);
    assert.match(styles, /body\.reader\[data-view="cloud"\] \.reader-setting:not\(#theme-setting\) \{\s*display: none;/);
    assert.match(markup, /<div class="reader-setting" id="theme-setting" data-scope="page">\s*<span class="reader-setting-name" data-i18n="reader_theme">/);
  });

  it("is told of where it is now, and of nowhere else", async () => {
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalog = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      const title = catalog.cloud_title.message;
      assert.ok(catalog.options_cloud_where_to_send.message.includes(title), `${locale}: the settings do not name the page's row`);
      assert.ok(!catalog.options_cloud_where_to_send.message.includes(catalog.transfer_heading.message), locale);
      // The struck-through cloud is named as the sync is, and then what a press does.
      assert.ok(catalog.reader_cloud_off.message.startsWith(title) && catalog.reader_cloud_off.message.length > title.length + 3, locale);
      for (const key of ["reader_cloud_about", "reader_cloud_about_dropbox"]) assert.ok(catalog[key].message.includes("WebDAV"), `${locale} ${key}`);
      // What is done to the data before Send, by the button's own name, and
      // the settings' own words for the encryption.
      const safe = catalog.reader_cloud_safe.message;
      const sealed = /** @type {Record<string, string>} */ ({ en: "end-to-end", pl: "end-to-end", de: "Ende-zu-Ende", fr: "de bout en bout", es: "de extremo a extremo", uk: "наскрізне" })[locale] ?? "";
      assert.ok(sealed.length > 0 && safe.includes(sealed) && catalog.options_cloud_intro.message.includes(sealed), `${locale}: the encryption is called otherwise than in the settings`);
      assert.ok(safe.includes(catalog.reader_cloud_send.message), `${locale}: Send is not named`);
    }
    assert.match(guide, /\*\*Where to find it\.\*\* At the end of the line with the reading list's title there is a cloud icon\. While no cloud is connected the cloud is struck through, and pressing it opens the settings described above\. Once the device is connected the cloud is whole, and pressing it opens the page with \*\*Send\*\* and \*\*Download\*\*\./);
    assert.match(guide, /\*\*The page\.\*\* Once a device is connected, the menu of the reader, of the saved phrases and of the settings also has a \*\*Sync through your cloud\*\* row, which opens the same page\./);
    assert.match(guide, /Keep the tab open until a sending or a download ends\. You can leave the page for the reading list or a document in the same tab in the meantime: the work goes on/);
    assert.match(guide, /A document that was to be deleted here stays if you open it after pressing \*\*Download\*\* in the frame; the next download asks about it again, unless you have read on in it by then\./);
    assert.match(privacy, /\*\*Send\*\* or \*\*Download\*\* on the page \*\*Sync through your cloud\*\* in the reader/);
    assert.doesNotMatch(guide + privacy, /foot of the reading list/);
  });

  it("is called syncing, and says in the same breath that it is done by hand with its two buttons (D377)", async () => {
    const SYNC = { en: /\bsync/i, pl: /synchroniz/i, de: /synchronis/i, fr: /synchronis/i, es: /sincroniz|sincronic/i, uk: /синхроніз/i };
    const BY_HAND = { en: "manual", pl: "ręczna", de: "von Hand", fr: "manuelle", es: "manual", uk: "ручна" };
    for (const [locale, sync] of Object.entries(SYNC)) {
      const catalog = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      const two = [catalog.reader_cloud_send.message, catalog.action_download.message];
      assert.match(catalog.cloud_title.message, sync, locale);
      for (const key of ["options_cloud_intro", "options_cloud_intro_dropbox", "reader_cloud_hint"]) {
        const text = catalog[key].message;
        assert.match(text, sync, `${locale}/${key}`);
        for (const button of two) assert.ok(new RegExp(`["„«]\\s?${button}\\s?["”“»]`).test(text), `${locale}/${key} does not name "${button}"`);
      }
      for (const key of ["options_cloud_intro", "options_cloud_intro_dropbox"]) assert.ok(catalog[key].message.includes(BY_HAND[/** @type {keyof typeof BY_HAND} */ (locale)]), `${locale}/${key}`);
      assert.ok(catalog.reader_import_waits.message.includes(catalog.cloud_title.message), locale);
    }
    const title = JSON.parse(await source("src/_locales/en/messages.json")).cloud_title.message;
    const readme = await source("README.md");
    assert.ok(guide.includes(`\n## ${title}\n`) && privacy.includes(`\n## ${title}\n`) && readme.includes(`**${title}.** Optional and manual`));
    for (const text of [guide, privacy, readme]) assert.doesNotMatch(text, /\bset up a copy in your cloud|\*A? ?Copy in your cloud\*/i, "a door is called by its former name");
    // Syncing that happens by itself is still what re/read does not do.
    assert.match(readme, /No accounts, no automatic sync, no telemetry/);
  });
});

describe("a download read through (D370)", () => {
  /**
   * The part of the import that deletes documents, run as it stands.
   *
   * @param {{ named: string[], updated: Record<string, number>, plan?: string[] }} at
   */
  const deleting = async ({ named, updated, plan = named }) => {
    const body = bodyOf(reader, "runBackup");
    const from = body.indexOf("if (removal !== null && !cut) {");
    const part = body.slice(from, body.indexOf("if (offered.settings !== null", from));
    assert.ok(from > 0 && part.includes("recordRemoved"));
    /** @type {{ gone: string[], kept: string[], said: string[] }} */
    const did = { gone: [], kept: [], said: [] };
    const removal = {
      documents: plan.map((docId) => ({ kind: "article", docId, key: `key ${docId}` })),
      marks: [],
      toRecord: plan.map((docId) => ({ key: `key ${docId}` })),
      leftOutMarks: 0,
    };
    const names = {
      removal,
      cut: false,
      leftOut: 0,
      leavingMarks: [],
      pressedAt: 100,
      offered: { progress: { removing: named.map((docId) => ({ docId })) } },
      allPositions: async () => new Map(Object.entries(updated).map(([docId, updatedAt]) => [docId, { updatedAt }])),
      deleteArticle: async (/** @type {string} */ docId) => void did.gone.push(docId),
      deleteBook: async () => assert.fail("no book here"),
      setKeepDeclined() {},
      recordRemoved: async (/** @type {{ key: string }[]} */ rows) => void did.kept.push(...rows.map(({ key }) => key)),
      sentences: did.said,
      plural: (/** @type {number} */ count, /** @type {string} */ key) => `${count} ${key}`,
    };
    await new Function(...Object.keys(names), `return (async () => { ${part} })();`)(...Object.values(names));
    return did;
  };

  it("leaves a document the reader has opened since the press, and forgets its deletion", async () => {
    assert.deepEqual(await deleting({ named: ["a", "b", "c"], updated: { a: 100, b: 101 } }), {
      gone: ["a", "c"],
      kept: ["key a", "key c"],
      said: ["2 reader_backup_removed_done"],
    });
    assert.match(bodyOf(reader, "runBackup"), /const \{ cloud \} = offered;\s*const pressedAt = Date\.now\(\);/);
  });

  it("still deletes only what the frame named", async () => {
    assert.deepEqual((await deleting({ named: ["a"], plan: ["a", "b"], updated: {} })).gone, ["a"]);
  });

  /**
   * `rereadMarks` over a document on screen.
   *
   * @param {{ held: unknown[], stored: unknown[] | Error, shown?: { url: string } | null, leaves?: boolean }} at
   */
  const reread = async ({ held, stored, shown = { url: DOC }, leaves = false }) => {
    /** @type {string[]} */
    const did = [];
    const from = reader.indexOf("async function rereadMarks()");
    const text = reader.slice(from, reader.indexOf("\n}\n", from) + 2);
    const run = new Function(
      "getMarks",
      "deselectMark",
      "repaintMarks",
      "state",
      `let { shown, docMarks } = state; state.leave = () => { shown = { url: "another" }; };
      ${text}
      return async () => { await rereadMarks(); return docMarks; };`,
    );
    /** @type {{ shown: unknown, docMarks: unknown[], leave?: () => void }} */
    const state = { shown, docMarks: held };
    const marks = await run(
      async (/** @type {string} */ url) => {
        did.push(`read ${url}`);
        if (leaves) state.leave?.();
        if (stored instanceof Error) throw stored;
        return stored;
      },
      () => void did.push("put down"),
      () => void did.push("painted"),
      state,
    )();
    return { marks, did };
  };

  it("reads the open document's highlights again, so that the next one drawn does not take the new ones out", async () => {
    const one = { text: "one" };
    const two = { text: "two" };
    assert.deepEqual(await reread({ held: [one], stored: [one, two] }), { marks: [one, two], did: [`read ${DOC}`, "put down", "painted"] });
    // Nothing of this document changed: the highlight in hand stays in hand.
    assert.deepEqual(await reread({ held: [one], stored: [{ ...one }] }), { marks: [one], did: [`read ${DOC}`] });
    assert.deepEqual((await reread({ held: [one], stored: [two], leaves: true })).marks, [one], "one document wears another's highlights");
    assert.deepEqual((await reread({ held: [one], stored: new Error("closed") })).marks, [one]);
    assert.deepEqual(await reread({ held: [], stored: [two], shown: null }), { marks: [], did: [] });
  });

  it("does so after the highlights are written and taken out, and plans them over the library as it stands after the books are laid", () => {
    const running = bodyOf(reader, "runBackup");
    const order = ["await deleteMarksHere(leavingMarks)", "await layBookMarks(", "const standing = await allMarksRows();", "marksImportPlan(laid.documents", "await putMarksRows(rowsOfPlan(plan))", "if (leavingMarks.length > 0 || comingDocs.length > 0) await rereadMarks();", "await takeProgress("].map((part) => running.indexOf(part));
    assert.ok(order.every((place, index) => place > (order[index - 1] ?? 0)), order.join(" "));
  });
});
