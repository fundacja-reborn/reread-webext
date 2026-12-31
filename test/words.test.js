import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { tokenize } from "../src/lib/matcher/tokenize.js";
import {
  besideSpan,
  edgeWordIndex,
  gluedEnd,
  gluedStart,
  nearestWordIndex,
  steppedOff,
  wordIndexAt,
  wordless,
} from "../src/lib/matcher/words.js";

/**
 * The pure half of the reader's touch selection (D80/D81): a touch becomes a
 * character offset, and these turn the offset into a word of the same
 * tokenization that matches phrases - so what a gesture selects is exactly
 * what a scan can find again - and say where a tapped word stands against
 * the selection already made.
 */

// Tokens and their spans: The [0,3), Pacific [4,11), our [13,16), ocean [17,22).
const TEXT = "The Pacific, our ocean.";
const TOKENS = tokenize(TEXT);

describe("wordIndexAt", () => {
  it("finds the word an offset is inside", () => {
    assert.equal(wordIndexAt(TOKENS, 1), 0); // inside `The`
    assert.equal(wordIndexAt(TOKENS, 6), 1); // inside `Pacific`
    assert.equal(wordIndexAt(TOKENS, 18), 3); // inside `ocean`
  });

  it("counts a word's own edges as the word", () => {
    // A caret position lies between characters: a tap on `T` can answer
    // offset 0, and a tap on the last letter can answer the offset after it.
    assert.equal(wordIndexAt(TOKENS, 0), 0);
    assert.equal(wordIndexAt(TOKENS, 3), 0); // right after `The`
    assert.equal(wordIndexAt(TOKENS, 4), 1); // right before `Pacific`
  });

  it("finds no word between words", () => {
    // Offset 12 sits between the comma and the space - a tap there is a
    // dismissal, not a selection of whatever happens to be nearest.
    assert.equal(wordIndexAt(TOKENS, 12), -1);
    assert.equal(wordIndexAt(TOKENS, 23), -1); // past the final full stop
  });

  it("finds nothing in no words", () => {
    assert.equal(wordIndexAt([], 0), -1);
    assert.equal(wordIndexAt(tokenize("... !!"), 1), -1);
  });

  it("splits a hyphenated word the way the matcher does", () => {
    const tokens = tokenize("e-mail");
    assert.equal(wordIndexAt(tokens, 1), 0); // the edge of `e`
    assert.equal(wordIndexAt(tokens, 2), 1); // the edge of `mail`
  });
});

describe("nearestWordIndex", () => {
  it("answers the word itself when inside one", () => {
    assert.equal(nearestWordIndex(TOKENS, 6), 1);
  });

  it("bridges the gap a dragging finger crosses", () => {
    // Between `Pacific,` and `our`: nearer the comma's side first, nearer
    // `our` past the middle of the gap.
    assert.equal(nearestWordIndex(TOKENS, 12), 1);
    assert.equal(nearestWordIndex(TOKENS, 13), 2);
  });

  it("clamps to the first and last word beyond the text's ends", () => {
    assert.equal(nearestWordIndex(TOKENS, -5), 0);
    assert.equal(nearestWordIndex(TOKENS, TEXT.length + 40), TOKENS.length - 1);
  });

  it("lets the earlier word win a tie, so a resting finger cannot flicker", () => {
    // Two spaces make a gap with a real middle: offset 3 is one character
    // from `ab` and one from `cd`, and the answer has to be one of them for
    // good rather than whichever a later loop iteration felt like.
    const spaced = tokenize("ab  cd");
    assert.equal(nearestWordIndex(spaced, 3), 0);
  });

  it("answers -1 only for no words at all", () => {
    assert.equal(nearestWordIndex([], 7), -1);
    assert.equal(nearestWordIndex(tokenize("?!"), 0), -1);
  });
});

