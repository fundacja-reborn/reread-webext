/**
 * Reading the article aloud, on the reader page (D87).
 *
 * The rules about where an utterance begins and ends are next door, without a
 * DOM (`lib/reader/speech.js`); this is the half that has one. It does four
 * things and nothing else:
 *
 *   - joins the article's text nodes into the one string those rules work on,
 *     and keeps the arithmetic to get back out of it (`joinPieces`, `locate` -
 *     the matcher's own, so a character always means the same node here as it
 *     does under an underline);
 *   - speaks the chunks one after another, keeping the place - and keeps the
 *     engine one sentence ahead of itself, because a sentence handed over only
 *     when the previous one has ended is a sentence the engine has had no time
 *     to prepare (`queue`);
 *   - paints the sentence being spoken and the word inside it, through the
 *     highlight registry - no node of the article is touched, exactly as with
 *     underlines and the reader's own selection;
 *   - keeps what is being spoken on the screen.
 *
 * **Only in the reader.** Reading a page aloud means walking all of its text
 * and painting over it, and on somebody else's page that is not ours to do -
 * the reader's article is our own markup, built here from the allowed list.
 *
 * **Pause is a cancel, not `speechSynthesis.pause()`.** Pausing is the one part
 * of this API platforms disagree about: Android's engine has no pause of its
 * own, and browsers on top of it have variously answered `pause()` by ignoring
 * it, by reporting a pause that never happened, and by dying at the next
 * `speak()`. Cancelling and starting again from the word last heard behaves the
 * same everywhere, and the place is kept in this module rather than in the
 * engine. What it costs is repeating one word, which nobody notices, and on a
 * device that sends no `boundary` events at all it repeats one sentence.
 *
 * **The queue is shared with the bubble** (D83, `lib/tts.js`): `cancel()`
 * flushes everything, so a phrase spoken from a bubble stops the article. That
 * reads as a pause here - the place is kept, the bar says Play - and starting
 * the article stops the bubble's voice the same way. One page, one voice.
 *
 * **The end of the text on screen is not always the end of the reading**
 * (D274). A long book is rendered one stretch at a time - a division that is
 * this extension's own and is said nowhere (D270) - so a voice that fell
 * silent at the end of a stretch fell silent in the middle of a chapter, for
 * a reason the listener was never told. When the voice comes to the end of
 * the text it asks the page (`onFinished`); a page that has more of the same
 * document brings it and says so (`carryOnReading`), and the voice reads on
 * from the first sentence standing there. In between the reading *waits*
 * (`carry`): the bar stays where it is, with Pause still under the thumb, and
 * a pause, a stop or another document arriving in that gap is obeyed - the
 * reading that carries on is never louder than the hand that stopped it.
 */

import { supported, unregister } from "../content/highlighter.js";
import { prosePieces } from "../content/scan.js";
import { NOTE_MARK } from "../lib/book/notes.js";
import { joinPieces, locate } from "../lib/matcher/spans.js";
import { chunkText, spokenPieces, wordSpan, wordsOf } from "../lib/reader/speech.js";
import {
  canSpeak,
  offlineAvailable,
  offlineVoice,
  shareVoice,
  speechSupported,
  stop as stopPhrase,
} from "../lib/tts.js";

/** Must be the names in `reader.css`. */
const SENTENCE = "reread-speaking";
const WORD = "reread-speaking-word";

/**
 * Where in the window the spoken line is kept, as fractions of its height. A
 * line already inside the band is left exactly where it is - scrolling on
 * every word would make an e-ink panel flash its way through the article - and
 * one outside it lands at `land`, with the paragraph it belongs to still above
 * it and room below for the sentences coming. The floor is well clear of the
 * bar at the bottom of the screen, which is at most a couple of rows tall.
 */
const BAND = Object.freeze({ top: 0.12, bottom: 0.75, land: 0.3 });

