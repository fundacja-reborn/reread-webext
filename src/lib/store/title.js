/**
 * A document's title as the reader may change it (D307): the rules for an
 * article's row and a book's alike, pure, so they stand under `node --test`.
 *
 * The extractor names an article by what the page says about itself - its
 * `og:title` or its `<title>` - and some pages say only the site's name
 * there. A book is named by its package, and a Markdown text without a
 * heading by its file. Where that name is wrong, the reader puts their own
 * in its place.
 *
 * The reader's title goes into `title`, the field every reader of the row
 * already shows: the list, the search, the highlights page, the tab, the
 * files a document is written out as. The name it replaced is kept beside it
 * in `originalTitle` - the sign that the title was changed, and the way back
 * to the name the document came with. A row whose title nobody changed has
 * no such field, so every row from before this one reads as it always did.
 *
 * A book's title and author are also what finds it again between the two
 * roads into the list (D168, D218): its `.epub` imported once more, and the
 * backup. Those rules ask `identityTitle`, which is the name the book came
 * with - a title the reader changed on one device must not make the same
 * book a stranger on another.
 */

/**
 * The longest title kept. Far above any honest title; low enough that a
 * pasted paragraph does not become a row's name. The field in the dialog
 * carries the same number as its `maxlength`.
 */
export const TITLE_LIMIT = 300;

/**
 * A title as it is worth storing: whitespace of every kind - a line break
 * pasted from a page included - folded to one space, the ends trimmed, and
 * the length held to `TITLE_LIMIT` without cutting a character in half.
 *
 * @param {string} text
 * @returns {string} the title, or "" when nothing is left
 */
export function cleanTitle(text) {
  const folded = text.replace(/\s+/gu, " ").trim();
  const characters = Array.from(folded);
  if (characters.length <= TITLE_LIMIT) return folded;
  return characters.slice(0, TITLE_LIMIT).join("").trimEnd();
}

/**
 * The name a row came with, as stored, or nothing: a field that is not a
 * title, or that says what `title` says, is no change and reads as none.
 *
 * @param {unknown} value the stored `originalTitle`
 * @param {string} title the row's title, as it is shown
 * @returns {string | undefined}
 */
export function asOriginalTitle(value, title) {
  if (typeof value !== "string") return undefined;
  const kept = value.trim();
  return kept.length > 0 && kept !== title ? kept : undefined;
}

/**
 * The row with the reader's title, or null when the title would not change.
 * An empty title, or the name the document came with, brings that name back
 * and takes the mark of a change away; any other title takes the row's
 * place, with the name it came with kept beside it.
 *
 * @template {{ title: string, originalTitle?: string }} R
 * @param {R} row
 * @param {string} text what the reader typed
 * @returns {R | null}
 */
export function retitled(row, text) {
  const original = row.originalTitle ?? row.title;
  const wanted = cleanTitle(text);
  const title = wanted.length === 0 ? original : wanted;
  if (title === row.title) return null;
  const { originalTitle, ...rest } = row;
  void originalTitle;
  return /** @type {R} */ (title === original ? { ...rest, title } : { ...rest, title, originalTitle: original });
}

/**
 * The name a book is found by again (D168): the one it came with, whatever
 * the reader calls it here.
 *
 * @param {{ title: string, originalTitle?: string }} row
 * @returns {string}
 */
export function identityTitle(row) {
  return row.originalTitle ?? row.title;
}

/**
 * The title over a page read live whose address the list holds: the
 * reader's own, where they changed it - opening the page again must not
 * bring back the name they replaced. Anywhere else the page's name, fresh
 * from the extractor, as before.
 *
 * @param {string} found the title the extractor gave
 * @param {{ title: string, originalTitle?: string } | null} row the list's row
 *   for the address, or null when it holds none
 * @returns {string}
 */
export function liveTitle(found, row) {
  return row !== null && row.originalTitle !== undefined ? row.title : found;
}
