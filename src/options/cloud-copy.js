/**
 * The settings of the copy in the reader's cloud (D364): a server of the
 * reader's own, connected with one press, the code the copy opens with, and
 * the way out. Sending itself is a button of the reading list, where the
 * documents are (`reader/cloud-copy.js`).
 *
 * This section talks to a server on exactly two presses - Connect and Check
 * the connection - and each begins with the browser's own question where the
 * browser has one (`agreedToSend`). Opening the settings, typing an address
 * and showing the code ask nothing of anybody.
 */

import { inPrivateContext } from "../lib/browser.js";
import { connectionHere, forgetConnection, keepConnection } from "../lib/cloud/connection.js";
import { agreedToSend, browserAsks } from "../lib/cloud/consent.js";
import { joinFolder } from "../lib/cloud/join.js";
import { codeOfKey, keyOfCode } from "../lib/cloud/key.js";
import { cloudNetwork } from "../lib/cloud/network.js";
import { StorageError, StorageFault } from "../lib/cloud/storage.js";
import { webdavAddress, webdavStorage } from "../lib/cloud/webdav.js";
import { copySentence, faultSentence, sentSentence } from "../lib/cloud/words.js";
import { t } from "../lib/i18n.js";

/** @typedef {Awaited<ReturnType<typeof connectionHere>>} Here */

const $ = (/** @type {string} */ id) => document.getElementById(id);

/**
 * @param {string} id
 * @returns {HTMLInputElement | null}
 */
function field(id) {
  const found = $(id);
  return found instanceof HTMLInputElement ? found : null;
}

/**
 * @param {string} id
 * @returns {HTMLButtonElement | null}
 */
function button(id) {
  const found = $(id);
  return found instanceof HTMLButtonElement ? found : null;
}

/**
 * @param {string} id
 * @param {boolean} shown
 */
function show(id, shown) {
  const found = $(id);
  if (found !== null) found.hidden = !shown;
}

/**
 * @param {string} text
 * @param {"idle" | "busy" | "error"} [tone]
 */
function say(text, tone = "idle") {
  const line = $("cloud-status");
  if (line === null) return;
  line.textContent = text;
  line.dataset["tone"] = tone;
}

/** The connection as last read; what every part of the section is drawn from. */
let here = /** @type {Here} */ (null);
/** Whether the form stands open - over a connection too, when it is being changed. */
let editing = false;
/** The request in flight, and what Cancel stops it with. */
let asking = /** @type {AbortController | null} */ (null);
/** Whether Disconnect has been pressed once and is asking. */
let armed = false;

/** Draws the section from the four things above. */
function paint() {
  const secret = inPrivateContext();
  show("cloud-private", secret);
  show("cloud-offer", !secret && here === null && !editing);
  show("cloud-form", !secret && editing);
  show("cloud-connected", !secret && here !== null && !editing);
  show("cloud-browser-asks", browserAsks());
  if (here !== null) {
    const where = $("cloud-where");
    if (where !== null) where.textContent = t("options_cloud_where", [here.account.address, here.account.user]);
    const sent = $("cloud-sent");
    if (sent !== null) sent.textContent = sentSentence(here.mark);
  }
  for (const id of ["cloud-connect", "cloud-check", "cloud-change", "cloud-disconnect", "cloud-code-toggle"]) {
    const one = button(id);
    if (one !== null) one.disabled = asking !== null;
  }
  for (const id of ["cloud-address", "cloud-user", "cloud-password", "cloud-code"]) {
    const one = field(id);
    if (one !== null) one.disabled = asking !== null;
  }
  const disconnect = button("cloud-disconnect");
  if (disconnect !== null) {
    disconnect.toggleAttribute("data-armed", armed);
    disconnect.textContent = armed ? t("options_delete_confirm") : t("options_cloud_disconnect");
  }
}

/** The code taken off the page. It stands there only while it is asked for. */
function hideCode() {
  const text = $("cloud-code-text");
  if (text !== null) text.textContent = "";
  show("cloud-code-shown", false);
  const toggle = button("cloud-code-toggle");
  if (toggle === null) return;
  toggle.setAttribute("aria-expanded", "false");
  toggle.textContent = t("options_cloud_show_code");
}

async function showCode() {
  if (here === null) return;
  const code = await codeOfKey(here.key);
  const text = $("cloud-code-text");
  if (text !== null) text.textContent = code;
  show("cloud-code-shown", true);
  const toggle = button("cloud-code-toggle");
  if (toggle === null) return;
  toggle.setAttribute("aria-expanded", "true");
  toggle.textContent = t("options_cloud_hide_code");
}

/** The form opened: on the address and the user of the connection being changed, never its password. */
function openForm() {
  editing = true;
  hideCode();
  say("");
  const [address, user, password, code] = ["cloud-address", "cloud-user", "cloud-password", "cloud-code"].map(field);
  if (address) address.value = here?.account.address ?? "";
  if (user) user.value = here?.account.user ?? "";
  if (password) password.value = "";
  if (code) code.value = "";
  show("cloud-code-row", false);
  paint();
  address?.focus();
}