/**
 * What the reader page hands in once, at startup.
 *
 * @typedef {object} ReadingHooks
 * @property {() => Element | null} article what to read - asked each time,
 *   because the element is the same one from article to article and only its
 *   contents change
 * @property {() => number} fold how many pixels of the window's top the page's
 *   stuck chrome covers (D93) - asked at each measurement, because an open
 *   panel makes it taller. Text above this line is paper under the bar, not
 *   text anybody can see
 * @property {(range: Range, kind: "sentence" | "word") => boolean} [reveal]
 *   the reader page's own way of bringing a sentence, or the word being
 *   spoken, onto the screen (D233): read by pages, a sentence off the page
 *   is reached by turning to its page, not by scrolling to a band, one with
 *   a line on the page is left where it stands, and a word never turns the
 *   page back - the words before the page's head belong to a sentence read
 *   from its start - true when the page took it, false when the band below
 *   should
 * @property {(state: ReadingState) => void} onChange the bar's whole job
 * @property {() => void} onFail the engine refused, and the reader has to be
 *   told in words - a silent bar disappearing says nothing
 * @property {() => void} onNoVoice the device lists voices, but none reads
 *   the article's language offline (D155, `lib/tts.js`): nothing was started,
 *   and the reader is told why in the same words as `onFail`
 * @property {() => boolean} [onFinished] the voice has come to the end of the
 *   text on screen (D274). True when the page has more of the same document
 *   and is bringing it: the reading then waits, its bar standing, until the
 *   page answers through `carryOnReading`. False, or no hook at all, and the
 *   reading is over - which is every article's answer, and a book's last
 *   stretch's
 *
 * @typedef {"off" | "playing" | "paused"} ReadingState
 *
 * @typedef {object} ReadingVoice
 * @property {string} lang BCP-47, the language the article is in
 * @property {string | undefined} voiceURI the voice chosen for that language
 * @property {number} rate the engine's factor (1 = the voice's normal speed)
 *
 * @typedef {{
 *   parts: import("../content/scan.js").BlockPart[],
 *   spans: import("../lib/matcher/spans.js").Span[],
 *   text: string,
 *   chunks: import("../lib/reader/speech.js").Chunk[],
 * }} Plan
 */

/** @type {ReadingHooks | null} */
let hooks = null;

/**
 * The article as one string, with the way back to its nodes. Built on the
 * first press and thrown away when another article is rendered: it is a map of
 * text nodes, and the nodes of the article that has gone are gone with it.
 *
 * @type {Plan | null}
 */
let plan = null;

/** Which chunk is being spoken. */
let at = 0;
/** Where inside that chunk the utterance in flight began. */
let within = 0;
/** Where inside it the voice has got to - the resume point (see the header). */
let spoken = 0;

/**
 * What has been handed to the engine and has not finished yet, in the order it
 * will be spoken. The head is what is being said; behind it stands the next
 * sentence, already given away.
 *
 * **That is the point of this array** (reported from a Boox Page, and from a
 * Pixel under fast skipping): a sentence handed over only once the previous one
 * has ended leaves the engine with nothing prepared, and on Android the silence
 * that opens there ran to tens of seconds. The queue behind `speechSynthesis`
 * exists exactly so that this does not happen - an engine given the next
 * sentence while it is still speaking the current one joins them itself. This
 * module now uses it as intended and stops treating `end` as the cue to think
 * about what comes next.
 *
 * Ours and only ours: every handler looks itself up here before answering, so
 * the events a cancelled utterance still fires cannot move a reading that has
 * gone somewhere else.
 *
 * @typedef {{ utterance: SpeechSynthesisUtterance, sentence: number, from: number }} Handed
 * @type {Handed[]}
 */
let queue = [];

/** How many sentences the engine may hold: the one being said, and the next. */
const DEPTH = 2;

/**
 * The top-up waiting out the engine's own `end` event before it hands over
 * another sentence (see `onEnd`). Null whenever nothing is waiting - and
 * cleared by `hush`, so a pause landing in that sliver of a moment really
 * pauses.
 *
 * @type {number | null}
 */
