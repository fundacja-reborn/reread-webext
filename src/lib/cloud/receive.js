/**
 * One download, in its two halves (D365): what the reader's other devices
 * sent, read before anything is offered - and, once the reader has said
 * yes, the texts and pictures of the documents this device does not have.
 *
 * The first half is small: a state for each device, and the folder's list.
 * It is enough to say what is new, what changed and what would be deleted,
 * and how much there is to download, because a state holds every row and
 * the list says which contents are whole. Nothing is written by it.
 *
 * The second half goes a document at a time, its text and its pictures
 * together, and a document is written only once both are here and open. So
 * a download stopped, or cut off by a network that went away, leaves whole
 * documents behind it and no halves - and the next one finds them here and
 * goes on with the rest.
 *
 * The one thing a download changes on the server (D367): the files of a
 * content that are damaged there are deleted. Their name is all a sending
 * goes by, so left in place they would keep the document from every device
 * for good.
 *
 * Nothing here knows a page, a database or a kind of server: all of it is
 * handed in, as it is to a sending (`send.js`).
 */

import { keysOf } from "./key.js";
import { getContent, getState, removeContent, standingOf } from "./layout.js";
import { StorageError, StorageFault } from "./storage.js";

/**
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {import("./layout.js").Standing} Standing
 * @typedef {import("./storage.js").Storage} Storage
 * @typedef {{ text: string | null, pictures: string | null, pictured: boolean }} Named the names a
 *   document's contents stand under; `pictured` says the document has pictures, so one without a
 *   name for them is not whole
 */

/**
 * What every other device sent, the latest first. A folder that is not
 * there is one nobody has sent to: a download makes none.
 *
 * @template C
 * @param {{
 *   storage: Storage,
 *   key: Bytes,
 *   device: string,
 *   open: (state: Bytes) => Promise<{ ok: true, copy: C } | { ok: false, fault: "newer" | "damaged" }>,
 *   known?: (state: Standing["states"][number]) => boolean,
 * }} asking `device` is this one's id, whose own state is nobody's news; a state that is `known` as
 *   it stands is not fetched
 * @returns {Promise<{ standing: Standing, copies: C[], sources: Standing["states"], faults: string[] }>}
 *   `sources` are the states the copies came out of, one for each; `faults` says of each state that
 *   did not open why; a server that fails throws, as every call to it does
 */
export async function otherCopies({ storage, key, device, open, known = () => false }) {
  const keys = await keysOf(key);
  const standing = standingOf(await listed(storage));
  const others = standing.states
    .filter((state) => state.device !== device && !known(state))
    .sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
  /** @type {C[]} */
  const copies = [];
  /** @type {Standing["states"]} */
  const sources = [];
  /** @type {string[]} */
  const faults = [];
  for (const other of others) {
    const state = await getState(storage, keys, other.device, other.size);
    const opened = state.ok ? await open(state.content) : state;
    if (opened.ok) {
      copies.push(opened.copy);
      sources.push(other);
    } else faults.push(opened.fault);
  }
  return { standing, copies, sources, faults };
}

/**
 * @param {Storage} storage
 * @returns {Promise<import("./storage.js").StoredFile[]>}
 */
async function listed(storage) {
  try {
    return (await storage.list()).files;
  } catch (error) {
    if (error instanceof StorageError && error.fault === StorageFault.MISSING) return [];
    throw error;
  }
}

/**
 * Whether everything a document is made of is on the server. The device
 * that named it sends its state first and the contents after it, so a name
 * may be ahead of its file.
 *
 * @param {Standing} standing
 * @param {Named} document
 * @returns {boolean}
 */
export function isWhole(standing, { text, pictures, pictured }) {
  const there = (/** @type {string | null} */ name) => name !== null && standing.contents.get(name)?.whole === true;
  return there(text) && (!pictured || there(pictures));
}

/**
 * How much there is to download for a document, as the server's own list
 * has it.
 *
 * @param {Standing} standing
 * @param {Named} document
 * @returns {number}
 */
export function sizeOf(standing, { text, pictures, pictured }) {
  return [text, pictured ? pictures : null].reduce(
    (sum, name) =>
      sum + (standing.contents.get(name ?? "")?.files ?? []).reduce((bytes, file) => bytes + (file.size ?? 0), 0),
    0,
  );
}

/**
 * @template D
 * @typedef {{
 *   written: D[],
 *   missing: D[],
 *   damaged: D[],
 *   newer: D[],
 *   removed: D[],
 *   stopped: boolean,
 *   fault: import("./storage.js").StorageFaultCode | null,
 *   failed: boolean,
 * }} ReceiveReport `missing` are the documents whose files are gone from the server, `damaged` the
 *   ones that do not open, and `removed` those of them whose files were deleted there, so that a
 *   sending writes them again; `newer` are the ones a later version of re/read wrote; `fault` is why
 *   the server ended it early, and `failed` that this device could not write
 */