/** The form closed, and nothing typed left behind in it. */
function closeForm() {
  editing = false;
  for (const id of ["cloud-address", "cloud-user", "cloud-password", "cloud-code"]) {
    const one = field(id);
    if (one !== null) one.value = "";
  }
  show("cloud-code-row", false);
  paint();
}

/**
 * One visit to the server: what is typed waits while it lasts, and whatever
 * comes of it the page is given back.
 *
 * @param {string} busy what the line says meanwhile
 * @param {(network: typeof fetch) => Promise<void>} visit
 */
async function ask(busy, visit) {
  // First, and before anything is awaited: the browser's question comes up
  // only as the answer to a press.
  const agreed = agreedToSend();
  const stop = new AbortController();
  asking = stop;
  paint();
  say(busy, "busy");
  try {
    if (await agreed) await visit(cloudNetwork(stop.signal));
    else say(t("cloud_no_consent"), "error");
  } catch (error) {
    if (stop.signal.aborted) say("");
    else say(error instanceof StorageError ? faultSentence(error.fault) : t("error_internal"), "error");
  } finally {
    asking = null;
    paint();
  }
}

/** Connect: what is typed, tried against the server and kept only when it holds. */
async function connect() {
  if (asking !== null) return;
  const address = webdavAddress(field("cloud-address")?.value ?? "");
  if (address === null) {
    say(faultSentence(StorageFault.ADDRESS), "error");
    field("cloud-address")?.focus();
    return;
  }
  const account = { address, user: field("cloud-user")?.value.trim() ?? "", password: field("cloud-password")?.value ?? "" };
  const typed = field("cloud-code")?.value ?? "";
  await ask(t("options_cloud_connecting"), async (network) => {
    const code = await keyOfCode(typed);
    if (!code.ok && code.fault !== "empty") {
      say(code.fault === "newer" ? copySentence("newer") : t("cloud_code_slip"), "error");
      return;
    }
    const key = code.ok ? code.key : (here?.key ?? null);
    const joined = await joinFolder(webdavStorage(account, network), key);
    if (!joined.ok) {
      // Without a code typed, "another code" is a folder with somebody
      // else's copy to this device - and the question is the same. It is no
      // mistake: every device but the first comes this way.
      const why = joined.why === "other" && !code.ok ? "code" : joined.why;
      say(copySentence(why), why === "code" ? "idle" : "error");
      show("cloud-code-row", true);
      // The field takes the focus once `ask` has given it back.
      setTimeout(() => field("cloud-code")?.focus(), 0);
      return;
    }
    await keepConnection({ account, key: joined.key });
    here = await connectionHere();
    closeForm();
    if (joined.made) await showCode();
    say(joined.made ? t("options_cloud_connected_new") : t("options_cloud_connected"));
  });
}

/** Check the connection: the same question the first Connect asked, and nothing kept. */
async function check() {
  if (asking !== null || here === null) return;
  const { account, key } = here;
  await ask(t("options_cloud_connecting"), async (network) => {
    const joined = await joinFolder(webdavStorage(account, network), key);
    if (!joined.ok) say(copySentence(joined.why), "error");
    else say(joined.states === 0 ? t("options_cloud_check_empty") : t("options_cloud_check_good"));
  });
}

/** Disconnect, on its second press; the first one says what will be gone. */
async function disconnect() {
  if (asking !== null || here === null) return;
  if (!armed) {
    armed = true;
    paint();
    say(t("options_cloud_disconnect_what"));
    return;
  }
  armed = false;
  await forgetConnection();
  here = null;
  hideCode();
  paint();
  say(t("options_cloud_disconnected"));
  button("cloud-setup")?.focus();
}

/** Disconnect stood down by any step away from it, never on a clock - the page's other armed button's rule. */
function disarm() {
  if (!armed) return;
  armed = false;
  say("");
  paint();
}

/**
 * The section, wired and drawn. Reads this device alone.
 *
 * @returns {Promise<void>}
 */
export async function armCloudCopy() {
  $("cloud-setup")?.addEventListener("click", openForm);
  $("cloud-change")?.addEventListener("click", openForm);
  $("cloud-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void connect();
  });
  $("cloud-cancel")?.addEventListener("click", () => {
    asking?.abort();
    closeForm();
    say("");
    (button("cloud-setup")?.offsetParent ? button("cloud-setup") : button("cloud-change"))?.focus();
  });
  $("cloud-check")?.addEventListener("click", () => void check());
  $("cloud-code-toggle")?.addEventListener("click", () => {
    if ($("cloud-code-shown")?.hidden === false) hideCode();
    else void showCode();
  });
  const leave = $("cloud-disconnect");
  leave?.addEventListener("click", () => void disconnect());
  leave?.addEventListener("blur", disarm);
  document.addEventListener("pointerdown", (event) => {
    if (!(event.target instanceof Node && leave?.contains(event.target))) disarm();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") disarm();
  });
  hideCode();
  paint();
  here = await connectionHere().catch(() => null);
  paint();
}