describe("besideSpan", () => {
  const span = { from: 2, to: 4 };

  it("knows a word already selected, edges included", () => {
    assert.equal(besideSpan(span, 2), "within");
    assert.equal(besideSpan(span, 3), "within");
    assert.equal(besideSpan(span, 4), "within");
  });

  it("names the one word a tap may grow the selection by", () => {
    assert.equal(besideSpan(span, 1), "left");
    assert.equal(besideSpan(span, 5), "right");
  });

  it("keeps every farther word a plain tap", () => {
    // A tap is also how a reader dismisses things (D81): only the immediate
    // neighbour reads unambiguously as "this one too".
    assert.equal(besideSpan(span, 0), "apart");
    assert.equal(besideSpan(span, 6), "apart");
    assert.equal(besideSpan(span, -3), "apart");
  });

  it("grows a one-word selection either way", () => {
    const word = { from: 3, to: 3 };
    assert.equal(besideSpan(word, 2), "left");
    assert.equal(besideSpan(word, 3), "within");
    assert.equal(besideSpan(word, 4), "right");
  });

  it("never grows past the first word", () => {
    // The word before index 0 does not exist; the caller sees `apart` for
    // every index below the run, -1 included, and claims nothing.
    assert.equal(besideSpan({ from: 0, to: 1 }, -1), "apart");
  });
});

describe("the punctuation glued to a mark's edges (D107)", () => {
  it("walks the start left over opening punctuation, to the whitespace", () => {
    const text = 'said: "It was really';
    const it_ = tokenize(text)[1];
    assert.ok(it_ !== undefined && text.slice(it_.start, it_.end) === "It");
    // The quote mark rides in; the colon stands across a space and stays.
    assert.equal(text.slice(gluedStart(text, it_.start)), '"It was really');
  });

  it("walks the end right over closing punctuation", () => {
    const text = "University of Maryland. Next";
    const maryland = tokenize(text)[2];
    assert.ok(maryland !== undefined);
    assert.equal(text.slice(0, gluedEnd(text, maryland.end)), "University of Maryland.");
  });

  it("takes a whole trailing cluster - comma and quote together", () => {
    const text = 'of science," said';
    const science = tokenize(text)[1];
    assert.ok(science !== undefined);
    assert.equal(text.slice(0, gluedEnd(text, science.end)), 'of science,"');
  });

  it("takes nothing across whitespace or into the neighbouring word", () => {
    const text = "end. word next";
    const word = tokenize(text)[1];
    assert.ok(word !== undefined && text.slice(word.start, word.end) === "word");
    // A space stands between `word` and the sentence before it: the full
    // stop belongs to that sentence and stays there.
    assert.equal(gluedStart(text, word.start), word.start);
    assert.equal(gluedEnd(text, word.end), word.end);
  });

  it("stops at a word on the far side of glued punctuation", () => {
    // An em-dash written as its code, per the repo's rule about the literal.
    const dash = String.fromCodePoint(0x2014);
    const text = `issues${dash}from HIV`;
    const from = tokenize(text)[1];
    assert.ok(from !== undefined && text.slice(from.start, from.end) === "from");
    // The dash is glued to `from`, so it rides in; `issues` is a word and
    // ends the walk.
    assert.equal(text.slice(gluedStart(text, from.start), from.end), `${dash}from`);
  });

  it("stops before what is barred: the brackets of a footnote's mark are not the text's (D353)", () => {
    // Wikipedia, as the reader has it: "Abbey." and two references hard
    // against the full stop. The mark's characters start at the bracket.
    const text = "burial in Westminster Abbey.[8][9] Darwin";
    const abbey = tokenize(text)[3];
    assert.ok(abbey !== undefined && text.slice(abbey.start, abbey.end) === "Abbey");
    const markFrom = text.indexOf("[8]");
    const markTo = text.indexOf("]", text.indexOf("[9]")) + 1;
    const inMark = (/** @type {number} */ at) => at >= markFrom && at < markTo;
    // What it was: the full stop and the bracket after it.
    assert.equal(text.slice(abbey.start, gluedEnd(text, abbey.end)), "Abbey.[");
    assert.equal(text.slice(abbey.start, gluedEnd(text, abbey.end, inMark)), "Abbey.");

    // The other way: a quotation opening right after a mark keeps its
    // quote mark and leaves the mark's closing bracket.
    const after = 'said so.[12]"Quite," he';
    const quite = tokenize(after)[3];
    assert.ok(quite !== undefined && after.slice(quite.start, quite.end) === "Quite");
    const closing = after.indexOf("]");
    const barred = (/** @type {number} */ at) => at >= after.indexOf("[") && at <= closing;
    assert.equal(after.slice(gluedStart(after, quite.start), quite.end), ']"Quite');
    assert.equal(after.slice(gluedStart(after, quite.start, barred), quite.end), '"Quite');
  });

  it("holds the ends of the text", () => {
    const text = '"quoted."';
    const quoted = tokenize(text)[0];
    assert.ok(quoted !== undefined);
    assert.equal(gluedStart(text, quoted.start), 0);
    assert.equal(gluedEnd(text, quoted.end), text.length);
  });

  it("knows a gap with no word in it - the neighbour test", () => {
    // Between a mark's edge and the tapped word: space and punctuation make
    // a neighbour, any word in between makes a stranger.
    assert.ok(wordless(" "));
    assert.ok(wordless('." ('));
    assert.ok(wordless(""));
    assert.ok(!wordless(" one "));
    assert.ok(!wordless("źdźbło"));
  });
});