/**
 * The documents, one after another. One that is missing or does not open is
 * passed over: the ones behind it have no part in that. Anything else that
 * goes wrong ends the downloading - the next request, or the next write,
 * would meet the same.
 *
 * @template {Named} D
 * @template V
 * @param {{
 *   storage: Storage,
 *   key: Bytes,
 *   standing: Standing,
 *   documents: D[],
 *   open: (document: D, text: Bytes, pictures: Bytes | null) => Promise<V | "newer" | null>,
 *   write: (value: V, document: D) => Promise<boolean>,
 *   stopped?: () => boolean,
 *   onStep?: (at: number, document: D) => void | Promise<void>,
 * }} receiving `standing` is the folder as it was listed, and loses what is deleted from it; `open`
 *   gives a document out of its bytes, `newer` when a later version laid them out, or null when they
 *   are not one; `write` whether it is here now
 * @returns {Promise<ReceiveReport<D>>}
 */
export async function receiveDocuments({ storage, key, standing, documents, open, write, stopped = () => false, onStep = () => {} }) {
  /** @type {ReceiveReport<D>} */
  const report = { written: [], missing: [], damaged: [], newer: [], removed: [], stopped: false, fault: null, failed: false };
  const keys = await keysOf(key);
  for (const [at, document] of documents.entries()) {
    if (stopped()) {
      report.stopped = true;
      return report;
    }
    await onStep(at + 1, document);
    try {
      const { texts, damaged, newer, unsure } = await fetched(storage, keys, standing, document);
      const [text, pictures = null] = texts;
      const whole = damaged.length === 0 && !unsure && text !== undefined;
      const value = newer ? "newer" : whole ? await open(document, text, pictures) : null;
      if (stopped()) {
        report.stopped = true;
        return report;
      }
      if (value === "newer") {
        report.newer.push(document);
        // What is damaged beside it goes all the same: a sending writes it
        // again while this device waits for its update.
        await clearDamaged(storage, standing, damaged);
      } else if (value === null) {
        report.damaged.push(document);
        const cleared = await clearDamaged(storage, standing, damaged);
        if (cleared && !unsure) report.removed.push(document);
      } else if (await write(value, document)) report.written.push(document);
      else {
        report.failed = true;
        return report;
      }
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      // A request the reader's own Stop took down looks like a dead network.
      if (stopped()) {
        report.stopped = true;
        return report;
      }
      if (error.fault !== StorageFault.MISSING) {
        report.fault = error.fault;
        return report;
      }
      report.missing.push(document);
    }
  }
  return report;
}

/**
 * What a document is made of, its text and then its pictures. The pictures
 * are read even when the text is damaged: what is wrong with a document is
 * to be put right by one sending and not by two.
 *
 * @param {Storage} storage
 * @param {import("./key.js").CloudKeys} keys
 * @param {Standing} standing
 * @param {Named} document
 * @returns {Promise<{ texts: Bytes[], damaged: string[], newer: boolean, unsure: boolean }>} the
 *   names of the contents that are damaged on the server, whether a later version wrote one, and
 *   whether one did not open for another reason
 */
async function fetched(storage, keys, standing, { text, pictures, pictured }) {
  if (text === null || (pictured && pictures === null)) throw new StorageError(StorageFault.MISSING);
  /** @type {Awaited<ReturnType<typeof fetched>>} */
  const read = { texts: [], damaged: [], newer: false, unsure: false };
  for (const name of pictured && pictures !== null ? [text, pictures] : [text]) {
    const content = await getContent(storage, keys, name, standing.contents.get(name)?.files);
    if (content.ok) read.texts.push(content.content);
    else if (content.fault === "damaged") read.damaged.push(name);
    else if (content.fault === "newer") read.newer = true;
    else read.unsure = true;
  }
  return read;
}

/**
 * The damaged contents of a document deleted from the folder, and from the
 * list of what stands there: the next device's copy may name the same ones.
 *
 * @param {Storage} storage
 * @param {Standing} standing
 * @param {string[]} damaged
 * @returns {Promise<boolean>} whether there were any, and all of them went
 */
async function clearDamaged(storage, standing, damaged) {
  let all = damaged.length > 0;
  for (const name of damaged) {
    if (await removeContent(storage, standing.contents.get(name)?.files ?? [])) standing.contents.delete(name);
    else all = false;
  }
  return all;
}
