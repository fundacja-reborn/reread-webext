/**
 * The page of the copy in the reader's cloud (D364, a page of its own since
 * D370): Send and Download, and the doors to them - a row of the reader's
 * menu, on a device that has a connection (`options/cloud-copy.js`), and
 * two in the reading list that stand with one and without (D383): a cloud
 * beside the page's name, struck through while there is no connection, and
 * a part of its own under Import and export. Without a connection those two
 * lead to the settings. A private window can have no sync and has no door.
 *
 * The page is a view of the reader, so what a press started goes on while
 * the reader is back at the list or in a document of the same tab, and
 * stands here when they return.
 *
 * The two presses here talk to the server, and so does what the reader has
 * allowed once for all with the switches under them: a sending after a
 * document is added, and when they are back at the list from one (D406,
 * `sendByItself`), and a download when the list comes on screen (D407,
 * `receiveByItself`). The page opening, the clock, and with the switches off
 * a view changing - none of them does; what a sending is made of stands in
 * `lib/cloud/send.js`, a download in `lib/cloud/receive.js`.
 *
 * Download (D365) reads what the reader's other devices sent and changes
 * nothing here: each copy is handed to the page, which shows it in the
 * import's own frame, one after another, and writes it when the reader says
 * so there. One that nobody asked for has no frame: what is new is added, and
 * what it would delete here waits for the reader to press Download.
 */

import { storageOf } from "../lib/cloud/account.js";
import { CLOUD_AUTO_KEY, asSwitches, oneAtATime, readSwitches, timeToCheck, waitsForReader } from "../lib/cloud/by-itself.js";
import { connectionHere } from "../lib/cloud/connection.js";
import { agreedToSend, mayAlreadySend } from "../lib/cloud/consent.js";
import { dropboxOffered } from "../lib/cloud/dropbox-app.js";
import { keysOf } from "../lib/cloud/key.js";
import { CLOUD_MARK_KEY, asCloudMark, changeCloudMark, readCloudMark } from "../lib/cloud/mark.js";
import { whyNone } from "../lib/cloud/join.js";
import { otherCopies } from "../lib/cloud/receive.js";
import { sendCopy } from "../lib/cloud/send.js";
import { contentsOf } from "../lib/cloud/state.js";
import { StorageError, StorageFault } from "../lib/cloud/storage.js";
import { copySentence, faultSentence, receivedSentence, sentSentence, whereSaid } from "../lib/cloud/words.js";
import { inPrivateContext } from "../lib/browser.js";
import { armSwitches } from "../lib/cloud-switches.js";
import { fileSize, t } from "../lib/i18n.js";
import { onStorageChanged } from "../lib/storage-changes.js";
import { namedInState, openState, packState, printOfState, readContent } from "./cloud-contents.js";
import { isOldCopy, titlesSaid } from "./cloud-receive.js";

/**
 * @typedef {import("../lib/cloud/send.js").SendReport} SendReport
 * @typedef {import("../lib/cloud/send.js").SendStep} SendStep
 * @typedef {import("../lib/cloud/state.js").Content} Content
 * @typedef {import("../lib/cloud/state.js").Library} Library
 * @typedef {import("./cloud-contents.js").CloudState} CloudState
 * @typedef {import("./cloud-receive.js").Ending} Ending
 * @typedef {import("./cloud-receive.js").Turn} Turn
 * @typedef {import("./cloud-receive.js").Brought} Brought
 * @typedef {import("../lib/cloud/mark.js").Seen} Seen
 * @typedef {NonNullable<Awaited<ReturnType<typeof connectionHere>>>} Connected
 */

/**
 * The documents behind some contents, by the reader's own titles.
 *
 * @param {Content[]} contents
 * @returns {string}
 */
const titlesOf = (contents) => titlesSaid(contents.map((content) => content.row.title));

/**
 * What a sending came to, in sentences: how it ended, then what it could
 * not take and why.
 *
 * @param {SendReport} report
 * @param {import("../lib/cloud/account.js").AccountKind} kind
 * @returns {{ text: string, tone?: "error" }}
 */
