/**
 * The files of a copy in the reader's cloud (plan stage C, D363), above
 * whatever place they are kept in (`storage.js`).
 *
 * Two kinds, all in one folder:
 *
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

/**
 * @typedef {import("./key.js").Bytes} Bytes
 * @typedef {import("./key.js").CloudKeys} CloudKeys
 * @typedef {import("./storage.js").Storage} Storage
 * @typedef {import("./storage.js").StoredFile} StoredFile
 */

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
 *   states: { device: string, modified: number | null, size: number | null }[],
 *   contents: Map<string, { files: StoredFile[], whole: boolean }>,
 * }} Standing
 */

/**
 * @param {StoredFile[]} files
 * @returns {Standing}
 */
export function standingOf(files) {
  /** @type {Standing} */
  const standing = { states: [], contents: new Map() };
  for (const file of files) {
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
    // The first part first: without it the rest is a content that is not
    // whole, which is what a deletion cut short should leave.
    for (const file of [...files].sort((a, b) => a.name.length - b.name.length)) names.push(file.name);
  }
  return names;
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
 * A document's content read back, or null when a part of it does not open:
 * damaged on the way, or not what this device's key seals. A server that
 * fails throws, as every call to it does.
 *
 * @param {Storage} storage
 * @param {CloudKeys} keys
 * @param {string} name
 * @returns {Promise<Bytes | null>}
 */
export async function getContent(storage, keys, name) {
  const first = await unseal(keys, name, await storage.get(name));
  if (!first.ok || first.content.length < 2) return null;
  const parts = new DataView(first.content.buffer).getUint16(0);
  const pieces = [first.content.subarray(2)];
  for (let at = 1; at < parts; at += 1) {
    const file = `${name}-${at}`;
    const piece = await unseal(keys, file, await storage.get(file));
    if (!piece.ok) return null;
    pieces.push(piece.content);
  }
  const content = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let to = 0;
  for (const piece of pieces) {
    content.set(piece, to);
    to += piece.length;
  }
  return content;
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
