/**
 * What a saved phrase is, and the rules about it that need no database to hold.
 *
 * Kept apart from `vocab.js` for the same reason the download layer is kept
 * apart from the model store: everything here is a value in and a value out, so
 * the rules that decide what gets written can be tested under `node --test`,
 * where there is no IndexedDB to open.
 */

import { collapseWhitespace, normalize, trimPhrase } from "../normalize.js";
import { ErrorCode, fail, ok } from "../protocol.js";
import { MAX_SENTENCE_LENGTH } from "../sentence.js";
import { PHRASE_PARTS, PhrasePart, asChanged, changedAt, heldToNow, learnedChangedAt, withChange } from "./changed.js";

/**
 * A phrase somebody kept.
 *
 * `phrase` is what is shown and exported, `normalized` is what is matched -
 * they are two forms of the same thing and both are stored, because deriving
 * one from the other at read time would tie every read to the version of
 * `normalize()` that happens to be in the package.
 *
 * `translations` is a list, and holds exactly one entry for everything this
 * milestone can produce. It is a list because a word has more than one meaning:
 * once the bubble translates in context (G2 in the docs), the meaning that fits
 * the sentence in front of the reader goes first and the ones kept earlier stay
 * behind it. Deciding that shape now costs one array literal; deciding it after
 * the first release costs a database migration.
 *
 * The four counts (D209) are what the reader did with the phrase after
 * keeping it, and they are all a row remembers of that: how many times its
 * bubble was opened (a press on an underline, or a fresh selection of a
 * phrase already kept), and how many times it occurred in the texts the
 * reader finished - a part of a book left through the Next button under its
 * text, an article marked as read - each with the time it last happened.
 * Never where: no page, no title, no text. A row from before D209 has none,
 * which reads as zero (`countsOf`).
 *
 * `context` is the sentence the phrase stood in when it was kept (D210): the
 * one the bubble had around the selection, as the page shows it - never its
 * translation, and never more than one sentence (`MAX_SENTENCE_LENGTH`). It
 * is the second half of a flashcard, and it is the one field here a reader
 * has to ask for: written only while the setting that asks for it is on,
 * which is off until they turn it on. A row keeps its first sentence - a
 * later save changes the meanings and leaves it alone (`resaved`) - and a
 * phrase kept from the phrases page or from a two-column file has none
 * until it is met in a sentence again: the next bubble opened over it with
 * the setting on fills the row (D216, `withSentence`), as a save would.
 * Absent otherwise, and absent on every row from before D210; the field
 * was reserved from M2 on and written by nobody until then (O2 in the docs).
 *
 * `learnedAt` is the moment the reader marked the phrase learned (D224).
 * Learned used to delete the row; now it sets this one field and the row
 * stays, with everything the reader put into it - the meanings, the
 * sentence, the counts - so that a file from another device cannot bring
 * the phrase back as new, and so that "what have I learned" is a list and
 * not a memory. A row with it is on the learned shelf of the phrases page
 * and nowhere else: not in the mirror, so not underlined and not "saved"
 * to the popup; not in either TSV file. Absent on a phrase still being
 * learned, and absent on every row from before D224. Saving the phrase
 * again from a bubble takes it off (`resaved`); the phrases page takes it
 * off by name (`unlearned`), and deletes the row for good only from that
 * shelf, on a second press.
 *
 * `changed` says when the reader last decided two things about the row
 * (D357, `changed.js`): what the phrase means and how it is written
 * (`meanings` - a save), and whether it is learned (`learned` - Learned,
 * back to learning, a save of a learned phrase). By these a backup carried
 * between the reader's own devices can tell which of two versions is the
 * later one. Only a decision of the reader's is dated: a row that came out
 * of a file has the file's moments or none, and a part without a moment is
 * older than any moment. Absent on every row from before D357.
 *
 * @typedef {object} Phrase
 * @property {string} id
 * @property {string} langFrom
 * @property {string} langTo
 * @property {string} phrase
 * @property {string} normalized
 * @property {string[]} translations at least one, most specific first
 * @property {number} createdAt epoch milliseconds
 * @property {string} [context] the sentence the phrase was kept from (D210), when one was
 * @property {string} [sourceUrl] reserved, written by nobody - see O3 in the docs
 * @property {number} [recallCount] bubble openings since the phrase was kept (D209)
 * @property {number} [lastRecallAt] epoch milliseconds of the last one
 * @property {number} [readCount] occurrences in the texts finished since then (D209)
 * @property {number} [lastReadAt] epoch milliseconds of the last text finished with it
 * @property {number} [learnedAt] epoch milliseconds of the reader marking it learned (D224); absent while it is being learned
 * @property {import("./changed.js").Changed} [changed] when the reader last changed the meanings and the learned state (D357)
 */