export function sendingSaid(report, kind) {
  if (report.foreign !== null) {
    return { text: `${copySentence(report.foreign === "other" ? "code" : report.foreign)} ${t("reader_cloud_in_settings")}`, tone: "error" };
  }
  /** @type {string[]} */
  const said = [];
  const large = report.fault === StorageFault.LARGE;
  const failed = report.fault !== null && !(large && report.state);
  if (report.stopped) {
    said.push(t("reader_cloud_stopped"));
  } else if (failed) {
    said.push(report.state ? t("reader_cloud_cut_short") : t("reader_cloud_failed"));
    if (report.fault !== null) said.push(faultSentence(report.fault, kind));
  } else if (report.sent.length === 0) {
    said.push(t("reader_cloud_done_light"));
  } else {
    said.push(t("reader_cloud_done", [report.sent.length.toLocaleString(), fileSize(report.bytes)]));
  }
  if (large && report.state) said.push(t("reader_cloud_too_large", [titlesOf(report.left)]));
  if (report.lost.length > 0) said.push(t("reader_cloud_lost", [titlesOf(report.lost)]));
  return failed || (large && report.state) ? { text: said.join(" "), tone: "error" } : { text: said.join(" ") };
}

/**
 * @param {SendStep} step
 * @returns {string}
 */
function stageSaid(step) {
  switch (step.stage) {
    case "folder":
      return t("reader_cloud_stage_folder");
    case "state":
      return t("reader_cloud_stage_state");
    case "clearing":
      return t("reader_cloud_stage_clearing");
    default:
      return t("reader_cloud_stage_content", [step.at.toLocaleString(), step.count.toLocaleString(), step.content.row.title]);
  }
}

/**
 * What a download with nothing to offer comes to: no other device has sent
 * anything, or what they sent does not open with this device's code.
 *
 * @param {string[]} faults of each copy that did not open
 * @returns {{ text: string, tone?: "error" }}
 */
export function noCopySaid(faults) {
  if (faults.length === 0) return { text: t("reader_cloud_receive_none") };
  const why = whyNone(faults);
  return {
    text:
      why === "other"
        ? `${copySentence("code")} ${t("reader_cloud_receive_in_settings")}`
        : `${t("reader_cloud_receive_failed")} ${copySentence(why)}`,
    tone: "error",
  };
}

/**
 * What a download said, all its devices together: a paragraph for each one
 * that was written or lacks something on the server, then the copies that
 * did not open.
 *
 * @param {Ending[]} endings
 * @param {string[]} faults
 * @returns {{ text: string, tone?: "error" }}
 */
export function endingsSaid(endings, faults) {
  /** @type {string[]} */
  const said = [];
  let error = faults.length > 0;
  for (const ending of endings) {
    if (ending.end === "written") {
      said.push(ending.text);
      if (ending.tone === "error") error = true;
    } else if (ending.end === "nothing" && ending.missing.length > 0) {
      said.push(t("reader_cloud_receive_missing", [titlesSaid(ending.missing)]));
    }
  }
  if (faults.length > 0) {
    const newer = faults.includes("newer") ? [copySentence("newer")] : [];
    said.push([t("reader_cloud_receive_unopened", [faults.length.toLocaleString()]), ...newer].join(" "));
  }
  // "Everything is here" is true of all of it or not said: not over a copy
  // the reader has just put aside.
  if (said.length === 0 && endings.length > 0 && endings.every((ending) => ending.end === "nothing")) {
    said.push(t("reader_cloud_receive_nothing"));
  }
  return { text: said.join("\n"), ...(error ? { tone: /** @type {const} */ ("error") } : {}) };
}

/**
 * What tells a copy from a later one of the same device, off the folder's
 * list alone: nothing is fetched to find out that nothing is new.
 *
 * @param {{ modified: number | null, size: number | null }} state
 * @returns {string}
 */
const stampOf = ({ modified, size }) => `${modified ?? ""}|${size ?? ""}`;

/**
 * A one-way code of some deletions, to tell whether the reader has been told
 * of them.
 *
 * @param {string[]} keys
 * @returns {Promise<string>}
 */
