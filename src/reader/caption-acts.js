/**
 * The mark a hidden picture leaves in the text (D318, D319): a small
 * picture glyph at the head of its caption, pressed to see the picture
 * over the whole window.
 *
 * With pictures hidden a caption stays - it is text, and often the one line
 * that says a picture stood here - but nothing said so: two captions in a
 * row read as two grey paragraphs that belonged to nothing (Michał's
 * screenshot, 2026-11-30). The glyph says what the line is before it is
 * read, and is the way to the picture from the place where it is missed.
 *
 * A glyph and not words: "View the picture" after every caption is the
 * loudest thing on the page, and wraps a short caption onto a second line -
 * and read by pages a line is a line of the text. Before the caption and
 * not after it: it names the line first, and stands in one place whatever
 * the caption's length. A button of its own and not the caption itself:
 * the caption's words are pressed for a translation and marked with the
 * pen like any other.
 *
 * The act holds no text, so the prose a highlight and a reading position
 * count in is what it was (`blockProse` reads text nodes), and the cutter
 * of pages takes nothing inside a control for a line (D245). It is put in
 * and taken out by the reader page as the Pictures setting and the kept
 * pictures change, and never stored: the text in the database knows
 * nothing of it.
 */

import { t } from "../lib/i18n.js";
import { captionActs } from "../lib/reader/gallery.js";

/**
 * The act's class - the script's name for it, the stylesheet's, and one a
 * reader's own CSS may count on (D176).
 */
export const CAPTION_ACT = "caption-act";

/** A picture the document keeps: its address is of this page's making. */
const KEPT = "img[src]";

/**
 * The caption a picture stands under: its figure's own.
 *
 * @param {Element} picture
 * @returns {Element | null}
 */
function captionOver(picture) {
  return picture.closest("figure")?.querySelector("figcaption") ?? null;
}

/**
 * What a caption's own flow begins with: its first child that is laid out -
 * an element shown, or text that is more than space - and never an act of
 * this file's making.
 *
 * @param {Element} box
 * @returns {{ node: Element, display: string } | { node: Text, display: null } | null}
 */
function firstLaidOut(box) {
  for (const node of box.childNodes) {
    if (node instanceof Text) {
      if (node.data.trim().length > 0) return { node, display: null };
    } else if (node instanceof Element && !node.classList.contains(CAPTION_ACT)) {
      const display = getComputedStyle(node).display;
      if (display !== "none") return { node, display };
    }
  }
  return null;
}

/**
 * What an act is never put inside, block or not: a control or a link (a
 * button in a button answers nobody), and the boxes whose first line is not
 * a line of words - a list's marker, a table's cell, a block of code.
 */
const NOT_A_LINE = "a, button, summary, ul, ol, dl, table, pre";

/**
 * Where in a caption the act goes: the box its first line of words is laid
 * out in. Often the caption itself - but a caption's words as often stand
 * in a paragraph of their own inside it (`<figcaption><p>`), and an act put
 * before that paragraph is a line by itself over the words, a line taken
 * from the text for a glyph (Michał's screenshot of a real article,
 * 2026-11-30). So the way in is followed through every box that begins the
 * one before it as a block, down to the one that begins with words.
 *
 * @param {Element} caption
 * @returns {Element}
 */
function headOf(caption) {
  let box = caption;
  for (;;) {
    const first = firstLaidOut(box);
    if (first === null || first.display === null) return box;
    if (first.display.startsWith("inline") || first.display === "contents") return box;
    if (first.node.matches(NOT_A_LINE)) return box;
    box = first.node;
  }
}

/**
 * The picture glyph - a frame, a hill and a sun - drawn by the same DOM
 * calls as the page's other glyphs, never a character of a font: what a
 * font draws for a picture depends on the device it is read on.
 *
 * @returns {SVGSVGElement}
 */
function glyph() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "reader-icon");
  svg.setAttribute("viewBox", "0 0 16 16");
  // Decoration - the button's own name carries the words.
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.3");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const frame = document.createElementNS(NS, "rect");
  frame.setAttribute("x", "1.75");
  frame.setAttribute("y", "2.75");
  frame.setAttribute("width", "12.5");
  frame.setAttribute("height", "10.5");
  frame.setAttribute("rx", "1.5");
  const hill = document.createElementNS(NS, "path");
  hill.setAttribute("d", "M2.2 11.2l3.3-3.4 2.9 2.9 1.9-1.9 3.5 3.5");
  const sun = document.createElementNS(NS, "circle");
  sun.setAttribute("cx", "10.7");
  sun.setAttribute("cy", "5.9");
  sun.setAttribute("r", "1.05");
  svg.append(frame, hill, sun);
  return svg;
}

/**
 * One act: a button with the glyph and a name, and no text of its own.
 *
 * @returns {HTMLButtonElement}
 */
function act() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = CAPTION_ACT;
  const label = t("reader_caption_picture");
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(glyph());
  return button;
}

/**
 * Dresses the captions of a text for how its pictures stand: hidden, an
 * act at the head of every caption with a kept picture over it
 * (`captionActs`), in the caption's first line of words (`headOf`);
 * shown, none. Only what differs is touched - this is
 * asked at every change of the pictures row, and a caption that already
 * stands right must not be laid out again.
 *
 * @param {Element} root the text
 * @param {boolean} hidden whether the Pictures setting hides the pictures
 */
export function dressCaptions(root, hidden) {
  const kept = hidden ? Array.from(root.querySelectorAll(KEPT)) : [];
  const wanted = new Set(captionActs(kept.map(captionOver)).keys());
  for (const old of root.querySelectorAll(`.${CAPTION_ACT}`)) {
    const caption = old.closest("figcaption");
    if (caption !== null && wanted.has(caption)) wanted.delete(caption);
    else old.remove();
  }
  for (const caption of wanted) headOf(caption).prepend(act());
}

/**
 * The picture a press on an act is about, or null for a press on anything
 * else: the first kept picture under the act's caption - the one
 * `dressCaptions` put the act there for.
 *
 * @param {EventTarget | null} target what was pressed
 * @returns {HTMLImageElement | null}
 */
export function captionActPicture(target) {
  const pressed = target instanceof Element ? target.closest(`.${CAPTION_ACT}`) : null;
  const caption = pressed === null ? null : pressed.closest("figcaption");
  if (caption === null) return null;
  for (const picture of caption.closest("figure")?.querySelectorAll(KEPT) ?? []) {
    if (picture instanceof HTMLImageElement && captionOver(picture) === caption) return picture;
  }
  return null;
}
