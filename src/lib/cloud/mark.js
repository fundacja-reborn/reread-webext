/**
 * What `storage.local` knows about the copy in the reader's cloud (D364):
 * this device's id in the folder, whether a connection stands, when the last
 * sending ended and when the last download did (D365). Nothing secret - a content script can read this
 * storage, so the password and the key are not in it (`connection.js`).
 *
 * The id outlives a connection: a reader who disconnects and connects again
 * goes on writing the same state, instead of leaving the old one behind as
 * a device that no longer exists. It is random, and no copy or export
 * carries it: two devices with one id would overwrite each other's state.
 *
 * The storage arrives as a parameter so the rules can be tested against a
 * stand-in; callers pass nothing.
 */

import { webext } from "../browser.js";
import { newDevice, stateName } from "./layout.js";

/** The key in `storage.local`. */
export const CLOUD_MARK_KEY = "cloudCopy";

/**
 * @typedef {{
 *   device: string,
 *   connected: boolean,
 *   sentAt: number | null,
 *   left: number,
 *   receivedAt: number | null,
 * }} CloudMark `sentAt` is when this device's state was last sent, `left` how many documents'
 *   texts or pictures were not when that sending ended; `receivedAt` is when what another device
 *   sent was last taken here whole, or found to be here already
 * @typedef {{ read: () => Promise<unknown>, write: (mark: CloudMark) => Promise<void> }} MarkDeps
 */

/** @returns {MarkDeps} */
function defaults() {
  return {
    read: async () => (await webext().storage.local.get(CLOUD_MARK_KEY))[CLOUD_MARK_KEY],
    write: (mark) => webext().storage.local.set({ [CLOUD_MARK_KEY]: mark }),
  };
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
const asMoment = (value) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

/**
 * @param {unknown} value
 * @returns {CloudMark | null}
 */
export function asCloudMark(value) {
  if (typeof value !== "object" || value === null) return null;
  const { device, connected, sentAt, left, receivedAt } = /** @type {Record<string, unknown>} */ (value);
  if (typeof device !== "string") return null;
  try {
    stateName(device);
  } catch {
    return null;
  }
  return {
    device,
    connected: connected === true,
    sentAt: asMoment(sentAt),
    left: typeof left === "number" && Number.isInteger(left) && left > 0 ? left : 0,
    receivedAt: asMoment(receivedAt),
  };
}

/**
 * @param {MarkDeps} [deps]
 * @returns {Promise<CloudMark | null>}
 */
export async function readCloudMark(deps = defaults()) {
  return asCloudMark(await deps.read());
}

/**
 * The mark changed in part; a device without one gets its id here.
 *
 * @param {Partial<Omit<CloudMark, "device">>} change
 * @param {MarkDeps} [deps]
 * @returns {Promise<CloudMark>}
 */
export async function changeCloudMark(change, deps = defaults()) {
  const mark = {
    ...((await readCloudMark(deps)) ?? { device: newDevice(), connected: false, sentAt: null, left: 0, receivedAt: null }),
    ...change,
  };
  await deps.write(mark);
  return mark;
}
