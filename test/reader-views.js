import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { describeError } from "../src/lib/messages.js";
import { ErrorCode, Message, asPage, asResult, fail } from "../src/lib/protocol.js";
import { asRoomRequest } from "../src/lib/room-frame.js";
import { asCloudState, asDocState, asMarksState, asPictureState, asRoomState, cloudState, docState, marksState, roomState, underPicture } from "../src/lib/reader/history-state.js";

/**
 * The reader's views and the tab's history under them, for the tests that
 * walk between them. The reader's script runs only in a browser, so its
 * functions are cut out by name and run here.
 */

const reader = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");

/** A room's frame: a window that can be asked things and sent to an address, and nothing in it. */
class Frame {
  title = "";
  src = "";
  isConnected = false;
  inert = false;
  aside = false;
  /** @type {Frame[]} */
  box = [];
  /** @type {string[]} */
  sent = [];
  contentWindow = Object.assign(new EventTarget(), { location: { replace: (/** @type {string} */ address) => void this.sent.push(address) } });
  focus() {}
  blur() {}
  setAttribute() {
    this.aside = true;
  }
  removeAttribute() {
    this.aside = false;
  }
  remove() {
    this.box.splice(this.box.indexOf(this), 1);
  }
}

/**
 * A tab with the reader in it: the functions that turn its views, over a
 * history whose steps arrive later, the way a browser's do. The views of
 * others - the list, the highlights, a document - only say that they stand,
 * and a room is a real opening and a real leaving around a frame that holds
 * nothing but its window.
 *
 * @param {unknown[]} entries what the tab's history holds, the last one on top
 * @param {Map<string, string>} stored what the tab keeps for itself, over a reload too
 * @returns {any}
 */
