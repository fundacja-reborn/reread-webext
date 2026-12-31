/**
 * The facts on the line under a row's title - where a document came from,
 * when, how long it is, how far in the reading is - each as a box of its
 * own (D315).
 *
 * As one run of text with a mark between the facts, a line too long for
 * its row broke after a mark: on an e-ink reader's width a row with
 * pictures ended its first line in a mark with nothing after it. As
 * boxes, the line breaks between facts, and the stylesheet draws the mark
 * in front of each box - `.library-item-fact::before` - and clips the one
 * a line would begin with, so no line begins or ends with a mark. The
 * marks are drawing, not text: the facts are the line's whole text.
 *
 * The facts came off somebody's page or a book's file - a site's name, an
 * author - and enter as textContent only.
 *
 * The reader's tags (D331) stand among the facts, after what the document
 * is and before how far the reading is: each a box of its own, so a line
 * breaks between two tags as it does between two facts.
 */

import { t } from "../lib/i18n.js";
import { shownHost } from "../lib/reader/source.js";
import { tagLabel } from "../lib/store/tags.js";

/**
 * What a document is, in the facts its line begins with wherever the line
 * stands - on its row in the list, under a search's result, in the import's
 * frame (D369): an article's site, or a book's author and the quiet word
 * "Book".
 *
 * @param {{ kind: string, hostname: string }} entry `hostname` is a book's author (`bookEntry`)
 * @returns {string[]} an empty one where the document does not say
 */
export function originFacts({ kind, hostname }) {
  return kind === "book" ? [hostname, t("reader_book_label")] : [shownHost(hostname)];
}

/**
 * @param {readonly string[]} facts in the order they are said; empty ones
 *   are left out
 * @param {string} [progress] how far in the reading is, said last and in
 *   the text's own ink (`.library-item-progress`); nothing when the row
 *   has no place in it to say
 * @param {readonly string[]} [tags] the document's tags, written out with
 *   their sign (`.library-item-tag`)
 * @returns {HTMLElement} the box the row's detail line holds
 */
export function rowFacts(facts, progress = "", tags = []) {
  const line = document.createElement("span");
  line.className = "library-item-facts";
  for (const said of facts) {
    if (said.length === 0) continue;
    const fact = document.createElement("span");
    fact.className = "library-item-fact";
    fact.textContent = said;
    line.append(fact);
  }
  for (const name of tags) {
    const fact = document.createElement("span");
    fact.className = "library-item-fact library-item-tag";
    fact.textContent = tagLabel(name);
    line.append(fact);
  }
  if (progress.length > 0) {
    const fact = document.createElement("span");
    fact.className = "library-item-fact library-item-progress";
    fact.textContent = progress;
    line.append(fact);
  }
  return line;
}
