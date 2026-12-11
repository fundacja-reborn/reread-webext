/**
 * The language pair chosen from the reader itself (D324).
 *
 * The pair is one setting for every page (`config.js`), and until now it was
 * changed in two places: the toolbar button's popup and the settings page.
 * Firefox for Android has no popup worth the name - the extension's entry
 * in the browser's menu opens a page - so on a phone or an e-ink tablet a
 * Polish book opened under English to Polish meant a walk to the settings
 * and back, and words saved under the wrong pair by whoever skipped the
 * walk (report of 2026-12-11).
 *
 * Two doors now stand in the reader, and both make the same write the popup
 * makes: a row of the Aa panel that lists the pairs this device can work
 * with, and - over a book whose language is not the pair's - the pair the
 * book calls for, offered in the line that says so (O20). Which pairs can
 * be chosen is the popup's rule (`popup/choices.js`); what is decided here
 * is when the row is worth showing and which pair a language calls for.
 * Nothing is ever switched without a press.
 */

import { primaryLanguage } from "../tts.js";

/** @typedef {import("../../popup/choices.js").PairChoice} PairChoice */

/**
 * Whether the row stands: with one pair to choose from - or none - a select
 * is a control that changes nothing. And with no pair chosen yet it would
 * show the first of the list as if it were the chosen one, which a press on
 * that same row could then never choose (a select says nothing when its
 * shown option is picked again): the first pair is chosen in the settings,
 * where the models are.
 *
 * @param {{ from: string, to: string } | null} pair the chosen pair
 * @param {PairChoice[]} choices what the row would list
 * @returns {boolean}
 */
export function pairRowStands(pair, choices) {
  return pair !== null && choices.length > 1;
}

/**
 * The pair a text in `language` calls for, out of the ones this device can
 * switch to, or null when the chosen pair already reads that language, when
 * the language is not known, or when no pair here translates from it.
 *
 * Of several pairs from one language, the one that translates into the
 * language the chosen pair translates into comes first: that is the
 * reader's own language, and a German text opened under English to Polish
 * is best read German to Polish. A text in that own language has no such
 * pair, and gets the chosen pair turned around - somebody reading English
 * into Polish who opens a Polish text is a Polish reader whose other
 * language is English. Then any other pair in the order given, and a
 * dictionary of the language in itself last (D166's rule for the
 * monolingual pair: the last resort for its language).
 *
 * @param {{ from: string, to: string } | null} pair the chosen pair
 * @param {string} language what the text declares, as any tag: `pl`, `pl-PL`
 * @param {PairChoice[]} choices what this device can switch to
 * @returns {PairChoice | null}
 */
export function pairForLanguage(pair, language, choices) {
  const wanted = primaryLanguage(language);
  if (pair === null || wanted === "" || wanted === primaryLanguage(pair.from)) return null;

  const from = choices.filter((choice) => primaryLanguage(choice.from) === wanted);
  /** @param {PairChoice} choice */
  const rank = (choice) => {
    if (choice.from === choice.to) return 3;
    if (primaryLanguage(choice.to) === primaryLanguage(pair.to)) return 0;
    if (primaryLanguage(choice.to) === primaryLanguage(pair.from)) return 1;
    return 2;
  };
  let best = null;
  for (const choice of from) {
    if (best === null || rank(choice) < rank(best)) best = choice;
  }
  return best;
}
