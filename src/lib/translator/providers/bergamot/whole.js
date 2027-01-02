/**
 * Whether an answer of the engine is a whole one (D402).
 *
 * An engine can go wrong while it runs, and it does not say so: in the WebKit
 * of iPadOS 27.2 it stopped in the middle of a sentence ("...obudziłem się w
 * polu me") and gave empty texts from then on. What it leaves is a sentence
 * that had an end and came back without one, and that is what is looked for.
 *
 * Measured on the real en-pl model, 1124 sentences of this project's own
 * documents, 2027-01-02: one came back without an end, and that one was cut
 * short by the engine too. So the rule asks for a new engine about once in a
 * thousand sentences where nothing is wrong with the browser.
 */

/** A sentence that says it is over, with whatever closes around the mark. */
const ENDED = /[.!?…]["'”’»)\]]*$/u;

/**
 * Any mark at all at the end of the answer: other languages end a sentence
 * with other marks, and a quotation may close after the full stop or before.
 */
const ANY_MARK = /\p{P}$/u;

/**
 * @param {string} source one sentence, as it was asked
 * @param {string} answer what came back for it
 * @returns {boolean} true too for a source with no letter in it: a dash or a number may well translate to nothing
 */
export function sentenceIsWhole(source, answer) {
  if (!/\p{L}/u.test(source)) return true;
  const said = answer.trim();
  if (said === "") return false;
  return !ENDED.test(source.trim()) || ANY_MARK.test(said);
}

/**
 * Sentence by sentence, as the engine itself divided the text: in a paragraph
 * the longest sentence is the one cut, and it need not be the last. The
 * engine gives the places in bytes of UTF-8.
 *
 * @param {BergamotResponse} response
 * @returns {boolean}
 */
export function responseIsWhole(response) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const source = encoder.encode(response.getOriginalText());
  const answer = encoder.encode(response.getTranslatedText());
  for (let index = 0; index < response.size(); index += 1) {
    const asked = response.getSourceSentence(index);
    const came = response.getTranslatedSentence(index);
    if (
      !sentenceIsWhole(
        decoder.decode(source.subarray(asked.begin, asked.end)),
        decoder.decode(answer.subarray(came.begin, came.end)),
      )
    ) {
      return false;
    }
  }
  return true;
}
