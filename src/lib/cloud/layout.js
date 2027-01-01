/**
 * The files of a copy in the reader's cloud (plan stage C, D363), above
 * whatever place they are kept in (`storage.js`).
 *
 * Three kinds, all in one folder:
 *
 *   code-check                nothing, sealed: what a code is tried on before the first sending
 *   state-<device>            what one device knows: the light rows
 *   content-<name>[-<part>]   the text or the pictures of one document
 *
 * One state for each device, written by that device and no other. So a
 * device can send without asking what is there first: it overwrites nothing
 * of anybody's, and no two devices ever have to wait for each other. What
 * the reader has is all the states together, by the rules an import from a
 * file has (`changed.js`, `removed.js`).
 *
 * A content is written once. Its name is made from what the document is and
 * which saving of it this is, so a device tells from the list alone what is
 * already there, without reading a megabyte of anything - which is what
 * makes the second sending small, however large the first one was. The name
 * is a digest under the reader's key (`nameOf`): the same on each of their
 * devices, and nothing to anybody else.
 *
 * Every file is sealed under its own name (`sealed.js`).
 */

import { nameOf } from "./key.js";
import { seal, unseal } from "./sealed.js";
import { StorageError, StorageFault } from "./storage.js";

/**
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {import("./key.js").CloudKeys} CloudKeys
 * @typedef {import("./storage.js").Storage} Storage
 * @typedef {import("./storage.js").StoredFile} StoredFile
 */

/**
 * Written by the device that connects to an empty folder (D375), before
 * anything is sent: without it the next device found the folder as empty as
 * the first one had, and made a key of its own. There is nothing in it, and
 * once a state is there nobody reads it.
 */
const CODE_CHECK = "code-check";
const STATE = /^state-([0-9a-f]{32})$/;
const CONTENT = /^content-([0-9a-f]{64})(?:-(\d{1,4}))?$/;

/**
 * How much of a content one file holds. Under what the proxies in front of
 * a home server usually let through, and far under Dropbox's 150 MB for one
 * request; a book with its pictures goes in several.
 */
export const PART_BYTES = 32 * 1024 * 1024;

/**
 * How long a content nobody refers to is left alone, by the server's own
 * clock. A device writes its state first and the contents it names after
 * it (`send.js`), but another device may have read the states a moment
 * before that: for so long, what just arrived looks to it like nobody's.
 */
export const UNCLAIMED_KEPT_MS = 24 * 60 * 60 * 1000;

/** @returns {string} a new device's id: random, and no trace of which device it is */
export function newDevice() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * @param {string} device
 * @returns {string}
 */
export function stateName(device) {
  const name = `state-${device}`;
  if (!STATE.test(name)) throw new Error("Not a device's id");
  return name;
}

/**
 * The name of a document's content: what kind it is, which document, and
 * which saving of it. A page saved again is another content; the same
 * article carried to another device by a backup is the same one.
 *
 * @param {CloudKeys} keys
 * @param {"article" | "article-pictures" | "book" | "book-pictures"} kind
 * @param {string} document what the document is on each of the reader's devices
 *   (`articleIdentity`, `bookIdentity`) - never a book's id, which every import mints anew
 * @param {(string | number)[]} saving what changes when the content does
 * @returns {Promise<string>}
 */
export async function contentName(keys, kind, document, saving) {
  const identity = new Uint8Array(new TextEncoder().encode(JSON.stringify([document, ...saving])));
  return `content-${await nameOf(keys, kind, identity)}`;
}

/**
 * What stands in the folder: the devices' states, and the contents that are
 * whole. Anything else in it is not ours and is never read or deleted.
 *
 * @typedef {{
 *   begun: { size: number | null } | null,
 *   states: { device: string, modified: number | null, size: number | null }[],
 *   contents: Map<string, { files: StoredFile[], whole: boolean }>,
 * }} Standing `begun` is the file a code is tried on, in a folder that a device has connected to
 */

/**
 * @param {StoredFile[]} files
 * @returns {Standing}
 */
