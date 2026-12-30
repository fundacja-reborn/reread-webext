/**
 * The furniture of the reading list narrowed by tags (D332), as DOM: the
 * buttons of the panel over the list, and the chosen tags on the line that
 * says what the list is narrowed to. The rules - what passes, what a press
 * does, the numbers - are `list-view.js`'s, under test; nothing is decided
 * here.
 *
 * The names are the reader's own words, or came out of a file, and enter
 * as textContent only.
 */

import { t } from "../lib/i18n.js";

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
 * One button of the panel: the name, and how many documents a press would
 * leave. Greyed where that is none - unless it is chosen, when the press
 * is the way out.
 *
 * @param {string} name
 * @param {number} count
 * @param {boolean} chosen
 * @param {() => void} onPress
 * @returns {HTMLButtonElement}
 */
function panelButton(name, count, chosen, onPress) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tag-chip";
  button.textContent = t("reader_tag_count", [name, count.toLocaleString()]);
  button.setAttribute("aria-pressed", String(chosen));
  button.disabled = count === 0 && !chosen;
  button.addEventListener("click", onPress);
  return button;
}

/**
 * The panel's buttons: the tags it was handed, in the order handed - which
 * ones and in what order is `panelTags`'s rule - and "No tags" last.
 *
 * @param {readonly { name: string, count: number, chosen: boolean }[]} tags
 * @param {{ count: number, chosen: boolean }} untagged
 * @param {{ onTag: (name: string) => void, onUntagged: () => void }} presses
 * @returns {HTMLButtonElement[]}
 */
export function tagPanelButtons(tags, untagged, presses) {
  return [
    ...tags.map(({ name, count, chosen }) => panelButton(name, count, chosen, () => presses.onTag(name))),
    panelButton(t("reader_tags_untagged"), untagged.count, untagged.chosen, presses.onUntagged),
  ];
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
