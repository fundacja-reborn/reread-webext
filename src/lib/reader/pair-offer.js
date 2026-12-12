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
 *
 * A text that declares no language - a Markdown file, a page without
 * `lang` - is asked about by the browser's own detector, the one the bubble
 * has used on the sentence around a selection since D193 (`lib/detect.js`,
 * local in both engines). What it is handed and when is decided here too
 * (`sampleOf`, `worthHearing`), because PRIVACY.md promises both.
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

/**
 * A paragraph long enough to say what language a text is in: bylines, dates
 * and captions are names and numbers, and the detector reads a sentence.
 */
const TELLING_CHARS = 80;

/**
 * What the detector is handed for a text that declares no language: its
 * first paragraph of running prose - the first of at least `TELLING_CHARS`
 * characters - or, in a text of short lines only, its beginning. One
 * paragraph and no more; `detect.js` cuts it to 400 characters whatever it
 * is given. Empty for a text with nothing to read.
 *
 * @param {string[]} paragraphs the text's paragraphs, in order
 * @returns {string}
 */
export function sampleOf(paragraphs) {
  const squeezed = paragraphs.map((text) => text.replace(/\s+/g, " ").trim()).filter((text) => text.length > 0);
  return squeezed.find((text) => text.length >= TELLING_CHARS) ?? squeezed.join(" ");
}

/**
 * Whether a text's language is worth asking the detector about: only where
 * the answer could become an offer. A text that declares its language is
 * taken at its word, without a pair there is nothing to compare with, and
 * on a device whose every pair translates from the chosen pair's language
 * no answer changes anything - then the text is handed to nothing.
 *
 * @param {{ from: string, to: string } | null} pair the chosen pair
 * @param {string} declared what the text declares, "" for nothing
 * @param {PairChoice[]} choices what this device can switch to
 * @returns {boolean}
 */
export function worthHearing(pair, declared, choices) {
  if (pair === null || primaryLanguage(declared) !== "") return false;
  const source = primaryLanguage(pair.from);
  return choices.some((choice) => primaryLanguage(choice.from) !== source);
}

/** @typedef {import("../store/pair-answer.js").PairAnswer} PairAnswer */

/**
 * The document's own pair (D327): the one the reader switched to over this
 * document, when this device still has it - or null, for a document with no
 * such answer and for one whose pair has left the device (its model was
 * deleted). The second kind is asked about like any other text until the
 * pair is back.
 *
 * @param {PairAnswer | null} answer what the document's row holds
 * @param {PairChoice[]} choices what this device can switch to
 * @returns {PairChoice | null}
 */
export function ownPair(answer, choices) {
  if (answer === null || !answer.taken) return null;
  return choices.find((choice) => choice.from === answer.from && choice.to === answer.to) ?? null;
}

/**
 * The language a declined answer was given about (D327), or "": the pair
 * that was offered translates from the text's language, so a text that
 * declares none does not have to be handed to the detector again to learn
 * whether the same pair would be offered.
 *
 * @param {PairAnswer | null} answer
 * @returns {string} a primary subtag, or ""
 */
export function declinedLanguage(answer) {
  return answer !== null && !answer.taken ? primaryLanguage(answer.from) : "";
}

/**
 * Whether an offer is one the reader has already said no to (D327): the
 * same pair, offered over the same document. Another pair - a model for
 * this language added since, a pair that ranks first now - is a question
 * nobody answered.
 *
 * @param {PairAnswer | null} answer
 * @param {PairChoice | null} offered what `pairForLanguage` offers now
 * @returns {boolean}
 */
export function declined(answer, offered) {
  return (
    answer !== null && !answer.taken && offered !== null && offered.from === answer.from && offered.to === answer.to
  );
}