export function standingOf(files) {
  /** @type {Standing} */
  const standing = { begun: null, states: [], contents: new Map() };
  for (const file of files) {
    if (file.name === CODE_CHECK) {
      standing.begun = { size: file.size };
      continue;
    }
    const state = STATE.exec(file.name);
    if (state !== null) {
      standing.states.push({ device: state[1] ?? "", modified: file.modified, size: file.size });
      continue;
    }
    const content = CONTENT.exec(file.name);
    if (content === null) continue;
    const name = `content-${content[1]}`;
    const held = standing.contents.get(name) ?? { files: [], whole: false };
    held.files.push(file);
    // The first part is written last (`putContent`): it is there, so the
    // others are.
    if (file.name === name) held.whole = true;
    standing.contents.set(name, held);
  }
  return standing;
}

/**
 * The contents nobody refers to any more: of a document deleted, or saved
 * again since. Only when every state could be read - one that could not may
 * refer to any of them - and only those left alone long enough
 * (`UNCLAIMED_KEPT_MS`); with no clock from the server, none.
 *
 * @param {Standing} standing
 * @param {Set<string>} claimed the names every state refers to, this device's new one included
 * @param {{ now: number | null, readAll: boolean }} how
 * @returns {string[]} the names of the files to delete
 */
export function unclaimed(standing, claimed, { now, readAll }) {
  if (!readAll || now === null) return [];
  /** @type {string[]} */
  const names = [];
  for (const [name, { files }] of standing.contents) {
    if (claimed.has(name)) continue;
    if (files.some((file) => file.modified === null || file.modified > now - UNCLAIMED_KEPT_MS)) continue;
    for (const file of firstPartFirst(files)) names.push(file.name);
  }
  return names;
}

/**
 * A content's files in the order they are deleted. Without its first part
 * the rest is a content that is not whole, which is what a deletion cut
 * short should leave.
 *
 * @param {StoredFile[]} files
 * @returns {StoredFile[]}
 */
function firstPartFirst(files) {
  return [...files].sort((a, b) => a.name.length - b.name.length);
}

/**
 * A content taken off the server, so that the next sending of a device that
 * has the document finds it missing and writes it again. A server that does
 * not let it is left as it is.
 *
 * @param {Storage} storage
 * @param {StoredFile[]} files the content's, as the folder's list has them
 * @returns {Promise<boolean>} whether the first part is gone, which is what makes a sending write
 *   all of them
 */
export async function removeContent(storage, files) {
  let gone = false;
  try {
    for (const file of firstPartFirst(files)) {
      await storage.remove(file.name);
      gone = true;
    }
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
  }
  return gone;
}

/**
 * How many files a content of this size goes in.
 *
 * @param {number} size
 * @returns {number}
 */
function partsOf(size) {
  return Math.max(1, Math.ceil(size / PART_BYTES));
}

/**
 * A document's content sealed and written, in as many files as it needs.
 * The first is written last and holds how many there are, so a sending cut
 * short leaves a content that is not whole, and the next one writes it
 * again.
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {string} name
 * @param {Bytes} content
 * @returns {Promise<void>}
 */
export async function putContent(storage, keys, name, content) {
  const parts = partsOf(content.length);
  for (let at = parts - 1; at >= 0; at -= 1) {
    const file = at === 0 ? name : `${name}-${at}`;
    const piece = content.subarray(at * PART_BYTES, (at + 1) * PART_BYTES);
    if (at > 0) {
      await storage.put(file, await seal(keys, file, new Uint8Array(piece)));
      continue;
    }
    const first = new Uint8Array(2 + piece.length);
    new DataView(first.buffer).setUint16(0, parts);
    first.set(piece, 2);
    await storage.put(file, await seal(keys, file, first));
  }
}

/**
 * Why a content does not open (D367). `damaged` is said only of a file that
 * can be nothing else as it stands on the server: cut short, changed,
 * another file under this one's name, or the first part of a content whose
 * further part is gone (`getFurther`). No device will ever open it, and a
 * sending passes it by, because its name is there. `newer` is a file that a
 * later version of re/read wrote (D392): nothing is wrong with it, and it
 * waits for this device's update. `unsure` is the rest: what arrived is not
 * as long as the server's own list says the file is, and then it may be the
 * answer that is wrong - a page of a proxy's, a file cut off on its way, one
 * that another device is still writing - and not the file.
 *
 * @typedef {"damaged" | "newer" | "unsure"} ContentFault
 */

