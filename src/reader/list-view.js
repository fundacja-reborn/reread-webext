/**
 * What the reading list shows, without the DOM - the same split as
 * `vocab/list-view.js`, for the same reason: a filter, an order and pages are
 * rules, rules can be wrong quietly, and so they live under `node --test`.
 *
 * The order and the segment split are the store's own (`listedRows`); this
 * module adds what a list on screen needs on top of them - the few started
 * documents that stand first (`startedFirst`), which rows match the filter
 * box, and which slice of those is the page in view.
 *
 * Books share the list with articles by wearing the same fields: the entry
 * mappers below are the one place that decides how a book answers the
 * questions the list asks - what is its title, what stands where the site
 * name stands, where does it sort. Everything downstream (segments, filter,
 * pages) then treats the two kinds identically, which is the point.
 */

import { overallPercent } from "../lib/reader/position.js";
import { isSearchableQuery } from "../lib/reader/search.js";
import { Segment, listedRows } from "../lib/store/saved-article.js";
import { matchesFilter } from "../options/models-view.js";

/** @typedef {import("../lib/store/saved-article.js").SavedMeta} SavedMeta */
/** @typedef {import("../lib/store/saved-article.js").SegmentValue} SegmentValue */
/** @typedef {import("../lib/store/book.js").BookMeta} BookMeta */
/** @typedef {import("../lib/reader/position.js").ReadingPosition} ReadingPosition */

/**
 * One row of the list, either kind. `url` is the row's key and the way to
 * open it - a book's id plays the part its address plays for an article.
 * `percentRead` is how much of the whole document has passed before the
 * eyes, 0-100 - or null for a row never opened (or whose position predates
 * the measure). The renderer says it only on unread rows: on a read one the
 * mark has already said more. `lastReadAt` is the position row's clock - when
 * the reader last stood in the document - or null for one never opened; it is
 * half of the order the list stands in (`listedRows`). `note` is the
 * reader's own note on the document (D282), carried only while the list is
 * being searched (D283): the search finds a document by it, and the row
 * that the note found shows it. Absent otherwise - the plain list never
 * reads the notes, and a document without one has no field.
 *
 * @typedef {SavedMeta & {
 *   kind: "article" | "book",
 *   progress: { at: number, of: number } | null,
 *   percentRead: number | null,
 *   lastReadAt: number | null,
 *   note?: string,
 * }} LibraryEntry
 */

/**
 * Fifty rows: an article row is a title over a line of detail, about twice a
 * phrase row, so half the vocabulary page's hundred keeps a page of articles
 * at roughly the same scroll.
 */
export const PAGE_SIZE = 50;

/**
 * What stands between the facts on the line under a title - on the list's
 * rows, the search's results and the quotes' rows alike (D313): one middle
 * dot with air around it, the mark the facts under an open document's title
 * already wear. The lines used to mix it with a hyphen, the hyphen between
 * the groups and the dot inside a pair, which read as two separators with
 * no rule to tell them by.
 */
export const DETAIL_JOIN = " · ";

/**
 * How many documents the reader is in the middle of stand first in the
 * list (`startedFirst`).
 */
export const STARTED_FIRST = 3;

/**
 * The rows of the "to read" half with the documents the reader is in the
 * middle of standing first (D313): up to `STARTED_FIRST` of them, the one
 * read last on top, and under them everything else in the order it came
 * in - the store's own, by the latest of saving and reading (`listedRows`).
 *
 * That one order alone let a started document sink: twenty pages saved
 * since the last reading stand over it, and the way back to it was a
 * search or a walk through the pages (a review of a list of 96 rows,
 * 2026-11-29: two started documents stood near the first page's end or
 * past it). A few rows, not a group: a page saved this morning
 * still stands on the first screen, right under what is being read - and a
 * document left at a few percent long ago is pushed out by the next three
 * the reader starts, rather than held on top for good.
 *
 * In the middle means some of it read and not all: a row never opened has
 * no percent, one read to its end is finished whether or not it wears the
 * read mark, and both keep their place in the order below.
 *
 * @template {{ url: string, percentRead?: number | null, lastReadAt?: number | null }} T
 * @param {T[]} rows in the list's own order
 * @returns {T[]}
 */