let pending = null;

/** @type {ReadingState} */
let state = "off";

/**
 * Set while the reading waits for the page to bring the next stretch of the
 * document (D274), and null at every other moment: what the reading does once
 * that text stands - reads on, or waits at its first sentence because pause
 * was pressed in the gap. `state` says the same thing all along, so the bar
 * never learns that there was a gap; what `carry` adds is that there is no
 * text to speak from yet, which every road into the engine asks first.
 *
 * @type {"playing" | "paused" | null}
 */
let carry = null;

/** @type {ReadingVoice} */
let voice = { lang: "en", voiceURI: undefined, rate: 1 };

/** The two marks, kept rather than rebuilt: one repaint per word is enough. */
/** @type {Highlight | null} */
let sentenceMark = null;
/** @type {Highlight | null} */
let wordMark = null;

/**
 * @param {ReadingHooks} options
 */
export function configureReading(options) {
  hooks = options;
  // The bubble's speaker shares this page's queue and only appends to it, so
  // it asks the article to stand aside before it speaks (`shareVoice`). What
  // standing aside means here is a pause: the place is kept, the bar says
  // Resume, and a word looked up in the middle of a chapter costs one press to
  // get back from.
  shareVoice(pauseReading);
}

/**
 * The language, the voice and the speed, from the settings. Applied to the
 * utterance in flight by starting the current sentence again: a rate cannot be
 * changed once an utterance is speaking, and a change nobody hears until the
 * next paragraph reads as a control that does not work.
 *
 * @param {ReadingVoice} next
 */
export function readingVoice(next) {
  const moved =
    next.lang !== voice.lang || next.voiceURI !== voice.voiceURI || next.rate !== voice.rate;
  voice = next;
  // Nothing is being said while the reading waits for its next text (D274):
  // the new voice is simply the one that text will be read in.
  if (moved && state === "playing" && carry === null) {
    within = spoken;
    hush();
    speakHere();
  }
}

/** @returns {ReadingState} */
export function readingState() {
  return state;
}

/**
 * The article on screen is a different one now, or there is none. Everything
 * about the old one goes, silently: this is not somebody pressing stop.
 *
 * One render is not the end of the reading (D274): the one the voice itself
 * asked for by reading a stretch of a long book to its end. The page says so
 * (`carrying`), and while the reading is indeed waiting the map of the text
 * that has gone is all that goes - the state, and the bar with it, stand
 * until `carryOnReading`. Said of any other render the word changes nothing:
 * a reading that is not waiting ends here as it always did.
 *
 * @param {boolean} [carrying] the text being rendered is the one the reading
 *   waits for
 */
export function forgetReading(carrying = false) {
  if (!(carrying && carry !== null)) stopReading();
  plan = null;
}

/**
 * The page's answer to `onFinished` (D274): the next stretch of the document
 * stands on the screen, laid out and landed on - or it could not be brought.
 * The reading carries on from the first sentence standing under the fold,
 * which over a text just opened is its first sentence (and never the book's
 * title: past a book's beginning the head is not shown, and what is not
 * shown measures as nothing). Paused in the gap, it takes its place there
 * and stays paused - pressing pause is not asking to be read to later.
 *
 * Nothing at all unless the reading is waiting: a stop, or another document,
 * in the gap has already had the last word.
 *
 * @param {boolean} ready whether the text the reading waited for is on screen
 */
export function carryOnReading(ready) {
  if (carry === null) return;
  const wanted = carry;
  carry = null;
  if (!ready || !canSpeak()) {
    stopReading();
    return;
  }
  if (!buildPlan()) {
    // A stretch without a word in it - pictures and nothing else - is not
    // the end of the book: the page is asked for what follows it.
    finishReading();
    return;
  }
  at = firstVisibleChunk();
  within = firstVisibleOffset(at);
  spoken = within;
  if (wanted === "playing") {
    speakHere();
    return;
  }
  state = "paused";
  markSentence();
  announce();
}

