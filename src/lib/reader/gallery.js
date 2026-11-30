/**
 * The pictures of a document looked through one at a time (D319), without a
 * DOM and without a database: which key steps which way, where a step
 * lands, which picture the look opens on, and where each of a book's
 * pictures is first shown. `src/reader/picture-gallery.js` is the half that
 * owns the dialog, and the reader page the half that reads the document.
 *
 * A picture is counted once, however often the text shows it - a row of the
 * pictures store, an address of an article - and stands at the place it is
 * shown first. The count is the document's, never a stretch's: a long book
 * is kept in stretches (D270), and nothing here is named after one.
 */

/**
 * A step through the pictures: on, back, or to either end.
 *
 * @typedef {"next" | "previous" | "first" | "last"} GalleryTurn
 */

/**
 * What had the focus when a key went down: a button keeps its own space
 * bar, which is a press there.
 */
const PRESSED_BY_SPACE = new Set(["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"]);

/**
 * Which way a key steps through the pictures, or null for a key that is not
 * this look's. The keys that turn a page of text turn a picture
 * (`pageTurn` in `paging.js`, the paged layout's list): the page keys - an
 * e-reader's hardware buttons send exactly these (D127) - the arrows, the
 * space bar, and Home and End for the two ends. Alt, Control and Meta are
 * the browser's and the system's.
 *
 * Escape is not here: the engine closes a dialog on it by itself.
 *
 * @param {{ key: string, shift: boolean, alt: boolean, ctrl: boolean, meta: boolean, tag: string }} press
 *   `tag` is the tag name of what had focus, upper case, or `""`
 * @returns {GalleryTurn | null}
 */
export function galleryTurn(press) {
  if (press.alt || press.ctrl || press.meta) return null;
  switch (press.key) {
    case "PageDown":
    case "ArrowRight":
    case "ArrowDown":
      return "next";
    case "PageUp":
    case "ArrowLeft":
    case "ArrowUp":
      return "previous";
    case " ":
      if (PRESSED_BY_SPACE.has(press.tag)) return null;
      return press.shift ? "previous" : "next";
    case "Home":
      return "first";
    case "End":
      return "last";
    default:
      return null;
  }
}

/**
 * Where a step lands, or null when it lands nowhere new: past either end,
 * or on the picture already shown. The ends do not wrap - on a screen that
 * repaints slowly, a first picture coming after the last reads as a step
 * that went wrong.
 *
 * @param {number} at the picture shown, counted from zero
 * @param {number} count how many the document has
 * @param {GalleryTurn} turn
 * @returns {number | null}
 */
export function steppedPicture(at, count, turn) {
  if (!Number.isInteger(at) || !Number.isInteger(count) || count <= 0) return null;
  const to = turn === "next" ? at + 1 : turn === "previous" ? at - 1 : turn === "first" ? 0 : count - 1;
  return to < 0 || to >= count || to === at ? null : to;
}

/**
 * Where a picture stands as seen from the reading: in the text already
 * read, on the page or the screen being read, or in the text to come.
 *
 * @typedef {"before" | "here" | "after"} PictureSide
 */

/**
 * The side of a picture that has a box in the window - one of the text on
 * screen. A picture cut by either edge of the visible text is still "here":
 * it is what the reader is looking at.
 *
 * @param {{ top: number, bottom: number }} box the picture's box, window coordinates
 * @param {{ top: number, bottom: number }} view the band the text is read in
 * @returns {PictureSide}
 */
export function boxSide(box, view) {
  if (box.bottom <= view.top) return "before";
  if (box.top >= view.bottom) return "after";
  return "here";
}

/**
 * The side of a book's picture that is not in the text on screen, by the
 * stretch of the book it is first shown in. One that no stretch names - a
 * row the text does not ask for - is put after everything: it can still be
 * reached by stepping, and is never what the look opens on.
 *
 * @param {number | undefined} segmentIndex where the picture is first shown
 * @param {number} shown the stretch on screen
 * @returns {PictureSide}
 */
export function segmentSide(segmentIndex, shown) {
  if (segmentIndex === undefined) return "after";
  if (segmentIndex < shown) return "before";
  return segmentIndex > shown ? "after" : "here";
}