export function startedFirst(rows) {
  const started = rows
    .filter(
      (row) =>
        typeof row.percentRead === "number" &&
        row.percentRead > 0 &&
        row.percentRead < 100 &&
        typeof row.lastReadAt === "number",
    )
    .sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0) || a.url.localeCompare(b.url))
    .slice(0, STARTED_FIRST);
  if (started.length === 0) return rows;
  const first = new Set(started);
  return [...started, ...rows.filter((row) => !first.has(row))];
}

/**
 * @param {SavedMeta} meta
 * @param {ReadingPosition | null} position
 * @param {string} [note] the reader's note on the article (D282), while the list searches
 * @returns {LibraryEntry}
 */
export function articleEntry(meta, position, note) {
  return {
    ...meta,
    kind: "article",
    progress: null,
    percentRead: overallPercent(position, 1),
    lastReadAt: lastReadFrom(position),
    ...(note === undefined ? {} : { note }),
  };
}

/**
 * When the reader last stood in the document, from its position row. Zero
 * (the mark `asPosition` puts on a row whose clock is torn) reads as never:
 * a time nobody can mean must not pin the row to the bottom of the list
 * below every honest date.
 *
 * @param {ReadingPosition | null} position
 * @returns {number | null}
 */
function lastReadFrom(position) {
  return position !== null && position.updatedAt > 0 ? position.updatedAt : null;
}

/**
 * A book as a row. The author stands where the hostname stands - it is what
 * the filter searches and the detail line opens with. `savedAt` is when the
 * book was added, so the one ordering rule serves both kinds. Progress reads
 * the stored position: a book never opened is honestly at its first part,
 * and a position pointing past the end (which the anchor rules would refuse
 * anyway) shows as the last. A book of one part has no progress to speak
 * of (D230: a Markdown text that fit in one, a short EPUB; Michał's smoke,
 * 2026-09-16) - "Part 1 of 1" on the row was a number nobody needed.
 *
 * @param {BookMeta} book
 * @param {ReadingPosition | null} position
 * @param {string} [note] the reader's note on the book (D282), while the list searches
 * @returns {LibraryEntry}
 */
export function bookEntry(book, position, note) {
  const at = position === null ? 0 : Math.min(position.segmentIndex, book.segmentCount - 1);
  return {
    url: book.id,
    hostname: book.author ?? "",
    title: book.title,
    savedAt: book.addedAt,
    readAt: book.readAt,
    kind: "book",
    progress: book.segmentCount > 1 ? { at: at + 1, of: book.segmentCount } : null,
    percentRead: overallPercent(position, book.segmentCount),
    lastReadAt: lastReadFrom(position),
    // The pictures kept with the book (D183), said on its row as on an
    // article's - the one place the space a document costs is said before
    // it is opened.
    ...(book.pictures === undefined ? {} : { pictures: book.pictures }),
    // Its words too (D226), the whole book's: the row says how long the
    // reading is, the part on screen says its own share once opened.
    ...(book.words === undefined ? {} : { words: book.words }),
    ...(note === undefined ? {} : { note }),
  };
}

/**
 * The rows still owed their count of words (D226), for the pass that fills
 * them behind the list: every row without one, minus the rows already tried
 * on this page - a row that could not be counted (torn, or gone under the
 * pass) would otherwise be tried again on every refresh, including the
 * refresh the pass itself makes when it is done.
 *
 * @template {{ url: string, words?: number }} T
 * @param {readonly T[]} entries
 * @param {ReadonlySet<string>} tried
 * @returns {T[]}
 */
export function uncounted(entries, tried) {
  return entries.filter((entry) => entry.words === undefined && !tried.has(entry.url));
}

