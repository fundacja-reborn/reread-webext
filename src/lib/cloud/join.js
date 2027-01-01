/**
 * Connecting a device to the folder (D364): the one question the settings
 * put to the server before a connection is kept.
 *
 * Whether this is the reader's first device is not asked of them - the
 * folder says it. An empty one gets a new key, and the page shows its code
 * to be written down. One that holds a copy already has a key, on another
 * device, and this one needs its code: a new key here would make two copies
 * in one folder, each unreadable to half of the reader's devices.
 *
 * So the first device leaves a file behind as it connects (D375), and the
 * folder is somebody's from then on and not from the first sending: a
 * reader connects all their devices one after another, and sends later.
 * The code may be lost before that sending, with nothing lost by it. Such a
 * folder can be begun anew (`anew`), and no other.
 */

import { keysOf, newKey } from "./key.js";
import { getCodeCheck, getState, putCodeCheck, standingOf } from "./layout.js";
import { openFolder } from "./storage.js";

/**
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {import("./storage.js").Storage} Storage
 * @typedef {{ ok: true, key: Bytes, made: boolean, states: number }
 *   | { ok: false, why: "code" | "other" | "newer" | "damaged", states: number }} Joined
 *   `made` says the copy begins here, and its code has to be written down; `states` how many devices
 *   have sent to the folder. Without a connection: the folder holds a copy and no code was given;
 *   the code is another copy's; a later version of re/read wrote the copy; nothing in it opens
 */

/**
 * What it says of a copy that none of its states opened: a single one
 * sealed with another key says the code is wrong, whatever is the matter
 * with the rest.
 *
 * @param {Iterable<string>} faults why each of them did not
 * @returns {"other" | "newer" | "damaged"}
 */
export function whyNone(faults) {
  const all = new Set(faults);
  if (all.has("sealed")) return "other";
  return all.has("newer") ? "newer" : "damaged";
}

/**
 * Whether a key belongs to the copy that stands in the folder: null when it
 * opens the state of any device, and otherwise why not. Before the first
 * sending it is tried on the file the folder was claimed with.
 *
 * @param {Storage} storage
 * @param {Bytes} key
 * @param {import("./layout.js").Standing} standing with something of a copy's in it
 * @returns {Promise<"other" | "newer" | "damaged" | null>}
 */
export async function whyNotOpening(storage, key, { begun, states }) {
  const keys = await keysOf(key);
  if (states.length === 0 && begun !== null) {
    const check = await getCodeCheck(storage, keys, begun.size);
    return check.ok ? null : whyNone([check.fault]);
  }
  /** @type {string[]} */
  const faults = [];
  // The one sent last first: any of them answers, and an old one is the
  // likelier to have been damaged or left by another key.
  for (const { device, size } of [...states].sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))) {
    const state = await getState(storage, keys, device, size);
    if (state.ok) return null;
    faults.push(state.fault);
  }
  return whyNone(faults);
}

/**
 * A server that fails throws, as every call to it does.
 *
 * @param {Storage} storage
 * @param {Bytes | null} key the one from a typed code, or the one this device has
 * @param {"look" | "join" | "anew"} how `look` writes nothing; `join` claims an empty folder;
 *   `anew` claims one that another key has claimed, as long as nobody has sent to it
 * @returns {Promise<Joined>}
 */
export async function joinFolder(storage, key, how) {
  const standing = standingOf((await openFolder(storage)).files);
  const states = standing.states.length;
  if (states === 0 && (standing.begun === null || how === "anew")) {
    const own = key ?? newKey();
    if (how !== "look") await putCodeCheck(storage, await keysOf(own));
    return { ok: true, key: own, made: key === null || how === "anew", states };
  }
  if (key === null) return { ok: false, why: "code", states };
  const why = await whyNotOpening(storage, key, standing);
  return why === null ? { ok: true, key, made: false, states } : { ok: false, why, states };
}