/**
 * Press: start, pause, or carry on. One button, because at any moment there is
 * exactly one thing pressing it can sensibly mean.
 */
export function toggleReading() {
  if (state === "playing") pauseReading();
  else if (state === "paused") resumeReading();
  else startReading();
}

/**
 * Play, pressed on a paused reading. While the reading waits for its next
 * text (D274) there is nothing to speak from yet: the press only takes the
 * pause back, and the text reads on when it arrives.
 */
function resumeReading() {
  if (carry === null) {
    speakHere();
    return;
  }
  carry = "playing";
  state = "playing";
  announce();
}

/**
 * Reading starts at the first sentence still on the screen, not at the top of
 * the article: pressed at the beginning those are the same thing, and pressed
 * half way down the article they are not - somebody who read this far means
 * "go on from here", and making them scroll back up to be read to would be the
 * feature arguing with the reading.
 */
export function startReading() {
  if (!canSpeak() || !buildPlan()) return;
  // One page, one voice: whatever the bubble is saying about a phrase, the
  // article is the bigger statement and takes the queue (D83) - and a reading
  // already under way is replaced rather than queued behind, so that starting
  // twice can never come out as two voices.
  stopPhrase();
  hush();
  at = firstVisibleChunk();
  within = firstVisibleOffset(at);
  speakHere();
}

/**
 * Where inside the first sentence the reading begins: at its first word
 * standing under the fold. A sentence cut by the fold - the page's head,
 * read by pages (D233), or the stuck bar - is read from what can be seen,
 * not from a start the reader cannot see: a page opening in the middle of a
 * sentence began with the sentence's first words on the page before
 * (Michał's smoke, 2026-09-17). Zero for a sentence wholly under the fold,
 * and for one with nothing to measure. The resume point's own road
 * (`within`), so the marks and the boundaries count from the same place.
 *
 * A word stands under the fold when the middle of its box does. Not its
 * top edge: read by pages the first line's glyph box is put exactly on the
 * fold, and a scroll rounded to the device's pixels can leave it a fraction
 * above, while the line before it stands a whole line higher - the middle
 * tells the two apart with room to spare.
 *
 * @param {number} index
 * @returns {number} the offset inside the sentence
 */
function firstVisibleOffset(index) {
  const chunk = plan?.chunks[index];
  if (plan === null || chunk === undefined) return 0;
  const fold = hooks?.fold() ?? 0;
  const whole = rectOf(index);
  if (whole === null || whole.top >= fold) return 0;
  for (const word of wordsOf(plan.text, chunk.start, chunk.end)) {
    const box = rangeOf(word.start, word.end)?.getBoundingClientRect();
    if (box !== undefined && box.height > 0 && box.top + box.height / 2 >= fold) {
      return word.start - chunk.start;
    }
  }
  return 0;
}

/** The place is kept, the voice stops. See the header for why this cancels. */
export function pauseReading() {
  if (state !== "playing") return;
  within = spoken;
  hush();
  // In the gap between two stretches (D274) the pause is kept for the text
  // on its way: it arrives paused.
  if (carry !== null) carry = "paused";
  state = "paused";
  announce();
}

/** Reading is over: no place kept, no marks left, the bar goes. */
export function stopReading() {
  if (state === "off") return;
  hush();
  clearMarks();
  at = 0;
  within = 0;
  spoken = 0;
  // A reading that was waiting for its next text (D274) waits no more.
  carry = null;
  state = "off";
  announce();
}

/**
 * The voice has come to the end of the text on screen - it read the last
 * sentence, or a skip stepped past it. The page is asked whether that is the
 * end of the document (`onFinished`, D274). Over an article it is, and the
 * reading is over exactly as before. Over a long book it may be the end of a
 * stretch only: then nothing the reader can see changes - the state stands,
 * playing or paused as it was, and the bar with it - and the reading waits
 * for `carryOnReading`.
 *
 * `carry` is set before the page is asked, so whatever the page does in
 * answering finds the reading already waiting; a page that stopped the
 * reading from inside its answer has cleared it again, and is believed.
 */
