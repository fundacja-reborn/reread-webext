/**
 * What the reader deleted, remembered (D359): so that a backup carried
 * between their own devices can take a deletion along, and so that a
 * document deleted here does not come back with the next file from a device
 * that still holds it.
 *
 * Until now a file could only add. A document deleted on the desktop stayed
 * on the e-reader, and the e-reader's next backup put it back on the
 * desktop: nothing said the document was gone on purpose.
 *
 * A row says what was deleted and when, and nothing else:
 *
 *   { key: "9f86d0...", kind: "article", at: 1767180000000 }
 *
 * `key` is the SHA-256 of what the thing is - an article's address; a
 * book's title, as it came, and its author, because a book's `id` is drawn
 * at import and is another one on every device; a highlight's document,
 * the moment it was drawn and its words (D360); a saved phrase's pair and
 * its normalized words, the key it is saved under (D361) - and never the address or
 * the title itself. The addresses somebody deleted are a trace of their
 * reading; a digest lets the same document be recognised on another device
 * and lets nobody read the list. It does let a guessed address be checked,
 * so a row is kept for twelve months and no longer.
 *
 * The rules, each way, when the reader asks an import to follow the file:
 *
 * - a deletion in the file deletes the document here only when nothing was
 *   done to it here after the deletion (`lastTouched`). Later work beats a
 *   deletion: the document stays, and the deletion is not kept here;
 * - a document in the file that was deleted here is left out, unless it was
 *   saved again, imported again or brought back there after the deletion
 *   here (`lastBorn`); then it comes in and the deletion is forgotten.
 *
 * The two measures differ on purpose. Reading on in a document on one
 * device after deleting it on another keeps it where it is read, and does
 * not put it back where it was deleted - deletions coming back was the
 * fault this module exists to end.
 *
 * Everything here is a value in and a value out. The rows live in the
 * reading list's database (`removed-rows.js`), the phrases' in the
 * vocabulary's own (`vocab.js`): no transaction reaches across two, and
 * the row must be written by the one that deletes. The digest is the
 * platform's (`crypto.subtle`), the only asynchronous thing here.
 */

import { DocPart, changedAt, heldToNow } from "./changed.js";
import { identityTitle } from "./title.js";

/** What a row may be the deletion of. */
export const RemovedKind = Object.freeze({
  ARTICLE: "article",
  BOOK: "book",
  MARK: "mark",
  PHRASE: "phrase",
});

/**
 * Every kind this version knows; a row of another kind is left alone, not read.
 *
 * @type {readonly string[]}
 */
export const REMOVED_KINDS = Object.freeze([RemovedKind.ARTICLE, RemovedKind.BOOK, RemovedKind.MARK, RemovedKind.PHRASE]);

/** The entry's name inside the backup of everything. */
export const REMOVED_ENTRY = "removed.json";

/** What the file says it is, and the first thing reading one checks. */
const FORMAT = "reread-removed";

/**
 * Written for whoever reads this file after the format grows. Reading
 * ignores it today: a row is decided on its own.
 */
const VERSION = 1;

/**
 * How long a deletion is remembered: twelve months. Long enough for a
 * device left in a drawer over a season to still hear of it; short enough
 * that the digests of what somebody stopped reading do not pile up for
 * ever. A device silent for longer brings its old documents back, and says
 * so in the import's frame like any other document that is new.
 */
export const REMOVED_KEPT_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * @typedef {{ key: string, kind: string, at: number }} Removal
 * @typedef {import("./changed.js").Changed} Changed
 * @typedef {import("../reader/marks.js").Mark} Mark
 */

/** Lower-case hex, 32 bytes: what `removalKey` gives, and nothing else is a key. */
const KEY = /^[0-9a-f]{64}$/;

/**
 * @param {unknown} value
 * @returns {value is number} a finite moment after the epoch
 */
