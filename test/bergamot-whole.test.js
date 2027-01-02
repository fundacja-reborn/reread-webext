import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { responseIsWhole, sentenceIsWhole } from "../src/lib/translator/providers/bergamot/whole.js";

/**
 * A response as the engine gives it: two texts, and where each sentence
 * stands in them, in bytes.
 *
 * @param {[string, string][]} sentences
 * @returns {BergamotResponse}
 */
function response(sentences) {
  const bytes = (/** @type {string} */ text) => new TextEncoder().encode(text).length;
  /** @param {0 | 1} side */
  const laid = (side) => {
    let text = "";
    const ranges = sentences.map((pair) => {
      const begin = bytes(text);
      text += pair[side];
      const range = { begin, end: bytes(text) };
      text += " ";
      return range;
    });
    return { text, at: (/** @type {number} */ index) => /** @type {BergamotByteRange} */ (ranges[index]) };
  };
  const source = laid(0);
  const answer = laid(1);
  return {
    getOriginalText: () => source.text,
    getTranslatedText: () => answer.text,
    size: () => sentences.length,
    getSourceSentence: source.at,
    getTranslatedSentence: answer.at,
  };
}

describe("an answer of the engine, whole or cut short (D402)", () => {
  it("knows the sentence an iPad cut in the middle of a word", () => {
    const asked = "I remember one day waking up in a melon field and feeling quite different.";
    assert.equal(sentenceIsWhole(asked, "Pamiętam, jak pewnego dnia obudziłem się w polu me"), false);
    assert.equal(
      sentenceIsWhole(asked, "Pamiętam, jak pewnego dnia obudziłem się w polu melon i poczułem się zupełnie inaczej."),
      true,
    );
  });

  it("takes an empty answer to words for a cut one, and not to a number or a dash", () => {
    assert.equal(sentenceIsWhole("waking", ""), false);
    assert.equal(sentenceIsWhole("waking", "  "), false);
    assert.equal(sentenceIsWhole("1999", ""), true);
    assert.equal(sentenceIsWhole("-", ""), true);
  });

  it("asks for no end where the source had none: a phrase, a heading", () => {
    assert.equal(sentenceIsWhole("waking", "Przebudzenie"), true);
    assert.equal(sentenceIsWhole("A heading without an end", "Nagłówek bez końca"), true);
  });

  it("takes any mark for an end: quotations close differently, and so do other languages", () => {
    assert.equal(sentenceIsWhole("“Nobody asked.”", "„Nikt nie zapytał”."), true);
    assert.equal(sentenceIsWhole("Nobody asked why?", "誰も理由を尋ねなかった。"), true);
    assert.equal(sentenceIsWhole("He said so (twice.)", "Tak powiedział (dwa razy"), false);
  });

  it("looks at every sentence of a paragraph, letters of more than one byte before it", () => {
    /** @type {[string, string]} */
    const first = ["“Żółć” is a word.", "„Żółć” to słowo."];
    /** @type {[string, string]} */
    const last = ["The end is here.", "Koniec jest tutaj."];
    assert.equal(responseIsWhole(response([first, ["It was a long one.", "To było długie."], last])), true);
    assert.equal(responseIsWhole(response([first, ["It was a long one.", "To było dłu"], last])), false);
  });
});