function finishReading() {
  // A start that found nothing to say was never a reading to carry on.
  if (state === "off") return;
  const wanted = state === "paused" ? "paused" : "playing";
  hush();
  clearMarks();
  at = 0;
  within = 0;
  spoken = 0;
  carry = wanted;
  if (hooks?.onFinished?.() === true && carry !== null) return;
  stopReading();
}

/**
 * A sentence back or a sentence on - the one move a reader learning a language
 * makes constantly, because a sentence heard once is regularly a sentence
 * worth hearing twice. Back from the middle of a sentence means this sentence
 * from its beginning, the way it does on every music player: the first press
 * repeats, the second one steps back.
 *
 * Paused, it moves the place and the marks and stays paused. Pressing skip is
 * not pressing play.
 *
 * @param {number} step -1 or 1
 */
export function skipSentence(step) {
  // No sentence to step from while the reading waits for its text (D274).
  if (plan === null || state === "off" || carry !== null) return;

  const restart = step < 0 && spoken > 0;
  const next = restart ? at : at + step;
  if (next < 0 || next >= plan.chunks.length) {
    // Past the last sentence is the end of the text, which is what the
    // voice reaching it would say too - the end of the reading, or over a
    // long book the way into what follows (D274). Before the first one,
    // nothing moves.
    if (next >= plan.chunks.length) finishReading();
    return;
  }

  at = next;
  within = 0;
  spoken = 0;
  if (state === "playing") {
    hush();
    speakHere();
    return;
  }
  markSentence();
}

/**
 * The article as one string, and the chunks a voice speaks it in. Kept until
 * another article is rendered (`forgetReading`), because the walk and the
 * cutting are the same answer for as long as the text is the same.
 *
 * @returns {boolean} whether there is anything to read
 */
function buildPlan() {
  if (plan !== null) return plan.chunks.length > 0;

  const article = hooks?.article() ?? null;
  if (article === null) return false;

  const parts = prosePieces(article);
  // A footnote's number stands on the page and is not read (D351): its piece
  // goes to the voice as spaces of the same length, so every offset below
  // still points at the text node it came from.
  const said = spokenPieces(
    parts.map((part) => part.text),
    (index) => inNoteMark(parts[index]?.node ?? null),
  );
  const { text, spans } = joinPieces(said);
  plan = { parts, spans, text, chunks: chunkText(text) };
  return plan.chunks.length > 0;
}

/**
 * Whether a piece of the article's text is a footnote's mark: the number of a
 * note the import kept, or the bare number of an older import the reader
 * named after the render (`NOTE_MARK`, D349). Asked of the piece's parent,
 * because a mark is as often `<a><sup>1</sup></a>` as `<a>1</a>`.
 *
 * @param {Text | null} node
 * @returns {boolean}
 */
function inNoteMark(node) {
  const parent = node?.parentElement ?? null;
  return parent !== null && parent.closest(NOTE_MARK) !== null;
}

/**
 * Which chunk to start on: the first one that has not been scrolled off the
 * top of the window. Measured one after another from the beginning and stopped
 * at the first hit, so a reader at the top of the article pays for one
 * measurement and one at the bottom pays for the article - which is a button
 * press, once.
 *
 * @returns {number}
 */
function firstVisibleChunk() {
  if (plan === null) return 0;
  // The fold is not the window's edge: the stuck chrome covers the first
  // pixels of it, and a sentence behind the bar has been read, exactly like
  // one scrolled past.
  const fold = hooks?.fold() ?? 0;
  for (let index = 0; index < plan.chunks.length; index += 1) {
    const rect = rectOf(index);
    // A sliver rather than zero: a sentence whose last pixel row is still
    // above the fold is one the reader has read.
    if (rect !== null && rect.bottom > fold + 4) return index;
  }
  return 0;
}

