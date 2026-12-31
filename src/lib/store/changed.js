/**
 * When the reader last changed a part of a row (D356): the moments by which
 * a file carried between the reader's own devices can tell which of two
 * versions of the same thing is the later one.
 *
 * A file adds what is missing. For what stands on both devices it could
 * only ever move things one way - a later place, a read mark, a tag more -
 * because nothing said when a title, a set of tags or a read mark was last
 * touched. A row now says it, part by part, in one optional field:
 *
 *   changed: { title: 1767180000000, tags: 1767183600000 }
 *
 * A part is something the reader decides as one: a document's title, its
 * set of tags, whether it is read. Part by part rather than one moment for
 * the row, because the parts are changed on different days and on different
 * devices - a title put right on the desktop must not undo the tags put on
 * the e-reader an hour later.
 *
 * A part that is absent was never changed since the row was made, and is
 * older than any moment. So every row from before the field reads as it
 * always did, nothing is migrated, and the field stands only on a row whose
 * reader changed something.
 *
 * The moments are each device's own clock. Two devices set a minute apart
 * disagree about changes made within that minute, and no more than that; a
 * device set a year ahead would win every comparison, so a moment from the
 * future is held to this device's present when two versions are compared
 * (`heldToNow`).
 *
 * Pure: the rules, with nothing of the database in them.
 */

/**
 * The parts of a document's light row - an article's and a book's alike -
 * that carry a moment.
 *
 * `restored` is not a part the reader edits (D359): it is the moment they
 * brought back a document they had deleted, by an import that was told to
 * add everything. A document saved again says so by its own date; one out
 * of an older file carries the file's dates, so without this moment the
 * deletion it was brought back from would still read as the later of the
 * two decisions on every other device (`removed.js`).
 */
export const DocPart = Object.freeze({
  TITLE: "title",
  TAGS: "tags",
  READ: "read",
  RESTORED: "restored",
});

/** Every part a document's row may name; anything else in the field is dropped. */
export const DOC_PARTS = Object.freeze([DocPart.TITLE, DocPart.TAGS, DocPart.READ, DocPart.RESTORED]);

/**
 * The parts of a saved phrase that carry a moment (D357): what it means and
 * how it is written, which the reader decides as one in a save, and whether
 * it is learned.
 */
export const PhrasePart = Object.freeze({
  MEANINGS: "meanings",
  LEARNED: "learned",
  // As a document's (D359): the moment a phrase deleted for good was
  // brought back by an import told to add everything (D361).
  RESTORED: "restored",
});

/** Every part a phrase's row may name; anything else in the field is dropped. */
export const PHRASE_PARTS = Object.freeze([PhrasePart.MEANINGS, PhrasePart.LEARNED, PhrasePart.RESTORED]);

/**
 * The parts of a highlight that carry a moment (D358): its colour and its
 * note, which the reader changes apart - a colour put right on one device
 * must not undo the note written on another an hour earlier.
 */
export const MarkPart = Object.freeze({
  COLOR: "color",
  NOTE: "note",
  // As a document's (D359): the moment a highlight came to be as it is,
  // later than it was first drawn - brought back by an import after it was
  // deleted, or given another shape by its handles.
  RESTORED: "restored",
});

/** Every part a highlight may name; anything else in the field is dropped. */
export const MARK_PARTS = Object.freeze([MarkPart.COLOR, MarkPart.NOTE, MarkPart.RESTORED]);

