import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ErrorCode, fail, ok } from "../src/lib/protocol.js";
import { MAX_SENTENCE_LENGTH } from "../src/lib/sentence.js";
import {
  MAX_PHRASE_LENGTH,
  buildPhrase,
  cleanSentence,
  counted,
  countsOf,
  hasSentence,
  isLearned,
  learned,
  learnedOf,
  learningOf,
  newerInFile,
  newerPhrases,
  resaved,
  restored,
  sameMeanings,
  unlearned,
  withImportedSentence,
  withLearnedAt,
  withMoments,
  withRestoredCounts,
  withSentence,
} from "../src/lib/store/phrase.js";

/**
 * @param {Partial<Parameters<typeof buildPhrase>[0]>} overrides
 * @returns {import("../src/lib/protocol.js").Result<import("../src/lib/store/phrase.js").Phrase>}
 */
function build(overrides) {
  return buildPhrase({
    text: "word",
    translations: ["slowo"],
    langFrom: "en",
    langTo: "pl",
    id: "id-1",
    now: 1000,
    ...overrides,
  });
}

describe("buildPhrase", () => {
  it("stores the phrase as it was written and the key case-folded", () => {
    assert.deepEqual(
      build({ text: "The Hague" }),
      ok({
        id: "id-1",
        langFrom: "en",
        langTo: "pl",
        phrase: "The Hague",
        normalized: "the hague",
        translations: ["slowo"],
        createdAt: 1000,
      }),
    );
  });

  it("does not keep the comma a drag-selection caught", () => {
    const built = build({ text: "word," });
    assert.ok(built.ok);
    assert.equal(built.value.phrase, "word");
    assert.equal(built.value.normalized, "word");
  });

  it("leaves punctuation inside a word alone", () => {
    for (const text of ["e-mail", "don't", "U.S.A"]) {
      const built = build({ text });
      assert.ok(built.ok);
      assert.equal(built.value.phrase, text, `should have kept ${text} whole`);
    }
  });

  it("stores meanings without tabs or newlines, which the TSV export cannot escape", () => {
    const built = build({ translations: ["one\ttwo\nthree"] });
    assert.ok(built.ok);
    assert.deepEqual(built.value.translations, ["one two three"]);
  });

  it("drops blank and repeated meanings and keeps the order of the rest", () => {
    const built = build({ translations: ["bank", "   ", "bank", "brzeg"] });
    assert.ok(built.ok);
    assert.deepEqual(built.value.translations, ["bank", "brzeg"]);
  });

  it("refuses a selection that is nothing but punctuation - there is no key to save it under", () => {
    assert.deepEqual(build({ text: "..." }), fail(ErrorCode.INTERNAL));
  });

  it("refuses a phrase with nothing to mean", () => {
    assert.deepEqual(build({ translations: [] }), fail(ErrorCode.INTERNAL));
    assert.deepEqual(build({ translations: ["  "] }), fail(ErrorCode.INTERNAL));
  });

  it("refuses a page sent in place of a phrase", () => {
    assert.deepEqual(build({ text: "x".repeat(MAX_PHRASE_LENGTH + 1) }), fail(ErrorCode.TOO_LONG));
  });

  it("accepts a phrase exactly at the limit", () => {
    const built = build({ text: "x".repeat(MAX_PHRASE_LENGTH) });
    assert.ok(built.ok);
  });

  it("keeps the sentence the phrase stood in, folded to one line (D210)", () => {
    const built = build({ context: "The  bank\nwas steep." });
    assert.ok(built.ok);
    assert.equal(built.value.context, "The bank was steep.");
    assert.ok(hasSentence(built.value));
  });

  it("writes no sentence field at all without one - a row from a save without the setting is a row from before D210", () => {
    for (const context of [undefined, "", "   "]) {
      const built = build({ context });
      assert.ok(built.ok);
      assert.equal("context" in built.value, false, `should have written no field for ${JSON.stringify(context)}`);
      assert.equal(hasSentence(built.value), false);
    }
  });

  it("leaves out a sentence longer than the bubble would ever offer - a paragraph sent by a malformed message", () => {
    const atLimit = build({ context: "x".repeat(MAX_SENTENCE_LENGTH) });
    assert.ok(atLimit.ok);
    assert.equal(atLimit.value.context?.length, MAX_SENTENCE_LENGTH);

    const past = build({ context: "x".repeat(MAX_SENTENCE_LENGTH + 1) });
    assert.ok(past.ok);
    assert.equal("context" in past.value, false);
  });
});

