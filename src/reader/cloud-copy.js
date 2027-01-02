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
 * The two presses here talk to the server, and so does a sending the reader
 * has allowed once for all with the switch under them (D406): after a
 * document is added, and when they are back at the list from one
 * (`sendByItself`). The page opening, the clock, and with the switch off a
 * view changing - none of them does; what a sending is made of stands in
 * `lib/cloud/send.js`, a download in `lib/cloud/receive.js`.
 *
 * Download (D365) reads what the reader's other devices sent and changes
 * nothing here: each copy is handed to the page, which shows it in the
 * import's own frame, one after another, and writes it when the reader says
 * so there.
 */

import { storageOf } from "../lib/cloud/account.js";
import { CLOUD_AUTO_KEY, asSwitches, oneAtATime, readSwitches, waitsForReader } from "../lib/cloud/by-itself.js";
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
import { copySentence, faultSentence, receivedSentence, sentSentence } from "../lib/cloud/words.js";
import { inPrivateContext } from "../lib/browser.js";
import { armSwitches } from "../lib/cloud-switches.js";
import { fileSize, t } from "../lib/i18n.js";
import { onStorageChanged } from "../lib/storage-changes.js";
import { namedInState, openState, packState, printOfState, readContent } from "./cloud-contents.js";
import { titlesSaid } from "./cloud-receive.js";

/**
 * @typedef {import("../lib/cloud/send.js").SendReport} SendReport
 * @typedef {import("../lib/cloud/send.js").SendStep} SendStep
 * @typedef {import("../lib/cloud/state.js").Content} Content
 * @typedef {import("../lib/cloud/state.js").Library} Library
 * @typedef {import("./cloud-contents.js").CloudState} CloudState
 * @typedef {import("./cloud-receive.js").Ending} Ending
 * @typedef {import("./cloud-receive.js").Turn} Turn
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
 * The section, wired.
 *
 * @param {{
 *   gather: () => Promise<Library>,
 *   nextPaint: () => Promise<void>,
 *   makeWay: () => void,
 *   offer: (copy: CloudState, turn: Turn) => Promise<Ending>,
 *   known: (connected: boolean) => void,
 * }} page `gather` reads everything a state is made of, off the databases, at the press;
 *   `makeWay` closes a file's frame, which a download's would stand beside; `offer` shows what a
 *   copy brings, writes it when the reader says so, and answers when that is over;
 *   `known` is told whether this device has a connection, each time it has been asked - and never in
 *   a private window, where nothing can be connected
 * @returns {{ refresh: () => Promise<void>, sendByItself: () => void, follow: (page: { here: boolean, covered?: boolean, busy: boolean }) => void }}
 *   `refresh` asks this device whether it has a connection and when it last sent and downloaded;
 *   `follow` is told whether this page is the one on screen, whether the settings or the saved
 *   phrases stand over it, and whether the reader is writing a file or reading one, which holds
 *   the two buttons; `sendByItself` is called at the moments a sending may begin without a press,
 *   and sends where the reader has allowed it and there is something new to send
 */