/**
 * Everything a row can be found by: the title as it is shown, the site it
 * came from - or, for a book, its author - and the reader's own note on
 * the document (D283), where the entry carries one. The note is the
 * reader's words about the document, the same kind of thing the title is
 * and a better key than either: they wrote it to find or describe this
 * very document. So it belongs to the search over the rows' own words,
 * not to the scan of the texts behind the checkbox - reading the notes
 * costs one read of the highlights store at the press, reading the texts
 * costs whole books.
 *
 * @param {SavedMeta & { note?: string }} meta
 * @returns {string}
 */
export function searchableArticle(meta) {
  return `${meta.title} ${meta.hostname} ${meta.note ?? ""}`.toLowerCase();
}

/**
 * The most of a note's opening a folded row shows (D308): a sentence that
 * runs on with no end is cut here, at a space - a row is one of fifty, and
 * the whole note is one press away.
 */
export const NOTE_LEAD_LIMIT = 160;

/**
 * The sentence boundaries, made once: a list draws fifty rows at a time.
 * The runtime's own locale - the boundary rules hardly differ by language,
 * and they already know that "e.g. something" or "2024 r. o" does not end
 * a sentence (Unicode's rule: no break before a lowercase word).
 *
 * @type {Intl.Segmenter | null}
 */
let sentences = null;

/**
 * What a row shows of the reader's note on the document while it stands
 * folded (D308): the first sentence, whole. The settings page learned it
 * first (D254): a line cut at the screen's edge ends in the middle of a
 * word, and a chevron set by measuring promised more where there was none.
 * A line break ends the opening too, where the reader broke the line
 * before a sentence ended; only an opening longer than `NOTE_LEAD_LIMIT`
 * is cut, at a space, with an ellipsis. `more` says the note holds
 * anything past the opening - the one case with a chevron.
 *
 * @param {string} note
 * @returns {{ lead: string, more: boolean }}
 */
