/**
 * The rules of the reading position, with no DOM and no database in sight -
 * the same split as `saved-article.js` next to `articles.js`, so that every
 * decision here runs under `node --test`.
 *
 * A position is a structural anchor, `{segmentIndex, blockIndex}`: which
 * top-level block of which segment was at the top of the screen. Structural
 * rather than a scroll offset because the offset breaks at the first change
 * of font size or measure, while the block order is rebuilt identically from
 * the same stored markup every time. Articles are one segment (`segmentIndex`
 * 0); books, when they come, will use the same record with a real index.
 *
 * Losing a position must never cost more than starting a document from the
 * top, which is why everything here answers `null` rather than throwing: a
 * torn row, a stale index, a document that shrank - all of them mean "the
 * top", never an error anybody has to read.
 */

/**
 * How long after the last scroll the position is written, in milliseconds.
 * Long enough that a page being scrolled through is not written about at
 * every step, short enough that closing a tab a breath after stopping still
 * finds the position saved.
 */
export const POSITION_SAVE_DELAY = 1500;

/**
 * How far under the top of the visible text the save looks for the block
 * being read, in CSS pixels: far enough to stand on the first line rather
 * than on the edge above it, where a fractional rect answers either way.
 * Shared with the restore read by pages (`reopenedPage` in `pages.js`),
 * which reads the save's rule backwards and has to mean the same line.
 */
export const FOLD_REACH = 2;

