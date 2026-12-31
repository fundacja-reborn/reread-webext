/**
 * The notes of a book imported before the notes were kept (D352): the DOM
 * around the rules in `lib/book/notes.js` (`gatherNoteParts`,
 * `notesByOrder`).
 *
 * Such a book's stored text holds its marks as bare numbers and, where the
 * publisher set the notes as a list at the end, the list itself with the
 * arrow back at the end of every item. This file hands a part's stored
 * blocks to the rule, anchor by anchor, and answers one question about an
 * anchor of the rendered text. Parsed with `DOMParser`, whose documents are
 * inert: nothing here loads, runs or touches the page.
 */

import { gatherNoteParts, isBacklink, textBefore } from "../lib/book/notes.js";

/**
 * Whether an anchor stands inside one of the book's own notes - a list item
 * that holds the arrow back. A number there is a reference from one note to
 * another place ("see 29"), never the mark of a note of its own: the notes
 * are counted against the marks of the text, and only those get a note.
 *
 * @param {Element} anchor
 * @returns {boolean}
 */
export function standsInNote(anchor) {
  const item = anchor.closest("li");
  if (item === null) return false;
  for (const other of item.querySelectorAll("a:not([href])")) {
    if (isBacklink(other.textContent ?? "")) return true;
  }
  return false;
}

/**
 * One part of a book read for its marks and its notes, both added to what
 * the earlier parts gave, in reading order.
 *
 * @param {string[]} blocks the part's stored blocks, markup as stored
 * @param {{ marks: string[], notes: string[] }} into
 * @returns {boolean} false when the part holds a note the import kept
 *   (`data-note`): the book is not one of the old ones, and reading on is
 *   pointless
 */
export function readNoteParts(blocks, into) {
  for (const block of blocks) {
    // Most blocks hold no anchor at all, and a parse is not free on a phone.
    if (!block.includes("<a")) continue;
    const parsed = new DOMParser().parseFromString(block, "text/html");
    const anchors = Array.from(parsed.body.querySelectorAll("a"), (anchor) => ({
      text: anchor.textContent ?? "",
      href: anchor.hasAttribute("href"),
      kept: anchor.hasAttribute("data-note"),
      before: textBefore(anchor),
      item: anchor.closest("li"),
    }));
    if (!gatherNoteParts(anchors, into)) return false;
  }
  return true;
}
