/**
 * Connecting a device to the folder (D364): the one question the settings
 * put to the server before a connection is kept.
 *
 * Whether this is the reader's first device is not asked of them - the
 * folder says it. An empty one gets a new key, and the page shows its code
 * to be written down. One that holds a copy already has a key, on another
 * device, and this one needs its code: a new key here would make two copies
 * in one folder, each unreadable to half of the reader's devices.
 */

import { keysOf, newKey } from "./key.js";
import { getState, standingOf } from "./layout.js";
import { openFolder } from "./storage.js";

/**
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {import("./storage.js").Storage} Storage
 * @typedef {{ ok: true, key: Bytes, made: boolean, states: number }
 *   | { ok: false, why: "code" | "other" | "newer" | "damaged" }} Joined
 *   `made` says the key is new, and its code has to be written down; `states` how many devices have
 *   sent to the folder. Without a connection: the folder holds a copy and no code was given; the
 *   code is another copy's; a later version of re/read wrote the copy; nothing in it opens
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
 * opens the state of any device, and otherwise why not.
 *
 * @param {Storage} storage
 * @param {Bytes} key
 * @param {import("./layout.js").Standing["states"]} states
 * @returns {Promise<"other" | "newer" | "damaged" | null>}
 */
export async function whyNotOpening(storage, key, states) {
  const keys = await keysOf(key);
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
 * @returns {Promise<Joined>}
 */
export async function joinFolder(storage, key) {
  const { states } = standingOf((await openFolder(storage)).files);
  if (states.length === 0) return { ok: true, key: key ?? newKey(), made: key === null, states: 0 };
  if (key === null) return { ok: false, why: "code" };
  const why = await whyNotOpening(storage, key, states);
  return why === null ? { ok: true, key, made: false, states: states.length } : { ok: false, why };
}
