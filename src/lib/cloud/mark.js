/**
 * What `storage.local` knows about the copy in the reader's cloud (D364):
 * this device's id in the folder, whether a connection stands, when the last
 * sending ended and when the last download did (D365). Nothing secret - a content script can read this
 * storage, so the password and the key are not in it (`connection.js`).
 *
 * And what goes without a press goes by (D406, D407): a one-way code of what
 * was sent last, to tell whether anything has changed since; which copies of
 * the other devices have been taken here already; and what went wrong with
 * the last round nobody was watching.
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
 *   since: number | null,
 *   print: string | null,
 *   trouble: Trouble | null,
 *   checkedAt: number | null,
 *   seen: Record<string, Seen>,
 * }} CloudMark `sentAt` is when this device's state was last sent, `left` how many documents'
 *   texts or pictures were not when that sending ended; `receivedAt` is when what another device
 *   sent was last taken here whole, or found to be here already; `since` is when this folder was
 *   connected, and tells it from the one before it; `print` is the code of the state sent last;
 *   `checkedAt` is when this device last looked for the others' copies without a press, and `seen`
 *   what it knows of them, by device
 * @typedef {{ act: "send" | "receive", at: number, fault: string, kind: import("./account.js").AccountKind }} Trouble
 *   what ended work nobody had pressed a button for, until work of that kind succeeds: `fault` is the
 *   storage's word for it, or why the folder's copy and this device's code do not go together
 * @typedef {{ stamp: string, asks: number, code: string }} Seen a copy as it was last taken: `stamp`
 *   tells it from a later one and is empty for one that is not here whole; `asks` is how many things
 *   here it would delete, which waits for the reader's answer, and `code` which ones, one way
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
 * @returns {Trouble | null}
 */
function asTrouble(value) {
  if (typeof value !== "object" || value === null) return null;
  const { act, at, fault, kind } = /** @type {Record<string, unknown>} */ (value);
  const moment = asMoment(at);
  if ((act !== "send" && act !== "receive") || moment === null || typeof fault !== "string") return null;
  return { act, at: moment, fault, kind: kind === "dropbox" ? "dropbox" : "webdav" };
}

/**
 * @param {unknown} value
 * @returns {Record<string, Seen>}
 */
function asSeen(value) {
  /** @type {Record<string, Seen>} */
  const seen = {};
  if (typeof value !== "object" || value === null) return seen;
  for (const [device, one] of Object.entries(value)) {
    const { stamp, asks, code } = /** @type {Record<string, unknown>} */ (typeof one === "object" && one !== null ? one : {});
    if (typeof stamp !== "string" || typeof code !== "string") continue;
    seen[device] = { stamp, asks: typeof asks === "number" && Number.isInteger(asks) && asks > 0 ? asks : 0, code };
  }
  return seen;
}

/**
 * @param {unknown} value
 * @returns {CloudMark | null}
 */
export function asCloudMark(value) {
  if (typeof value !== "object" || value === null) return null;
  const { device, connected, sentAt, left, receivedAt, since, print, trouble, checkedAt, seen } = /** @type {Record<string, unknown>} */ (value);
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
    since: asMoment(since),
    print: typeof print === "string" ? print : null,
    trouble: asTrouble(trouble),
    checkedAt: asMoment(checkedAt),
    seen: asSeen(seen),
  };
}

/**
 * @param {MarkDeps} [deps]
 * @returns {Promise<CloudMark | null>}
 */
export async function readCloudMark(deps = defaults()) {
  return asCloudMark(await deps.read());
}

/** What belongs to one folder, as it is before anything has been sent there or read. */
export const NOTHING_YET = Object.freeze({ sentAt: null, left: 0, receivedAt: null, print: null, trouble: null, checkedAt: null, seen: {} });

/**
 * The mark changed in part; a device without one gets its id here.
 *
 * @param {Partial<Omit<CloudMark, "device">>} change
 * @param {MarkDeps} [deps]
 * @returns {Promise<CloudMark>}
 */
export async function changeCloudMark(change, deps = defaults()) {
  const mark = {
    ...((await readCloudMark(deps)) ?? { device: newDevice(), connected: false, since: null, ...NOTHING_YET }),
    ...change,
  };
  await deps.write(mark);
  return mark;
}
