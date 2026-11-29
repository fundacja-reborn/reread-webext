/**
 * One picture over the whole window (D318), and the document's pictures
 * looked through one at a time from there (D319): the dialog, its foot and
 * the steps.
 *
 * This is the DOM half of `lib/reader/gallery.js`, the split every reader
 * module makes: which key steps which way and where a step lands run under
 * `node --test`, and what is left here is the dialog itself. What the
 * pictures are - an article's, already standing in its text, or a book's,
 * read from the database one at a time - is the reader page's to say: it
 * hands over a source, and this file never learns which kind it is.
 *
 * One picture stands in memory for the look: the one shown, and for the
 * length of a step the one coming. The picture, the count and the caption
 * change together, after the picture has decoded - one repaint a step,
 * which on an e-ink panel is the difference between a turn and a flicker.
 *
 * A press on the picture or on the paper around it closes the dialog, as
 * it did when the dialog held one picture and nothing else (D318). The
 * foot is the one part that does not: it holds the buttons, and a press
 * between two of them is a miss, not a wish to leave.
 */

import { t } from "../lib/i18n.js";
import { galleryTurn, pictureBlocks, steppedPicture } from "../lib/reader/gallery.js";
import { SOURCE_ATTRIBUTE } from "../lib/reader/pictures.js";

/**
 * Where a picture stands in its document: the stretch (an article's is
 * zero) and the block, in the numbering the reading position counts in,
 * and the address the text asks for the picture by - which is how the
 * landing finds the picture itself inside that block.
 *
 * @typedef {{ segmentIndex: number, block: number, src: string }} PicturePlace
 */

/**
 * One picture as the dialog shows it: the address the `img` asks for, the
 * text beside it, and the place in the text the foot's button leads to -
 * null where there is nowhere to lead, the picture standing on the page
 * under the dialog already. `owned` says the address was made for this
 * look and is given back when the picture leaves the dialog; an address
 * the text itself shows through is the text's to give back.
 *
 * @typedef {{
 *   address: string,
 *   alt: string,
 *   caption: string | null,
 *   chapter: string | null,
 *   place: PicturePlace | null,
 *   owned: boolean,
 * }} PictureView
 */

/**
 * The pictures of one document, in the order its text first shows them:
 * how many, and each one read when it is asked for - null for one that
 * will not read, which a step then walks past.
 *
 * @typedef {{
 *   count: number,
 *   view: (at: number) => Promise<PictureView | null>,
 * }} PictureSource
 */

/**
 * What the reader page wires in: what the foot's button does with a
 * picture's place, and what follows a close - whichever way the close
 * came, with the picture that was shown last.
 *
 * @typedef {{
 *   onInText: (place: PicturePlace) => void,
 *   onClosed: (at: number) => void,
 * }} GalleryContext
 */

const dialog = /** @type {HTMLDialogElement | null} */ (document.getElementById("picture-dialog"));
const picture = /** @type {HTMLImageElement | null} */ (document.getElementById("picture-shown"));
const foot = document.getElementById("picture-foot");
const captionLine = document.getElementById("picture-caption");
const chapterLine = document.getElementById("picture-chapter");
const steps = document.getElementById("picture-steps");
const previousButton = document.getElementById("picture-prev");
const nextButton = document.getElementById("picture-next");
const countLabel = document.getElementById("picture-count");
const inTextButton = document.getElementById("picture-in-text");

/** @type {GalleryContext | null} */
let context = null;

/**
 * The look under way: the document's pictures, which one is shown, and
 * whether a step is still reading the next. Null while the dialog is shut.
 * A fresh object for every opening, so a step that finishes after its look
 * was closed can tell by identity alone.
 *
 * @type {{ source: PictureSource, at: number, view: PictureView, busy: boolean } | null}
 */
let look = null;

/**
 * @param {GalleryContext} wiring
 */
export function configureGallery(wiring) {
  context = wiring;
}

/** Whether the dialog stands over the window. */
export function galleryOpen() {
  return dialog !== null && dialog.open;
}

/**
 * The caption the text gives a picture: the words of the `figcaption` of
 * the figure it stands in, on one line - or null. Nothing else is taken
 * for a caption. The paragraph under a picture is one in some books and
 * the next sentence of the chapter in others, with nothing in the markup
 * to tell them apart, and an `alt` is as often "Image" as a description
 * (measured on five books, D319): a wrong caption under a picture is worse
 * than none, and the text itself is one press away.
 *
 * @param {Element} shownPicture an `img` of a text, rendered or parsed
 * @returns {string | null}
 */
export function captionOf(shownPicture) {
  const words = shownPicture.closest("figure")?.querySelector("figcaption")?.textContent ?? "";
  const caption = words.replace(/\s+/g, " ").trim();
  return caption.length > 0 ? caption : null;
}

/**
 * Where a stored stretch of a book first shows a picture, with the caption
 * and the `alt` it has there - or null when none of its blocks does. Only
 * the blocks that hold a picture at all are parsed (`pictureBlocks`), each
 * inert: a stored block is our own rebuilt markup, and still not trusted
 * back. The blocks' indexes are the rendered text's own (a book is cut
 * once, and every stored block renders as one element).
 *
 * @param {string[]} blocks the stretch's blocks, as stored
 * @param {string} src the address the text asks for the picture by
 * @returns {{ block: number, caption: string | null, alt: string } | null}
 */
export function storedPicturePlace(blocks, src) {
  for (const block of pictureBlocks(blocks)) {
    const body = new DOMParser().parseFromString(blocks[block] ?? "", "text/html").body;
    for (const found of body.querySelectorAll("img")) {
      if (found.getAttribute(SOURCE_ATTRIBUTE) !== src) continue;
      return { block, caption: captionOf(found), alt: found.getAttribute("alt") ?? "" };
    }
  }
  return null;
}