describe("resaved", () => {
  it("keeps what identifies the row and takes what the reader just decided", () => {
    /** @type {import("../src/lib/store/phrase.js").Phrase} */
    const existing = {
      id: "id-1",
      langFrom: "en",
      langTo: "pl",
      phrase: "bank",
      normalized: "bank",
      translations: ["bank"],
      createdAt: 1000,
      context: "on the bank of the river",
    };
    const incoming = { ...existing, id: "id-2", createdAt: 2000, phrase: "Bank", translations: ["brzeg"] };

    assert.deepEqual(resaved(existing, incoming), {
      id: "id-1",
      langFrom: "en",
      langTo: "pl",
      phrase: "Bank",
      normalized: "bank",
      translations: ["brzeg"],
      createdAt: 1000,
      context: "on the bank of the river",
    });
  });

  it("keeps the first sentence whatever a later save carries (D210)", () => {
    /** @type {import("../src/lib/store/phrase.js").Phrase} */
    const existing = {
      id: "id-1",
      langFrom: "en",
      langTo: "pl",
      phrase: "bank",
      normalized: "bank",
      translations: ["bank"],
      createdAt: 1000,
      context: "The bank was steep.",
    };
    // Met again in another sentence: the meanings move, the card's example stays.
    const again = { ...existing, id: "id-2", createdAt: 2000, translations: ["brzeg"], context: "A bank in the city." };
    assert.equal(resaved(existing, again).context, "The bank was steep.");
    // Saved again with the setting off, or from the phrases page: no sentence
    // on the way in, and none taken away.
    const { context: _dropped, ...bare } = again;
    assert.equal(resaved(existing, bare).context, "The bank was steep.");
  });

  it("takes a sentence into a row that has none - the phrase kept before the setting was on", () => {
    /** @type {import("../src/lib/store/phrase.js").Phrase} */
    const existing = {
      id: "id-1",
      langFrom: "en",
      langTo: "pl",
      phrase: "bank",
      normalized: "bank",
      translations: ["bank"],
      createdAt: 1000,
    };
    const incoming = { ...existing, id: "id-2", createdAt: 2000, context: "The bank was steep." };
    assert.deepEqual(resaved(existing, incoming), { ...existing, context: "The bank was steep." });
    // A hand-edited copy can hold an empty string there; that is no sentence.
    assert.equal(resaved({ ...existing, context: "" }, incoming).context, "The bank was steep.");
    assert.equal("context" in resaved(existing, { ...existing, id: "id-3" }), false);
  });
});

describe("hasSentence", () => {
  it("is a string with something in it, and nothing else - a copy edited by hand can hold anything", () => {
    /** @type {import("../src/lib/store/phrase.js").Phrase} */
    const bare = { id: "id-1", langFrom: "en", langTo: "pl", phrase: "bank", normalized: "bank", translations: ["brzeg"], createdAt: 1 };
    assert.equal(hasSentence(bare), false);
    assert.equal(hasSentence({ ...bare, context: "" }), false);
    assert.equal(hasSentence({ ...bare, context: /** @type {any} */ (42) }), false);
    assert.equal(hasSentence({ ...bare, context: "The bank was steep." }), true);
  });
});

