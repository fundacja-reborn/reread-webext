/**
 * What the copy in the reader's cloud may do without a press (D406): the
 * switch, off until the reader turns it on, and the rules around it.
 *
 * In `storage.local` under a key of its own, and not beside the days of the
 * copy (`mark.js`): a sending writes those down with every file, each time
 * the whole of them, and one that had read them a moment before the reader
 * turned the switch off would have written it on again. This key is written
 * by the reader's hand alone.
 *
 * Not in the settings either: the switch is about this device's connection,
 * so no backup carries it to another device, and it goes off with the
 * connection (`connection.js`).
 */

import { webext } from "../browser.js";
import { StorageFault } from "./storage.js";

/** The key in `storage.local`. */
export const CLOUD_AUTO_KEY = "cloudAuto";

/** The name of the lock a sending holds, so that two tabs do not send the same thing at once. */
const ROUND_LOCK = "reread-cloud-round";

/** @typedef {{ send: boolean }} Switches */

/**
 * @param {unknown} value
 * @returns {Switches}
 */
export function asSwitches(value) {
  const { send } = /** @type {Record<string, unknown>} */ (typeof value === "object" && value !== null ? value : {});
  return { send: send === true };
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