/**
 * What two versions of a phrase are compared by (D357): how it is written,
 * what it means, whether it is learned and when either was last decided. A
 * row of the store is one; so is a row of a file, once its text and its
 * meanings are cleaned the way a row's are.
 *
 * @typedef {Pick<Phrase, "phrase" | "translations" | "learnedAt" | "changed">} Version
 */

/**
 * What the reader did with a phrase, as one batch: how many bubble
 * openings and how many occurrences in finished texts to add.
 *
 * @typedef {{ recalled: number, read: number }} Counts
 */

/**
 * The same ceiling the translator facade puts on what it will translate. It is
 * therefore unreachable from the bubble - a selection this long never got a
 * translation to save. It is here so that a malformed message cannot write a
 * page into the vocabulary.
 */
export const MAX_PHRASE_LENGTH = 1000;

/**
 * The meanings, as they are stored: one line each, no blank ones, no
 * duplicates, in the order they were given. Whitespace is collapsed here rather
 * than at export time, because the TSV this ends up in has no escaping at all -
 * a tab or a newline in a translation would be a broken row in somebody's Anki
 * import, and the honest place to prevent that is before it is written.
 *
 * @param {string[]} translations
 * @returns {string[]}
 */
function cleanTranslations(translations) {
  /** @type {string[]} */
  const cleaned = [];
  for (const translation of translations) {
    const one = collapseWhitespace(translation);
    if (one.length > 0 && !cleaned.includes(one)) cleaned.push(one);
  }
  return cleaned;
}

/**
 * The sentence as it is stored, or nothing: one line with the whitespace
 * folded, for the reason the meanings are folded - the TSV it ends up in has
 * no escaping, and a newline in a sentence would be a broken row in Anki.
 * Longer than a sentence can be is not a sentence but a paragraph, and it
 * came over a message, so it is left out rather than written: the bubble
 * never offers one past the same ceiling, and the store keeps the promise
 * on its own side too.
 *
 * @param {string | undefined} context
 * @returns {string | undefined}
 */
export function cleanSentence(context) {
  if (typeof context !== "string") return undefined;
  const sentence = collapseWhitespace(context);
  if (sentence.length === 0 || sentence.length > MAX_SENTENCE_LENGTH) return undefined;
  return sentence;
}

/**
 * @param {object} input
 * @param {string} input.text as selected, or as it came out of an import
 * @param {string[]} input.translations what the reader is keeping it for
 * @param {string} input.langFrom
 * @param {string} input.langTo
 * @param {string} input.id
 * @param {number} input.now epoch milliseconds
 * @param {string} [input.context] the sentence the phrase stood in (D210), when
 *   the page had one and the setting asked for it - the caller answers for the
 *   setting, this only for the sentence's shape
 * @returns {import("../protocol.js").Result<Phrase>}
 */
export function buildPhrase({ text, translations, langFrom, langTo, id, now, context }) {
  if (text.length > MAX_PHRASE_LENGTH) return fail(ErrorCode.TOO_LONG);

  const phrase = trimPhrase(text);
  const normalized = normalize(text);
  const meanings = cleanTranslations(translations);
  // A selection of nothing but punctuation, or an edit box left empty. The
  // bubble offers to save neither, so getting here means a request nobody
  // should have sent.
  if (normalized.length === 0 || meanings.length === 0) return fail(ErrorCode.INTERNAL);

  /** @type {Phrase} */
  const built = { id, langFrom, langTo, phrase, normalized, translations: meanings, createdAt: now };
  const sentence = cleanSentence(context);
  if (sentence !== undefined) built.context = sentence;
  return ok(built);
}