describe("counted", () => {
  /** @type {import("../src/lib/store/phrase.js").Phrase} */
  const kept = {
    id: "id-1",
    langFrom: "en",
    langTo: "pl",
    phrase: "bank",
    normalized: "bank",
    translations: ["brzeg"],
    createdAt: 1000,
  };

  it("adds a batch of counts and stamps the time of each count that grew", () => {
    assert.deepEqual(counted(kept, { recalled: 2, read: 5 }, 5000), {
      ...kept,
      recallCount: 2,
      lastRecallAt: 5000,
      readCount: 5,
      lastReadAt: 5000,
    });
    const once = counted(kept, { recalled: 1, read: 0 }, 5000);
    assert.deepEqual(once, { ...kept, recallCount: 1, lastRecallAt: 5000 });
    assert.deepEqual(counted(once, { recalled: 0, read: 3 }, 6000), {
      ...kept,
      recallCount: 1,
      lastRecallAt: 5000,
      readCount: 3,
      lastReadAt: 6000,
    });
  });

  it("gives the row back untouched - the same object - when the batch adds nothing", () => {
    assert.equal(counted(kept, { recalled: 0, read: 0 }, 5000), kept);
    assert.equal(counted(kept, { recalled: -1, read: 1.5 }, 5000), kept);
    assert.equal(counted(kept, { recalled: Number.NaN, read: 0 }, 5000), kept);
  });

  it("reads a row from before the counts as zero, and keeps every other field", () => {
    assert.deepEqual(countsOf(kept), { recalls: 0, reads: 0 });
    const withContext = { ...kept, context: "on the bank", recallCount: 4 };
    assert.deepEqual(countsOf(withContext), { recalls: 4, reads: 0 });
    assert.deepEqual(counted(withContext, { recalled: 1, read: 0 }, 7000), {
      ...withContext,
      recallCount: 5,
      lastRecallAt: 7000,
    });
  });

  it("survives a save of the same phrase again - resaved keeps the counts", () => {
    const existing = { ...kept, recallCount: 3, lastRecallAt: 2000, readCount: 9, lastReadAt: 3000 };
    const incoming = { ...kept, id: "id-2", createdAt: 4000, phrase: "Bank", translations: ["brzeg rzeki"] };
    assert.deepEqual(resaved(existing, incoming), { ...existing, phrase: "Bank", translations: ["brzeg rzeki"] });
  });
});

describe("withImportedSentence", () => {
  /**
   * @param {string} [context]
   * @returns {import("../src/lib/store/phrase.js").Phrase}
   */
  function bank(context) {
    const built = buildPhrase({ text: "bank", translations: ["brzeg"], langFrom: "en", langTo: "pl", id: "id-bank", now: 1, context });
    assert.ok(built.ok);
    return built.value;
  }

  it("gives a saved row the file's sentence when the row has none (D212)", () => {
    const existing = bank();
    const filled = withImportedSentence(existing, bank("The bank was steep."));
    assert.equal(filled.context, "The bank was steep.");
    // Nothing else of the row moves: the file's meanings are not taken.
    assert.deepEqual({ ...filled, context: undefined }, { ...existing, context: undefined });
  });

  it("hands the same row back when it has a sentence already, or the file none - nothing to write", () => {
    const kept = bank("The first sentence.");
    assert.equal(withImportedSentence(kept, bank("Another sentence.")), kept);
    const bare = bank();
    assert.equal(withImportedSentence(bare, bank()), bare);
  });
});

describe("withSentence", () => {
  /**
   * @param {string} [context]
   * @returns {import("../src/lib/store/phrase.js").Phrase}
   */
  function bank(context) {
    const built = buildPhrase({ text: "bank", translations: ["brzeg"], langFrom: "en", langTo: "pl", id: "id-bank", now: 1, context });
    assert.ok(built.ok);
    return built.value;
  }

  it("gives a row kept without a sentence the one its bubble opened in, folded to one line (D216)", () => {
    const existing = { ...bank(), recallCount: 3, lastRecallAt: 500 };
    const filled = withSentence(existing, "The  bank\n was steep.");
    assert.equal(filled.context, "The bank was steep.");
    // Nothing else of the row moves - not the meanings, not the counts.
    assert.deepEqual({ ...filled, context: undefined }, { ...existing, context: undefined });
  });

  it("keeps the first sentence: a row with one hands itself back whatever the bubble stood in", () => {
    const kept = bank("The first sentence.");
    assert.equal(withSentence(kept, "Another sentence."), kept);
  });

  it("hands the same row back for no sentence, or one past the ceiling - nothing to write", () => {
    const bare = bank();
    assert.equal(withSentence(bare, undefined), bare);
    assert.equal(withSentence(bare, ""), bare);
    assert.equal(withSentence(bare, "   "), bare);
    assert.equal(withSentence(bare, "x".repeat(MAX_SENTENCE_LENGTH + 1)), bare);
    assert.equal(withSentence(bare, "x".repeat(MAX_SENTENCE_LENGTH)).context?.length, MAX_SENTENCE_LENGTH);
    // A hand-edited copy can hold an empty string there; that is no sentence.
    assert.equal(withSentence({ ...bare, context: "" }, "The bank was steep.").context, "The bank was steep.");
  });
});

describe("cleanSentence", () => {
  it("folds a sentence to one line and leaves out what is no sentence - empty, or past the ceiling", () => {
    assert.equal(cleanSentence("The  bank\n was steep."), "The bank was steep.");
    assert.equal(cleanSentence("   "), undefined);
    assert.equal(cleanSentence("x".repeat(601)), undefined);
    assert.equal(cleanSentence(undefined), undefined);
  });
});