/**
 * @param {number} index
 * @returns {DOMRect | null}
 */
function rectOf(index) {
  const chunk = plan?.chunks[index];
  if (chunk === undefined) return null;
  const range = rangeOf(chunk.start, chunk.end);
  return range === null ? null : range.getBoundingClientRect();
}

/**
 * The DOM range of a run of the article's text, built the way the underline
 * painter and the reader's own selection build theirs: both ends mapped back
 * through the piece spans, the end taken as the last character rather than the
 * position after it, so an end on a piece boundary stays in the piece the word
 * is in.
 *
 * @param {number} from offset into the article's text
 * @param {number} to offset, exclusive
 * @returns {Range | null}
 */
function rangeOf(from, to) {
  if (plan === null || to <= from) return null;

  const start = locate(plan.spans, from);
  const end = locate(plan.spans, to - 1);
  const startNode = start === null ? null : (plan.parts[start.piece]?.node ?? null);
  const endNode = end === null ? null : (plan.parts[end.piece]?.node ?? null);
  if (start === null || end === null || startNode === null || endNode === null) return null;

  const range = document.createRange();
  range.setStart(startNode, start.offset);
  range.setEnd(endNode, end.offset + 1);
  return range;
}

/**
 * Reading starts, or carries on from where it was left. The place is already
 * set (`at`, `within`); this is what turns it back into sound.
 */
function speakHere() {
  // Offline voices only (D155): a language this device could read only
  // through the browser's network voices is not read. Asked here, on every
  // start, resume, skip and voice change alike, so no road into the engine
  // goes around it - and said in words, because a bar that never appears
  // says nothing.
  if (!offlineAvailable(speechSynthesis.getVoices(), voice.lang)) {
    stopReading();
    hooks?.onNoVoice();
    return;
  }
  // A resume point that landed on the last character of its sentence leaves
  // nothing to say. The next sentence is the honest answer to that, not the
  // end of the article.
  while (plan !== null && at < plan.chunks.length && !hand(at, within)) {
    at += 1;
    within = 0;
  }
  if (queue.length === 0) {
    // Nothing left to say: the end of the text, reached by a resume point on
    // its very last character.
    finishReading();
    return;
  }
  state = "playing";
  adoptHead();
  announce();
  topUp();
}

/**
 * One sentence, handed to the engine and remembered. Nothing about the marks
 * or the state happens here: this is called both for the sentence about to be
 * heard and for the one after it, and the second must change nothing on screen.
 *
 * @param {number} sentence
 * @param {number} from offset inside it to start at - the resume point, or 0
 * @returns {boolean} whether anything was handed over
 */
function hand(sentence, from) {
  const chunk = plan?.chunks[sentence];
  if (plan === null || chunk === undefined) return false;

  const text = plan.text.slice(chunk.start + from, chunk.end);
  // Nothing left of this sentence - a resume point that landed on its last
  // character. Silence would be the wrong answer, so the caller moves on.
  if (text.trim().length === 0) return false;

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice.lang;
  utterance.rate = voice.rate;
  // The stored choice, or the device's offline default for the language -
  // never a network voice (D155); `speakHere` has already made sure there is
  // one to give, or that the engine lists none and picks by itself.
  const chosen = offlineVoice(speechSynthesis.getVoices(), voice.lang, voice.voiceURI);
  if (chosen !== null) utterance.voice = chosen;

  /** @type {Handed} */
  const handed = { utterance, sentence, from };
  utterance.addEventListener("boundary", (event) => onBoundary(handed, event));
  utterance.addEventListener("end", () => onEnd(handed));
  utterance.addEventListener("error", (event) => onError(handed, event));

  queue.push(handed);
  speechSynthesis.speak(utterance);
  return true;
}

/**
 * Keeps the engine one sentence ahead. The sentence after the last one handed
 * over is the one it gets; an empty sentence (there are none, but the slice
 * could be) is stepped over rather than left as a gap in the queue.
 */