/**
 * The picture a look from the menu opens on: the first one on the page
 * being read; with none there, the last one the reading has passed - the
 * one the text was just about; with none behind either, the document's
 * first. Null for a document without pictures.
 *
 * @param {PictureSide[]} sides one per picture, in the document's order
 * @returns {number | null}
 */
export function openingPicture(sides) {
  if (sides.length === 0) return null;
  const here = sides.indexOf("here");
  if (here !== -1) return here;
  const passed = sides.lastIndexOf("before");
  return passed === -1 ? 0 : passed;
}

/**
 * Where each of a book's pictures is first shown: the lowest stretch that
 * names its row. A stretch names every row its blocks show (D183), a row
 * shown again later - a publisher's ornament - among them, so the first
 * naming is the place.
 *
 * @param {Array<{ index: number, pictures: number[] }>} segments the
 *   stretches that show pictures, in any order
 * @returns {Map<number, number>} a picture row's index to its stretch's
 */
export function firstSegments(segments) {
  /** @type {Map<number, number>} */
  const first = new Map();
  for (const segment of segments) {
    for (const picture of segment.pictures) {
      const held = first.get(picture);
      if (held === undefined || segment.index < held) first.set(picture, segment.index);
    }
  }
  return first;
}

/**
 * Which of a stored stretch's blocks hold a picture at all - a test of the
 * markup as text, so that the few blocks worth parsing are known before
 * anything is parsed. A stored block is our own rebuilt markup, where a
 * picture is always an `img` element.
 *
 * @param {string[]} blocks
 * @returns {number[]} the blocks' indexes, in order
 */
export function pictureBlocks(blocks) {
  /** @type {number[]} */
  const found = [];
  for (const [index, html] of blocks.entries()) {
    if (html.includes("<img")) found.push(index);
  }
  return found;
}

/**
 * A place in a document as the reading position names it: the stretch (an
 * article's is zero), the block at the top of the visible text, and the
 * line in it where one is known.
 *
 * @typedef {{ segmentIndex: number, block: number, offset?: number | null }} ReadingPlace
 */

/**
 * The picture a look opens on again: the one that was shown when the last
 * look was closed, while the text under it has not moved since. A look
 * closed by a press that was meant as a step - a slide too short to be one
 * - then costs one press to come back to, not a walk from the reading
 * place. Once the text has moved, the reading place speaks again.
 *
 * @param {{ url: string, at: number, place: ReadingPlace | null } | null} last
 *   what the last close left: the document, the picture, where the text stood
 * @param {string} url the document on screen
 * @param {ReadingPlace | null} place where its text stands now
 * @param {number} count how many pictures it has now
 * @returns {number | null}
 */
export function rememberedPicture(last, url, place, count) {
  if (last === null || last.url !== url) return null;
  if (!Number.isInteger(last.at) || last.at < 0 || last.at >= count) return null;
  if (last.place === null || place === null) return null;
  const same =
    last.place.segmentIndex === place.segmentIndex &&
    last.place.block === place.block &&
    (last.place.offset ?? null) === (place.offset ?? null);
  return same ? last.at : null;
}

/**
 * Which captions carry an act while the pictures are hidden (D318), and
 * which picture each act shows: a caption once, with the first of the kept
 * pictures it stands under. The act is the one mark a hidden picture leaves
 * in the text - a small picture glyph at the head of its caption, pressed
 * to see the picture over the window (D319) - so a picture without a
 * caption leaves none, and no line is added to the text for it: the look
 * through the document's pictures opens on the one nearest the reading all
 * the same. A figure of several pictures under one caption has one act,
 * for its first picture; the steps under the shown picture lead on from
 * there.
 *
 * @template C
 * @param {(C | null)[]} captions for each kept picture, in the text's
 *   order, the caption of its figure - null where it has none
 * @returns {Map<C, number>} the captions that carry an act, in the text's
 *   order, each with the index of its picture
 */
export function captionActs(captions) {
  /** @type {Map<C, number>} */
  const acts = new Map();
  for (const [index, caption] of captions.entries()) {
    if (caption !== null && !acts.has(caption)) acts.set(caption, index);
  }
  return acts;
}