describe("withRestoredCounts", () => {
  /** @returns {import("../src/lib/store/phrase.js").Phrase} */
  function bank() {
    const built = buildPhrase({ text: "bank", translations: ["brzeg"], langFrom: "en", langTo: "pl", id: "id-bank", now: 1 });
    assert.ok(built.ok);
    return built.value;
  }

  it("takes the file's counts and their moments onto a fresh row (D213)", () => {
    const row = withRestoredCounts(bank(), { recallCount: 3, lastRecallAt: 100, readCount: 2, lastReadAt: 200 });
    assert.equal(row.recallCount, 3);
    assert.equal(row.lastRecallAt, 100);
    assert.equal(row.readCount, 2);
    assert.equal(row.lastReadAt, 200);
  });

  it("writes no count of zero and drops what is no count, keeping the phrase", () => {
    const row = withRestoredCounts(bank(), { recallCount: 0, lastRecallAt: 5, readCount: -1, lastReadAt: 6 });
    assert.equal("recallCount" in row, false);
    assert.equal("lastRecallAt" in row, false);
    assert.equal("readCount" in row, false);
    assert.equal(row.phrase, "bank");
    // A count without a usable moment keeps the count alone.
    const bare = withRestoredCounts(bank(), { recallCount: 2, lastRecallAt: Number.NaN });
    assert.equal(bare.recallCount, 2);
    assert.equal("lastRecallAt" in bare, false);
  });
});

describe("restored", () => {
  /**
   * @param {Partial<import("../src/lib/store/phrase.js").Phrase>} [rest]
   * @returns {import("../src/lib/store/phrase.js").Phrase}
   */
  function bank(rest = {}) {
    const built = buildPhrase({ text: "bank", translations: ["brzeg"], langFrom: "en", langTo: "pl", id: "id-bank", now: 1 });
    assert.ok(built.ok);
    return { ...built.value, ...rest };
  }

  it("takes the greater of each count with the later moment, and never lowers one (D213)", () => {
    const existing = bank({ recallCount: 5, lastRecallAt: 500, readCount: 1, lastReadAt: 50 });
    const incoming = bank({ recallCount: 8, lastRecallAt: 300, readCount: 1, lastReadAt: 900 });
    const merged = restored(existing, incoming);
    assert.equal(merged.recallCount, 8);
    assert.equal(merged.lastRecallAt, 500, "the later of the two moments stays");
    assert.equal(merged.readCount, 1, "an equal count does not move");
    assert.equal(merged.lastReadAt, 50, "an equal count keeps its own moment");
    // The other way round: the file knows less, the row keeps its own.
    assert.equal(restored(incoming, existing).recallCount, 8);
  });

  it("fills the sentence where there was none, and never rewrites the meanings or the day", () => {
    const existing = bank({ translations: ["brzeg"], createdAt: 1 });
    const incoming = bank({ translations: ["instytucja"], createdAt: 99, context: "The bank was steep." });
    const merged = restored(existing, incoming);
    assert.equal(merged.context, "The bank was steep.");
    assert.deepEqual(merged.translations, ["brzeg"]);
    assert.equal(merged.createdAt, 1);
    assert.equal(restored(bank({ context: "Mine." }), incoming).context, "Mine.");
  });

  it("hands the same row back when nothing rises - the same file twice writes nothing", () => {
    const existing = bank({ context: "Mine.", recallCount: 4, lastRecallAt: 10, readCount: 2, lastReadAt: 20 });
    assert.equal(restored(existing, bank({ context: "Other.", recallCount: 4, readCount: 1 })), existing);
    assert.equal(restored(existing, bank()), existing);
  });
});