function isMoment(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * A stored or filed row, or nothing for what is not one. A row of a kind
 * this version does not know is nothing too: it cannot be matched against
 * anything here, and a newer re/read on another device still holds it.
 *
 * @param {unknown} value
 * @returns {Removal | null}
 */
export function asRemoval(value) {
  if (typeof value !== "object" || value === null) return null;
  const { key, kind, at } = /** @type {Record<string, unknown>} */ (value);
  if (typeof key !== "string" || !KEY.test(key)) return null;
  if (typeof kind !== "string" || !REMOVED_KINDS.includes(kind)) return null;
  if (!isMoment(at)) return null;
  return { key, kind, at };
}

/**
 * What an article is, across devices: its address.
 *
 * @param {string} url
 * @returns {string}
 */
export function articleIdentity(url) {
  return url;
}

/**
 * What a book is, across devices: the title it came with and its author -
 * the way the highlights' file names a book (D168, `booksOf`), the reader's
 * own title for it aside.
 *
 * @param {{ title: string, originalTitle?: string, author?: string | null }} book
 * @returns {string}
 */
export function bookIdentity(book) {
  const author = typeof book.author === "string" ? book.author : "";
  return `${identityTitle(book)}\n${author}`;
}

/**
 * What a highlight is, across devices (D360): its document, the moment it
 * was drawn and the words it marks. Not its place: a book cut otherwise, or
 * a text that moved, gives the same highlight another place on each device
 * (D169, D223), while its moment and its words travel in every file as they
 * are. A highlight given another shape has other words and is, to the other
 * device, another highlight - so the old shape is remembered as deleted.
 *
 * @param {string} document the document's own identity
 * @param {Pick<Mark, "createdAt" | "text">} mark
 * @returns {string}
 */
export function markIdentity(document, mark) {
  return `${document}\n${mark.createdAt}\n${mark.text}`;
}

/**
 * What a saved phrase is, across devices (D361): its language pair and its
 * normalized words - the key the store itself holds unique.
 *
 * @param {{ langFrom: string, langTo: string, normalized: string }} phrase
 * @returns {string}
 */
export function phraseIdentity({ langFrom, langTo, normalized }) {
  return `${langFrom}\n${langTo}\n${normalized}`;
}

/**
 * The key of a row: the digest of the kind and of what the thing is. The
 * kind is inside, so an address that happens to read like a book's title
 * is still another key.
 *
 * @param {string} kind
 * @param {string} identity
 * @returns {Promise<string>} 64 lower-case hex digits
 */
export async function removalKey(kind, identity) {
  const bytes = new TextEncoder().encode(`${kind}\n${identity}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The rows still worth keeping: deleted within the last twelve months.
 *
 * @param {Removal[]} rows
 * @param {number} now
 * @returns {Removal[]}
 */
export function keptRemovals(rows, now) {
  return rows.filter((row) => row.at > now - REMOVED_KEPT_MS);
}

/**
 * The file: the rows by kind and key, so the same rows write the same
 * file.
 *
 * @param {Removal[]} rows
 * @returns {string}
 */
export function toRemovedFile(rows) {
  const removed = [...rows]
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key))
    .map(({ key, kind, at }) => ({ key, kind, at }));
  return JSON.stringify({ format: FORMAT, version: VERSION, removed }, null, 2) + "\n";
}

/**
 * Reads the file back: the rows that are rows, and how many were not. A
 * text that is not this file holds nothing - an older backup has no such
 * entry, and says nothing was deleted.
 *
 * @param {string} text
 * @returns {{ removed: Removal[], invalid: number }}
 */
export function fromRemovedFile(text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { removed: [], invalid: 0 };
  }
  if (typeof parsed !== "object" || parsed === null) return { removed: [], invalid: 0 };
  const { format, removed } = /** @type {Record<string, unknown>} */ (parsed);
  if (format !== FORMAT || !Array.isArray(removed)) return { removed: [], invalid: 0 };
  /** @type {Removal[]} */
  const rows = [];
  let invalid = 0;
  for (const value of removed) {
    const row = asRemoval(value);
    if (row === null) invalid += 1;
    else rows.push(row);
  }
  return { removed: rows, invalid };
}

/**
 * What a document's rows say of when the reader did something to it.
 *
 * @typedef {{
 *   created: number,
 *   readAt?: number | null,
 *   changed?: Changed,
 *   positionAt?: number,
 *   marks?: Mark[],
 *   noteAt?: number,
 * }} Touches
 */

/**
 * The latest moment the reader did anything to a document: saved or
 * imported it, marked it read, changed its title or tags, read on in it
 * (`placeMovedAt` - opening it alone is nothing done, D368), drew a
 * highlight or changed one, wrote or deleted its note. What an incoming
 * deletion is weighed against: a deletion made before any of these does not
 * delete the document.
 *
 * @param {Touches} doc
 * @returns {number} zero for a document that dates nothing
 */
export function lastTouched({ created, readAt, changed, positionAt, marks, noteAt }) {
  let latest = 0;
  /** @param {unknown} at */
  const take = (at) => {
    if (isMoment(at) && at > latest) latest = at;
  };
  take(created);
  take(readAt);
  take(positionAt);
  take(noteAt);
  for (const at of Object.values(changed ?? {})) take(at);
  for (const mark of marks ?? []) {
    take(mark.createdAt);
    for (const at of Object.values(mark.changed ?? {})) take(at);
  }
  return latest;
}

/**
 * The moment a document came to be on the device a file was written on:
 * saved or imported, or brought back after a deletion (`DocPart.RESTORED`).
 * What a deletion made here is weighed against: a document that came to be
 * there after it was deleted here was saved again, and comes in.
 *
 * @param {{ created: number, changed?: Changed }} doc
 * @returns {number}
 */
export function lastBorn(doc) {
  const created = isMoment(doc.created) ? doc.created : 0;
  return Math.max(created, changedAt(doc, DocPart.RESTORED));
}

/**
 * A document the file holds - or a highlight (D360), which the plan weighs
 * by the same rules - by the key a deletion of it would have.
 *
 * @typedef {{ key: string, born: number }} FiledDoc
 */

/**
 * A document of this library, by the same key, with what the frame needs
 * to name it: its title, and its site or its author (D369). For a
 * highlight `docId` is its document's, `title` its words, `within` the
 * title of its document (D371), and `mark` the highlight itself; for a phrase `docId` is its row's id and `title` the
 * phrase.
 *
 * @typedef {{
 *   key: string,
 *   docId: string,
 *   kind: "article" | "book" | "mark" | "phrase",
 *   title: string,
 *   hostname?: string,
 *   within?: string,
 *   touched: number,
 *   mark?: Mark,
 * }} HeldDoc
 */

/**
 * What an import that follows the file does about deletions.
 *
 * @typedef {{
 *   toDelete: (HeldDoc & { at: number })[],
 *   outlived: HeldDoc[],
 *   toRecord: Removal[],
 *   leftOut: Set<string>,
 * }} RemovalPlan
 */

/**
 * The later of the rows under each key, each held to this device's present
 * and those past their twelve months dropped.
 *
 * @param {Removal[]} rows
 * @param {number} now
 * @returns {Map<string, Removal>}
 */
function latestByKey(rows, now) {
  /** @type {Map<string, Removal>} */
  const byKey = new Map();
  for (const row of keptRemovals(rows, now)) {
    const held = { ...row, at: heldToNow(row.at, now) };
    const standing = byKey.get(row.key);
    if (standing === undefined || held.at > standing.at) byKey.set(row.key, held);
  }
  return byKey;
}

/**
 * The file's deletions laid against this library, and this library's
 * deletions against the file's documents:
 *
 * - `toDelete`: the documents here that the file deleted later than
 *   anything was done to them here, each with the moment of the deletion.
 *   Every copy of a book the deletion names, since the key is the book's
 *   title and author;
 * - `outlived`: the documents here that stay because something was done to
 *   them after the deletion. A deletion one copy outlived is not kept;
 * - `toRecord`: the file's deletions this device should keep - those it
 *   has just followed and those of documents it never held, so that they
 *   reach a third device and hold against its files - where the file's
 *   moment is news here;
 * - `leftOut`: the keys of the file's documents that were deleted here and
 *   not saved again there since; the import adds every document but these.
 *
 * A deletion of a document the file itself still holds is void: the device
 * that wrote the file has the document, whatever a row says.
 *
 * @param {{ removed: Removal[], docs: FiledDoc[] }} file
 * @param {{ removed: Removal[], docs: HeldDoc[] }} library
 * @param {number} now this device's clock
 * @returns {RemovalPlan}
 */
export function removalPlan(file, library, now) {
  const theirs = latestByKey(file.removed, now);
  const mine = latestByKey(library.removed, now);
  /** @type {Map<string, number>} */
  const filed = new Map();
  for (const doc of file.docs) filed.set(doc.key, Math.max(filed.get(doc.key) ?? 0, doc.born));

  /** @type {RemovalPlan["toDelete"]} */
  const toDelete = [];
  /** @type {Removal[]} */
  const toRecord = [];
  /** @type {HeldDoc[]} */
  const outlived = [];
  for (const [key, removal] of theirs) {
    if (filed.has(key)) continue;
    let beaten = false;
    for (const doc of library.docs) {
      if (doc.key !== key) continue;
      if (removal.at > doc.touched) toDelete.push({ ...doc, at: removal.at });
      else {
        beaten = true;
        outlived.push(doc);
      }
    }
    if (beaten) continue;
    const own = mine.get(key);
    if (own === undefined || removal.at > own.at) toRecord.push(removal);
  }

  /** @type {Set<string>} */
  const leftOut = new Set();
  for (const [key, removal] of mine) {
    const born = filed.get(key);
    if (born !== undefined && born <= removal.at) leftOut.add(key);
  }
  return { toDelete, outlived, toRecord, leftOut };
}