describe("the word a mark's edge stands on (D181)", () => {
  // Tokens: noted [0,5), E [7,8), paper [9,14), monitors [15,23), Next [26,30).
  const text = 'noted "E-paper monitors." Next';
  const tokens = tokenize(text);

  it("reads a start at the mark's first word, its glued quote mark and all", () => {
    // The mark begins on the opening quote, one character from `E` and one
    // from `noted` - and `noted` is not in the mark at all.
    assert.equal(edgeWordIndex(tokens, text.indexOf('"'), "start"), 1);
    assert.equal(edgeWordIndex(tokens, text.indexOf("E"), "start"), 1);
    assert.equal(edgeWordIndex(tokens, text.indexOf("paper") + 2, "start"), 2);
  });

  it("reads an end at the mark's last word, full stop and quote included", () => {
    // The range holds its last character: the closing quote, right after
    // the full stop right after `monitors` - and `Next` is a space away.
    assert.equal(edgeWordIndex(tokens, text.indexOf('."') + 1, "end"), 3);
    assert.equal(edgeWordIndex(tokens, text.indexOf("."), "end"), 3);
    assert.equal(edgeWordIndex(tokens, text.indexOf("monitors") + 3, "end"), 3);
  });

  it("finds no word on the empty side of the text", () => {
    assert.equal(edgeWordIndex(tokens, text.length, "start"), -1);
    assert.equal(edgeWordIndex(tokens, -1, "end"), -1);
    assert.equal(edgeWordIndex([], 0, "start"), -1);
  });
});

describe("steppedOff", () => {
  // Words 0..4 of "lower teeth 24 To act", the footnote mark at 2.
  const mark = (/** @type {number} */ index) => index === 2;

  it("keeps a word that is not passed over", () => {
    assert.equal(steppedOff(1, 5, mark, -1), 1);
    assert.equal(steppedOff(3, 5, mark, 1), 3);
  });

  it("steps the end of a stroke back to the word the mark is glued to", () => {
    assert.equal(steppedOff(2, 5, mark, -1), 1);
  });

  it("steps the start of a stroke on to the word after the mark", () => {
    assert.equal(steppedOff(2, 5, mark, 1), 3);
  });

  it("steps over a run of marks, not just one", () => {
    const two = (/** @type {number} */ index) => index === 2 || index === 3;
    assert.equal(steppedOff(3, 5, two, -1), 1);
    assert.equal(steppedOff(2, 5, two, 1), 4);
  });

  it("turns round when the way it was sent has no word left", () => {
    // A mark closing its paragraph has nothing after it, a mark opening one
    // nothing before it: the word on the other side is the one to stand on.
    const last = (/** @type {number} */ index) => index === 4;
    const first = (/** @type {number} */ index) => index === 0;
    assert.equal(steppedOff(4, 5, last, 1), 3);
    assert.equal(steppedOff(0, 5, first, -1), 1);
  });

  it("keeps the mark when the block holds nothing else", () => {
    assert.equal(steppedOff(0, 1, () => true, -1), 0);
    assert.equal(steppedOff(1, 3, () => true, 1), 1);
  });
});