/**
 * A row's moments, part by part. Never empty: a row whose reader changed
 * nothing has no field at all.
 *
 * @typedef {Readonly<Record<string, number>>} Changed
 */

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isMoment(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * The field as it came back from the database or out of a file, narrowed:
 * only the parts this kind of row has, only where a moment stands. Anything
 * else reads as "never changed" - the lean every reader of a row has - and
 * a field with nothing left in it is no field.
 *
 * @param {unknown} value
 * @param {readonly string[]} parts the parts this kind of row may name
 * @returns {Changed | undefined}
 */
export function asChanged(value, parts) {
  if (typeof value !== "object" || value === null) return undefined;
  const stored = /** @type {Record<string, unknown>} */ (value);
  /** @type {Record<string, number>} */
  const kept = {};
  for (const part of parts) {
    const at = stored[part];
    if (isMoment(at)) kept[part] = at;
  }
  return Object.keys(kept).length === 0 ? undefined : kept;
}

/**
 * When a part of a row was last changed; zero for a part nobody changed,
 * which is before every moment there is.
 *
 * @param {{ changed?: Changed }} row
 * @param {string} part
 * @returns {number}
 */
export function changedAt(row, part) {
  return row.changed?.[part] ?? 0;
}

/**
 * A row with a part's moment set, the other parts as they were. What is not
 * a moment changes nothing: a write that carries no date leaves the row's
 * dates alone.
 *
 * @template {{ changed?: Changed }} R
 * @param {R} row
 * @param {string} part
 * @param {number | undefined} at
 * @returns {R}
 */
export function withChange(row, part, at) {
  if (!isMoment(at)) return row;
  return { ...row, changed: { ...row.changed, [part]: at } };
}

/**
 * Two rows' moments as one: for every part, the later of the two. For a row
 * that takes over what the reader put on another (`lib/book/replace.js`).
 *
 * @param {Changed | undefined} one
 * @param {Changed | undefined} other
 * @returns {Changed | undefined}
 */
export function laterChanges(one, other) {
  if (one === undefined) return other;
  if (other === undefined) return one;
  /** @type {Record<string, number>} */
  const merged = { ...one };
  for (const [part, at] of Object.entries(other)) {
    merged[part] = Math.max(merged[part] ?? 0, at);
  }
  return merged;
}

/**
 * A moment out of a file, held to this device's present: what a clock set
 * ahead wrote counts as written now, never later. A moment that is not ahead
 * is itself.
 *
 * @param {number} at
 * @param {number} now this device's clock
 * @returns {number}
 */
export function heldToNow(at, now) {
  return Math.min(at, now);
}

/**
 * When a document's title was last changed. A title the reader changed
 * before the moments were kept (`originalTitle` and no moment) counts as
 * changed at the first moment there is: later than a title nobody touched,
 * earlier than every change that has a date - so a name put right on one
 * device before this field existed still reaches the other, and loses to
 * anything the reader did since.
 *
 * @param {{ originalTitle?: string, changed?: Changed }} row
 * @returns {number}
 */
export function titleChangedAt(row) {
  return renameMoment(row.changed, row.originalTitle !== undefined);
}

/**
 * The rule above for a title that is not on a row: a book as a file names
 * it, which says whether the reader renamed it in a field of its own.
 *
 * @param {Changed | undefined} changed
 * @param {boolean} renamed whether the title is the reader's own
 * @returns {number}
 */
export function renameMoment(changed, renamed) {
  const at = changed?.[DocPart.TITLE] ?? 0;
  return at > 0 ? at : renamed ? 1 : 0;
}

/**
 * When a document's read mark was last put on or taken off. A mark is a
 * moment itself, so a row marked read before the moments were kept says
 * when; "unread" without a moment was never changed.
 *
 * @param {{ readAt: number | null, changed?: Changed }} row
 * @returns {number}
 */
export function readChangedAt(row) {
  const at = changedAt(row, DocPart.READ);
  return at > 0 ? at : (row.readAt ?? 0);
}

/**
 * When a phrase's learned state was last changed (D357) - the read mark's
 * rule: the learned mark is a moment itself, so a row marked learned before
 * the moments were kept says when; "still being learned" without a moment
 * was never changed.
 *
 * @param {{ learnedAt?: number, changed?: Changed }} row
 * @returns {number}
 */
export function learnedChangedAt(row) {
  const at = changedAt(row, PhrasePart.LEARNED);
  if (at > 0) return at;
  return isMoment(row.learnedAt) ? row.learnedAt : 0;
}
