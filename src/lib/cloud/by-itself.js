/**
 * What the copy in the reader's cloud may do without a press: send (D406)
 * and download (D407), each with a switch that is off until the reader turns
 * it on, and the rules around them.
 *
 * In `storage.local` under a key of its own, and not beside the days of the
 * copy (`mark.js`): a sending writes those down with every file, each time
 * the whole of them, and one that had read them a moment before the reader
 * turned a switch off would have written it on again. This key is written
 * by the reader's hand alone.
 *
 * Not in the settings either: the switches are about this device's
 * connection, so no backup carries them to another device, and they go off
 * with the connection (`connection.js`).
 */

import { webext } from "../browser.js";
import { StorageFault } from "./storage.js";

/** The key in `storage.local`. */
export const CLOUD_AUTO_KEY = "cloudAuto";

/** The name of the lock a sending holds, so that two tabs do not send the same thing at once. */
const ROUND_LOCK = "reread-cloud-round";

/** The time a download that nobody asked for leaves between itself and the one before it. */
export const CHECK_EVERY_MS = 15 * 60_000;

/** @typedef {{ send: boolean, receive: boolean }} Switches */

/** @type {Readonly<Switches>} */
export const ALL_OFF = Object.freeze({ send: false, receive: false });

/**
 * @param {unknown} value
 * @returns {Switches}
 */
export function asSwitches(value) {
  const { send, receive } = /** @type {Record<string, unknown>} */ (typeof value === "object" && value !== null ? value : {});
  return { send: send === true, receive: receive === true };
}

/** @returns {Promise<Switches>} */
export async function readSwitches() {
  return asSwitches((await webext().storage.local.get(CLOUD_AUTO_KEY))[CLOUD_AUTO_KEY]);
}

/**
 * @param {Partial<Switches>} change
 * @returns {Promise<void>}
 */
export async function writeSwitches(change) {
  await webext().storage.local.set({ [CLOUD_AUTO_KEY]: { ...(await readSwitches()), ...change } });
}

/**
 * Whether what went wrong is for the reader to put right. Nothing more is
 * tried without a press then: a server that has refused a password counts
 * the refusals, and may shut the reader out of their own account.
 *
 * @param {import("./mark.js").Trouble | null} trouble
 * @returns {boolean}
 */
export function waitsForReader(trouble) {
  return trouble !== null && [StorageFault.DENIED, "other", "claimed"].includes(trouble.fault);
}

/**
 * Whether it is time to look for what the other devices sent. A clock set
 * back since the last look is no reason to wait for it to catch up.
 *
 * @param {number | null} checkedAt
 * @param {number} now
 * @returns {boolean}
 */
export function timeToCheck(checkedAt, now) {
  return checkedAt === null || now < checkedAt || now - checkedAt >= CHECK_EVERY_MS;
}

/**
 * Work that one tab of re/read does at a time. What begins without a press
 * gives way to whatever is under way in another tab; a press does not, as it
 * never did - it holds the lock where it can, for the others to see.
 *
 * @param {boolean} pressed
 * @param {() => Promise<void>} work
 * @returns {Promise<void>}
 */
export async function oneAtATime(pressed, work) {
  // A browser without locks has the rule of before: two tabs may both send.
  if (navigator.locks === undefined) return work();
  await navigator.locks.request(ROUND_LOCK, { ifAvailable: true }, async (lock) => {
    if (lock !== null || pressed) await work();
  });
}
