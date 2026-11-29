/**
 * The reader's note on a document, under its row (D283, D308) - in the
 * reading list, and on a row of the library search that the note found.
 * Folded to its first sentence (`noteLead`); where the note holds more, a
 * chevron beside it opens the whole note in place, line breaks kept, and
 * folds it again. The open state lives in the row and goes with it: the
 * list draws its rows anew on every refresh, and a note left open on a row
 * nobody is looking at says nothing.
 *
 * The note is the reader's own text and enters as textContent only.
 */

import { t } from "../lib/i18n.js";
import { noteLead } from "./list-view.js";

/**
 * The chevron, drawn by the same DOM calls as the page's other glyphs; it
 * points down while the note is folded and the stylesheet turns it over
 * while it is open.
 *
 * @returns {SVGSVGElement}
 */
function chevron() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "reader-icon");
  svg.setAttribute("viewBox", "0 0 16 16");
  // Decoration - the button's own name carries the words.
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", "M3.8 6.1 8 10.3l4.2-4.2");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.3");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

/**
 * @param {string} note the reader's note on the document
 * @returns {HTMLElement}
 */
export function rowNote(note) {
  const line = document.createElement("p");
  line.className = "library-doc-note";
  const words = document.createElement("span");
  words.className = "library-doc-note-text";
  const { lead, more } = noteLead(note);
  words.textContent = lead;
  line.append(words);
  if (!more) return line;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "library-doc-note-more";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", t("reader_doc_note_whole"));
  toggle.title = t("reader_doc_note_whole");
  toggle.append(chevron());
  toggle.addEventListener("click", () => {
    const opening = toggle.getAttribute("aria-expanded") !== "true";
    words.textContent = opening ? note.trim() : lead;
    toggle.setAttribute("aria-expanded", String(opening));
    line.toggleAttribute("data-open", opening);
  });
  line.append(toggle);
  return line;
}