async function codeOf(keys) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode([...keys].sort().join("\n")));
  return Array.from(new Uint8Array(digest).subarray(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The section, wired.
 *
 * @param {{
 *   gather: () => Promise<Library>,
 *   nextPaint: () => Promise<void>,
 *   makeWay: () => void,
 *   offer: (copy: CloudState, turn: Turn) => Promise<Ending>,
 *   known: (connected: boolean) => void,
 *   came: (brought: Brought, asks: boolean) => void,
 * }} page `gather` reads everything a state is made of, off the databases, at the press;
 *   `makeWay` closes a file's frame, which a download's would stand beside; `offer` shows what a
 *   copy brings, writes it when the reader says so, and answers when that is over;
 *   `known` is told whether this device has a connection, each time it has been asked - and never in
 *   a private window, where nothing can be connected; `came` is told what a download that nobody
 *   asked for has brought, and whether it has found deletions the reader has not been told of
 * @returns {{ refresh: () => Promise<void>, sendByItself: () => void, receiveByItself: () => void, follow: (page: { here: boolean, covered?: boolean, busy: boolean, reading?: boolean }) => void }}
 *   `refresh` asks this device whether it has a connection and when it last sent and downloaded;
 *   `follow` is told whether this page is the one on screen, whether the settings or the saved
 *   phrases stand over it, and whether the reader is writing a file or reading one, which holds
 *   the two buttons, and whether a document is being read, which a download begun without a press
 *   gives way to; `sendByItself` and `receiveByItself` are called at the moments either may begin
 *   without a press, and do it where the reader has allowed it and there may be something new
 */
export function armCloudCopy({ gather, nextPaint, makeWay, offer, known, came }) {
  const section = document.getElementById("cloud-copy");
  const row = document.getElementById("nav-cloud");
  const listPart = document.getElementById("library-cloud");
  // The markup's sentence is the one that is true of every package.
  const about = document.getElementById("library-cloud-about");
  if (about !== null && dropboxOffered()) about.textContent = t("reader_cloud_about_dropbox");
  const door = document.getElementById("library-cloud-door");
  const frame = document.getElementById("cloud-connection");
  const where = document.getElementById("cloud-connection-where");
  const toSettings = document.getElementById("cloud-settings");
  const none = document.getElementById("cloud-none");
  if (none !== null && dropboxOffered()) none.textContent = t("reader_cloud_no_connection_dropbox");
  const waits = document.getElementById("cloud-waits");
  const send = document.getElementById("cloud-send");
  const receive = document.getElementById("cloud-receive");
  const stop = document.getElementById("cloud-stop");
  const progress = document.getElementById("cloud-progress");
  const bar = document.getElementById("cloud-progress-bar");
  const stage = document.getElementById("cloud-stage");
  const keepOpen = document.getElementById("cloud-keep-open");
  const last = document.getElementById("cloud-last-sent");
  const lastReceived = document.getElementById("cloud-last-received");
  const deletions = document.getElementById("cloud-deletions");
  const line = document.getElementById("cloud-status");

  /** Null until this device has been asked. @type {boolean | null} */
  let connected = null;
  /** What it has written down about the copy. @type {Awaited<ReturnType<typeof readCloudMark>>} */
  let mark = null;
  /** Where the connection leads, as the settings say it; empty without one. */
  let leads = "";
  /** How many times the device was asked, and which of the askings is on the page. */
  let asking = 0;
  let drawn = 0;
  let here = false;
  /** On screen with nothing over it: what is said here is read. */
  let seen = false;
  /** A document is on screen. */
  let reading = false;
  let busy = false;
  /**
   * The press being answered. A download stands still while its frame waits
   * for the reader: no bar, and nothing to stop.
   *
   * `parted` once the connection it goes by is no longer the device's;
   * `own` is one that nobody pressed a button for (D406).
   *
   * @type {{ act: "send" | "receive", stop: AbortController, moving: boolean, parted: boolean, own: boolean } | null}
   */
  let round = null;
  /** What a moment without a press has asked for and has not begun yet. @type {Set<"send" | "receive">} */
  const owed = new Set();
  /** The contents the server has found too large while this page stands: tried again at a press alone. @type {Set<string>} */
  let refused = new Set();

  /** The list's two doors. Both lead here (D408); the cloud beside the title shows whether there is a connection. */
  const paintDoors = () => {
    const offered = !inPrivateContext();
    if (door !== null) {
      door.hidden = !offered;
      // Unasked, the button has no glyph to show and keeps its place unseen
      // (reader.css): a cloud struck through for a blink on a connected
      // device would be news, and false.
      if (connected === null) delete door.dataset["cloud"];
      else door.dataset["cloud"] = connected ? "on" : "off";
      const name = connected === false ? t("reader_cloud_off") : t("cloud_title");
      door.title = name;
      door.setAttribute("aria-label", name);
    }
    if (listPart !== null) listPart.hidden = !offered;
  };

  const paint = () => {
    if (section !== null) section.hidden = !here;
    // The menu does not list the page it stands in; the list's doors are on
    // another page than this one whenever they can be seen at all. Listed
    // without a connection too (D408): a place that is there only after the
    // settings have been made is not where anybody looks for it.
    if (row !== null) row.hidden = inPrivateContext() || here;
    paintDoors();
    if (where !== null) {
      where.textContent = leads;
      where.hidden = leads.length === 0;
    }
    // Everything of the page stands without a connection, greyed: what there
    // is to press here is seen before it is set up, and the frame has the one
    // thing to do first (D408).
    if (none !== null) none.hidden = connected !== false || round !== null;
    if (frame !== null) {
      frame.hidden = where?.hidden !== false && none?.hidden !== false;
      frame.dataset["cloud"] = none?.hidden === false ? "off" : "on";
      if (toSettings !== null) toSettings.textContent = none?.hidden === false ? t("reader_cloud_set_up") : t("reader_cloud_settings");
    }
    // Said, because the file being written or read is on another page.
    if (waits !== null) waits.hidden = !busy || round !== null;
    const held = busy || round !== null || connected !== true;
    const moving = round?.moving === true;
    const receiving = round?.act === "receive";
    if (last !== null) {
      // How many files are left is written down as they go. The bar right
      // under this line counts them meanwhile, so the number is said again
      // when the sending has ended.
      // And nothing where nothing can have been sent.
      last.textContent = mark === null || connected !== true ? "" : sentSentence(moving && !receiving ? { ...mark, left: 0 } : mark);
      last.hidden = last.textContent.length === 0;
    }
    if (lastReceived !== null) {
      lastReceived.textContent = mark === null || connected !== true ? "" : receivedSentence(mark);
      lastReceived.hidden = lastReceived.textContent.length === 0;
    }
    if (deletions !== null) {
      const asks = Object.values(mark?.connected === true ? mark.seen : {}).reduce((sum, one) => sum + one.asks, 0);
      deletions.textContent = asks === 0 ? "" : t("reader_cloud_deletions_wait", [asks.toLocaleString()]);
      deletions.hidden = asks === 0;
    }
    if (send instanceof HTMLButtonElement) {
      send.disabled = held;
      send.textContent = moving && !receiving ? t("reader_cloud_sending") : t("reader_cloud_send");
    }
    if (receive instanceof HTMLButtonElement) {
      receive.disabled = held;
      receive.textContent = moving && receiving ? t("reader_cloud_receiving") : t("action_download");
    }
    switches.paint(mark);
    if (progress !== null) progress.hidden = !moving;
    if (keepOpen !== null) keepOpen.textContent = receiving ? t("reader_cloud_receive_keep_open") : t("reader_cloud_keep_open");
    bar?.setAttribute("aria-label", receiving ? t("reader_cloud_receive_progress_label") : t("reader_cloud_progress_label"));
  };

  /** @param {string} text @param {"error"} [tone] */
  const say = (text, tone) => {
    if (line === null) return;
    line.textContent = text;
    if (tone === undefined) delete line.dataset["tone"];
    else line.dataset["tone"] = tone;
  };

  const switches = armSwitches({ say });

  /**
   * What answers a press, brought into the window: on a phone this page ends
   * below the window's edge, and Stop and a long answer ended there with it
   * (D373). Only on the page that is on screen - the reader may be at the
   * list or in a document by then, and finds it on the way back.
   *
   * @param {HTMLElement | null} part
   */
  const bring = (part) => {
    if (here) part?.scrollIntoView({ block: "nearest" });
  };

  /** The line, when it says anything. Not for what is said beside a frame, which brings itself. */
  const bringLine = () => {
    if (line?.textContent !== "") bring(line);
  };

  /** @param {number} fraction @param {string} label */
  const show = (fraction, label) => {
    if (bar instanceof HTMLProgressElement) bar.value = fraction;
    if (stage !== null) stage.textContent = label;
  };

  const refresh = async () => {
    const asked = !inPrivateContext();
    const turn = (asking += 1);
    const now = asked ? await readCloudMark().catch(() => null) : null;
    // Asked with the mark and not at the press, so that the page says where
    // it sends before anything is sent (D405).
    const connection = now?.connected === true ? await connectionHere().catch(() => null) : null;
    // Two reads and not one: an asking begun before this one may end after it.
    if (turn < drawn) return;
    drawn = turn;
    mark = now;
    leads = connection === null ? "" : whereSaid(connection.account);
    connected = mark?.connected === true;
    if (asked) await switches.refresh();
    paint();
    if (asked) known(connected);
  };

  /**
   * The days a round leaves behind it. Not once its connection has ended:
   * they would stand beside no connection, or beside another folder's.
   *
   * @param {NonNullable<typeof round>} mine
   * @param {Parameters<typeof changeCloudMark>[0]} days
   */
  const note = async (mine, days) => {
    if (!mine.parted) await changeCloudMark(days);
  };

  /**
   * What is written down of how a round ended (D406). Of a press only that
   * all is well again: its failure is said to the reader who pressed. Of a
   * round nobody watched both, each about its own kind of work - and a
   * connection that works again is right for the other kind too. Not a
   * device that has no network: that is nothing to put right.
   *
   * @param {NonNullable<typeof round>} mine
   * @param {string | null} fault
   * @param {import("../lib/cloud/account.js").AccountKind} kind
   * @returns {{ trouble?: import("../lib/cloud/mark.js").Trouble | null }}
   */
  const troubleAfter = (mine, fault, kind) => {
    if (fault === null) {
      const standing = mark?.trouble ?? null;
      return !mine.own || standing?.act === mine.act || waitsForReader(standing) ? { trouble: null } : {};
    }
    if (!mine.own || (fault === StorageFault.UNREACHABLE && navigator.onLine === false)) return {};
    return { trouble: { act: mine.act, at: Date.now(), fault, kind } };
  };

  /**
   * @param {Connected} connection
   * @param {NonNullable<typeof round>} mine
   */
  const runSend = async (connection, mine) => {
    const now = Date.now();
    const { kind } = connection.account;
    const library = await gather();
    const contents = await contentsOf(await keysOf(connection.key), library);
    const print = await printOfState(library, contents);
    if (mine.own) {
      // Nothing new since the last one, and nothing left from it that the
      // server might take now: the server is not asked.
      if (print === connection.mark.print && connection.mark.left <= refused.size) return { text: "" };
      show(0, t("reader_cloud_stage_folder"));
      mine.moving = true;
      paint();
    } else refused = new Set();
    /** The number written last, so that each is written after the one before it. @type {Promise<unknown>} */
    let counted = Promise.resolve();
    const report = await sendCopy({
      storage: storageOf(connection.account, mine.stop.signal),
      key: connection.key,
      device: connection.mark.device,
      state: await packState(library, contents),
      contents,
      read: readContent,
      named: namedInState,
      refused,
      stopped: () => mine.stop.signal.aborted,
      onStep: (step) => {
        show(step.fraction, stageSaid(step));
        // Written down as soon as the state is there and again with every
        // file: a page closed in the middle has sent what it has sent, and
        // the settings, which may stand open beside it, say the same.
        if (step.stage === "content") counted = counted.then(() => note(mine, { sentAt: now, left: step.left }));
      },
    });
    await counted;
    if (report.state && report.fault === StorageFault.LARGE) refused = new Set(report.left.map(({ name }) => name));
    await note(mine, {
      ...(report.state ? { sentAt: now, left: report.left.length, print } : {}),
      // Stopped, it says nothing of the connection either way.
      ...(report.stopped ? {} : troubleAfter(mine, report.foreign ?? report.fault, kind)),
    });
    return sendingSaid(report, kind);
  };

  /**
   * @param {Connected} connection
   * @param {NonNullable<typeof round>} mine
   * @returns {Promise<{ text: string, tone?: "error" }>}
   */
  const runReceive = async (connection, mine) => {
    const stopped = () => mine.stop.signal.aborted;
    const storage = storageOf(connection.account, mine.stop.signal);
    /** @type {Awaited<ReturnType<typeof otherCopies<CloudState>>>} */
    let found;
    try {
      found = await otherCopies({ storage, key: connection.key, device: connection.mark.device, open: openState });
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      if (stopped()) return { text: t("reader_cloud_receive_failed") };
      return { text: `${t("reader_cloud_receive_failed")} ${faultSentence(error.fault, connection.account.kind)}`, tone: "error" };
    }
    if (stopped()) return { text: t("reader_cloud_receive_failed") };
    const { copies, sources, faults, standing } = found;
    if (copies.length === 0) return noCopySaid(faults);
    let taken = connection.mark.seen;

    /** @param {boolean} moving */
    const move = (moving) => {
      mine.moving = moving;
      paint();
    };
    /** @type {Ending[]} */
    const endings = [];
    for (const [index, copy] of copies.entries()) {
      if (stopped()) break;
      show(0, t("reader_cloud_stage_reading"));
      move(true);
      const ending = await offer(copy, {
        at: index + 1,
        count: copies.length,
        kind: connection.account.kind,
        storage,
        key: connection.key,
        standing,
        stopped,
        waiting: () => move(false),
        // The frame's own Download was pressed, and the bar is its answer.
        working: () => {
          move(true);
          bring(progress);
        },
        show,
        own: false,
      });
      endings.push(ending);
      const whole = ending.end === "written" ? ending.whole : ending.end === "nothing" && ending.missing.length === 0;
      if (whole) {
        // The reader has answered for what this copy would delete (D407),
        // and the next one that asks is a later copy.
        const { device } = sources[index] ?? { device: "" };
        const before = taken[device];
        if (before !== undefined) taken = { ...taken, [device]: { ...before, asks: 0 } };
        await note(mine, { receivedAt: Date.now(), seen: taken, ...troubleAfter(mine, null, connection.account.kind) });
      }
      if (ending.end === "gone" || (ending.end === "written" && ending.last)) break;
      // What came of this device is said while the next one's frame stands.
      const { text, tone } = endingsSaid(endings.filter(({ end }) => end === "written"), []);
      say(text, tone);
    }
    // Stopped while a copy was being laid against the library: no frame, and nothing written.
    if (stopped() && !endings.some(({ end }) => end === "written")) return { text: t("reader_cloud_receive_failed") };
    // A file picked in the reading list took the frame's place, on a page
    // the reader has left by now: what stood here is said to be gone.
    if (endings.some(({ end }) => end === "gone") && !endings.some(({ end }) => end === "written")) {
      return { text: t("reader_cloud_receive_failed") };
    }
    return endingsSaid(endings, faults);
  };

  /**
   * A download nobody asked for (D407). What the other devices have sent
   * since the last look is added here with no frame and no word on this
   * page; what it would delete here is counted and left for a press.
   *
   * @param {Connected} connection
   * @param {NonNullable<typeof round>} mine
   */
  const receiveUnasked = async (connection, mine) => {
    const now = Date.now();
    const { account, key, mark: then } = connection;
    const stopped = () => mine.stop.signal.aborted;
    const storage = storageOf(account, mine.stop.signal);
    /** @type {string | null} */
    let fault = null;
    /** What is known of each device's copy after this. @type {Record<string, Seen>} */
    const known = {};
    const brought = { documents: 0, phrases: 0, highlights: 0 };
    let asks = false;
    let gaveWay = false;
    try {
      const { copies, sources, faults, standing } = await otherCopies({
        storage,
        key,
        device: then.device,
        open: openState,
        known: (state) => {
          const before = then.seen[state.device];
          if (before?.stamp !== stampOf(state)) return false;
          known[state.device] = before;
          return true;
        },
      });
      if (copies.length === 0 && faults.length > 0 && Object.keys(known).length === 0) fault = whyNone(faults);
      for (const [index, copy] of copies.entries()) {
        const source = sources[index];
        if (source === undefined || stopped()) break;
        const stamp = stampOf(source);
        // What was deleted before it may come back with it: for the reader
        // to decide, with the warning the frame has.
        if (isOldCopy(copy.sentAt, now)) {
          known[source.device] = { stamp, asks: 0, code: "" };
          continue;
        }
        const ending = await offer(copy, {
          at: index + 1,
          count: copies.length,
          kind: account.kind,
          storage,
          key,
          standing,
          stopped,
          waiting() {},
          working: () => {
            mine.moving = true;
            paint();
          },
          show,
          own: true,
        });
        // A file's frame stands in the list, or the reader has gone to read.
        if (ending.end === "gone" || ending.end === "cancelled") {
          gaveWay = true;
          break;
        }
        const waiting = ending.waiting ?? [];
        const code = waiting.length === 0 ? "" : await codeOf(waiting);
        if (waiting.length > 0 && code !== then.seen[source.device]?.code) asks = true;
        const complete = ending.end === "nothing" ? ending.missing.length === 0 : ending.complete === true;
        known[source.device] = { stamp: complete ? stamp : "", asks: waiting.length, code };
        if (ending.end !== "written") continue;
        brought.documents += ending.brought?.documents ?? 0;
        brought.phrases += ending.brought?.phrases ?? 0;
        brought.highlights += ending.brought?.highlights ?? 0;
        fault ??= ending.fault ?? null;
        if (ending.last) break;
      }
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      fault = error.fault;
    }
    // Ended by the reader it is not finished, and begins again at the next
    // moment; ended by the server, after the usual while.
    const ended = gaveWay || stopped();
    const whole = !ended && fault === null;
    await note(mine, {
      seen: whole ? known : { ...then.seen, ...known },
      ...(ended ? {} : { checkedAt: now, ...troubleAfter(mine, fault, account.kind) }),
      ...(whole && Object.values(known).some(({ stamp }) => stamp !== "") ? { receivedAt: Date.now() } : {}),
    });
    if (!mine.parted) came(brought, asks);
  };

  /**
   * One press, from the browser's own question to the report.
   *
   * @param {"send" | "receive"} act
   */
  const press = (act) => {
    if (round !== null || busy) return;
    // First, and before anything is awaited: the browser's question comes up
    // only as the answer to a press.
    const agreed = agreedToSend(() => {
      say(t("cloud_waiting_consent"));
      bringLine();
    });
    // Nothing moves until the browser has its answer: no bar, and no word of the server.
    const mine = { act, stop: new AbortController(), moving: false, parted: false, own: false };
    round = mine;
    say("");
    if (act === "receive") makeWay();
    paint();
    void (async () => {
      try {
        if (await agreed) {
          say("");
          show(0, act === "send" ? t("reader_cloud_stage_folder") : t("reader_cloud_stage_reading"));
          mine.moving = true;
          paint();
          // Once: the reader who scrolls on from here is not pulled back by
          // the next file's name.
          bring(progress);
          await nextPaint();
          await oneAtATime(true, async () => {
            const connection = await connectionHere();
            const { text, tone } =
              connection === null
                ? { text: t("reader_cloud_no_connection"), tone: /** @type {const} */ ("error") }
                : await (act === "send" ? runSend : runReceive)(connection, mine);
            say(text, tone);
          });
        } else {
          say(act === "send" ? t("cloud_no_consent") : t("cloud_no_consent_receive"), "error");
        }
      } catch {
        say(t("error_internal"), "error");
      } finally {
        // Read first: the lines are about to say what this round has left.
        await refresh();
        round = null;
        paint();
        // Last: the bar above the line is gone by now, and the days are said.
        bringLine();
        void goOn();
      }
    })();
  };

  /**
   * What a moment without a press has asked for, once nothing else is under
   * way here: the sending first (D406), then the download (D407). The report
   * is the day over the buttons, or the trouble under the switches: nobody
   * pressed anything, so nothing is answered.
   */
  const goOn = async () => {
    if (owed.size === 0 || round !== null || busy) return;
    const [allowed, before] = await Promise.all([readSwitches(), readCloudMark()]);
    if (inPrivateContext() || navigator.onLine === false || before?.connected !== true || waitsForReader(before.trouble)) {
      owed.clear();
      return;
    }
    if (!allowed.send) owed.delete("send");
    if (!allowed.receive || !timeToCheck(before.checkedAt, Date.now())) owed.delete("receive");
    const agreed = owed.size > 0 && (await mayAlreadySend());
    // The reader has gone on to a document: what it stands on is not moved
    // under them, and the list will ask again.
    if (reading) owed.delete("receive");
    // Another moment, or a press, may have come first.
    if (owed.size === 0 || round !== null || busy) return;
    const act = owed.has("send") ? /** @type {const} */ ("send") : /** @type {const} */ ("receive");
    owed.delete(act);
    const mine = { act, stop: new AbortController(), moving: false, parted: false, own: true };
    round = mine;
    paint();
    try {
      await oneAtATime(false, async () => {
        const connection = await connectionHere();
        if (connection === null) return;
        if (agreed) await (act === "send" ? runSend : receiveUnasked)(connection, mine);
        // Taken back in the browser's settings: said once, and asked for by the next press.
        else if (before.trouble?.fault !== "consent") await note(mine, troubleAfter(mine, "consent", connection.account.kind));
      });
    } catch (error) {
      console.warn("re/read: work that began by itself has failed", error);
    } finally {
      await refresh();
      round = null;
      paint();
      void goOn();
    }
  };

  send?.addEventListener("click", () => press("send"));
  receive?.addEventListener("click", () => press("receive"));
  stop?.addEventListener("click", () => round?.stop.abort());
  // Connected or disconnected in the settings of another tab, and the day of
  // this very sending: the lines are redrawn from what is written down.
  onStorageChanged((changes, area) => {
    if (area !== "local" || !(CLOUD_MARK_KEY in changes || CLOUD_AUTO_KEY in changes)) return;
    // The round holds the address and the key it began with, and would go on
    // sending from a device the reader has just disconnected, to the end
    // (D392), or to the folder it was connected to before this one.
    if (round !== null && CLOUD_MARK_KEY in changes) {
      const { oldValue, newValue } = changes[CLOUD_MARK_KEY] ?? {};
      const now = asCloudMark(newValue);
      if (now?.connected !== true || now.since !== (asCloudMark(oldValue)?.since ?? null)) {
        round.parted = true;
        round.stop.abort();
      }
    }
    // Switched off, in this tab or another: what began by it ends by it.
    if (round?.own === true && CLOUD_AUTO_KEY in changes && !asSwitches(changes[CLOUD_AUTO_KEY]?.newValue)[round.act]) round.stop.abort();
    void refresh();
  });
  void refresh();

  return {
    refresh,
    sendByItself() {
      owed.add("send");
      void goOn();
    },
    receiveByItself() {
      owed.add("receive");
      void goOn();
    },
    follow(page) {
      const left = seen;
      ({ here, busy } = page);
      reading = page.reading === true;
      // A download that began by itself gives way to the reading: what has
      // come stays, and the rest comes when the list is back.
      if (reading && round?.own === true && round.act === "receive") round.stop.abort();
      seen = here && page.covered !== true;
      // The report is about one press. Still standing when the reader comes
      // back to this page, it read as news of something done just now
      // (Michał, 2027-01-01, D396); what lasts is in the days over it. So a
      // report that was on screen goes as the page is left. One that ended
      // while the reader was elsewhere waits for them, and while a round is
      // on, the line is that round's.
      if (left && !seen && round === null) say("");
      paint();
      void goOn();
    },
  };
}
