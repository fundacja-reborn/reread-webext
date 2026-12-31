/**
 * The settings of the copy in the reader's cloud (D364): a server of the
 * reader's own, connected with one press, the code the copy opens with, and
 * the way out. Sending and downloading are on a page of the reader, where
 * the documents are (`reader/cloud-copy.js`). The connected card says how to
 * get there and has no link: the settings can be a tab of their own, and no
 * message of the extension opens that page from another tab.
 *
 * This section talks to a server on exactly two presses - Connect and Check
 * the connection - and each begins with the browser's own question where the
 * browser has one (`agreedToSend`). Opening the settings, typing an address
 * and showing the code ask nothing of anybody - and neither does Connect
 * while a field it needs is empty (D365).
 */

import { inPrivateContext } from "../lib/browser.js";
import { storageOf } from "../lib/cloud/account.js";
import { connectionHere, forgetConnection, keepConnection } from "../lib/cloud/connection.js";
import { agreedToSend, browserAsks } from "../lib/cloud/consent.js";
import { joinFolder } from "../lib/cloud/join.js";
import { codeOfKey, keyOfCode } from "../lib/cloud/key.js";
import { CLOUD_MARK_KEY, readCloudMark } from "../lib/cloud/mark.js";
import { otherCopies } from "../lib/cloud/receive.js";
import { StorageError, StorageFault } from "../lib/cloud/storage.js";
import { webdavAddress } from "../lib/cloud/webdav.js";
import { copySentence, faultSentence, receivedSentence, sentSentence } from "../lib/cloud/words.js";
import { cleanDeviceName, readConfig, sameDeviceName, writeConfig } from "../lib/config.js";
import { t } from "../lib/i18n.js";
import { onStorageChanged } from "../lib/storage-changes.js";
import { deviceNameIn } from "../reader/cloud-contents.js";

/** @typedef {Awaited<ReturnType<typeof connectionHere>>} Here */

/** Every field of the form, and the ones Connect cannot do without, in the order they stand in. */
const FIELDS = ["cloud-address", "cloud-user", "cloud-password", "cloud-device", "cloud-code"];
const NEEDED = ["cloud-address", "cloud-user", "cloud-password", "cloud-device"];

/** How far a pointer moves over the code before it is selecting it and not pressing it. */
const DRAGGED_PX = 6;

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

/** The reader's own server, when that is what this device is connected to. */
const serverHere = () => (here?.account.kind === "webdav" ? here.account : null);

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
    const server = serverHere();
    if (where !== null) where.textContent = server === null ? "" : t("options_cloud_where", [server.address, server.user]);
    const sent = $("cloud-sent");
    if (sent !== null) sent.textContent = sentSentence(here.mark);
    const received = $("cloud-received");
    if (received !== null) received.textContent = receivedSentence(here.mark);
    show("cloud-received", here.mark.receivedAt !== null);
  }
  for (const id of ["cloud-connect", "cloud-check", "cloud-change", "cloud-disconnect", "cloud-code-toggle"]) {
    const one = button(id);
    if (one !== null) one.disabled = asking !== null;
  }
  for (const id of FIELDS) {
    const one = field(id);
    if (one !== null) one.disabled = asking !== null;
  }
  const disconnect = button("cloud-disconnect");
  if (disconnect !== null) {
    disconnect.toggleAttribute("data-armed", armed);
    disconnect.textContent = armed ? t("options_delete_confirm") : t("options_cloud_disconnect");
  }
}

/**
 * The two lines about the last sending and the last download, said again
 * when the reader's page has written something down: the settings may stand
 * open beside a sending, and give the number of files it began with.
 */