export function armCloudCopy({ gather, nextPaint, makeWay, offer, known }) {
  const section = document.getElementById("cloud-copy");
  const row = document.getElementById("nav-cloud");
  const listPart = document.getElementById("library-cloud");
  const listLink = document.getElementById("library-cloud-link");
  // The markup's sentence is the one that is true of every package.
  const about = document.getElementById("library-cloud-about");
  if (about !== null && dropboxOffered()) about.textContent = t("reader_cloud_about_dropbox");
  const door = document.getElementById("library-cloud-door");
  const none = document.getElementById("cloud-none");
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
  const line = document.getElementById("cloud-status");

  /** Null until this device has been asked. @type {boolean | null} */
  let connected = null;
  /** What it has written down about the copy. @type {Awaited<ReturnType<typeof readCloudMark>>} */
  let mark = null;
  let here = false;
  /** On screen with nothing over it: what is said here is read. */
  let seen = false;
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
  /** A moment to send at has come, and the sending has not begun yet. */
  let owed = false;
  /** The contents the server has found too large while this page stands: tried again at a press alone. @type {Set<string>} */
  let refused = new Set();

  /** The list's two doors: what each says and shows, off the connection. */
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
    if (listPart !== null) listPart.hidden = !offered || connected === null;
    if (listLink !== null) listLink.textContent = connected === true ? t("reader_cloud_open") : t("options_cloud_setup");
  };

  const paint = () => {
    if (section !== null) section.hidden = !here;
    // The menu does not list the page it stands in; the list's doors are on
    // another page than this one whenever they can be seen at all.
    if (row !== null) row.hidden = connected !== true || here;
    paintDoors();
    // A reload or a step forward can land here after the connection is gone.
    if (none !== null) none.hidden = connected !== false || round !== null;
    // Said, because the file being written or read is on another page.
    if (waits !== null) waits.hidden = !busy || round !== null;
    const held = busy || round !== null || connected !== true;
    const moving = round?.moving === true;
    const receiving = round?.act === "receive";
    if (last !== null) {
      // How many files are left is written down as they go. The bar right
      // under this line counts them meanwhile, so the number is said again
      // when the sending has ended.
      last.textContent = mark === null ? "" : sentSentence(moving && !receiving ? { ...mark, left: 0 } : mark);
    }
    if (lastReceived !== null) {
      lastReceived.textContent = mark === null ? "" : receivedSentence(mark);
      lastReceived.hidden = lastReceived.textContent.length === 0;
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
    mark = asked ? await readCloudMark().catch(() => null) : null;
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
    const fault = report.foreign ?? report.fault;
    // What went wrong with nobody watching is written down for the page
    // (D406). Not a device that has no network, and not the reader's Stop:
    // neither is anything to put right.
    const trouble =
      fault === null && !report.stopped
        ? { trouble: null }
        : mine.own && fault !== null && !(fault === StorageFault.UNREACHABLE && navigator.onLine === false)
          ? { trouble: { act: /** @type {const} */ ("send"), at: now, fault, kind } }
          : {};
    await note(mine, { ...(report.state ? { sentAt: now, left: report.left.length, print } : {}), ...trouble });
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
    const { copies, faults, standing } = found;
    if (copies.length === 0) return noCopySaid(faults);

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
      });
      endings.push(ending);
      const whole = ending.end === "written" ? ending.whole : ending.end === "nothing" && ending.missing.length === 0;
      if (whole) await note(mine, { receivedAt: Date.now() });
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
        void sendOwed();
      }
    })();
  };

  /**
   * The sending that a moment without a press has asked for (D406), once
   * nothing else is under way here. The report is the day over the buttons,
   * or the trouble under the switch: nobody pressed anything, so nothing is
   * answered.
   */
  const sendOwed = async () => {
    if (!owed || round !== null || busy) return;
    if (inPrivateContext() || navigator.onLine === false || !(await readSwitches()).send) {
      owed = false;
      return;
    }
    const before = await readCloudMark();
    const may = before?.connected === true && !waitsForReader(before.trouble);
    const agreed = may && (await mayAlreadySend());
    // Another moment, or a press, may have come first.
    if (!owed || round !== null || busy) return;
    owed = false;
    if (!may) return;
    const mine = { act: /** @type {const} */ ("send"), stop: new AbortController(), moving: false, parted: false, own: true };
    round = mine;
    paint();
    try {
      await oneAtATime(false, async () => {
        const connection = await connectionHere();
        if (connection === null) return;
        if (agreed) await runSend(connection, mine);
        // Taken back in the browser's settings: said once, and asked for by the next press.
        else if (before.trouble?.fault !== "consent") {
          await note(mine, { trouble: { act: "send", at: Date.now(), fault: "consent", kind: connection.account.kind } });
        }
      });
    } catch (error) {
      console.warn("re/read: a sending that began by itself has failed", error);
    } finally {
      await refresh();
      round = null;
      paint();
      void sendOwed();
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
    if (round?.own === true && CLOUD_AUTO_KEY in changes && !asSwitches(changes[CLOUD_AUTO_KEY]?.newValue).send) round.stop.abort();
    void refresh();
  });
  void refresh();

  return {
    refresh,
    sendByItself() {
      owed = true;
      void sendOwed();
    },
    follow(page) {
      const left = seen;
      ({ here, busy } = page);
      seen = here && page.covered !== true;
      // The report is about one press. Still standing when the reader comes
      // back to this page, it read as news of something done just now
      // (Michał, 2027-01-01, D396); what lasts is in the days over it. So a
      // report that was on screen goes as the page is left. One that ended
      // while the reader was elsewhere waits for them, and while a round is
      // on, the line is that round's.
      if (left && !seen && round === null) say("");
      paint();
      void sendOwed();
    },
  };
}