describe("the learned mark (D224)", () => {
  /**
   * @param {Partial<import("../src/lib/store/phrase.js").Phrase>} [rest]
   * @returns {import("../src/lib/store/phrase.js").Phrase}
   */
  function bank(rest = {}) {
    const built = buildPhrase({ text: "bank", translations: ["brzeg"], langFrom: "en", langTo: "pl", id: "id-bank", now: 1 });
    assert.ok(built.ok);
    return { ...built.value, ...rest };
  }

  it("is a moment after the epoch, and nothing else - a copy edited by hand can hold anything", () => {
    assert.equal(isLearned(bank()), false);
    assert.equal(isLearned(bank({ learnedAt: 1000 })), true);
    for (const broken of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "1000", null, true]) {
      // @ts-expect-error - the point: a row from a hand-edited copy
      assert.equal(isLearned(bank({ learnedAt: broken })), false, String(broken));
    }
  });

  it("marks a row learned with one field and keeps everything else - the meanings, the sentence, the counts", () => {
    const row = bank({ context: "The bank was steep.", recallCount: 3, lastRecallAt: 10, readCount: 1, lastReadAt: 20 });
    const marked = learned(row, 5000);
    // The press is the moment of the learned state too (D357).
    assert.deepEqual(marked, { ...row, learnedAt: 5000, changed: { learned: 5000 } });
    assert.notEqual(marked, row, "a copy, not the row mutated");
    assert.equal(isLearned(marked), true);
  });

  it("hands the same row back when it is learned already - a second press is not a second learning", () => {
    const marked = bank({ learnedAt: 5000 });
    assert.equal(learned(marked, 9000), marked);
    assert.equal(marked.learnedAt, 5000);
  });

  it("takes the mark off, and nothing else, and hands the same row back when there was none", () => {
    const marked = bank({ learnedAt: 5000, recallCount: 3, context: "Mine." });
    assert.deepEqual(unlearned(marked), bank({ recallCount: 3, context: "Mine." }));
    assert.equal("learnedAt" in unlearned(marked), false);
    const plain = bank();
    assert.equal(unlearned(plain), plain);
    // The press stays on the row as the moment of the learned state (D357):
    // with the mark gone, nothing else would say when it was taken off.
    assert.deepEqual(unlearned(marked, 8000), bank({ recallCount: 3, context: "Mine.", changed: { learned: 8000 } }));
    assert.equal(unlearned(plain, 8000), plain);
  });

  it("comes off with a save of the phrase again - resaved brings the row back to learning with its history", () => {
    const marked = bank({ learnedAt: 5000, recallCount: 3, context: "Mine." });
    const saved = resaved(marked, bank({ translations: ["instytucja"] }));
    assert.equal("learnedAt" in saved, false);
    assert.equal(saved.recallCount, 3);
    assert.equal(saved.context, "Mine.");
    assert.deepEqual(saved.translations, ["instytucja"]);
  });

  it("is taken from a file only when the reader asks for what is newer on their other device (D311), and an undated file never takes it away", () => {
    const learningHere = bank();
    const marked = restored(learningHere, bank({ learnedAt: 7000 }), true);
    assert.equal(marked.learnedAt, 7000, "the file's moment is the mark's");
    assert.deepEqual(marked.changed, { learned: 7000 }, "and the moment of the learned state (D357)");
    assert.notEqual(marked, learningHere, "the row is written");
    assert.deepEqual(marked.translations, learningHere.translations, "the meanings are the row's own");
    // The same file again finds the phrase learned, and writes nothing.
    assert.equal(restored(marked, bank({ learnedAt: 7000 }), true), marked);
    // Asked or not, a file that does not say when the phrase was put back
    // to learning brings no learned phrase back to the pages, and the
    // device's own moment stays.
    const learnedHere = bank({ learnedAt: 5000 });
    assert.equal(restored(learnedHere, bank(), true), learnedHere);
    assert.equal(restored(learnedHere, bank({ learnedAt: 9000 }), true).learnedAt, 5000);
    // The counts rise beside the mark, as they always did.
    const both = restored(learningHere, bank({ learnedAt: 7000, recallCount: 4 }), true);
    assert.equal(both.learnedAt, 7000);
    assert.equal(both.recallCount, 4);
  });

  it("counts for the offer the phrases learned in the file and still being learned here", () => {
    const here = [bank(), { ...bank(), id: "id-river", phrase: "river", normalized: "river" }, { ...bank({ learnedAt: 5000 }), id: "id-shore", phrase: "shore", normalized: "shore" }];
    /** @param {string} text @param {number} [learnedAt] */
    const row = (text, learnedAt) => ({ text, translations: ["brzeg"], langFrom: "en", langTo: "pl", ...(learnedAt === undefined ? {} : { learnedAt }) });
    assert.deepEqual(
      newerPhrases(
        [
          // Learned there, learning here - by the store's own key: the pair and the normalized text.
          row("Bank,", 7000),
          // Named twice, marked once.
          row("bank", 7100),
          // Still being learned there too.
          row("river"),
          // Learned on both already.
          row("shore", 7000),
          // Not saved here: the import adds it as the file has it.
          row("meadow", 7000),
          // Another pair's phrase of the same spelling is another phrase.
          { ...row("river", 7000), langFrom: "de" },
        ],
        here,
        100_000,
      ),
      { learned: 1, relearned: 0, meanings: 0 },
    );
    assert.deepEqual(newerPhrases([], here, 100_000), { learned: 0, relearned: 0, meanings: 0 });
  });

  it("is the row's own against a file, in both directions - restored and the import's sentence never touch it", () => {
    const learnedHere = bank({ learnedAt: 5000 });
    assert.equal(isLearned(restored(learnedHere, bank({ recallCount: 9 }))), true, "a file cannot bring a learned phrase back");
    assert.equal(restored(learnedHere, bank({ recallCount: 9 })).learnedAt, 5000);
    const learningHere = bank();
    assert.equal(isLearned(restored(learningHere, bank({ learnedAt: 7000, recallCount: 9 }))), false, "a file cannot mark a phrase learned");
    assert.equal(restored(learningHere, bank({ learnedAt: 7000 })), learningHere, "nothing rises, nothing written");
    assert.equal(isLearned(withImportedSentence(learnedHere, bank({ context: "From the file." }))), true);
    assert.equal(isLearned(withImportedSentence(learningHere, bank({ context: "From the file.", learnedAt: 7000 }))), false);
  });

  it("is taken from a file or a copy only as a moment (withLearnedAt)", () => {
    assert.deepEqual(withLearnedAt(bank(), 5000), bank({ learnedAt: 5000 }));
    const plain = bank();
    for (const broken of [undefined, null, 0, -5, "5000", Number.NaN]) {
      assert.equal(withLearnedAt(plain, broken), plain, String(broken));
    }
  });

  it("splits a list into the phrases still being learned and the learned ones", () => {
    const rows = [bank({ id: "a" }), bank({ id: "b", learnedAt: 5000 }), bank({ id: "c" })];
    assert.deepEqual(learningOf(rows).map((one) => one.id), ["a", "c"]);
    assert.deepEqual(learnedOf(rows).map((one) => one.id), ["b"]);
  });
});