async function follow() {
  const mark = await readCloudMark().catch(() => null);
  if (here === null || mark?.connected !== true) return;
  here = { ...here, mark };
  paint();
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

/** The code onto the clipboard; where the browser refuses, selected, for the reader to copy. */
async function copyCode() {
  const text = $("cloud-code-text");
  const code = text?.textContent ?? "";
  if (text === null || code.length === 0) return;
  try {
    await navigator.clipboard.writeText(code);
    say(t("options_cloud_code_copied"));
  } catch {
    getSelection()?.selectAllChildren(text);
    say(t("options_cloud_code_not_copied"), "error");
  }
}

/** Where the pointer went down on the code. */
let pressedAt = /** @type {{ x: number, y: number } | null} */ (null);

/**
 * A press on the code itself. A pointer that has moved over it was
 * selecting, and what is selected is the reader's to copy.
 *
 * @param {MouseEvent} event
 */
function pressCode(event) {
  const from = pressedAt;
  pressedAt = null;
  if (from !== null && Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAGGED_PX) return;
  void copyCode();
}

/**
 * The form opened: on the address and the user of the connection being
 * changed, never its password, and on the name this device has in the
 * settings.
 */
function openForm() {
  editing = true;
  hideCode();
  say("");
  const [address, user, password, device, code] = FIELDS.map(field);
  if (address) address.value = serverHere()?.address ?? "";
  if (user) user.value = serverHere()?.user ?? "";
  if (password) password.value = "";
  if (device) device.value = "";
  if (code) code.value = "";
  void readConfig()
    .then(({ deviceName }) => {
      if (device && editing && device.value === "") device.value = deviceName;
    })
    .catch(() => undefined);
  show("cloud-code-row", false);
  paint();
  address?.focus();
}

/** The form closed, and nothing typed left behind in it. */
function closeForm() {
  editing = false;
  for (const id of FIELDS) {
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
 * @param {(stop: AbortSignal) => Promise<void>} visit handed what Cancel ends its requests with
 */
async function ask(busy, visit) {
  // First, and before anything is awaited: the browser's question comes up
  // only as the answer to a press.
  const stop = new AbortController();
  const agreed = agreedToSend(() => {
    if (!stop.signal.aborted) say(t("cloud_waiting_consent"), "busy");
  });
  asking = stop;
  paint();
  say("");
  try {
    const consent = await agreed;
    // Cancelled while the browser's window stood open: the form is gone, and so is its line.
    if (stop.signal.aborted) return;
    if (!consent) return say(t("cloud_no_consent"), "error");
    say(busy, "busy");
    await visit(stop.signal);
  } catch (error) {
    if (stop.signal.aborted) say("");
    else say(error instanceof StorageError ? faultSentence(error.fault) : t("error_internal"), "error");
  } finally {
    asking = null;
    paint();
  }
}

/**
 * What the form lacks, as the first empty field and the sentence about it.
 * An address alone sent to the server comes back as "wrong user or
 * password", which is a verdict on what was never typed.
 *
 * @returns {{ field: HTMLInputElement, text: string } | null}
 */
function lacking() {
  /** @param {string} id */
  const empty = (id) => {
    const typed = field(id)?.value ?? "";
    // A password may be anything, spaces included; the other three are nothing without a letter.
    return (id === "cloud-password" ? typed : id === "cloud-device" ? cleanDeviceName(typed) : typed.trim()).length === 0;
  };
  const lacks = NEEDED.filter(empty);
  const first = field(lacks[0] ?? "");
  if (first === null) return null;
  return { field: first, text: first.id === "cloud-device" ? t("options_cloud_device_wanted") : t("options_cloud_fill_all") };
}

/**
 * Connect: what is typed, tried against the server and kept only when it
 * holds.
 *
 * @param {boolean} pressed whether the button itself was pressed; Enter in a field of a form that
 *   is not filled in yet is the way to the next one, and nothing to be told off for
 */
async function connect(pressed) {
  if (asking !== null) return;
  const lacks = lacking();
  if (lacks !== null) {
    if (pressed) say(lacks.text, "error");
    lacks.field.focus();
    return;
  }
  const address = webdavAddress(field("cloud-address")?.value ?? "");
  if (address === null) {
    say(faultSentence(StorageFault.ADDRESS), "error");
    field("cloud-address")?.focus();
    return;
  }
  /** @type {import("../lib/cloud/account.js").Account} */
  const account = { kind: "webdav", address, user: field("cloud-user")?.value.trim() ?? "", password: field("cloud-password")?.value ?? "" };
  const deviceName = cleanDeviceName(field("cloud-device")?.value ?? "");
  const typed = field("cloud-code")?.value ?? "";
  await ask(t("options_cloud_connecting"), async (stop) => {
    const code = await keyOfCode(typed);
    if (!code.ok && code.fault !== "empty") {
      say(code.fault === "newer" ? copySentence("newer") : t("cloud_code_slip"), "error");
      return;
    }
    const key = code.ok ? code.key : (here?.key ?? null);
    const joined = await joinFolder(storageOf(account, stop), key);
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
    await writeConfig({ deviceName });
    await keepConnection({ account, key: joined.key });
    here = await connectionHere();
    closeForm();
    if (joined.made) await showCode();
    say(joined.made ? t("options_cloud_connected_new") : t("options_cloud_connected"));
    // Connected already, whatever comes of this: the page does not wait for it.
    if (!joined.made) void sayNameTaken(account, joined.key, deviceName).catch(() => undefined);
  });
}

/**
 * Says, after "Connected", that another device in the copy has the name
 * this one was given. No fault and no obstacle - after re/read is installed
 * again the other device is this one's own past, still in the folder - but
 * two frames under one name cannot be told apart.
 *
 * The names stand inside the sealed states, so each is fetched for it. One
 * that does not open is passed over, and a request that fails says nothing:
 * the connection was made before it.
 *
 * @param {import("../lib/cloud/connection.js").Connection["account"]} account
 * @param {import("../lib/cloud/key.js").Bytes} key
 * @param {string} name
 */
async function sayNameTaken(account, key, name) {
  if (here === null) return;
  const line = $("cloud-status");
  const said = line?.textContent;
  const { copies } = await otherCopies({
    storage: storageOf(account),
    key,
    device: here.mark.device,
    open: (state) => deviceNameIn(state),
  });
  const taken = copies.find((other) => sameDeviceName(other, name));
  // Only while the line still says what this belongs to.
  if (taken !== undefined && line?.textContent === said) say(`${said} ${t("options_cloud_same_name", [taken])}`);
}

/** Check the connection: the same question the first Connect asked, and nothing kept. */
async function check() {
  if (asking !== null || here === null) return;
  const { account, key } = here;
  await ask(t("options_cloud_connecting"), async (stop) => {
    const joined = await joinFolder(storageOf(account, stop), key);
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
  // Enter in a field submits the form by a click the browser makes on the
  // button: one no pointer made, with the focus still in the field.
  let pressed = false;
  $("cloud-connect")?.addEventListener("click", (event) => {
    pressed = event.detail > 0 || document.activeElement === event.currentTarget;
  });
  $("cloud-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void connect(pressed);
    pressed = false;
  });
  // What was wrong was said about what stood there before.
  $("cloud-form")?.addEventListener("input", () => {
    if ($("cloud-status")?.dataset["tone"] === "error") say("");
  });
  $("cloud-cancel")?.addEventListener("click", () => {
    asking?.abort();
    closeForm();
    say("");
    (button("cloud-setup")?.offsetParent ? button("cloud-setup") : button("cloud-change"))?.focus();
  });
  $("cloud-check")?.addEventListener("click", () => void check());
  onStorageChanged((changes, area) => {
    if (area === "local" && CLOUD_MARK_KEY in changes) void follow();
  });
  $("cloud-code-toggle")?.addEventListener("click", () => {
    if ($("cloud-code-shown")?.hidden === false) hideCode();
    else void showCode();
  });
  $("cloud-code-copy")?.addEventListener("click", () => void copyCode());
  const code = $("cloud-code-text");
  code?.addEventListener("pointerdown", ({ clientX, clientY }) => {
    pressedAt = { x: clientX, y: clientY };
  });
  code?.addEventListener("click", pressCode);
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
