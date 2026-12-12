/**
 * The word about ordinary pages (D329): when the reader says, once, that
 * selecting text on ordinary pages now brings up the translation bubble.
 *
 * While no language pair is chosen every page offers the reader and nothing
 * else (`pageMode`, D325). The first pair changes that: on a desktop the
 * pages translate in place from that moment. Since D326 the first pair is
 * most often fetched from the reader's own bubble, so the pages change as a
 * side effect of a press made over a book, and nothing said so. Somebody
 * who reads in the reader only then meets a translation bubble on the next
 * page they select text on.
 *
 * The reader says it where the change was caused, with the switch one press
 * away. The rules are here, away from the page, so that they sit under
 * `node --test`:
 *
 *   - the word is owed by a change, not by a state. A profile that has had
 *     a pair for a year has pages that work as they always did, and a
 *     sentence about them would be news of nothing. So the reader compares
 *     the settings it held with the settings that arrive (`pagesChanged`),
 *     and nothing is stored to remember the word by;
 *   - only where the pages did change: nobody has set the switch by hand,
 *     the platform's default is translation in place (a phone or a tablet
 *     keeps the reader's two buttons, `effectiveReaderOnly`), and the
 *     platform is known - an unknown one is not guessed at;
 *   - the word stands while that is still so (`pagesWordStands`): the
 *     switch set anywhere - by the word's own button, in the popup, on the
 *     settings page - is the answer, and the word leaves.
 */

import { chosenPair, pageMode } from "../config.js";

/** @typedef {Pick<import("../config.js").Config, "disabledHosts" | "readerOnly" | "translationOff" | "bubbleOff" | "sourceLang" | "targetLang">} PageSettings */

/**
 * Whether ordinary pages translate in place under these settings because
 * the platform's default says so - nobody's own choice.
 *
 * @param {PageSettings} config
 * @param {string} os as `platformOs` names it; "" when unknown
 * @returns {boolean}
 */
export function pagesWordStands(config, os) {
  if (os === "" || config.readerOnly !== null || chosenPair(config) === null) return false;
  // Any page that is not switched off: the list of switched-off sites is
  // about single sites, and the word is about all the others.
  return pageMode({ ...config, disabledHosts: [] }, os, "") === "reading";
}

/**
 * Whether the settings that arrived changed what ordinary pages do with a
 * selection: no pair before, a pair now, and pages that translate in place
 * by default.
 *
 * @param {PageSettings} before the settings the reader held
 * @param {PageSettings} after the settings that arrived
 * @param {string} os
 * @returns {boolean}
 */
export function pagesChanged(before, after, os) {
  return chosenPair(before) === null && pagesWordStands(after, os);
}