/**
 * One file of a content, opened.
 *
 * The key is not asked about: a content's name is made with it, and was
 * read out of a state it opened.
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {string} file
 * @param {StoredFile[]} listed
 * @returns {Promise<{ ok: true, content: Bytes } | { ok: false, fault: ContentFault }>}
 */
async function getPart(storage, keys, file, listed) {
  const size = listed.find((one) => one.name === file)?.size ?? null;
  const sealed = await storage.get(file, size);
  const opened = await unseal(keys, file, sealed);
  if (opened.ok) return opened;
  if (opened.fault === "newer") return { ok: false, fault: "newer" };
  return { ok: false, fault: sealed.length === size ? "damaged" : "unsure" };
}

/**
 * A further part of a content. One that is gone is the content's damage
 * (D391): the first part is there, which is all a sending looks at, so no
 * sending would ever write the lost one again. Gone is a part that neither
 * the folder's list nor the server's answer knows; one that is on the list
 * was there a moment ago, and the next download sees what became of it.
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {string} file
 * @param {StoredFile[]} listed
 * @returns {ReturnType<typeof getPart>}
 */
async function getFurther(storage, keys, file, listed) {
  try {
    return await getPart(storage, keys, file, listed);
  } catch (error) {
    const gone = error instanceof StorageError && error.fault === StorageFault.MISSING && !listed.some((one) => one.name === file);
    if (!gone) throw error;
    return { ok: false, fault: "damaged" };
  }
}

/**
 * A document's content read back, or why it does not open. A server that
 * fails throws, as every call to it does.
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {string} name
 * @param {StoredFile[]} [listed] the content's files, as the folder's list has them
 * @returns {Promise<{ ok: true, content: Bytes } | { ok: false, fault: ContentFault }>}
 */
export async function getContent(storage, keys, name, listed = []) {
  const first = await getPart(storage, keys, name, listed);
  if (!first.ok) return first;
  // Sealed whole, and not the way this version writes one.
  if (first.content.length < 2) return { ok: false, fault: "unsure" };
  const parts = new DataView(first.content.buffer).getUint16(0);
  const pieces = [first.content.subarray(2)];
  for (let at = 1; at < parts; at += 1) {
    const piece = await getFurther(storage, keys, `${name}-${at}`, listed);
    if (!piece.ok) return piece;
    pieces.push(piece.content);
  }
  const content = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let to = 0;
  for (const piece of pieces) {
    content.set(piece, to);
    to += piece.length;
  }
  return { ok: true, content };
}

/**
 * The folder claimed for the copy this key opens.
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @returns {Promise<void>}
 */
export async function putCodeCheck(storage, keys) {
  await storage.put(CODE_CHECK, await seal(keys, CODE_CHECK, new Uint8Array(0)));
}

/**
 * Whether the key is the one the folder was claimed with, or why it does
 * not open the file that says so.
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {number | null} [size] as the list gave it
 * @returns {Promise<{ ok: true, content: Bytes } | { ok: false, fault: import("./sealed.js").SealFault }>}
 */
export async function getCodeCheck(storage, keys, size = null) {
  return unseal(keys, CODE_CHECK, await storage.get(CODE_CHECK, size));
}

/**
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {string} device
 * @param {Bytes} state
 * @returns {Promise<void>}
 */
export async function putState(storage, keys, device, state) {
  const name = stateName(device);
  await storage.put(name, await seal(keys, name, state));
}

/**
 * A device's state, or why it does not open - which for the first state
 * read is the answer to "is this the right code?".
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {string} device
 * @param {number | null} [size] as the list gave it
 * @returns {Promise<{ ok: true, content: Bytes } | { ok: false, fault: import("./sealed.js").SealFault }>}
 */
export async function getState(storage, keys, device, size = null) {
  const name = stateName(device);
  return unseal(keys, name, await storage.get(name, size));
}
