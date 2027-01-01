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

import { megabytes, plural, t } from "../lib/i18n.js";
import { shownHost } from "../lib/reader/source.js";
import { tagLabel } from "../lib/store/tags.js";

/**
 * What a document is, in the facts its line begins with wherever the line
 * stands - on its row in the list, under a search's result, in the import's
 * frame (D369): an article's site, or the author of a document that came
 * as a file. One with no author says that it is a file, so that no line
 * begins with its length. The line said "Book" beside every author until
 * D385, over Markdown notes too, and not every EPUB is a book (Michał,
 * 2027-01-01): what kind of text it is, its title says.
 *
 * @param {{ kind: string, hostname: string }} entry `hostname` is a book's author (`bookEntry`)
 * @returns {string[]} an empty one where the document does not say
 */
export function originFacts({ kind, hostname }) {
  if (kind === "book") return [hostname.length > 0 ? hostname : t("reader_file_label")];
  return [shownHost(hostname)];
}

/**
 * What a row of the reading list says under its title: where the document
 * came from and when, how long the reading is, what it costs in pictures,
 * and how far in the reading is.
 *
 * A document that was started and not finished says what is left to read
 * instead of how long the whole is, and no date: the question over such a
 * row is whether there is time to finish it (D385). The one thing the list
 * is ordered by is said on every row, so that the order can be read off it.
 *
 * @param {import("./list-view.js").LibraryEntry} entry
 * @param {{ sort: import("../lib/config.js").LibrarySort, time: (words: number) => string }} how
 *   the list's order, and a length said in the reader's own pace
 * @returns {{ facts: string[], progress: string[] }} what the document is,
 *   and how far in it the reading is - nothing on a row never opened and
 *   on one marked as read, whose mark says more
 */
export function rowSays(entry, { sort, time }) {
  const percent = entry.readAt === null ? (entry.percentRead ?? 0) : 0;
  const started = percent > 0;
  const words = entry.words ?? 0;
  const byLength = sort === "shortest" || sort === "longest";
  const byDate = sort === "added" || sort === "added-oldest";
  // The time says nothing at the end of a document, and nothing on a row
  // from before the words were counted (D226) or a text of pictures alone.
  const left = started && percent < 100 && words > 0 && !byLength ? t("reader_time_left", time(words * (1 - percent / 100))) : "";
  // An article's date stands where a document that came as a file says its
  // author; in the orders by date both say it.
  const dated = byDate || (entry.kind !== "book" && !started);
  const saved = dated && entry.savedAt > 0 ? new Date(entry.savedAt).toLocaleDateString() : "";
  const length = words === 0 || left.length > 0 ? "" : time(words);
  // The pictures kept with the document and what they take (D145, D183) -
  // the one place the space a document costs is said before it is opened.
  const pictures = entry.pictures === undefined ? "" : plural(entry.pictures.count, "library_pictures", [megabytes(entry.pictures.bytes)]);
  const shown = percent.toLocaleString();
  return {
    facts: [...originFacts(entry), saved, length, pictures],
    // A bare percent is read as one only beside the time that is left.
    progress: !started ? [] : left.length > 0 ? [t("reader_percent", shown), left] : [t("reader_percent_read", shown)],
  };
}

/**
 * @param {readonly string[]} facts in the order they are said; empty ones
 *   are left out
 * @param {readonly string[]} [progress] how far in the reading is, said
 *   last and in the text's own ink (`.library-item-progress`); nothing when
 *   the row has no place in it to say
 * @param {readonly string[]} [tags] the document's tags, written out with
 *   their sign (`.library-item-tag`)
 * @returns {HTMLElement} the box the row's detail line holds
 */
export function rowFacts(facts, progress = [], tags = []) {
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
  for (const said of progress) {
    const fact = document.createElement("span");
    fact.className = "library-item-fact library-item-progress";
    fact.textContent = said;
    line.append(fact);
  }
  return line;
}
