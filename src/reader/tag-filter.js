/**
 * The furniture of the reading list narrowed by tags (D332), as DOM: the
 * rows of the list the filter opens, and the chosen tags on the line that
 * says what the list is narrowed to. The rules - what passes, what a press
 * does, the numbers - are `list-view.js`'s, under test; nothing is decided
 * here.
 *
 * The names are the reader's own words, or came out of a file, and enter
 * as textContent only.
 */

import { t } from "../lib/i18n.js";
import { tagRow } from "./tag-list.js";

/**
 * The cross after a chosen tag's name, drawn by the same DOM calls as the
 * page's other glyphs: decoration - the button's name carries the words.
 *
 * @returns {SVGSVGElement}
 */
function cross() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "reader-icon");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", "M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.3");
  path.setAttribute("stroke-linecap", "round");
  svg.append(path);
  return svg;
}

/**
 * The rows of the list the filter opens: the tags it was handed, in the
 * order handed - which ones and in what order is `panelTags`'s rule -
 * each with the number of documents a press would leave, and "No tags"
 * last, under a line. A row whose press would leave no document cannot be
 * pressed - unless it is chosen, when the press is the way out.
 *
 * @param {readonly { name: string, count: number, chosen: boolean }[]} tags
 * @param {{ count: number, chosen: boolean }} untagged
 * @param {{ onTag: (name: string) => void, onUntagged: () => void }} presses
 * @returns {HTMLLabelElement[]}
 */
export function tagPanelRows(tags, untagged, presses) {
  /**
   * @param {string} name
   * @param {{ count: number, chosen: boolean }} facet
   * @param {() => void} onPress
   */
  const row = (name, facet, onPress) =>
    tagRow(name, facet.chosen ? "true" : "false", onPress, {
      count: facet.count.toLocaleString(),
      disabled: facet.count === 0 && !facet.chosen,
    });
  const none = row(t("reader_tags_untagged"), untagged, presses.onUntagged);
  none.classList.add("tag-row-rule");
  return [...tags.map((tag) => row(tag.name, tag, () => presses.onTag(tag.name))), none];
}

/**
 * The chosen tags as buttons that take them out of the filter - and "No
 * tags" as one, when that is the choice.
 *
 * @param {import("./list-view.js").TagFilter} filter
 * @param {{ onTag: (name: string) => void, onUntagged: () => void }} presses
 * @returns {HTMLButtonElement[]}
 */
export function chosenTagButtons(filter, presses) {
  /**
   * @param {string} name what the button shows
   * @param {string} says what a press does, for the tooltip and a screen reader
   * @param {() => void} onPress
   */
  const chosen = (name, says, onPress) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chosen-tag";
    button.title = says;
    button.setAttribute("aria-label", says);
    const word = document.createElement("span");
    word.textContent = name;
    button.append(word, cross());
    button.addEventListener("click", onPress);
    return button;
  };
  return [
    ...filter.tags.map((name) => chosen(name, t("reader_tags_unchoose", name), () => presses.onTag(name))),
    ...(filter.untagged ? [chosen(t("reader_tags_untagged"), t("reader_tags_filter_clear"), presses.onUntagged)] : []),
  ];
}