/**
 * Whether a row carries a sentence (D210) - as a string with something in
 * it, which is the only way one is ever written; a copy edited by hand can
 * hold anything, and anything else reads as none.
 *
 * @param {Phrase} phrase
 * @returns {boolean}
 */
export function hasSentence(phrase) {
  return typeof phrase.context === "string" && phrase.context.length > 0;
}

/**
 * Saving a phrase that is already known.
 *
 * The row keeps its identity - same `id`, same `createdAt`, same reserved
 * fields, same counts - and takes the two things the reader just decided:
 * how the phrase is written and what it means. The key is not touched,
 * because the key is how this row was found.
 *
 * A learned row saved again is being learned again (D224): the mark comes
 * off, and the row comes back to the mirror and the list with its history
 * - the counts and the sentence it had - rather than as a phrase met for
 * the first time. A save is the reader's decision, and "I want this
 * underlined again" is what saving a phrase they had marked learned means.
 *
 * Saving replaces the meanings rather than adding to them, and that is the
 * whole rule: a save says "this phrase means exactly what the bubble is
 * showing". Adding a meaning is then adding a line in the bubble, not a second
 * kind of message.
 *
 * The sentence (D210) is the one thing a save does not replace: the row
 * keeps the sentence it was first kept from, because that is the meeting the
 * flashcard is about, and a phrase met again in another sentence is the same
 * phrase - the meanings may have been corrected, the card's example stays.
 * Only a row without one takes the sentence this save brings: a phrase kept
 * before the setting was on, or from the phrases page, gets its sentence the
 * first time it is saved from a bubble with the setting on.
 *
 * The save's moment is the incoming row's (D357, `changed.meanings` - the
 * background dates what it builds for a save): it becomes the moment of the
 * meanings when the save changed them or the spelling, and of the learned
 * state when the save took the mark off. A save that says what the row
 * already says dates nothing - a press that changed nothing must not beat
 * a change made on another device.
 *
 * @param {Phrase} existing
 * @param {Phrase} incoming
 * @returns {Phrase}
 */
export function resaved(existing, incoming) {
  const at = changedAt(incoming, PhrasePart.MEANINGS);
  /** @type {Phrase} */
  let next = { ...existing, phrase: incoming.phrase, translations: incoming.translations };
  if (!hasSentence(existing) && hasSentence(incoming)) next.context = incoming.context;
  if (!sameMeanings(existing, incoming)) next = withChange(next, PhrasePart.MEANINGS, at);
  delete next.learnedAt;
  if (isLearned(existing)) next = withChange(next, PhrasePart.LEARNED, at);
  return next;
}

/**
 * Whether two versions of a phrase say the same: written the same way, the
 * same meanings in the same order - the order is part of what a save says,
 * the meaning that fits best goes first.
 *
 * @param {Pick<Phrase, "phrase" | "translations">} one
 * @param {Pick<Phrase, "phrase" | "translations">} other
 * @returns {boolean}
 */
export function sameMeanings(one, other) {
  return (
    one.phrase === other.phrase &&
    one.translations.length === other.translations.length &&
    one.translations.every((meaning, at) => meaning === other.translations[at])
  );
}

/**
 * Whether the reader marked the row learned (D224): a moment in it, which
 * is the only way one is ever written. A copy edited by hand can hold
 * anything there, and anything else reads as still being learned - the
 * state that costs the reader nothing they cannot undo with one press.
 *
 * @param {{ learnedAt?: number }} phrase
 * @returns {boolean}
 */
export function isLearned(phrase) {
  return isMoment(phrase.learnedAt);
}

/**
 * @param {unknown} value
 * @returns {value is number} a finite moment after the epoch
 */