export function tab(entries = [null], stored = new Map()) {
  /** @type {string[]} */
  const said = [];
  const doors = { menu: node("menu"), line: node("line"), title: node("title") };
  /** @param {string} name */
  function node(name) {
    return { hidden: false, title: "", name, focus: () => void said.push(`focus ${name}`), setAttribute() {}, querySelector: () => null };
  }
  /** What the background points the reader at; nothing is the list. @type {{ at: unknown }} */
  const pointed = { at: null };
  /** What the background answers for the page to read. @type {{ is: unknown }} */
  const answer = { is: fail(ErrorCode.NO_PAGE) };
  const stack = [...entries];
  let at = stack.length - 1;
  /** What the script listens to on its window, by name. @type {Record<string, (event: object) => void>} */
  const heard = {};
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
        heard["popstate"]?.({ state: history.state });
      }, 0);
    },
  };
  const window = { addEventListener: (/** @type {string} */ name, /** @type {(event: object) => void} */ listener) => void (heard[name] = listener), setTimeout: () => 0, clearTimeout() {} };
  const document = {
    body: { dataset: /** @type {Record<string, string>} */ ({}) },
    title: "",
    activeElement: null,
    documentElement: { style: { removeProperty() {} } },
    createElement: () => new Frame(),
  };
  const listeners = ["popstate", "message"]
    .map((name) => {
      const from = reader.slice(reader.indexOf(`window.addEventListener("${name}"`));
      return from.slice(0, from.indexOf("\n});\n") + 5);
    })
    .join("");
  // What the script does last, on every load: a room found standing, or the page's own ask.
  const loading = reader.slice(reader.indexOf("const roomStanding = asRoomState(history.state);"));
  assert.match(loading, /^const roomStanding[^;]*;\nif \(roomStanding !== null\) \{[\s\S]*\n\}\s*$/, "the load ends with something else");
  const cut = ["ownEntry", "onBackPress", "walkToList", "leaveToList", "showCloud", "openCloud", "keepListPlace", "showPage", "setBackDoor", "openRoom", "roomReported", "closeRoom", "leaveRoom", "putRoomAway", "roomAtWork", "roomWorkDone", "afterRoom", "pressAnswered", "wasAnswered"]
    .map((name) => {
      const from = reader.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
      assert.ok(from > 0, name);
      return reader.slice(from, reader.indexOf("\n}\n", from) + 3);
    })
    .join("");
  const names = {
    asCloudState, asDocState, asMarksState, asPictureState, asRoomRequest, asRoomState, cloudState, docState, marksState, roomState, underPicture, asPage, asResult, describeError, ErrorCode, Message,
    HTMLIFrameElement: Frame, HTMLElement: Frame,
    history, window, document, said, doors,
    t: (/** @type {string} */ key) => key,
    cloudCopy: { refresh: async () => void said.push("asked") },
    location: { origin: "here" },
    ANSWERED_PRESS: "answered",
    sessionStorage: { getItem: (/** @type {string} */ key) => stored.get(key) ?? null, setItem: (/** @type {string} */ key, /** @type {string} */ value) => void stored.set(key, value) },
    endInstalling: (/** @type {string} */ words) => void said.push(words),
    awaitInstallCalm: () => void said.push("calm"),
    followCloudCopy: () => void said.push("followed"),
    readReaderSource: async () => pointed.at,
    menuButton: doors.menu,
    galleryOpen: () => false,
    closePicture() {},
    hideNotice() {},
    showNotice: (/** @type {string} */ words) => void said.push(words),
    getArticleMeta: async () => null,
    webext: () => ({ runtime: { getURL: (/** @type {string} */ path) => path, sendMessage: async () => answer.is } }),
  };
  const page = new Function(
    ...Object.keys(names),
    `let shown = null, marksShown = null, unwindToList = false, pictureStep = false, epoch = 0, listPlace = 0, sourceAt = 0, cloudOpener = null, scrollY = 0;
    const library = { hidden: true }, marksSection = { hidden: true }, navLibrary = {}, navMarks = {}, navSearch = {}, toLibraryEndButton = null, cloudTitle = doors.title;
    const toLibraryButton = { hidden: true, title: "", setAttribute() {} };
    let roomShown = null, roomEntry = false, roomPending = null, roomOpener = null, roomLeavingTo = null, roomGoing = false, roomWatch = 0, roomFrame = null, roomAside = null;
    const ROOM_PAGE = { settings: "settings", vocab: "vocab" }, ROOM_READY_MS = 0;
    const frames = [];
    const roomBox = { hidden: true, append: (frame) => { frame.box = frames; frames.push(frame); } };
    const rootWidth = () => 0, holdColumn = () => {}, dressRoomRest = () => {}, closePanels = () => {}, setMarker = () => {}, stopReading = () => {}, dismiss = () => {};
    const renderLive = (page) => { if (page.html === "") { showNotice("no article"); if (shown === null) void showLibrary(); else pressAnswered(); return; } enterView("doc"); shown = { url: page.url, origin: "live" }; marksShown = null; library.hidden = true; marksSection.hidden = true; };
    const cloudOnScreen = () => document.body.dataset.view === "cloud";
    const scrollTo = (x, y) => { scrollY = y; };
    const enterView = (room) => { document.body.dataset.view = room; said.push(room); if (room !== "doc") pressAnswered(); };
    const leaveDocView = () => { shown = null; };
    const startListOver = () => said.push("search taken back");
    const showLibrary = async (visit) => { leaveDocView(); enterView("list"); marksShown = null; library.hidden = false; marksSection.hidden = true; toLibraryButton.hidden = true; if (visit?.keepPlace) { scrollTo(0, listPlace); said.push("at " + listPlace); } };
    const showMarks = async (scope) => { keepListPlace(); leaveDocView(); enterView("marks"); marksShown = { scope }; library.hidden = true; marksSection.hidden = false; };
    const openSaved = async (url) => { keepListPlace(); enterView("doc"); shown = { url, origin: "saved" }; pressAnswered(); marksShown = null; library.hidden = true; marksSection.hidden = true; };
    const openBook = openSaved;
    ${cut}
    ${listeners}
    return {
      showPage, onBackPress, leaveToList, afterRoom, openCloud, showMarks, openSaved, showLibrary, leaveRoom,
      /** The script's own end: what a load does with the entry it stands on. */
      load: () => { ${loading} },
      /** The settings or the saved phrases over the reading, reported for duty. */
      room: (kind, loads = true, section = undefined) => { openRoom(kind, section); if (loads) roomReported(); return roomFrame; },
      /** A row of the standing room's own menu. */
      ask: (view) => { roomLeavingTo = view; leaveRoom(); },
      get standing() { return roomShown; },
      frames,
      /** Whether the room's box covers the window. */
      get covered() { return !roomBox.hidden; },
      get url() { return shown?.url ?? null; },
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
  /** A frame's page asking the reader for something. @param {Frame} frame @param {object} ask */
  const tell = (frame, ask) => heard["message"]?.({ source: frame.contentWindow, origin: "here", data: { reread: "room", ...ask } });
  /** The tab loaded again: its history, its own storage and the last press are there, and nothing else. */
  const reload = async () => {
    const again = tab(stack.slice(0, at + 1), stored);
    again.pointed.at = pointed.at;
    again.answer.is = answer.is;
    again.load();
    await again.settle();
    return again;
  };
  return Object.assign(page, { tell, reload, said, doors, pointed, answer, history, document, settle, depth: () => at });
}
