/**
 * The switch that lets re/read send without a press (D406), on both pages
 * that have it: the reader's page of the copy and its card in the settings.
 * One thing in two places, so it is worked in one: the same ids on both,
 * and both drawn from what is stored.
 *
 * Turning it on is the press the browser wants for its question, where it
 * has one (`cloud/consent.js`): what is sent later has no press to ask with.
 *
 * Not among the modules in `cloud/`: they listen to nothing, and a test
 * holds them to it.
 */

import { readSwitches, writeSwitches } from "./cloud/by-itself.js";
import { agreedToSend } from "./cloud/consent.js";
import { changeCloudMark } from "./cloud/mark.js";
import { troubleSentence } from "./cloud/words.js";
import { t } from "./i18n.js";

/**
 * @param {{ say: (text: string, tone?: "error") => void }} page `say` puts a sentence where the page answers a press
 * @returns {{ refresh: () => Promise<void>, paint: (mark: import("./cloud/mark.js").CloudMark | null) => void }}
 *   `refresh` reads the switch again; `paint` draws it for a device with this mark
 */
export function armSwitches({ say }) {
  const found = document.getElementById("cloud-auto-send");
  const box = found instanceof HTMLInputElement ? found : null;
  const line = document.getElementById("cloud-auto-trouble");

  let on = false;
  /** While the browser waits for the reader's answer. */
  let asking = false;
  /** @type {import("./cloud/mark.js").CloudMark | null} */
  let here = null;

  /** @param {import("./cloud/mark.js").CloudMark | null} mark */
  const paint = (mark) => {
    here = mark;
    const connected = mark?.connected === true;
    if (box !== null) {
      if (!asking) box.checked = on && connected;
      box.disabled = asking || !connected;
    }
    if (line === null) return;
    // What went wrong with a thing that is switched off is nobody's trouble.
    line.textContent = on && connected && mark.trouble !== null ? troubleSentence(mark.trouble) : "";
    line.hidden = line.textContent === "";
  };

  const refresh = async () => {
    on = (await readSwitches().catch(() => ({ send: false }))).send;
    paint(here);
  };

  /** @param {Promise<boolean>} agreed */
  const turnOn = async (agreed) => {
    asking = true;
    paint(here);
    try {
      if (await agreed) {
        // Turned on anew, it tries anew, whatever ended the last attempt.
        await changeCloudMark({ trouble: null });
        await writeSwitches({ send: true });
        say("");
      } else say(t("cloud_auto_no_consent"), "error");
    } catch {
      say(t("error_internal"), "error");
    } finally {
      asking = false;
      await refresh();
    }
  };

  // A click and not a change: Firefox puts its question only from the press
  // itself, and the keyboard's Space comes as a click too.
  box?.addEventListener("click", () => {
    if (box.checked) void turnOn(agreedToSend(() => say(t("cloud_waiting_consent"))));
    else void writeSwitches({ send: false }).catch(() => say(t("error_internal"), "error")).then(refresh);
  });

  return { refresh, paint };
}
