/**
 * The switches that let re/read send (D406) and download (D407) without a
 * press, on both pages that have them: the reader's page of the copy and its
 * card in the settings. One thing in two places, so it is worked in one: the
 * same ids on both, and both drawn from what is stored.
 *
 * Turning one on is the press the browser wants for its question, where it
 * has one (`cloud/consent.js`): what goes later has no press to ask with.
 *
 * Not among the modules in `cloud/`: they listen to nothing, and a test
 * holds them to it.
 */

import { ALL_OFF, readSwitches, writeSwitches } from "./cloud/by-itself.js";
import { agreedToSend } from "./cloud/consent.js";
import { changeCloudMark } from "./cloud/mark.js";
import { troubleSentence } from "./cloud/words.js";
import { t } from "./i18n.js";

/**
 * @typedef {keyof import("./cloud/by-itself.js").Switches} Act
 * @typedef {{ act: Act, box: HTMLInputElement }} Switch
 */

/** @type {Act[]} */
const ACTS = ["send", "receive"];

/**
 * @param {{ say: (text: string, tone?: "error") => void }} page `say` puts a sentence where the page answers a press
 * @returns {{ refresh: () => Promise<void>, paint: (mark: import("./cloud/mark.js").CloudMark | null) => void }}
 *   `refresh` reads the switches again; `paint` draws them for a device with this mark
 */
export function armSwitches({ say }) {
  /** @type {Switch[]} */
  const all = ACTS.flatMap((act) => {
    const box = document.getElementById(`cloud-auto-${act}`);
    return box instanceof HTMLInputElement ? [{ act, box }] : [];
  });
  const line = document.getElementById("cloud-auto-trouble");

  let on = ALL_OFF;
  /** The one whose question the browser waits with. @type {Act | null} */
  let asking = null;
  /** @type {import("./cloud/mark.js").CloudMark | null} */
  let here = null;

  /** @param {import("./cloud/mark.js").CloudMark | null} mark */
  const paint = (mark) => {
    here = mark;
    const connected = mark?.connected === true;
    for (const { act, box } of all) {
      if (asking !== act) box.checked = on[act] && connected;
      box.disabled = asking !== null || !connected;
    }
    if (line === null) return;
    const trouble = connected ? mark.trouble : null;
    // What went wrong with a thing that is switched off is nobody's trouble.
    line.textContent = trouble !== null && on[trouble.act] ? troubleSentence(trouble) : "";
    line.hidden = line.textContent === "";
  };

  const refresh = async () => {
    on = await readSwitches().catch(() => ALL_OFF);
    paint(here);
  };

  /** @param {Act} act @param {Promise<boolean>} agreed */
  const turnOn = async (act, agreed) => {
    asking = act;
    paint(here);
    try {
      if (await agreed) {
        // Turned on anew, it tries anew, whatever ended the last attempt and
        // however short a while ago it was.
        await changeCloudMark({ trouble: null, ...(act === "receive" ? { checkedAt: null } : {}) });
        await writeSwitches({ [act]: true });
        say("");
      } else say(t("cloud_auto_no_consent"), "error");
    } catch {
      say(t("error_internal"), "error");
    } finally {
      asking = null;
      await refresh();
    }
  };

  // A click and not a change: Firefox puts its question only from the press
  // itself, and the keyboard's Space comes as a click too.
  for (const { act, box } of all) {
    box.addEventListener("click", () => {
      if (box.checked) void turnOn(act, agreedToSend(() => say(t("cloud_waiting_consent"))));
      else void writeSwitches({ [act]: false }).catch(() => say(t("error_internal"), "error")).then(refresh);
    });
  }

  return { refresh, paint };
}
