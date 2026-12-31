/**
 * What the copy in the reader's cloud says for itself, on both pages that
 * speak of it - the settings and the reading list (D364): why a server or a
 * code did not do, and when this device last sent. One place, so that the
 * same trouble is the same sentence on both.
 */

import { t, uiLocale } from "../i18n.js";
import { StorageFault } from "./storage.js";

/**
 * @param {import("./storage.js").StorageFaultCode} fault
 * @returns {string}
 */
export function faultSentence(fault) {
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
    default:
      return t("cloud_fault_unexpected");
  }
}

/**
 * Why the folder's copy and this device's code do not go together.
 *
 * @param {"code" | "other" | "newer" | "damaged"} why
 * @returns {string}
 */
export function copySentence(why) {
  switch (why) {
    case "code":
      return t("cloud_copy_wants_code");
    case "other":
      return t("cloud_copy_other_code");
    case "newer":
      return t("cloud_copy_newer");
    default:
      return t("cloud_copy_damaged");
  }
}

/**
 * When this device last sent its copy, and what was left for the next time.
 *
 * @param {import("./mark.js").CloudMark} mark
 * @returns {string}
 */
export function sentSentence({ sentAt, left }) {
  if (sentAt === null) return t("cloud_never_sent");
  const at = new Date(sentAt).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short" });
  const sent = t("cloud_last_sent", [at]);
  return left === 0 ? sent : `${sent} ${t("cloud_left", [left.toLocaleString()])}`;
}