function topUp() {
  while (queue.length < DEPTH) {
    const last = queue[queue.length - 1];
    if (last === undefined || plan === null) return;
    let next = last.sentence + 1;
    while (next < plan.chunks.length && !hand(next, 0)) next += 1;
    if (next >= plan.chunks.length) return;
  }
}

/**
 * The head of the queue is what is being said, so the place and the marks
 * follow it. Called when a sentence starts being the head - at the beginning,
 * and at every `end` that shifts one off.
 */
function adoptHead() {
  const head = queue[0];
  if (head === undefined) return;
  at = head.sentence;
  within = head.from;
  spoken = head.from;
  markSentence();
}

/**
 * The engine saying where it has got to. Two things ride on it: the word to
 * paint, and the place to resume from. A device that never sends these is a
 * device where the sentence stays painted and a pause rewinds to its start -
 * which is the whole degradation, and it is why nothing else depends on them.
 *
 * @param {Handed} handed
 * @param {SpeechSynthesisEvent} event
 */
function onBoundary(handed, event) {
  // The utterance's own sentence and its own starting offset, not the module's
  // idea of where the reading is: they agree, and asking the thing that is
  // speaking is how they go on agreeing.
  const chunk = plan?.chunks[handed.sentence];
  if (queue[0] !== handed || plan === null || chunk === undefined) return;
  // Some engines announce sentences as well as words. The sentence is already
  // painted, and taking its first word for the word being spoken would leave
  // the mark sitting there while the voice moved on.
  if (event.name === "sentence") return;

  const base = chunk.start + handed.from;
  const length = typeof event.charLength === "number" ? event.charLength : 0;
  const word = wordSpan(plan.text, base + event.charIndex, length);
  if (word === null || word.start >= chunk.end) return;

  spoken = word.start - chunk.start;
  const range = rangeOf(word.start, Math.min(word.end, chunk.end));
  if (range === null) return;
  wordMark = mark(WORD, wordMark, range, 3);
  keepVisible(range, "word");
}

/**
 * A sentence finished. The one behind it is already speaking - that is the
 * whole point of the queue - so this is bookkeeping and marks, not a cue to
 * start anything: the marks move to the new head, and the engine is given one
 * more sentence to stay ahead by.
 *
 * The topping up waits out the engine's own event in a task of its own. A
 * platform that takes its time about a `speak()` made from inside `end` is a
 * thing that has been seen before, and a zero-delay timer costs nothing.
 *
 * @param {Handed} handed
 */
function onEnd(handed) {
  if (queue[0] !== handed) return;
  queue.shift();

  if (queue.length > 0) {
    // The next sentence is already being spoken: the marks catch up with it.
    adoptHead();
  } else if (more()) {
    // Nothing in flight, with the article unfinished: the engine dropped what
    // it was given, or the top-up never landed. The place moves on by hand and
    // the timer below starts it.
    at += 1;
    within = 0;
    spoken = 0;
  } else {
    // The last sentence of the text has been said.
    finishReading();
    return;
  }

  if (pending !== null) window.clearTimeout(pending);
  pending = window.setTimeout(() => {
    pending = null;
    if (queue.length === 0) speakHere();
    else topUp();
  }, 0);
}

/**
 * @returns {boolean} whether the article has a sentence after the last one
 *   handed to the engine
 */
function more() {
  const last = queue[queue.length - 1];
  const after = last === undefined ? at : last.sentence;
  return plan !== null && after + 1 < plan.chunks.length;
}

/**
 * @param {Handed} handed
 * @param {SpeechSynthesisErrorEvent} event
 */
