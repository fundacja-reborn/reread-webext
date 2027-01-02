/**
 * One sending, from the press to the report (D364): this device's state,
 * then the texts and pictures the folder does not have yet, then what
 * nobody refers to any more cleared away.
 *
 * The state goes first. It is small and it is most of what changes from day
 * to day, so a sending stopped, or cut off by a network that went away, has
 * still carried the phrases, the highlights and the reading positions; and
 * the contents after it are named by a state from the moment they arrive.
 * What is there already is told from the folder's list by its name, so the
 * next sending continues where this one ended, and one with nothing new to
 * send is one small file.
 *
 * Nothing here knows a page, a database or a kind of server: all of it is
 * handed in.
 */

import { whyNotOpening } from "./join.js";
import { keysOf } from "./key.js";
import { getState, putContent, putState, standingOf, unclaimed } from "./layout.js";
import { StorageError, StorageFault, openFolder } from "./storage.js";

/**
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {import("./state.js").Content} Content
 * @typedef {{ stage: "folder" | "state" | "clearing", fraction: number }
 *   | { stage: "content", fraction: number, at: number, count: number, left: number, content: Content }} SendStep
 *   `left` counts the contents not there yet as this one is about to go, the ones passed over too
 * @typedef {{
 *   state: boolean,
 *   sent: Content[],
 *   bytes: number,
 *   left: Content[],
 *   lost: Content[],
 *   cleared: number,
 *   stopped: boolean,
 *   fault: import("./storage.js").StorageFaultCode | null,
 *   foreign: "other" | "claimed" | "newer" | "damaged" | null,
 * }} SendReport `state` says the device's own state arrived; `left` are the contents that are still
 *   not there and `lost` the ones this device could not read itself; `fault` is why it ended early,
 *   or why something is left; `foreign` says the folder holds a copy this device's key does not
 *   open, and that nothing was sent there; `claimed` is such a folder with nothing in it yet
 */

/** The state's share of the bar: it is one request, whatever its size. */
const STATE_SHARE = 0.05;

/**
 * @param {{
 *   storage: import("./storage.js").Storage,
 *   key: Bytes,
 *   device: string,
 *   state: Bytes,
 *   contents: Content[],
 *   read: (content: Content) => Promise<Bytes | null>,
 *   named: (state: Bytes) => Promise<Set<string> | null>,
 *   refused?: ReadonlySet<string>,
 *   stopped?: () => boolean,
 *   onStep?: (step: SendStep) => void,
 * }} sending `read` gives a content's bytes, or null when this device does not have it whole;
 *   `named` the contents another device's state refers to, or null when that cannot be told;
 *   `refused` the names of contents the server has found too large already, not sent there again
 * @returns {Promise<SendReport>} a server that fails is in the report; anything else throws
 */
export async function sendCopy({ storage, key, device, state, contents, read, named, refused = new Set(), stopped = () => false, onStep = () => {} }) {
  /** @type {SendReport} */
  const report = { state: false, sent: [], bytes: 0, left: [...contents], lost: [], cleared: 0, stopped: false, fault: null, foreign: null };
  const keys = await keysOf(key);
  try {
    onStep({ stage: "folder", fraction: 0 });
    const listed = await openFolder(storage);
    const standing = standingOf(listed.files);
    report.left = contents.filter((content) => standing.contents.get(content.name)?.whole !== true);

    // Two devices that connected to an empty folder at once, or before and
    // after it was begun anew, have a key each, and the one that sends second
    // would add a copy the first cannot read. A device whose own state is
    // there has been through this.
    const something = standing.states.length > 0 || standing.begun !== null;
    if (something && !standing.states.some((state) => state.device === device)) {
      const why = await whyNotOpening(storage, key, standing);
      report.foreign = why === "other" && standing.states.length === 0 ? "claimed" : why;
      if (report.foreign !== null) return report;
    }

    onStep({ stage: "state", fraction: 0 });
    await putState(storage, keys, device, state);
    report.state = true;

    await sendContents(report, { storage, keys, read, refused, stopped, onStep });
    if (report.stopped) return report;

    onStep({ stage: "clearing", fraction: 1 });
    report.cleared = await clear(standing, listed.now, new Set(contents.map((content) => content.name)), {
      storage,
      keys,
      device,
      named,
    });
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    // A request the reader's own Stop took down looks like a dead network.
    if (stopped()) report.stopped = true;
    else report.fault = error.fault;
  }
  return report;
}

/**
 * The contents still missing, one after another. A file the server finds
 * too large is passed over: the smaller ones behind it have no part in
 * that. Anything else that goes wrong ends the sending - the next request
 * would meet the same.
 *
 * @param {SendReport} report
 * @param {{
 *   storage: import("./storage.js").Storage,
 *   keys: import("./key.js").CloudKeys,
 *   read: (content: Content) => Promise<Bytes | null>,
 *   refused: ReadonlySet<string>,
 *   stopped: () => boolean,
 *   onStep: (step: SendStep) => void,
 * }} how
 */
async function sendContents(report, { storage, keys, read, refused, stopped, onStep }) {
  const missing = report.left;
  const weight = missing.reduce((sum, content) => sum + content.weight, 0);
  let done = 0;
  for (const [at, content] of missing.entries()) {
    if (stopped()) {
      report.stopped = true;
      return;
    }
    const fraction = STATE_SHARE + (1 - STATE_SHARE) * (weight === 0 ? 0 : done / weight);
    onStep({ stage: "content", fraction, at: at + 1, count: missing.length, left: report.left.length, content });
    done += content.weight;
    if (refused.has(content.name)) {
      report.fault = StorageFault.LARGE;
      continue;
    }
    const bytes = await read(content);
    if (bytes === null) {
      report.lost.push(content);
    } else {
      try {
        await putContent(storage, keys, content.name, bytes);
      } catch (error) {
        if (!(error instanceof StorageError) || error.fault !== StorageFault.LARGE) throw error;
        report.fault = error.fault;
        continue;
      }
      report.sent.push(content);
      report.bytes += bytes.length;
    }
    report.left = report.left.filter((one) => one !== content);
  }
}

/**
 * Deletes the contents no device's state refers to. The other devices'
 * states are read only when there is something in the folder this device
 * does not name itself - and when one of them does not open, nothing is
 * deleted. A server that does not let it is left as it is: the copy is
 * whole either way.
 *
 * Should another device begin to name one of these a moment later, its next
 * sending finds the content missing and writes it again.
 *
 * @param {import("./layout.js").Standing} standing as it was before this sending
 * @param {number | null} now the server's clock
 * @param {Set<string>} claimed this device's own names
 * @param {{
 *   storage: import("./storage.js").Storage,
 *   keys: import("./key.js").CloudKeys,
 *   device: string,
 *   named: (state: Bytes) => Promise<Set<string> | null>,
 * }} how
 * @returns {Promise<number>} how many files were deleted
 */
async function clear(standing, now, claimed, { storage, keys, device, named }) {
  if (unclaimed(standing, claimed, { now, readAll: true }).length === 0) return 0;
  let cleared = 0;
  try {
    for (const other of standing.states) {
      if (other.device === device) continue;
      const state = await getState(storage, keys, other.device, other.size);
      const names = state.ok ? await named(state.content) : null;
      if (names === null) return 0;
      for (const name of names) claimed.add(name);
    }
    for (const file of unclaimed(standing, claimed, { now, readAll: true })) {
      await storage.remove(file);
      cleared += 1;
    }
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
  }
  return cleared;
}
