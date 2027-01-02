/**
 * What the copy in the reader's cloud says for itself, on both pages that
 * speak of it - the settings and the reader's own (D364, D370): why a server or a
 * code did not do, and when this device last sent and last downloaded. One
 * place, so that the same trouble is the same sentence on both.
 */

import { t, uiLocale } from "../i18n.js";
import { waitsForReader } from "./by-itself.js";
import { DROPBOX_APP } from "./dropbox-app.js";
import { FOLDER, StorageFault } from "./storage.js";

/**
 * @param {import("./storage.js").StorageFaultCode} fault
 * @param {import("./account.js").AccountKind} kind whose answer it was: at Dropbox there is no
 *   address and no password to look at again
 * @returns {string}
 */
export function faultSentence(fault, kind) {
  if (kind === "dropbox") return dropboxSentence(fault);
  switch (fault) {
    case StorageFault.ADDRESS:
      return t("cloud_fault_address");
    case StorageFault.UNREACHABLE:
      return t("cloud_fault_unreachable");
    case StorageFault.DENIED:
      return t("cloud_fault_denied");
    case StorageFault.FORBIDDEN:
      return t("cloud_fault_forbidden");
    case StorageFault.MOVED:
      return t("cloud_fault_moved");
    case StorageFault.MISSING:
      return t("cloud_fault_missing");
    case StorageFault.FULL:
      return t("cloud_fault_full");
    case StorageFault.LARGE:
      return t("cloud_fault_large");
    case StorageFault.BUSY:
      return t("cloud_fault_busy");
    default:
      return t("cloud_fault_unexpected");
  }
}

/**
 * The same at Dropbox (D373). It sends nobody to another address and takes
 * files several times as large as the largest re/read sends: should it do
 * either, that is an answer nobody foresaw.
 *
 * @param {import("./storage.js").StorageFaultCode} fault
 * @returns {string}
 */
function dropboxSentence(fault) {
  switch (fault) {
    case StorageFault.UNREACHABLE:
      return t("cloud_fault_dropbox_unreachable");
    case StorageFault.DENIED:
      return t("cloud_fault_dropbox_denied");
    case StorageFault.FORBIDDEN:
      return t("cloud_fault_dropbox_forbidden");
    case StorageFault.MISSING:
      return t("cloud_fault_dropbox_missing");
    case StorageFault.FULL:
      return t("cloud_fault_full");
    case StorageFault.BUSY:
      return t("cloud_fault_dropbox_busy");
    default:
      return t("cloud_fault_dropbox_unexpected");
  }
}

/**
 * Why the folder's copy and this device's code do not go together.
 * `claimed` is `code` before the first sending: there is no copy to speak
 * of yet, only a device that has its code.
 *
 * @param {"code" | "claimed" | "other" | "newer" | "damaged"} why
 * @returns {string}
 */
export function copySentence(why) {
  switch (why) {
    case "code":
      return t("cloud_copy_wants_code");
    case "claimed":
      return t("cloud_folder_claimed");
    case "other":
      return t("cloud_copy_other_code");
    case "newer":
      return t("cloud_copy_newer");
    default:
      return t("cloud_copy_damaged");
  }
}

/** The word for a download that this device's own database refused, beside the storage's words for the rest. */
export const UNWRITTEN = "unwritten";

/**
 * What went wrong with work nobody had pressed a button for (D406): when,
 * why, and whether re/read goes on trying.
 *
 * @param {import("./mark.js").Trouble} trouble
 * @returns {string}
 */
export function troubleSentence(trouble) {
  const { at, fault, kind } = trouble;
  const sending = trouble.act === "send";
  const said = [sending ? t("cloud_auto_send_failed", [momentSaid(at)]) : t("cloud_auto_receive_failed", [momentSaid(at)])];
  if (fault === "consent") said.push(sending ? t("cloud_no_consent") : t("cloud_no_consent_receive"));
  else if (fault === UNWRITTEN) said.push(t("reader_list_write_failed"));
  else if (fault === "other") said.push(copySentence("code"));
  else if (fault === "claimed" || fault === "newer" || fault === "damaged") said.push(copySentence(fault));
  else said.push(faultSentence(/** @type {import("./storage.js").StorageFaultCode} */ (fault), kind));
  if (waitsForReader(trouble)) said.push(t("cloud_auto_stopped"));
  return said.join(" ");
}

/**
 * Where this device is connected to. Never what it is connected with: a
 * password and a token are in no sentence.
 *
 * @param {import("./account.js").Account} account
 * @returns {string}
 */
export function whereSaid(account) {
  return account.kind === "dropbox"
    ? t("options_cloud_where_dropbox", [`${DROPBOX_APP.folder}/${FOLDER}`])
    : t("options_cloud_where", [account.address, account.user]);
}

/**
 * A day and an hour, the way the reader's language writes them.
 *
 * @param {number} at
 * @returns {string}
 */
export function momentSaid(at) {
  return new Date(at).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short" });
}

/**
 * When this device last sent its copy, and what was left for the next time.
 *
 * @param {import("./mark.js").CloudMark} mark
 * @returns {string}
 */
export function sentSentence({ sentAt, left }) {
  if (sentAt === null) return t("cloud_never_sent");
  const sent = t("cloud_last_sent", [momentSaid(sentAt)]);
  return left === 0 ? sent : `${sent} ${t("cloud_left", [left.toLocaleString()])}`;
}

/**
 * When what the reader's other devices sent was last taken here; nothing
 * before the first time - a reader with one device has nothing to miss.
 *
 * @param {import("./mark.js").CloudMark} mark
 * @returns {string}
 */
export function receivedSentence({ receivedAt }) {
  return receivedAt === null ? "" : t("cloud_last_received", [momentSaid(receivedAt)]);
}