/**
 * `percent` is how far down the segment the view had reached when the save
 * was taken, 0-100 - the bottom edge of the window over the whole scroll
 * height. It is garnish on the anchor, not part of it: the list turns it
 * into "n% read", and the restore uses it to find a place inside a block
 * taller than the window, where the anchor alone can only mean the top.
 * A row without it is still a whole position - rows written before the
 * field existed keep working, they just have nothing to garnish.
 *
 * `offset` is the first character of the first line of the visible text,
 * counted in the anchored block's prose - the language a highlight's ends
 * are written in (`marks.js`, the `prosePieces` walk) - so the restore can
 * put that very line back at the top instead of the block's first one
 * (D303). A page read by pages mostly opens in the middle of a paragraph,
 * and the block alone cannot say on which of its lines; cut for another
 * window or another type size, the pages are cut again from this line.
 * Garnish like `percent`: a row without it, or with a broken one, is still
 * a whole position and restores by its block (`reopenedPage` in `pages.js`).
 *
 * `movedAt` is when the place itself last changed by something the reader
 * did - a scroll, a page turned, a jump, the voice reading on (D368).
 * `updatedAt` cannot say it: opening a document winds that clock too, since
 * the reading list stands in its order, and so do a new type size and
 * leaving the page. Between two devices the row's clock let a document only
 * opened on one outweigh the reading done on the other. Zero is a document
 * opened and not moved in; a row without the field is one from before it,
 * and is weighed by `updatedAt` as it always was (`placeMovedAt`).
 *
 * @typedef {{
 *   docId: string,
 *   segmentIndex: number,
 *   blockIndex: number,
 *   updatedAt: number,
 *   percent?: number,
 *   offset?: number,
 *   movedAt?: number,
 * }} ReadingPosition
 */

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isIndex(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isPercent(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

/**
 * Builds the record a save writes, or nothing when there is nothing worth
 * writing - no document to belong to, or an index that is not a place.
 * A percent that is not one is left off rather than refused whole: the
 * anchor is the record's reason to exist, the percent only rides along -
 * and so does the first line's offset, on the same terms.
 *
 * @param {string} docId
 * @param {number} segmentIndex
 * @param {number} blockIndex
 * @param {number} now
 * @param {number | null} [percent]
 * @param {number | null} [offset] the first visible line's first character,
 *   in the block's prose
 * @returns {ReadingPosition | null}
 */
export function positionRecord(docId, segmentIndex, blockIndex, now, percent, offset) {
  if (typeof docId !== "string" || docId.length === 0) return null;
  if (!isIndex(segmentIndex) || !isIndex(blockIndex)) return null;
  if (typeof now !== "number" || !Number.isFinite(now)) return null;
  return {
    docId,
    segmentIndex,
    blockIndex,
    updatedAt: now,
    ...(isPercent(percent) ? { percent } : {}),
    ...(isIndex(offset) ? { offset } : {}),
  };
}

/**
 * The moment a place is weighed by against another device's, and against a
 * deletion made there (D368).
 *
 * @param {Pick<ReadingPosition, "updatedAt" | "movedAt">} position
 * @returns {number} zero where the reader has only opened the document
 */
export function placeMovedAt({ updatedAt, movedAt }) {
  return movedAt ?? updatedAt;
}

/**
 * Whether two rows of one document name one place: the line, or the block
 * where neither knows its line - and then the percent too, all there is to
 * tell two places in one endless paragraph apart. Where the line is known
 * the percent says nothing more, and it is another one in every window.
 *
 * @param {ReadingPosition} one
 * @param {ReadingPosition} other
 * @returns {boolean}
 */
export function samePlace(one, other) {
  return (
    one.segmentIndex === other.segmentIndex &&
    one.blockIndex === other.blockIndex &&
    one.offset === other.offset &&
    (one.offset !== undefined || one.percent === other.percent)
  );
}

/**
 * The row a save writes, with the moment its place last moved (D368): now
 * when the reader moved and the place is another one than the row had, and
 * otherwise the moment that row was weighed by. Both are asked for. A place
 * measured after the text was laid out anew names another line though
 * nobody moved; and a scroll that ended where it began moved nothing.
 *
 * @param {ReadingPosition} record the place as measured, dated now
 * @param {ReadingPosition | null} stood the document's row until now, if any
 * @param {boolean} moved whether the reader has moved in the text since that row
 * @returns {ReadingPosition}
 */
export function withMove(record, stood, moved) {
  const before = stood !== null && stood.docId === record.docId ? stood : null;
  const kept = before === null ? 0 : placeMovedAt(before);
  const another = before === null || !samePlace(record, before);
  return { ...record, movedAt: moved && another ? record.updatedAt : kept };
}

/**
 * The row of a document opened again without its place moving (D330): the
 * place as it stood, the clock at now - or, where no row stood, the top of
 * the text with nothing measured. The reading list stands in the order of
 * these clocks, and a saved page opened again from its site is read in a
 * view that has no place of its own to write; without this its row stayed
 * wherever an earlier reading left it, under everything opened since.
 *
 * The same thing an opening from the list does to a row - restores the
 * place and writes it back under a new clock - and with the same meaning:
 * opened here, at this moment, and read no further (`withMove`).
 *
 * @param {ReadingPosition | null} stood the row under this document, if any
 * @param {string} docId
 * @param {number} now
 * @returns {ReadingPosition | null} null where there is no document to write about
 */
export function openedAgain(stood, docId, now) {
  if (typeof now !== "number" || !Number.isFinite(now)) return null;
  const opened =
    stood === null || stood.docId !== docId ? positionRecord(docId, 0, 0, now) : { ...stood, updatedAt: now };
  return opened === null ? null : withMove(opened, stood, false);
}

/**
 * A row as it came back from the database, narrowed field by field. Anything
 * short of a whole position reads as no position at all - half an anchor
 * points nowhere. A broken percent drops alone, because the anchor it rode
 * on is still a place; so do a broken offset and a broken moment.
 *
 * @param {unknown} value
 * @returns {ReadingPosition | null}
 */
export function asPosition(value) {
  if (typeof value !== "object" || value === null) return null;
  const { docId, segmentIndex, blockIndex, updatedAt, percent, offset, movedAt } =
    /** @type {Record<string, unknown>} */ (value);
  if (typeof docId !== "string" || docId.length === 0) return null;
  if (!isIndex(segmentIndex) || !isIndex(blockIndex)) return null;
  const row = {
    docId,
    segmentIndex,
    blockIndex,
    updatedAt: typeof updatedAt === "number" && Number.isFinite(updatedAt) ? updatedAt : 0,
  };
  return {
    ...row,
    ...(isPercent(percent) ? { percent } : {}),
    ...(isIndex(offset) ? { offset } : {}),
    ...(typeof movedAt === "number" && Number.isFinite(movedAt) && movedAt >= 0 ? { movedAt } : {}),
  };
}

/**
 * How far the reading has reached, as the save measures it: the bottom edge
 * of the window over the whole height of the document, in whole percent.
 * The bottom edge rather than the top, because "read" is what has passed
 * before the eyes - a window standing at the very end has read everything,
 * and one that never moved has still read its first screenful.
 *
 * @param {number} scrollY
 * @param {number} viewportHeight
 * @param {number} scrollHeight
 * @returns {number | null} 0-100, or null when there is nothing to measure
 */
export function measuredPercent(scrollY, viewportHeight, scrollHeight) {
  if (!Number.isFinite(scrollY) || !Number.isFinite(viewportHeight) || !Number.isFinite(scrollHeight))
    return null;
  if (scrollHeight <= 0 || viewportHeight <= 0) return null;
  const edge = (scrollY + viewportHeight) / scrollHeight;
  return Math.min(100, Math.max(0, Math.round(edge * 100)));
}

/**
 * What the list says about a whole document, from a row about one segment:
 * an article is its own whole, a book counts the parts before the remembered
 * one as read through. Approximate on purpose - parts are cut by size, not
 * born equal - and honest enough for a line of detail. A row from before the
 * percent existed still places a book at its remembered part.
 *
 * @param {ReadingPosition | null} position
 * @param {number} segmentCount
 * @returns {number | null} 0-100, or null when nothing was ever read
 */
export function overallPercent(position, segmentCount) {
  if (position === null) return null;
  if (!Number.isInteger(segmentCount) || segmentCount <= 1) return position.percent ?? null;
  const within = (position.percent ?? 0) / 100;
  const whole = (position.segmentIndex + within) / segmentCount;
  return Math.min(100, Math.max(0, Math.round(whole * 100)));
}

/**
 * The place inside a block too tall for the anchor to mean anything but its
 * top - the one shape of text (a single endless paragraph) where "which
 * block" answers nothing. The stored percent is turned back into the scroll
 * offset it was measured from, then held inside the block's own span so a
 * stale number can never carry the view out of the anchored block. Blocks
 * that fit the window answer null: the anchor already said everything.
 *
 * @param {number} blockTop the block's top, in document coordinates
 * @param {number} blockHeight
 * @param {number} viewportHeight
 * @param {number | undefined} percent the stored percent, if the row had one
 * @param {number} scrollHeight
 * @returns {number | null} the scroll offset to take instead, or null
 */
export function fineScrollTop(blockTop, blockHeight, viewportHeight, percent, scrollHeight) {
  if (!isPercent(percent)) return null;
  if (!Number.isFinite(blockTop) || !Number.isFinite(blockHeight)) return null;
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return null;
  if (!Number.isFinite(scrollHeight) || scrollHeight <= 0) return null;
  if (blockHeight <= viewportHeight) return null;
  const fromPercent = (percent / 100) * scrollHeight - viewportHeight;
  const lowest = blockTop + blockHeight - viewportHeight;
  return Math.round(Math.min(lowest, Math.max(blockTop, fromPercent)));
}

/**
 * The block to scroll to when a document opens, or `null` for the top. `null`
 * covers every way a stored position can fail to be a place in the document
 * on screen: no record, a record about another segment, an index past the end
 * of a document that has since been overwritten by a shorter one.
 *
 * @param {ReadingPosition | null} position
 * @param {number} segmentIndex the segment being rendered
 * @param {number} blockCount how many top-level blocks it has
 * @returns {number | null}
 */
export function restoredIndex(position, segmentIndex, blockCount) {
  if (position === null) return null;
  if (position.segmentIndex !== segmentIndex) return null;
  if (position.blockIndex >= blockCount) return null;
  return position.blockIndex;
}

/**
 * Which block a horizontal line through the page falls on: the first whose
 * bottom edge is still below the line - the block being read when the line is
 * the top of the visible text. This is the fallback of the save measurement,
 * for when `elementFromPoint` lands on something that is not a block: the
 * margin between two paragraphs, or the bubble standing over the point.
 *
 * Scrolled past everything, the last block is the answer - there is no
 * further place to mean. An empty document has no place at all.
 *
 * @param {Array<{ bottom: number }>} rects the blocks' rects, in block order
 * @param {number} y the line, in the same coordinates
 * @returns {number | null}
 */
export function blockAtLine(rects, y) {
  if (rects.length === 0) return null;
  const at = rects.findIndex((rect) => rect.bottom > y);
  return at === -1 ? rects.length - 1 : at;
}