export function noteLead(note) {
  const whole = note.trim();
  const line = (whole.split("\n", 1)[0] ?? "").trim();
  sentences ??= new Intl.Segmenter(undefined, { granularity: "sentence" });
  const first = sentences.segment(line)[Symbol.iterator]().next();
  let lead = first.done === true ? line : first.value.segment.trim();
  const characters = Array.from(lead);
  if (characters.length > NOTE_LEAD_LIMIT) {
    const cut = characters.slice(0, NOTE_LEAD_LIMIT).join("");
    const space = cut.lastIndexOf(" ");
    lead = `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
  }
  return { lead, more: lead !== whole };
}

/**
 * The list as it should be rendered: which rows, which page that turned out
 * to be, out of how many. The page number asked for is clamped rather than
 * trusted, because the list moves under it - a delete takes the last row of
 * the last page, a filter narrows ten pages to one - and a blank page with a
 * pager pointing back at it is a dead end nobody should have to notice.
 *
 * `inSegment` counts the segment before the filter, so the renderer can tell
 * "this segment is empty" from "the filter matched nothing" - two different
 * sentences.
 *
 * `unread` and `read` count the whole of each segment, filter and pages
 * notwithstanding: they feed the tab labels, and a tab says how much it
 * holds, not how much of it happens to be on screen. The two are derived
 * from one `listedRows` call because the segments partition the list -
 * counting the other one twice would be a second copy of the rule.
 *
 * `selectable` is what a "Select all" covers (D152): the segment as the
 * filter left it, every page of it - the filter is how a reader says
 * "these", and a page is only how many fit on a screen. Articles and
 * books alike since D218: the selection's file carries both.
 *
 * The "to read" half opens with the documents the reader is in the middle
 * of (`startedFirst`); the read half keeps the store's order alone - there
 * the mark has said the reading is over.
 *
 * @template {SavedMeta & { lastReadAt?: number | null, percentRead?: number | null, kind?: "article" | "book" }} T
 * @param {T[]} metas as the stores answer, in any order
 * @param {{ segment: SegmentValue, query: string, page: number }} shown
 * @returns {{
 *   rows: T[],
 *   page: number,
 *   pages: number,
 *   matching: number,
 *   inSegment: number,
 *   unread: number,
 *   read: number,
 *   selectable: string[],
 * }}
 */
export function libraryView(metas, { segment, query, page }) {
  const ordered = listedRows(metas, segment);
  const inSegment = segment === Segment.UNREAD ? startedFirst(ordered) : ordered;
  const matching = inSegment.filter((meta) => matchesFilter(searchableArticle(meta), query));
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  const elsewhere = metas.length - inSegment.length;
  return {
    rows: matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    page: current,
    pages,
    matching: matching.length,
    inSegment: inSegment.length,
    unread: segment === Segment.UNREAD ? inSegment.length : elsewhere,
    read: segment === Segment.READ ? inSegment.length : elsewhere,
    selectable: matching.map((meta) => meta.url),
  };
}

/**
 * The state the "Select all" box shows over the rows it covers (D152):
 * every one of them picked, some of them, or none - ticked, half-ticked or
 * clear. Over no rows at all (an empty segment, a filter that matched
 * nothing) there is nothing to tick, which reads as none.
 *
 * @param {readonly string[]} selectable the urls a Select all covers
 * @param {ReadonlySet<string>} picked
 * @returns {"all" | "some" | "none"}
 */
export function pickedState(selectable, picked) {
  const count = selectable.filter((url) => picked.has(url)).length;
  if (count === 0) return "none";
  return count === selectable.length ? "all" : "some";
}

/**
 * The selection after a press on "Select all" (D152): ticked, every row it
 * covers joins what was picked; cleared, those rows leave it. Only those
 * rows - a tick made on the other segment, or under another filter, was
 * the reader's own and stays.
 *
 * @param {ReadonlySet<string>} picked
 * @param {readonly string[]} selectable
 * @param {boolean} on
 * @returns {Set<string>}
 */
export function withAllPicked(picked, selectable, on) {
  const next = new Set(picked);
  for (const url of selectable) {
    if (on) next.add(url);
    else next.delete(url);
  }
  return next;
}

/**
 * The selection held to the list as it stands (D152): a document deleted
 * since its tick - from another tab, or by the browser - leaves the
 * selection with it, so the count says what the export will take.
 *
 * @param {ReadonlySet<string>} picked
 * @param {readonly { url: string, kind?: "article" | "book" }[]} entries
 * @returns {Set<string>}
 */
export function keptPicks(picked, entries) {
  const present = new Set(entries.map((entry) => entry.url));
  return new Set([...picked].filter((url) => present.has(url)));
}

/**
 * Whether the line under the search field - the box that takes the search
 * to the saved texts too - stands on the page (D315). It comes with the
 * search rather than standing over every list: once the field has been
 * entered on this visit, and for as long as there is anything of a search
 * on screen - words in the field, the box ticked, the texts' results.
 * Never taken away from under a search in progress: each of the four alone
 * is enough to keep it.
 *
 * @param {{ entered: boolean, query: string, texts: boolean, results: boolean }} state
 *   `entered` - the field took the focus on this visit to the list; `query`
 *   as the field holds it; `texts` - the box is ticked; `results` - the
 *   texts' results stand where the rows stand
 * @returns {boolean}
 */
export function searchOptionsShown({ entered, query, texts, results }) {
  return entered || texts || results || query.length > 0;
}

/**
 * The Search button's two states beside the field (D173): whether a press
 * would do anything, and whether the list on screen stands behind what the
 * field says. Nothing narrows the list until the button is pressed - the
 * field asks, the press answers - so "stale" is the button's cue to be
 * pressed: lit while the words in the field are not the words the list was
 * narrowed by. A press over the texts wants a phrase worth scanning for (the
 * document dialog's two-character rule); a press over titles takes any word.
 * Trailing air is not a new question.
 *
 * @param {{ query: string, applied: string, texts: boolean }} state `query`
 *   as typed, `applied` the words the list stands narrowed by, `texts`
 *   whether the box asks for the saved texts too
 * @returns {{ enabled: boolean, stale: boolean }}
 */
export function searchButtonState({ query, applied, texts }) {
  const typed = query.trim();
  const enabled = texts ? isSearchableQuery(typed) : typed.length > 0;
  return { enabled, stale: enabled && typed !== applied.trim() };
}