/**
 * Waits until a picture can be painted whole - decoded, or found not to
 * decode, which is no reason to keep anybody waiting. Asked before a
 * picture is put in the dialog, so the picture and the words about it
 * arrive in one repaint.
 *
 * @param {string} address
 * @returns {Promise<void>}
 */
export async function pictureReady(address) {
  const probe = new Image();
  probe.src = address;
  try {
    await probe.decode();
  } catch {
    // A picture that will not decode is shown as the `img` shows it.
  }
}

/**
 * Gives back an address that was made for the look.
 *
 * @param {PictureView} view
 */
function release(view) {
  if (view.owned) URL.revokeObjectURL(view.address);
}

/**
 * The dialog as the look stands: the picture, its caption and chapter, the
 * count and the two steps, the way into the text - and the foot only where
 * one of them has something to say.
 */
function paint() {
  if (look === null || picture === null) return;
  const { source, at, view } = look;
  picture.src = view.address;
  picture.alt = view.alt;
  if (captionLine !== null) {
    captionLine.textContent = view.caption ?? "";
    captionLine.hidden = view.caption === null;
  }
  if (chapterLine !== null) {
    chapterLine.textContent = view.chapter ?? "";
    chapterLine.hidden = view.chapter === null;
  }
  const several = source.count > 1;
  if (steps !== null) steps.hidden = !several;
  if (countLabel !== null) {
    const shown = (at + 1).toLocaleString();
    const all = source.count.toLocaleString();
    countLabel.textContent = `${shown} / ${all}`;
    countLabel.setAttribute("aria-label", t("reader_picture_of", [shown, all]));
  }
  // Dimmed, never `disabled`: a disabled button drops the focus it holds,
  // and the next key would then be nobody's.
  previousButton?.setAttribute("aria-disabled", String(at === 0));
  nextButton?.setAttribute("aria-disabled", String(at === source.count - 1));
  if (inTextButton !== null) inTextButton.hidden = view.place === null;
  if (foot !== null) {
    foot.hidden = !several && view.place === null && view.caption === null && view.chapter === null;
  }
}

/**
 * Shows the dialog on one picture of a document. The caller has read that
 * picture already and waited for it (`pictureReady`), so the dialog opens
 * with everything in it - and has written the history entry the dialog is
 * stepped back from.
 *
 * @param {PictureSource} source
 * @param {number} at the picture to open on, counted from zero
 * @param {PictureView} view that picture, read
 */
export function showGallery(source, at, view) {
  if (dialog === null || picture === null || dialog.open) {
    release(view);
    return;
  }
  look = { source, at, view, busy: false };
  paint();
  dialog.showModal();
}

/** Puts the dialog away, wherever the closing came from - a press, the
 *  cross, Esc, a step back, or the text changing under it. The close event
 *  below does the rest, because the engine's own ways out arrive there too. */
export function closeGallery() {
  if (dialog !== null && dialog.open) dialog.close();
}

/**
 * One step through the pictures. A press that arrives while the last step
 * is still reading is dropped: on a slow screen a second press is usually
 * the first one asked again. A picture that will not read is walked past,
 * in the step's own direction.
 *
 * @param {import("../lib/reader/gallery.js").GalleryTurn} turn
 */
export async function stepGallery(turn) {
  const mine = look;
  if (mine === null || mine.busy) return;
  mine.busy = true;
  try {
    for (
      let to = steppedPicture(mine.at, mine.source.count, turn);
      to !== null;
      to = steppedPicture(to, mine.source.count, turn)
    ) {
      const view = await mine.source.view(to);
      if (look !== mine) {
        if (view !== null) release(view);
        return;
      }
      if (view === null) continue;
      await pictureReady(view.address);
      if (look !== mine) {
        release(view);
        return;
      }
      const left = mine.view;
      mine.at = to;
      mine.view = view;
      paint();
      release(left);
      return;
    }
  } finally {
    mine.busy = false;
  }
}

// A press on the picture or the paper closes the dialog (D318), the cross
// included; a press in the foot is the foot's own.
dialog?.addEventListener("click", (event) => {
  const target = event.target;
  if (target instanceof Element && target.closest(".picture-foot") !== null) return;
  closeGallery();
});

// Every close arrives here - a press, Esc, a step back, the text leaving.
// The address made for the picture is given back, and the reader page is
// told which picture was shown last: it steps off the history entry, and
// remembers the picture for a look opened again over a text that has not
// moved.
dialog?.addEventListener("close", () => {
  const left = look;
  look = null;
  picture?.removeAttribute("src");
  if (left === null) return;
  release(left.view);
  context?.onClosed(left.at);
});

previousButton?.addEventListener("click", () => void stepGallery("previous"));
nextButton?.addEventListener("click", () => void stepGallery("next"));

inTextButton?.addEventListener("click", () => {
  const place = look?.view.place ?? null;
  if (place !== null) context?.onInText(place);
});

// The keys that turn a page of text turn a picture (`galleryTurn`). On the
// document, not the dialog: the focus can stand on the body while a dialog
// is open, and the key must still be heard. A key taken here is taken
// whole: this module is loaded before the reader page adds its own
// listeners to the document, so stopping the event keeps the voice's keys
// (the space bar's pause, the arrows' sentence skip) from answering the
// same press under the dialog.
document.addEventListener("keydown", (event) => {
  if (look === null || !galleryOpen()) return;
  const target = event.target instanceof HTMLElement ? event.target : null;
  const turn = galleryTurn({
    key: event.key,
    shift: event.shiftKey,
    alt: event.altKey,
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    tag: target?.tagName ?? "",
  });
  if (turn === null) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void stepGallery(turn);
});