function onError(handed, event) {
  // A cancel from outside errors *everything* in the queue, the sentence
  // waiting behind the one being spoken included. Only the head answers for
  // the reading; the rest are dropped where they stand.
  if (queue[0] !== handed) {
    queue = queue.filter((one) => one !== handed);
    return;
  }
  queue = [];

  // Cancelled from outside: the bubble speaking a phrase flushes the shared
  // queue (D83). That is not a failure and must not read as one - the place
  // stands, the bar says Play, and pressing it carries on from the word the
  // voice had reached.
  if (event.error === "canceled" || event.error === "interrupted") {
    within = spoken;
    state = "paused";
    announce();
    return;
  }

  // Anything else is the engine refusing: a voice that has been uninstalled
  // since it was chosen, a language the device cannot speak, an engine that
  // died. Silence with the bar quietly disappearing would look like the button
  // doing nothing, so the page says it in words.
  clearMarks();
  state = "off";
  announce();
  hooks?.onFail();
}

/**
 * Our voice stops - the sentence being said and the one handed over behind it
 * alike - and the events their cancelling fires answer to nobody. The top-up
 * waiting on its timer goes too, so a pause, a stop or a skip landing in that
 * sliver of a moment is not overtaken by the sentence it interrupted.
 */
function hush() {
  queue = [];
  if (pending !== null) {
    window.clearTimeout(pending);
    pending = null;
  }
  // The bare API question, not `canSpeak`: the reading-aloud switch landing
  // mid-article (D148) is exactly the moment this runs, and a cancel that
  // asked the switch first would leave the voice talking.
  if (speechSupported()) speechSynthesis.cancel();
}

function announce() {
  hooks?.onChange(state);
}

/** The sentence being spoken, painted, and brought onto the screen. */
function markSentence() {
  const chunk = plan?.chunks[at];
  if (chunk === undefined) return;
  const range = rangeOf(chunk.start, chunk.end);
  if (range === null) return;
  sentenceMark = mark(SENTENCE, sentenceMark, range, 2);
  // The word's mark belongs to the sentence that has gone; leaving it would
  // show two places at once until the first boundary of the new one. Emptied
  // rather than thrown away and registered again: two entries in the registry
  // for the whole reading is less for the engine to keep track of than two
  // new ones per sentence, and this is a device that reads for an hour.
  wordMark?.clear();
  keepVisible(range, "sentence");
}

/**
 * @param {string} name
 * @param {Highlight | null} held
 * @param {Range} range
 * @param {number} priority above the underlines and above the reader's own
 *   selection, which are older statements about the same words
 * @returns {Highlight | null}
 */
function mark(name, held, range, priority) {
  if (!supported()) return null;
  const highlight = held ?? new Highlight();
  highlight.priority = priority;
  highlight.clear();
  highlight.add(range);
  CSS.highlights.set(name, highlight);
  return highlight;
}

function clearMarks() {
  sentenceMark = null;
  wordMark = null;
  unregister(SENTENCE);
  unregister(WORD);
}

/**
 * The line being spoken, kept on the screen - and only when it is not. A page
 * that scrolled on every word would never stand still, and standing still is
 * what an e-ink panel needs to be readable at all.
 *
 * @param {Range} range
 * @param {"sentence" | "word"} kind what the range is: the sentence being
 *   begun, or the word being spoken in it
 */
function keepVisible(range, kind) {
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;

  // A document read by pages (D233) keeps its lines on pages, not in a band:
  // the reader turns to the sentence's page when no line of it is on the
  // one on screen, leaves the page alone when one is, and never turns back
  // for a word.
  if (hooks?.reveal?.(range, kind) === true) return;

  const height = window.innerHeight;
  // The band's ceiling clears the stuck chrome on windows short enough for
  // the bar to reach below it (a phone held sideways) - a line parked behind
  // the bar would be being read to nobody. The same floor guards the landing.
  const fold = hooks?.fold() ?? 0;
  if (rect.top >= Math.max(height * BAND.top, fold) && rect.bottom <= height * BAND.bottom) return;

  // Instant, like every other movement in the reader: on e-ink a smooth scroll
  // is a series of full-screen flashes.
  window.scrollTo({
    top: window.scrollY + rect.top - Math.max(height * BAND.land, fold),
    behavior: "instant",
  });
}
