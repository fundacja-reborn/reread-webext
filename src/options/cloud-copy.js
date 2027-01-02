/**
 * The settings of the copy in the reader's cloud (D364): a server of the
 * reader's own or their Dropbox (D373), connected with one press, the code
 * the copy opens with, and the way out. Sending and downloading are on a page of the reader, where
 * the documents are (`reader/cloud-copy.js`). The connected card says how to
 * get there and has no link: the settings can be a tab of their own, and no
 * message of the extension opens that page from another tab.
 *
 * The switch that lets the reader's page send without a press stands here too
 * (D406), and sends nothing from here: the documents are on that page.
 *
 * This section talks to a server on exactly two presses - Connect and Check
 * the connection - and each begins with the browser's own question where the
 * browser has one (`agreedToSend`). Opening the settings, typing an address
 * and showing the code ask nothing of anybody - and neither does Connect
 * while a field it needs is empty (D365).
 *
 * With Dropbox there is one errand more, on the press that ends the
 * connection: what the reader allowed there is given back (`leave`). It asks
 * the reader nothing, and the connection here ends whatever comes of it.
 *
 * Two codes meet in this section. The code of the copy is its key, made here
 * and the same for as long as the copy lives. The access code from Dropbox
 * stands for the reader's permission, is used up by the first Connect, and
 * its field is gone from the form by the time the other code is asked for.
 *
 * What is wrong with one field is said at that field, and the line under the
 * card is for the rest: what is going on, what came of it, and what no field
 * of the form can put right (D376).
 */

import { inPrivateContext } from "../lib/browser.js";
import { giveBack, signInWith, storageOf } from "../lib/cloud/account.js";
import { CLOUD_AUTO_KEY } from "../lib/cloud/by-itself.js";
import { connectionHere, forgetConnection, keepConnection } from "../lib/cloud/connection.js";
import { agreedToSend, mayAlreadySend } from "../lib/cloud/consent.js";
import { DROPBOX_APP, dropboxOffered } from "../lib/cloud/dropbox-app.js";
import { authorizeAddress, newVerifier } from "../lib/cloud/dropbox.js";
import { joinFolder } from "../lib/cloud/join.js";
import { codeOfKey, keyOfCode, looksLikeCode } from "../lib/cloud/key.js";
import { CLOUD_MARK_KEY, changeCloudMark, readCloudMark } from "../lib/cloud/mark.js";
import { otherCopies } from "../lib/cloud/receive.js";
import { forgetSignIn, rememberSignIn, rememberedSignIn } from "../lib/cloud/sign-in.js";
import { FOLDER, StorageError, StorageFault } from "../lib/cloud/storage.js";
import { webdavAddress } from "../lib/cloud/webdav.js";
import { copySentence, faultSentence, receivedSentence, sentSentence } from "../lib/cloud/words.js";
import { armSwitches } from "../lib/cloud-switches.js";
import { cleanDeviceName, readConfig, sameDeviceName, writeConfig } from "../lib/config.js";
import { t } from "../lib/i18n.js";
import { dropboxAppsLink } from "../lib/sources.js";
import { onStorageChanged } from "../lib/storage-changes.js";
import { deviceNameIn } from "../reader/cloud-contents.js";

/**
 * @typedef {Awaited<ReturnType<typeof connectionHere>>} Here
 * @typedef {import("../lib/cloud/account.js").Account} Account
 * @typedef {import("../lib/cloud/account.js").AccountKind} AccountKind
 * @typedef {import("../lib/cloud/storage.js").StorageFaultCode} StorageFaultCode
 */

/** Every field of the form, and the ones Connect cannot do without, in the order they stand in. */
const FIELDS = ["cloud-address", "cloud-user", "cloud-password", "cloud-device", "cloud-dropbox-code", "cloud-code"];
/** @type {Record<AccountKind, string[]>} */
const NEEDED = {
  webdav: ["cloud-address", "cloud-user", "cloud-password", "cloud-device"],
  dropbox: ["cloud-device", "cloud-dropbox-code"],
};
/** The form's first question, asked where there is a choice. @type {AccountKind[]} */
const KINDS = ["dropbox", "webdav"];
/** The field to look at again after an answer of the reader's own server. @type {Partial<Record<StorageFaultCode, string>>} */
const AT_FIELD = {
  [StorageFault.ADDRESS]: "cloud-address",
  [StorageFault.MOVED]: "cloud-address",
  [StorageFault.MISSING]: "cloud-address",
  [StorageFault.DENIED]: "cloud-password",
};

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