function isMoment(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * The row marked learned (D224): one field set, everything else as it was
 * - the meanings, the sentence, the counts stay, because they are what the
 * learned shelf is for. A row already learned is the same object back, so
 * the store can tell there is nothing to write - and the day it was first
 * marked stands: a second press is not a second learning. The press is the
 * moment of the learned state (D357).
 *
 * @param {Phrase} phrase
 * @param {number} now epoch milliseconds
 * @returns {Phrase}
 */
export function learned(phrase, now) {
  if (isLearned(phrase)) return phrase;
  return withChange({ ...phrase, learnedAt: now }, PhrasePart.LEARNED, now);
}

/**
 * The row back to being learned (D224): the mark taken off, nothing else
 * touched. The same object back for a row that was not learned, the
 * store's rule for a write that would change nothing. The press is kept as
 * the moment of the learned state (D357): with the mark gone, nothing else
 * on the row would say that "being learned" is the later decision, and the
 * next file from a device that still holds the phrase as learned would
 * mark it again.
 *
 * @param {Phrase} phrase
 * @param {number} [now] epoch milliseconds of the press
 * @returns {Phrase}
 */
export function unlearned(phrase, now) {
  if (!isLearned(phrase)) return phrase;
  /** @type {Phrase} */
  const next = { ...phrase };
  delete next.learnedAt;
  return withChange(next, PhrasePart.LEARNED, now);
}

/**
 * A row built from a file or a copy, with the learned mark it carried
 * (D224) - taken only when it is a moment, the rule every restored field
 * follows: a broken mark must not cost the phrase, and must not make a
 * learned one of it either. Nothing when the row carried none.
 *
 * @param {Phrase} phrase as `buildPhrase` made it
 * @param {unknown} at what the file or the copy had under `learnedAt`
 * @returns {Phrase}
 */
export function withLearnedAt(phrase, at) {
  return isMoment(at) ? { ...phrase, learnedAt: at } : phrase;
}

/**
 * A row built from a file or a copy, with the moments of its changes as it
 * carried them (D357) - the parts a phrase has, each only when it is a
 * moment (`asChanged`). A row from a file is never dated "now": the file
 * says when the reader decided, or it says nothing.
 *
 * @param {Phrase} phrase as `buildPhrase` made it
 * @param {unknown} changed what the file or the copy had under `changed`
 * @returns {Phrase}
 */
export function withMoments(phrase, changed) {
  const moments = asChanged(changed, PHRASE_PARTS);
  return moments === undefined ? phrase : { ...phrase, changed: moments };
}

/**
 * The rows still being learned (D224): what the mirror is built from, what
 * the TSV files carry, what the phrases page lists first. One filter in
 * one place, so no reader of the store can forget it.
 *
 * @template {Phrase} T
 * @param {T[]} phrases
 * @returns {T[]}
 */
export function learningOf(phrases) {
  return phrases.filter((phrase) => !isLearned(phrase));
}

/**
 * The rows the reader marked learned (D224): the phrases page's second
 * shelf, and nothing else's.
 *
 * @template {Phrase} T
 * @param {T[]} phrases
 * @returns {T[]}
 */
export function learnedOf(phrases) {
  return phrases.filter(isLearned);
}

/**
 * A saved row met again in a sentence (D216): the bubble over it opened
 * with a sentence around the phrase, and the row has none - kept before
 * the setting was on, from the phrases page, or from a two-column file.
 * The sentence fills the row the way a save's does (`resaved`) and nothing
 * else moves; a row with a sentence keeps it, the first sentence staying
 * as it does everywhere. The sentence came over a message and takes the
 * shape rule on the way in (`cleanSentence`): nothing, or a paragraph past
 * the ceiling, fills nothing. The same object back when there is nothing
 * to take, so the store can tell there is nothing to write.
 *
 * @param {Phrase} existing
 * @param {string | undefined} sentence as the page had it
 * @returns {Phrase}
 */
export function withSentence(existing, sentence) {
  if (hasSentence(existing)) return existing;
  const cleaned = cleanSentence(sentence);
  if (cleaned === undefined) return existing;
  return { ...existing, context: cleaned };
}

/**
 * A saved row met by an import (D212): the file's sentence fills a row that
 * has none, and nothing else moves - the row's meanings are this reader's
 * decision, the file is somebody's past (`putMissingPhrases`' rule), and
 * the first sentence stays as it does on a re-save above. The same rule as
 * a bubble's (`withSentence`), told with a row: the same object back when
 * there is nothing to take, so the store can tell there is nothing to
 * write.
 *
 * @param {Phrase} existing
 * @param {Phrase} incoming as the file's row was built
 * @returns {Phrase}
 */
export function withImportedSentence(existing, incoming) {
  return hasSentence(incoming) ? withSentence(existing, incoming.context) : existing;
}

/**
 * The later of two moments, when either is one.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {number | undefined}
 */
function laterOf(a, b) {
  /** @type {number[]} */
  const moments = [];
  for (const one of [a, b]) if (typeof one === "number" && Number.isFinite(one)) moments.push(one);
  return moments.length === 0 ? undefined : Math.max(...moments);
}

/**
 * A row built from the backup of everything (D213), with the counts the
 * file kept for it: the two tallies and their moments, each taken only
 * when it is what it says it is - a broken count must not cost the phrase.
 * A count of zero is not written, the store's own rule for a row nobody
 * checked.
 *
 * @param {Phrase} phrase as `buildPhrase` made it
 * @param {{ recallCount?: number, lastRecallAt?: number, readCount?: number, lastReadAt?: number }} counts
 * @returns {Phrase}
 */
export function withRestoredCounts(phrase, counts) {
  /** @type {Phrase} */
  const next = { ...phrase };
  if (isCount(counts.recallCount) && counts.recallCount > 0) {
    next.recallCount = counts.recallCount;
    const at = laterOf(counts.lastRecallAt, undefined);
    if (at !== undefined) next.lastRecallAt = at;
  }
  if (isCount(counts.readCount) && counts.readCount > 0) {
    next.readCount = counts.readCount;
    const at = laterOf(counts.lastReadAt, undefined);
    if (at !== undefined) next.lastReadAt = at;
  }
  return next;
}

/**
 * What a file's version of a phrase says later than the one here (D357),
 * part by part: the learned state where the two differ and the file's was
 * decided later, the meanings and the spelling where they differ and the
 * file's save is the later one. A moment the file dates ahead of this
 * device's clock is held to the present (`heldToNow`). A part without a
 * moment was never changed and is older than any moment - so a file from
 * before the moments can still mark a phrase learned (the mark is a moment
 * itself) and can do nothing else, which is what it could do before.
 *
 * One rule for the offer and for the write: the page counts with it what
 * the box would change, the store changes it.
 *
 * @param {Version} existing
 * @param {Version} incoming
 * @param {number} now this device's clock
 * @returns {{ learned: boolean, meanings: boolean }}
 */
export function newerInFile(existing, incoming, now) {
  return {
    learned:
      isLearned(incoming) !== isLearned(existing) &&
      heldToNow(learnedChangedAt(incoming), now) > learnedChangedAt(existing),
    meanings:
      !sameMeanings(existing, incoming) &&
      heldToNow(changedAt(incoming, PhrasePart.MEANINGS), now) > changedAt(existing, PhrasePart.MEANINGS),
  };
}

/**
 * A saved row met by the backup of everything (D213): what the file knows
 * and the row does not is taken - the sentence where there was none (the
 * TSV import's rule, D212), and of each count the greater, with the later
 * of the two moments. What the row says stays - its meanings, its spelling,
 * the day it was kept, whether the reader marked it learned (D224) - unless
 * the reader asks for more: with `takeNewer` - the import's box for what is
 * newer on another device of their own (D311, D357) - the row takes the
 * file's learned state and the file's meanings and spelling, each where the
 * file's was decided later than the one here (`newerInFile`), and with it
 * the file's moment. So a phrase marked learned there is learned here, one
 * put back to learning there later than it was learned here is underlined
 * here again, and a meaning corrected there is corrected here. Without the
 * box no file changes what a row says or whether it is learned. The counts
 * never go lower: the backup was made somewhere the reader read as well,
 * not instead. The same object back when nothing rises, so the store can
 * tell there is nothing to write.
 *
 * @param {Phrase} existing
 * @param {Phrase} incoming as the file's row was built
 * @param {boolean} [takeNewer] whether what the file decided later is taken; not by default
 * @param {number} [now] this device's clock, which a moment from the file is held to; none holds nothing
 * @returns {Phrase}
 */
export function restored(existing, incoming, takeNewer = false, now = Number.POSITIVE_INFINITY) {
  let next = withImportedSentence(existing, incoming);
  const mine = countsOf(existing);
  const theirs = countsOf(incoming);
  const own = () => (next === existing ? (next = { ...existing }) : next);
  const newer = takeNewer ? newerInFile(existing, incoming, now) : { learned: false, meanings: false };
  if (newer.learned) {
    const row = own();
    if (isLearned(incoming)) row.learnedAt = incoming.learnedAt;
    else delete row.learnedAt;
    next = withChange(row, PhrasePart.LEARNED, heldToNow(learnedChangedAt(incoming), now));
  }
  if (newer.meanings) {
    const row = own();
    row.phrase = incoming.phrase;
    row.translations = [...incoming.translations];
    next = withChange(row, PhrasePart.MEANINGS, heldToNow(changedAt(incoming, PhrasePart.MEANINGS), now));
  }
  if (theirs.recalls > mine.recalls) {
    const row = own();
    row.recallCount = theirs.recalls;
    const at = laterOf(existing.lastRecallAt, incoming.lastRecallAt);
    if (at !== undefined) row.lastRecallAt = at;
  }
  if (theirs.reads > mine.reads) {
    const row = own();
    row.readCount = theirs.reads;
    const at = laterOf(existing.lastReadAt, incoming.lastReadAt);
    if (at !== undefined) row.lastReadAt = at;
  }
  return next;
}

/**
 * @param {unknown} value
 * @returns {value is number} a whole, non-negative number - what a count is
 */
export function isCount(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * The counts as a row carries them, absent ones read as zero: every row
 * kept before D209 has none, and nothing is rewritten to give it any.
 *
 * @param {Phrase} phrase
 * @returns {{ recalls: number, reads: number }}
 */
export function countsOf(phrase) {
  return {
    recalls: isCount(phrase.recallCount) ? phrase.recallCount : 0,
    reads: isCount(phrase.readCount) ? phrase.readCount : 0,
  };
}

/**
 * A row with a batch of counts added (D209). Only the four count fields
 * move; a batch that adds nothing gives the row back untouched - the same
 * object, so a store can tell there is nothing to write. A time is stamped
 * only for the count that grew: the last bubble opening and the last
 * finished text are two different moments.
 *
 * Counts that are not whole positive numbers add nothing rather than
 * poisoning the row - the batch came over a message, and a row with `NaN`
 * in it would sort nowhere and show nothing.
 *
 * @param {Phrase} phrase
 * @param {Counts} counts
 * @param {number} now epoch milliseconds
 * @returns {Phrase}
 */
export function counted(phrase, counts, now) {
  const recalled = isCount(counts.recalled) ? counts.recalled : 0;
  const read = isCount(counts.read) ? counts.read : 0;
  if (recalled === 0 && read === 0) return phrase;

  const { recalls, reads } = countsOf(phrase);
  /** @type {Phrase} */
  const next = { ...phrase };
  if (recalled > 0) {
    next.recallCount = recalls + recalled;
    next.lastRecallAt = now;
  }
  if (read > 0) {
    next.readCount = reads + read;
    next.lastReadAt = now;
  }
  return next;
}

/**
 * Which of a copy's phrases would write anything here (D365): the ones this
 * device does not have, and the ones that would change a row it has - by the
 * very steps the background takes with each (`restored`). What another
 * device of the reader's sent is mostly what is here already, and that is
 * neither news nor worth a message of five thousand rows.
 *
 * `counted` are the rows here that would take a higher count or a sentence
 * they lack, and nothing `newerPhrases` counts.
 *
 * @template {{ text: string, translations: string[], langFrom: string, langTo: string, createdAt?: number, context?: string, recallCount?: number, lastRecallAt?: number, readCount?: number, lastReadAt?: number, learnedAt?: number, changed?: import("./changed.js").Changed }} R
 * @param {R[]} rows the copy's
 * @param {Phrase[]} phrases every phrase here, every pair
 * @param {boolean} takeNewer whether what the copy decided later is taken
 * @param {number} now this device's clock
 * @returns {{ added: R[], raised: R[], counted: number }}
 */
export function phrasesToTake(rows, phrases, takeNewer, now) {
  /** @type {Map<string, Phrase>} */
  const here = new Map();
  for (const phrase of phrases) here.set(`${phrase.langFrom}\t${phrase.langTo}\t${phrase.normalized}`, phrase);
  /** @type {R[]} */
  const added = [];
  /** @type {R[]} */
  const raised = [];
  let counted = 0;
  for (const row of rows) {
    const built = buildPhrase({ ...row, id: "", now: row.createdAt ?? now });
    if (!built.ok) continue;
    const incoming = withMoments(withLearnedAt(withRestoredCounts(built.value, row), row.learnedAt), row.changed);
    const key = `${incoming.langFrom}\t${incoming.langTo}\t${incoming.normalized}`;
    const existing = here.get(key);
    if (existing === undefined) {
      added.push(row);
      here.set(key, incoming);
      continue;
    }
    const next = restored(existing, incoming, takeNewer, now);
    if (next === existing) continue;
    raised.push(row);
    here.set(key, next);
    if (isLearned(next) === isLearned(existing) && sameMeanings(next, existing)) counted += 1;
  }
  return { added, raised, counted };
}

/**
 * What a backup's phrases would change in the ones already here (D311,
 * D357) - what the import's box would write, counted for the offer before
 * anything is written: how many the file holds as learned while this
 * device is still learning them, how many it put back to learning after
 * they were learned here, and how many have meanings or a spelling saved
 * later there. A phrase is found the way the store finds it - its pair and
 * its normalized text - and the file's row is cleaned the way the
 * background builds it, so the count is the count of the writes
 * (`newerInFile` is the store's rule too).
 *
 * @param {{ text: string, translations: string[], langFrom: string, langTo: string, learnedAt?: number, changed?: import("./changed.js").Changed }[]} rows the file's
 * @param {Phrase[]} phrases every phrase here, every pair
 * @param {number} now this device's clock
 * @returns {{ learned: number, relearned: number, meanings: number }}
 */
export function newerPhrases(rows, phrases, now) {
  /** @type {Map<string, Phrase>} */
  const here = new Map();
  for (const phrase of phrases) here.set(`${phrase.langFrom}\t${phrase.langTo}\t${phrase.normalized}`, phrase);
  const counts = { learned: 0, relearned: 0, meanings: 0 };
  for (const row of rows) {
    const key = `${row.langFrom}\t${row.langTo}\t${normalize(row.text)}`;
    const existing = here.get(key);
    if (existing === undefined) continue;
    // Once per phrase: a file naming one twice changes it once.
    here.delete(key);
    const translations = cleanTranslations(row.translations);
    // A row with no meaning in it is one the background refuses.
    if (translations.length === 0) continue;
    /** @type {Version} */
    const incoming = { phrase: trimPhrase(row.text), translations };
    if (isMoment(row.learnedAt)) incoming.learnedAt = row.learnedAt;
    const moments = asChanged(row.changed, PHRASE_PARTS);
    if (moments !== undefined) incoming.changed = moments;
    const newer = newerInFile(existing, incoming, now);
    if (newer.learned) counts[isLearned(incoming) ? "learned" : "relearned"] += 1;
    if (newer.meanings) counts.meanings += 1;
  }
  return counts;
}
