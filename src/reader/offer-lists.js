/**
 * The lists in the import's frame (D371): what a backup or a copy from the
 * reader's server would delete here, what it leaves, and what is new, row by
 * row under the line that counts it.
 *
 * The frame is a question with two buttons, so it stays short: a list of up
 * to five rows stands in it whole, a longer one with its first five and a
 * button that opens all of it in a dialog. Nothing is only counted - what an
 * import would delete can be read to the last row before the press. A box
 * with a scrollbar of its own inside the frame was the other way, and a page
 * that scrolls inside a page that scrolls is hard to move on a phone.
 *
 * The rows came off pages, books and other people's files, and enter as
 * text only.
 */

import { t, uiLocale } from "../lib/i18n.js";
import { compareMarks } from "../lib/reader/marks.js";
import { rowFacts } from "./row-facts.js";

/** How many rows a list has in the frame. */
export const FRAME_ROWS = 5;

/**
 * How many rows the dialog lays out in one frame of the screen. The first
 * lot is more than any window shows; the rest follow one lot a frame, so
 * that a list of thousands opens as fast as a short one.
 */
const PORTION = 100;

/**
 * One row: what it is called and, under it, what tells it from another of
 * that name - a page's site, a book's author, a highlight's document, a
 * phrase's meanings.
 *
 * @typedef {{ title: string, facts: readonly string[] }} OfferRow
 */

/** The reading list's own order by title (`list-view.js`). */
const collator = () => new Intl.Collator(uiLocale(), { sensitivity: "base", numeric: true });

/**
 * Rows in the order of their titles. As they come, the deleted ones stand in
 * the order of their one-way codes, which is none: a list of hundreds could
 * not be searched for a title by eye.
 *
 * @param {OfferRow[]} rows
 * @returns {OfferRow[]}
 */
export function byTitle(rows) {
  const { compare } = collator();
  return rows.sort((a, b) => compare(a.title, b.title));
}

/**
 * Highlights by the title of their document and, inside it, as they stand
 * in its text.
 *
 * @template {Pick<import("../lib/store/removed.js").HeldDoc, "docId" | "within" | "mark">} T
 * @param {readonly T[]} marks
 * @returns {T[]}
 */
export function byPlace(marks) {
  const { compare } = collator();
  return [...marks].sort(
    (a, b) =>
      compare(a.within ?? "", b.within ?? "") ||
      a.docId.localeCompare(b.docId) ||
      (a.mark === undefined || b.mark === undefined ? 0 : compareMarks(a.mark, b.mark)),
  );
}

/**
 * @param {OfferRow} row
 * @returns {HTMLLIElement} the same in the frame and in the dialog
 */
export function offerRow({ title, facts }) {
  const item = document.createElement("li");
  const name = document.createElement("span");
  name.className = "import-doc-title";
  name.textContent = title;
  item.append(name);
  const line = rowFacts(facts);
  if (line.textContent === "") return item;
  const detail = document.createElement("span");
  detail.className = "import-doc-detail";
  detail.append(line);
  item.append(detail);
  return item;
}

/**
 * @param {{
 *   dialog: HTMLDialogElement | null,
 *   heading: HTMLElement | null,
 *   rows: HTMLElement | null,
 *   cross: HTMLElement | null,
 * }} page the dialog, its heading, its one list and its cross
 * @returns {{
 *   items: (list: readonly OfferRow[], name: string) => HTMLLIElement[],
 *   close: () => void,
 * }} `items` makes a list's rows for the frame, `name` being what the dialog calls it; `close`
 *   takes the dialog away with the frame it was opened from
 */
export function armOfferLists({ dialog, heading, rows, cross }) {
  /** The button the dialog was opened from. @type {HTMLButtonElement | null} */
  let opener = null;
  /** Where the page stood then. */
  let stood = 0;
  let next = 0;

  /** @param {readonly OfferRow[]} list */
  const fill = (list) => {
    cancelAnimationFrame(next);
    rows?.replaceChildren(...list.slice(0, PORTION).map(offerRow));
    /** @param {number} from */
    const follow = (from) => {
      if (from >= list.length) return;
      next = requestAnimationFrame(() => {
        rows?.append(...list.slice(from, from + PORTION).map(offerRow));
        follow(from + PORTION);
      });
    };
    follow(PORTION);
  };

  /**
   * @param {readonly OfferRow[]} list
   * @param {string} name
   * @param {HTMLButtonElement} button
   */
  const open = (list, name, button) => {
    if (dialog === null || rows === null || dialog.open) return;
    opener = button;
    stood = scrollY;
    if (heading !== null) heading.textContent = name;
    fill(list);
    dialog.showModal();
    rows.scrollTop = 0;
    // On the list and not on the cross, where the engine puts it: the arrows
    // and Page Down move the list at once.
    rows.focus({ preventScroll: true });
  };

  // Every close arrives here: the cross, the page around the dialog, Escape
  // and the frame going away.
  dialog?.addEventListener("close", () => {
    cancelAnimationFrame(next);
    rows?.replaceChildren();
    const button = opener;
    opener = null;
    if (button === null) return;
    // A wheel turned over the page around the dialog moves the page under it.
    scrollTo({ top: stood, behavior: "instant" });
    button.focus({ preventScroll: true });
  });
  cross?.addEventListener("click", () => dialog?.close());
  // To a click the page around it is the dialog element itself.
  dialog?.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  return {
    items(list, name) {
      const items = list.slice(0, FRAME_ROWS).map(offerRow);
      if (list.length <= FRAME_ROWS) return items;
      const all = document.createElement("button");
      all.type = "button";
      all.className = "import-all quiet-link";
      all.textContent = t("reader_import_show_all", [list.length.toLocaleString()]);
      // A frame may have several of these, and each says the same.
      all.setAttribute("aria-label", `${all.textContent} - ${name}`);
      all.setAttribute("aria-haspopup", "dialog");
      all.addEventListener("click", () => open(list, name, all));
      const last = document.createElement("li");
      last.className = "import-more";
      last.append(all);
      return [...items, last];
    },
    close() {
      opener = null;
      if (dialog?.open === true) dialog.close();
    },
  };
}