/**
 * The line, brought into the window where it was said under its edge: on a
 * phone the form ends where the window does, and the answer to Connect came
 * below it, unseen (D373). Not for what is added to an answer later: the
 * reader may have moved on by then, and the page is not to move under them.
 */
function bringLine() {
  const line = $("cloud-status");
  if (line !== null && line.textContent !== "") bring(line);
}

/** Told whenever the page has been moved from here, for the list of sections to follow. */
let moved = () => {};

/**
 * The section's own name into the window, for a card that has changed its
 * shape: at the top, with all the room under it, for a form that has just
 * come up, and elsewhere only when it is out of sight. A card on its own
 * does not say what it belongs to (Michał, 2027-01-01).
 *
 * @param {"start" | "nearest"} block
 */
function bringName(block) {
  $("cloud-copy")?.scrollIntoView({ block });
  moved();
}

/**
 * A part of the card into the window, by no more than it takes. On the way
 * up the section's name comes with it, where there is room for both.
 *
 * @param {Element} part
 */
function bring(part) {
  const before = window.scrollY;
  part.scrollIntoView({ block: "nearest" });
  if (window.scrollY < before) {
    bringName("nearest");
    part.scrollIntoView({ block: "nearest" });
  }
  moved();
}

/**
 * What is wrong with a field, said at that field.
 *
 * @param {string} id
 * @param {string} text empty for a field nothing is wrong with
 */
function markFault(id, text) {
  const said = $(`${id}-fault`);
  if (said !== null) said.textContent = text;
  show(`${id}-fault`, text !== "");
  // Not `toggleAttribute`: an empty value would say that the field is in order.
  if (text === "") field(id)?.removeAttribute("aria-invalid");
  else field(id)?.setAttribute("aria-invalid", "true");
}

/** What was wrong was said about what stood there before. */
function clearFaults() {
  for (const id of FIELDS) markFault(id, "");
}

/**
 * Something wrong with a field, and the reader brought to it: to its name,
 * with what is wrong under it, and the focus in it.
 *
 * @param {string} id
 * @param {string} text
 */
function faultAt(id, text) {
  say("");
  markFault(id, text);
  toField(id);
}

/**
 * The focus into a field, and the whole of it into the window. Not at once:
 * the field is grey, or not on the page yet, as long as a visit lasts, and
 * `ask` gives it back.
 *
 * @param {string} id
 */
function toField(id) {
  setTimeout(() => {
    field(id)?.focus({ preventScroll: true });
    const whole = field(id)?.closest(".cloud-field");
    if (whole) bring(whole);
  }, 0);
}

/** The connection as last read; what every part of the section is drawn from. */
let here = /** @type {Here} */ (null);
/** Whether the form stands open - over a connection too, when it is being changed. */
let editing = false;
/** The request in flight, and what Cancel stops it with. */
let asking = /** @type {AbortController | null} */ (null);
/** Whether Disconnect has been pressed once and is asking. */
let armed = false;
/** What the form connects to; null until the reader has said, where they are asked. */
let kind = /** @type {AccountKind | null} */ (null);
/** What the link to Dropbox's page is made from: a code from there is worth something with it alone. */
let verifier = /** @type {string | null} */ (null);
/**
 * What an access code was exchanged for, while the form still stands open:
 * the code is used up, and the folder may have a question of its own.
 */
let signedIn = /** @type {{ account: Account, code: string } | null} */ (null);
/**
 * Why the code of the copy is asked for, and whether there is a way on without
 * it: there is one while nothing has been sent. While it stands, the form is
 * this one question.
 */
let question = /** @type {{ why: string, anew: boolean } | null} */ (null);
/** Whether the browser has a question of its own to put before the first visit. */
let browserWillAsk = false;
/** The switch of the connected card; null until the section is wired. */
let switches = /** @type {ReturnType<typeof armSwitches> | null} */ (null);

/** The reader's own server, when that is what this device is connected to. */
const serverHere = () => (here?.account.kind === "webdav" ? here.account : null);

/**
 * Where this device is connected to, as a sentence.
 *
 * @param {Account} account
 */
const whereSaid = (account) =>
  account.kind === "dropbox"
    ? t("options_cloud_where_dropbox", [`${DROPBOX_APP.folder}/${FOLDER}`])
    : t("options_cloud_where", [account.address, account.user]);