describe("the later change of a phrase wins (D357)", () => {
  const NOW = 100_000;

  /**
   * @param {Partial<import("../src/lib/store/phrase.js").Phrase>} [rest]
   * @returns {import("../src/lib/store/phrase.js").Phrase}
   */
  function bank(rest = {}) {
    const built = buildPhrase({ text: "bank", translations: ["brzeg"], langFrom: "en", langTo: "pl", id: "id-bank", now: 1 });
    assert.ok(built.ok);
    return { ...built.value, ...rest };
  }

  it("tells two versions apart by the spelling and by the meanings in their order", () => {
    assert.equal(sameMeanings(bank(), bank({ id: "other", createdAt: 9, context: "Mine." })), true);
    assert.equal(sameMeanings(bank(), bank({ phrase: "Bank" })), false);
    assert.equal(sameMeanings(bank(), bank({ translations: ["brzeg", "bank"] })), false);
    assert.equal(sameMeanings(bank({ translations: ["bank", "brzeg"] }), bank({ translations: ["brzeg", "bank"] })), false);
  });

  it("dates a save by what it changed: the meanings, the spelling, the learned mark it took off - and nothing when it changed nothing", () => {
    const existing = bank();
    const save = bank({ id: "id-save", changed: { meanings: 9000 } });
    assert.deepEqual(resaved(existing, { ...save, translations: ["instytucja"] }).changed, { meanings: 9000 });
    assert.deepEqual(resaved(existing, { ...save, phrase: "Bank" }).changed, { meanings: 9000 });
    // A press that says what the row says is no later decision.
    assert.equal("changed" in resaved(existing, save), false);
    assert.deepEqual(resaved(bank({ changed: { meanings: 2000 } }), save).changed, { meanings: 2000 });
    // A learned phrase saved again: the mark comes off at the save's moment.
    const marked = learned(bank(), 5000);
    assert.deepEqual(resaved(marked, save).changed, { learned: 9000 });
    assert.deepEqual(resaved(marked, { ...save, translations: ["instytucja"] }).changed, { meanings: 9000, learned: 9000 });
    // A row built without a moment - an import's - dates nothing.
    assert.equal("changed" in resaved(existing, bank({ translations: ["instytucja"] })), false);
  });

  it("keeps back-to-learning against a file that still holds the phrase as learned", () => {
    const back = unlearned(learned(bank(), 5000), 8000);
    assert.deepEqual(back.changed, { learned: 8000 });
    // The other device learned it before the return here, with a date or without.
    assert.equal(restored(back, bank({ learnedAt: 6000 }), true, NOW), back);
    assert.equal(restored(back, bank({ learnedAt: 6000, changed: { learned: 6000 } }), true, NOW), back);
    // Learned there after the return here: learned here again, with the file's moment.
    const again = restored(back, bank({ learnedAt: 9000, changed: { learned: 9000 } }), true, NOW);
    assert.equal(again.learnedAt, 9000);
    assert.deepEqual(again.changed, { learned: 9000 });
  });

  it("brings a phrase back to learning when the file put it back later than it was learned here - and only then", () => {
    const learnedHere = learned(bank({ recallCount: 3 }), 5000);
    const putBack = bank({ changed: { learned: 8000 } });
    const merged = restored(learnedHere, putBack, true, NOW);
    assert.equal(isLearned(merged), false);
    assert.equal("learnedAt" in merged, false);
    assert.deepEqual(merged.changed, { learned: 8000 });
    assert.equal(merged.recallCount, 3, "the row's history stays");
    // Put back there before it was learned here: the later decision is this device's.
    assert.equal(restored(learnedHere, bank({ changed: { learned: 4000 } }), true, NOW), learnedHere);
    // At the very same moment neither is the later one: each device keeps its own,
    // where "the file wins a tie" would have the two swap states at every import.
    assert.equal(restored(learnedHere, bank({ changed: { learned: 5000 } }), true, NOW), learnedHere);
    // A file that does not say when: it never changed the state, so it changes nothing.
    assert.equal(restored(learnedHere, bank(), true, NOW), learnedHere);
    // And nothing without the box.
    assert.equal(restored(learnedHere, putBack, false, NOW), learnedHere);
    assert.equal(restored(learnedHere, putBack), learnedHere);
  });

  it("takes the meanings and the spelling saved later in the file, with their moment, and nothing else of the file's row", () => {
    const existing = bank({ context: "Mine.", recallCount: 3, changed: { meanings: 2000 } });
    const incoming = bank({ id: "id-file", createdAt: 77, phrase: "Bank", translations: ["instytucja", "brzeg"], changed: { meanings: 6000 } });
    const merged = restored(existing, incoming, true, NOW);
    assert.deepEqual(merged, { ...existing, phrase: "Bank", translations: ["instytucja", "brzeg"], changed: { meanings: 6000 } });
    assert.notEqual(merged.translations, incoming.translations, "a copy of the list, not the file's");
    // The same file again writes nothing.
    assert.equal(restored(merged, incoming, true, NOW), merged);
    // Saved earlier there, at the same moment, or without a moment: the row's own stay.
    for (const changed of [{ meanings: 1000 }, { meanings: 2000 }, undefined]) {
      const older = bank({ translations: ["instytucja"], ...(changed === undefined ? {} : { changed }) });
      assert.equal(restored(existing, older, true, NOW), existing, JSON.stringify(changed));
    }
    // Without the box no file rewrites what a row says.
    assert.equal(restored(existing, incoming, false, NOW), existing);
    // A row never saved again here is older than any save there.
    assert.deepEqual(restored(bank(), incoming, true, NOW).translations, ["instytucja", "brzeg"]);
  });

  it("takes each part on its own: the meanings from the file, the learned state from here", () => {
    const here = learned(bank({ changed: { meanings: 2000 } }), 9000);
    const file = bank({ translations: ["instytucja"], changed: { meanings: 6000, learned: 7000 } });
    const merged = restored(here, file, true, NOW);
    assert.deepEqual(merged.translations, ["instytucja"]);
    assert.equal(merged.learnedAt, 9000, "learned here later than it was put back there");
    assert.deepEqual(merged.changed, { meanings: 6000, learned: 9000 });
  });

  it("holds a moment from a clock set ahead to this device's present", () => {
    const existing = bank({ changed: { meanings: 90_000 } });
    const ahead = bank({ translations: ["instytucja"], changed: { meanings: 10_000_000 } });
    const merged = restored(existing, ahead, true, NOW);
    assert.deepEqual(merged.translations, ["instytucja"]);
    assert.deepEqual(merged.changed, { meanings: NOW }, "written as changed now, never later");
    // What was saved here at this very moment is not older than a date held to it.
    const present = bank({ changed: { meanings: NOW } });
    assert.equal(restored(present, ahead, true, NOW), present);
  });

  it("leaves both devices saying the same after the file went each way", () => {
    // Device one corrected the meaning; device two learned the phrase later.
    const one = bank({ translations: ["instytucja"], changed: { meanings: 3000 } });
    const two = learned(bank(), 4000);
    const oneAfter = restored(one, two, true, NOW);
    const twoAfter = restored(two, one, true, NOW);
    assert.equal(sameMeanings(oneAfter, twoAfter), true);
    assert.equal(oneAfter.learnedAt, twoAfter.learnedAt);
    assert.deepEqual(oneAfter.changed, twoAfter.changed);
    assert.deepEqual(oneAfter.translations, ["instytucja"]);
    assert.equal(isLearned(oneAfter), true);
  });

  it("says for one phrase what the file decided later - the rule the offer and the write share", () => {
    const here = learned(bank({ changed: { meanings: 2000 } }), 5000);
    assert.deepEqual(newerInFile(here, bank({ changed: { learned: 8000 } }), NOW), { learned: true, meanings: false });
    assert.deepEqual(newerInFile(here, bank({ translations: ["instytucja"], changed: { meanings: 6000 } }), NOW), { learned: false, meanings: true });
    assert.deepEqual(newerInFile(here, bank({ learnedAt: 9000 }), NOW), { learned: false, meanings: false }, "learned on both: nothing differs");
    assert.deepEqual(newerInFile(here, bank(), NOW), { learned: false, meanings: false });
  });

  it("counts for the offer what the box would write, phrase by phrase", () => {
    const here = [
      bank(),
      { ...learned(bank(), 5000), id: "id-river", phrase: "river", normalized: "river" },
      { ...bank({ changed: { meanings: 2000 } }), id: "id-shore", phrase: "shore", normalized: "shore" },
      { ...bank({ changed: { meanings: 9000 } }), id: "id-meadow", phrase: "meadow", normalized: "meadow" },
    ];
    /**
     * @param {string} text
     * @param {{ translations?: string[], learnedAt?: number, changed?: Record<string, number> }} [rest]
     */
    const row = (text, rest = {}) => ({ text, translations: ["brzeg"], langFrom: "en", langTo: "pl", ...rest });
    assert.deepEqual(
      newerPhrases(
        [
          // Learned there, still being learned here.
          row("bank", { learnedAt: 7000, changed: { learned: 7000 } }),
          // Put back to learning there after it was learned here.
          row("river", { changed: { learned: 8000 } }),
          // Saved there later with another meaning - the file's row cleaned as the background builds it.
          row("Shore,", { translations: [" brzeg  morza ", "brzeg  morza"], changed: { meanings: 6000 } }),
          // Saved there earlier than here: this device's stays.
          row("meadow", { translations: ["polana"], changed: { meanings: 3000 } }),
          // Not here at all: the import adds it.
          row("hill", { changed: { meanings: 6000 } }),
        ],
        here,
        NOW,
      ),
      { learned: 1, relearned: 1, meanings: 1 },
    );
    // The same meanings in the file's own spelling are no change of meaning - only the spelling's.
    assert.deepEqual(
      newerPhrases([row("Shore", { changed: { meanings: 6000 } })], here, NOW),
      { learned: 0, relearned: 0, meanings: 1 },
    );
    assert.deepEqual(
      newerPhrases([row("shore", { changed: { meanings: 6000 } })], here, NOW),
      { learned: 0, relearned: 0, meanings: 0 },
    );
    // A row with no meaning in it is one the background refuses.
    assert.deepEqual(
      newerPhrases([row("shore", { translations: ["  "], changed: { meanings: 6000 } })], here, NOW),
      { learned: 0, relearned: 0, meanings: 0 },
    );
  });

  it("takes the moments from a file or a copy only as moments, and only a phrase's parts (withMoments)", () => {
    assert.deepEqual(withMoments(bank(), { meanings: 6000, learned: 7000 }), bank({ changed: { meanings: 6000, learned: 7000 } }));
    assert.deepEqual(withMoments(bank(), { meanings: 6000, title: 5, learned: "7000" }), bank({ changed: { meanings: 6000 } }));
    const plain = bank();
    for (const broken of [undefined, null, 5, "x", {}, { meanings: 0 }, { tags: 5 }]) {
      assert.equal(withMoments(plain, broken), plain, JSON.stringify(broken));
    }
  });
});
