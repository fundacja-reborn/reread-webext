/**
 * The reading list's part of the copy in the reader's cloud (D364): Send,
 * under Import and export, on a device that has a connection
 * (`options/cloud-copy.js`) and nowhere else - a reader who never set one
 * up sees no trace of it.
 *
 * The one press on this page that talks to the reader's server. The page
 * opening, the list redrawn, the clock - none of them does; what a sending
 * is made of stands in `lib/cloud/send.js`.
 */

import { connectionHere } from "../lib/cloud/connection.js";
import { agreedToSend } from "../lib/cloud/consent.js";
import { keysOf } from "../lib/cloud/key.js";
import { CLOUD_MARK_KEY, changeCloudMark, readCloudMark } from "../lib/cloud/mark.js";
import { cloudNetwork } from "../lib/cloud/network.js";
import { sendCopy } from "../lib/cloud/send.js";
import { contentsOf } from "../lib/cloud/state.js";
import { StorageFault } from "../lib/cloud/storage.js";
import { webdavStorage } from "../lib/cloud/webdav.js";
import { copySentence, faultSentence, sentSentence } from "../lib/cloud/words.js";
import { inPrivateContext } from "../lib/browser.js";
import { fileSize, t } from "../lib/i18n.js";
import { onStorageChanged } from "../lib/storage-changes.js";
import { namedInState, packState, readContent } from "./cloud-contents.js";

/**
 * @typedef {import("../lib/cloud/send.js").SendReport} SendReport
 * @typedef {import("../lib/cloud/send.js").SendStep} SendStep
 * @typedef {import("../lib/cloud/state.js").Content} Content
 * @typedef {import("../lib/cloud/state.js").Library} Library
 */

/** How many documents a report names before it stops: a sentence, not a list. */
const NAMED = 5;

/**
 * The documents behind some contents, by the reader's own titles, each once.
 *
 * @param {Content[]} contents
 * @returns {string}
 */
function titlesOf(contents) {
  const titles = [...new Set(contents.map((content) => content.row.title))];
  return titles.length > NAMED ? `${titles.slice(0, NAMED).join(", ")}...` : titles.join(", ");
}

/**
 * What a sending came to, in sentences: how it ended, then what it could
 * not take and why.
 *
 * @param {SendReport} report
 * @returns {{ text: string, tone?: "error" }}
 */
export function sendingSaid(report) {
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
    if (report.fault !== null) said.push(faultSentence(report.fault));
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
 * The section, wired.
 *
 * @param {{
 *   gather: () => Promise<Library>,
 *   nextPaint: () => Promise<void>,
 * }} page `gather` reads everything a state is made of, off the databases, at the press
 * @returns {{ refresh: () => Promise<void>, follow: (page: { picking: boolean, busy: boolean }) => void }}
 *   `refresh` asks this device whether it has a connection and when it last sent; `follow` hides
 *   the section inside a selection, and holds Send while the page writes a file or reads one
 */
export function armCloudCopy({ gather, nextPaint }) {
  const section = document.getElementById("cloud-copy");
  const send = document.getElementById("cloud-send");
  const stop = document.getElementById("cloud-stop");
  const progress = document.getElementById("cloud-progress");
  const bar = document.getElementById("cloud-progress-bar");
  const stage = document.getElementById("cloud-stage");
  const last = document.getElementById("cloud-last-sent");
  const line = document.getElementById("cloud-status");

  let connected = false;
  let picking = false;
  let busy = false;
  /** @type {AbortController | null} */
  let sending = null;

  const paint = () => {
    if (section !== null) section.hidden = !connected || picking;
    if (send instanceof HTMLButtonElement) {
      send.disabled = busy || sending !== null;
      send.textContent = sending === null ? t("reader_cloud_send") : t("reader_cloud_sending");
    }
    if (progress !== null) progress.hidden = sending === null;
  };

  /** @param {string} text @param {"error"} [tone] */
  const say = (text, tone) => {
    if (line === null) return;
    line.textContent = text;
    if (tone === undefined) delete line.dataset["tone"];
    else line.dataset["tone"] = tone;
  };

  /** @param {number} fraction @param {string} label */
  const show = (fraction, label) => {
    if (bar instanceof HTMLProgressElement) bar.value = fraction;
    if (stage !== null) stage.textContent = label;
  };

  const refresh = async () => {
    const mark = inPrivateContext() ? null : await readCloudMark().catch(() => null);
    connected = mark?.connected === true;
    if (last !== null) last.textContent = mark === null ? "" : sentSentence(mark);
    paint();
  };

  /** @param {AbortController} at */
  const run = async (at) => {
    const connection = await connectionHere();
    if (connection === null) {
      say(t("reader_cloud_no_connection"), "error");
      return;
    }
    const now = Date.now();
    const library = await gather();
    const contents = await contentsOf(await keysOf(connection.key), library);
    /** @type {Promise<unknown> | null} */
    let counted = null;
    const report = await sendCopy({
      storage: webdavStorage(connection.account, cloudNetwork(at.signal)),
      key: connection.key,
      device: connection.mark.device,
      state: await packState(library, contents),
      contents,
      read: readContent,
      named: namedInState,
      stopped: () => at.signal.aborted,
      onStep: (step) => {
        show(step.fraction, stageSaid(step));
        // Written down as soon as the state is there: a page closed in the
        // middle has sent what it has sent.
        if (step.stage === "content") counted ??= changeCloudMark({ sentAt: now, left: step.count });
      },
    });
    await counted;
    if (report.state) await changeCloudMark({ sentAt: now, left: report.left.length });
    const { text, tone } = sendingSaid(report);
    say(text, tone);
  };

  send?.addEventListener("click", () => {
    if (sending !== null || busy) return;
    // First, and before anything is awaited: the browser's question comes up
    // only as the answer to a press.
    const agreed = agreedToSend();
    const at = new AbortController();
    sending = at;
    say("");
    show(0, t("reader_cloud_stage_folder"));
    paint();
    void (async () => {
      try {
        if (await agreed) {
          await nextPaint();
          await run(at);
        } else {
          say(t("cloud_no_consent"), "error");
        }
      } catch {
        say(t("error_internal"), "error");
      } finally {
        sending = null;
        paint();
      }
    })();
  });
  stop?.addEventListener("click", () => sending?.abort());
  // Connected or disconnected in the settings of another tab, and the day of
  // this very sending: the line is redrawn from what is written down.
  onStorageChanged((changes, area) => {
    if (area === "local" && CLOUD_MARK_KEY in changes) void refresh();
  });

  return {
    refresh,
    follow(page) {
      picking = page.picking;
      busy = page.busy;
      paint();
    },
  };
}