/** Draws the section from the things above. */
function paint() {
  const secret = inPrivateContext();
  show("cloud-private", secret);
  show("cloud-offer", !secret && here === null && !editing);
  show("cloud-form", !secret && editing);
  show("cloud-connected", !secret && here !== null && !editing);
  // The menu's row to the page with Send and Download (D393).
  show("nav-cloud", !secret && here !== null);
  const first = question === null;
  show("cloud-changing", here !== null && first);
  show("cloud-kind", dropboxOffered() && first);
  show("cloud-webdav", kind === "webdav" && first);
  show("cloud-code-row", !first);
  show("cloud-code-replaces", here !== null);
  show("cloud-new-row", question?.anew === true);
  const why = $("cloud-code-why");
  if (why !== null) why.textContent = question?.why ?? "";
  const steps = kind === "dropbox" && signedIn === null && first;
  show("cloud-dropbox", steps);
  // One thing after another, the second of them on another page: numbered,
  // and each named by what there is to do.
  $("cloud-form")?.toggleAttribute("data-steps", steps);
  const device = $("cloud-device-name");
  if (device !== null) device.textContent = steps ? t("options_cloud_step_device") : t("options_device_name");
  show("cloud-device-row", kind !== null && first);
  show("cloud-connect", kind !== null);
  show("cloud-browser-asks", kind !== null && first && browserWillAsk);
  for (const one of KINDS) {
    const choice = field(`cloud-kind-${one}`);
    if (choice === null) continue;
    choice.checked = kind === one;
    choice.disabled = asking !== null;
  }
  if (here !== null) {
    const where = $("cloud-where");
    if (where !== null) where.textContent = whereSaid(here.account);
    const sent = $("cloud-sent");
    if (sent !== null) sent.textContent = sentSentence(here.mark);
    const received = $("cloud-received");
    if (received !== null) received.textContent = receivedSentence(here.mark);
    show("cloud-received", here.mark.receivedAt !== null);
    show("cloud-apps", here.account.kind === "dropbox");
  }
  switches?.paint(here?.mark ?? null);
  for (const id of ["cloud-connect", "cloud-new", "cloud-check", "cloud-change", "cloud-disconnect", "cloud-code-toggle"]) {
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
 * settings. Where there is a choice of clouds it stands on the one connected
 * now, and the first time on neither.
 *
 * @param {ReturnType<typeof rememberedSignIn>} [begun] a sign-in at Dropbox the reader is back from,
 *   to a page the browser has loaded anew
 */
function openForm(begun = null) {
  editing = true;
  hideCode();
  say("");
  clearFaults();
  question = null;
  kind = begun !== null ? "dropbox" : dropboxOffered() ? (here?.account.kind ?? null) : "webdav";
  for (const id of FIELDS) {
    const one = field(id);
    if (one !== null) one.value = "";
  }
  const address = field("cloud-address");
  const user = field("cloud-user");
  const device = field("cloud-device");
  if (address) address.value = serverHere()?.address ?? "";
  if (user) user.value = serverHere()?.user ?? "";
  if (device) device.value = begun?.device ?? "";
  void readConfig()
    .then(({ deviceName }) => {
      if (device && editing && device.value === "") device.value = deviceName;
    })
    .catch(() => undefined);
  void mayAlreadySend().then((may) => {
    browserWillAsk = !may;
    paint();
  });
  if (kind === "dropbox") beginSignIn(begun?.verifier);
  paint();
  bringName("start");
  if (begun !== null) field("cloud-dropbox-code")?.focus();
  else if (dropboxOffered()) field(`cloud-kind-${kind ?? KINDS[0]}`)?.focus();
  else address?.focus();
  // The focus may have moved it further, in a low window.
  moved();
}

/** The form closed, and nothing typed left behind in it. */
function closeForm() {
  editing = false;
  kind = null;
  question = null;
  signedIn = null;
  verifier = null;
  forgetSignIn();
  $("cloud-dropbox-link")?.removeAttribute("href");
  for (const id of FIELDS) {
    const one = field(id);
    if (one !== null) one.value = "";
  }
  clearFaults();
  paint();
  bringName("nearest");
}

/**
 * The form's first question answered: the fields of that cloud come up, and
 * what was typed for the other waits, should the reader go back to it.
 *
 * @param {AccountKind} chosen
 */
function choose(chosen) {
  kind = chosen;
  say("");
  clearFaults();
  if (chosen === "dropbox" && signedIn === null && verifier === null) beginSignIn();
  paint();
}

/**
 * The link to Dropbox's page made ready. Nothing is asked of Dropbox: the
 * address is put together here, and the page is the reader's to open.
 *
 * @param {string} [letters] of a sign-in begun already, whose code may be on its way
 */
function beginSignIn(letters = newVerifier()) {
  verifier = letters;
  void authorizeAddress(letters).then((address) => {
    const link = $("cloud-dropbox-link");
    if (verifier !== letters || link === null) return;
    link.setAttribute("href", address);
    const { host, pathname } = new URL(address);
    const shown = $("cloud-dropbox-address");
    if (shown !== null) shown.textContent = host + pathname;
  });
}

/** Kept from the press that opens Dropbox's page, for a page the browser puts away meanwhile. */
function keepSignIn() {
  if (verifier !== null) rememberSignIn({ verifier, device: field("cloud-device")?.value ?? "" });
}

/**
 * An account this device is not going to use: nobody is told should Dropbox
 * not hear of it, because nothing here is waiting for it.
 *
 * @param {Account} account
 */
function drop(account) {
  void giveBack(account).catch(() => undefined);
}

/**
 * One visit to the server: what is typed waits while it lasts, and whatever
 * comes of it the page is given back.
 *
 * @param {string} busy what the line says meanwhile
 * @param {AccountKind} cloud what is visited, for the sentence about what went wrong
 * @param {(stop: AbortSignal) => Promise<void>} visit handed what Cancel ends its requests with
 */
async function ask(busy, cloud, visit) {
  // First, and before anything is awaited: the browser's question comes up
  // only as the answer to a press.
  const stop = new AbortController();
  const agreed = agreedToSend(() => {
    if (stop.signal.aborted) return;
    say(t("cloud_waiting_consent"), "busy");
    bringLine();
  });
  asking = stop;
  paint();
  say("");
  clearFaults();
  try {
    const consent = await agreed;
    if (consent) browserWillAsk = false;
    // Cancelled while the browser's window stood open: the form is gone, and so is its line.
    if (stop.signal.aborted) return;
    if (!consent) return say(t("cloud_no_consent"), "error");
    say(busy, "busy");
    bringLine();
    await visit(stop.signal);
  } catch (error) {
    if (stop.signal.aborted) say("");
    else if (!(error instanceof StorageError)) say(t("error_internal"), "error");
    else {
      const id = editing && cloud === "webdav" ? AT_FIELD[error.fault] : undefined;
      if (id === undefined) say(faultSentence(error.fault, cloud), "error");
      else {
        // Back to the fields of the server, should the code have been asked for by now.
        question = null;
        faultAt(id, faultSentence(error.fault, cloud));
      }
    }
  } finally {
    asking = null;
    paint();
    bringLine();
  }
}

/**
 * The fields that are empty and may not be, in the order they stand in. An
 * address alone sent to the server comes back as "wrong user or password",
 * which is a verdict on what was never typed.
 *
 * @param {AccountKind} cloud
 * @returns {string[]}
 */
function lacking(cloud) {
  /** @param {string} id */
  const empty = (id) => {
    const typed = field(id)?.value ?? "";
    // A password may be anything, spaces included; the other three are nothing without a letter.
    return (id === "cloud-password" ? typed : id === "cloud-device" ? cleanDeviceName(typed) : typed.trim()).length === 0;
  };
  return (question === null ? NEEDED[cloud] : ["cloud-code"]).filter(empty);
}

/**
 * The account at Dropbox: the one an access code was exchanged for already,
 * or the one the pasted code stands for. Null, with the reason said, for the
 * code of the copy in the wrong field - which can be told here, before
 * Dropbox is shown a key it must never see.
 *
 * @param {AbortSignal} stop
 * @returns {Promise<Account | null>}
 */
async function dropboxAccount(stop) {
  if (signedIn !== null) return signedIn.account;
  const code = field("cloud-dropbox-code")?.value.trim() ?? "";
  if (await looksLikeCode(code)) {
    faultAt("cloud-dropbox-code", t("options_cloud_dropbox_code_other"));
    return null;
  }
  const account = await signInWith(code, verifier ?? "", stop);
  if (stop.aborted) {
    drop(account);
    return null;
  }
  signedIn = { account, code };
  verifier = null;
  forgetSignIn();
  return account;
}

/**
 * The access code Dropbox turned down, or took back before the folder was
 * open: the form is where it was before the code, on the way to another one.
 */
function refuseCode() {
  signedIn = null;
  question = null;
  if (verifier === null) beginSignIn();
  const code = field("cloud-dropbox-code");
  if (code !== null) code.value = "";
  faultAt("cloud-dropbox-code", t("options_cloud_dropbox_refused"));
}

/**
 * Connect: what is typed, tried against the server and kept only when it
 * holds.
 *
 * @param {boolean} pressed whether the button itself was pressed; Enter in a field of a form that
 *   is not filled in yet is the way to the next one, and nothing to be told off for
 * @param {"join" | "anew"} [how] `anew` begins the folder's copy again, whatever code is typed
 */
async function connect(pressed, how = "join") {
  const chosen = kind;
  if (asking !== null || chosen === null) return;
  const lacks = how === "anew" ? [] : lacking(chosen);
  if (lacks[0] !== undefined) {
    if (!pressed) {
      field(lacks[0])?.focus();
      return moved();
    }
    say("");
    clearFaults();
    for (const id of lacks) markFault(id, id === "cloud-device" ? t("options_cloud_device_wanted") : t("options_cloud_field_wanted"));
    toField(lacks[0]);
    return;
  }
  /** @type {Account | null} */
  let server = null;
  if (chosen === "webdav") {
    const address = webdavAddress(field("cloud-address")?.value ?? "");
    if (address === null) return faultAt("cloud-address", faultSentence(StorageFault.ADDRESS, chosen));
    server = { kind: "webdav", address, user: field("cloud-user")?.value.trim() ?? "", password: field("cloud-password")?.value ?? "" };
  }
  const deviceName = cleanDeviceName(field("cloud-device")?.value ?? "");
  const typed = how === "anew" ? "" : (field("cloud-code")?.value ?? "");
  await ask(t("options_cloud_connecting"), chosen, async (stop) => {
    const code = await keyOfCode(typed);
    if (!code.ok && code.fault !== "empty") {
      const swapped = typed.trim() === signedIn?.code;
      return faultAt("cloud-code", swapped ? t("options_cloud_code_other") : code.fault === "newer" ? copySentence("newer") : t("cloud_code_slip"));
    }
    const key = code.ok ? code.key : (here?.key ?? null);
    /** @type {Account | null} */
    let account = server;
    /** @type {Awaited<ReturnType<typeof joinFolder>>} */
    let joined;
    try {
      account ??= await dropboxAccount(stop);
      if (account === null) return;
      joined = await joinFolder(storageOf(account, stop), key, how);
    } catch (error) {
      if (chosen === "webdav" || stop.aborted || !(error instanceof StorageError) || error.fault !== StorageFault.DENIED) throw error;
      return refuseCode();
    }
    // Cancelled as the last answer came in: the form is closed, and what
    // Dropbox allowed has been given back. Nothing is asked or kept.
    if (stop.aborted) return;
    if (!joined.ok) {
      // Without a code typed, "another code" is a folder with somebody
      // else's copy to this device - and the question is the same. It is no
      // mistake: every device but the first comes this way.
      const why = joined.why === "other" && !code.ok ? "code" : joined.why;
      // A newer re/read and a damaged file are nothing a code can help with.
      if (why === "newer" || why === "damaged") return say(copySentence(why), "error");
      const nothingSent = joined.states === 0;
      const came = question === null;
      // And what to do next: the sentence alone is the reader's page's too, where there is no Connect.
      question = { why: `${copySentence(nothingSent ? "claimed" : "code")} ${t("options_cloud_code_then")}`, anew: nothingSent };
      if (why === "other") return faultAt("cloud-code", copySentence("other"));
      say("");
      if (came) setTimeout(bringName, 0, "start");
      toField("cloud-code");
      return;
    }
    const before = here?.account;
    // A device that has a cloud needs no word about having one (D381), not
    // even after it is disconnected.
    await writeConfig({ deviceName, cloudWordSaid: true });
    if (stop.aborted) return;
    await keepConnection({ account, key: joined.key });
    here = await connectionHere();
    // What this device could open until now, or was about to, and will not.
    // At the same Dropbox too: each sign-in is a permission of its own, and
    // taking one back leaves the others as they are (seen 2027-01-01).
    if (before !== undefined) drop(before);
    if (signedIn !== null && signedIn.account !== account) drop(signedIn.account);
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
  await ask(t("options_cloud_connecting"), account.kind, async (stop) => {
    const joined = await joinFolder(storageOf(account, stop), key, "look");
    if (!joined.ok) say(copySentence(joined.why), "error");
    else {
      say(joined.states === 0 ? t("options_cloud_check_empty") : t("options_cloud_check_good"));
      // Whatever went wrong without a press is right again (D406).
      if (here?.mark.trouble) await changeCloudMark({ trouble: null });
    }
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
  const { account } = here;
  await forgetConnection();
  here = null;
  hideCode();
  paint();
  say(t("options_cloud_disconnected"));
  bringName("nearest");
  button("cloud-setup")?.focus();
  moved();
  if (account.kind === "dropbox") void leave(account);
}

/**
 * Gives back at Dropbox what the reader allowed there. The connection is
 * gone from this device before it is tried, so no missing network keeps
 * anybody connected; and where Dropbox could not be told, the reader is told
 * where they can do it themselves.
 *
 * @param {Account} account
 */
async function leave(account) {
  const line = $("cloud-status");
  const said = line?.textContent;
  try {
    if (await mayAlreadySend()) return await giveBack(account);
  } catch {
    // Said below: no network and a refusal are the same to the reader here.
  }
  // Only while the line still says what this belongs to.
  if (line === null || line.textContent !== said) return;
  say(`${said} ${t("options_cloud_dropbox_kept", [DROPBOX_APP.folder])} `, "error");
  const link = document.createElement("a");
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  toApps(link);
  line.append(link);
}

/**
 * A link to the list of apps at Dropbox, whose words are its address (D192).
 *
 * @param {HTMLElement | null} link
 */
function toApps(link) {
  if (link === null) return;
  const { href, label } = dropboxAppsLink();
  link.setAttribute("href", href);
  link.textContent = label;
}

/** Disconnect stood down by any step away from it, never on a clock - the page's other armed button's rule. */
function disarm() {
  if (!armed) return;
  armed = false;
  say("");
  paint();
}

/**
 * The section's words in a package that can connect to Dropbox, in place of
 * the ones the page comes with. Before the settings' search reads them.
 */
export function nameDropbox() {
  if (!dropboxOffered()) return;
  const intro = $("cloud-intro");
  if (intro !== null) intro.textContent = t("options_cloud_intro_dropbox");
  const section = intro?.closest("section");
  if (section) section.dataset["keywords"] = "options_keywords_cloud_dropbox";
}

/**
 * The section, wired and drawn. Reads this device alone.
 *
 * @param {() => void} onMoved told when the page was moved to a part of it
 * @returns {Promise<void>}
 */
export async function armCloudCopy(onMoved) {
  moved = onMoved;
  $("cloud-setup")?.addEventListener("click", () => openForm());
  $("cloud-change")?.addEventListener("click", () => openForm());
  for (const one of KINDS) field(`cloud-kind-${one}`)?.addEventListener("change", () => choose(one));
  // Every way a link can be opened: the press, the middle button, and the
  // menu a long press or the right button brings up.
  for (const way of ["click", "auxclick", "contextmenu"]) $("cloud-dropbox-link")?.addEventListener(way, keepSignIn);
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
  $("cloud-new")?.addEventListener("click", () => void connect(true, "anew"));
  $("cloud-form")?.addEventListener("input", () => {
    clearFaults();
    if ($("cloud-status")?.dataset["tone"] === "error") say("");
  });
  $("cloud-cancel")?.addEventListener("click", () => {
    asking?.abort();
    if (signedIn !== null) drop(signedIn.account);
    closeForm();
    say("");
    (button("cloud-setup")?.offsetParent ? button("cloud-setup") : button("cloud-change"))?.focus();
    moved();
  });
  $("cloud-check")?.addEventListener("click", () => void check());
  switches = armSwitches({ say });
  onStorageChanged((changes, area) => {
    if (area !== "local") return;
    if (CLOUD_MARK_KEY in changes) void follow();
    if (CLOUD_AUTO_KEY in changes) void switches?.refresh();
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
  if (dropboxOffered()) {
    const said = $("cloud-apps-said");
    if (said !== null) said.textContent = t("options_cloud_dropbox_apps", [DROPBOX_APP.folder]);
    toApps($("cloud-apps-link"));
  }
  hideCode();
  paint();
  await switches.refresh();
  here = await connectionHere().catch(() => null);
  const begun = dropboxOffered() ? rememberedSignIn() : null;
  // Unless the reader was quicker and has pressed something here already.
  if (begun !== null && !editing) openForm(begun);
  else paint();
}
