/**
 * What the reading list shows, without the DOM - the same split as
 * `vocab/list-view.js`, for the same reason: a filter, an order and pages are
 * rules, rules can be wrong quietly, and so they live under `node --test`.
 *
 * The segment split and the order the list starts from are the store's own
 * (`listedRows`); this module adds what a list on screen needs on top of
 * them - the order its reader chose (`orderedRows`), which rows match the
 * filter box, and which slice of those is the page in view.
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
import {
  allTags,
  commonTags,
  hasTag,
  spelledAs,
  tagCloud,
  tagKey,
  tagLabel,
  tagName,
  withTag,
  withoutTag,
} from "../lib/store/tags.js";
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
 * The rows with the documents the reader is in the middle of standing
 * first, the one read last on top, and under them everything else in the
 * order it came in - the order called "In progress first" (D330).
 *
 * Until D330 this was a rule of the list itself (D313): up to three such
 * documents stood over every "to read" list, so that twenty pages saved
 * since the last reading would not bury the one being read. It also put a
 * page added a moment ago on the fourth row - the page has no place in the
 * reading yet - and a document just read to its end under three others,
 * which is not where anybody looks for what they had open last (Michał,
 * 2026-12-30). An order the reader picks by name can do this openly, and
 * for every started document rather than three.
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
    .sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0) || a.url.localeCompare(b.url));
  if (started.length === 0) return rows;
  const first = new Set(started);
  return [...started, ...rows.filter((row) => !first.has(row))];
}

/**
 * The rows in the order their reader chose (D330). They come in the order
 * the store gives - whatever was opened or added last first (`listedRows`) -
 * which is the order called `opened` and the one every other falls back on:
 * the sorts here are stable, so two titles alike, two texts of one length
 * and every text not counted yet stand among themselves as they came.
 *
 * A text with no count of words (a row from before the count, D226) stands
 * after the counted ones in both orders by length: where it belongs is not
 * known, and the end of the list is where an unknown is looked for. Titles
 * are compared as the interface's language orders them, numbers by value -
 * "Part 2" before "Part 10".
 *
 * @template {{ url: string, title: string, savedAt: number, words?: number, percentRead?: number | null, lastReadAt?: number | null }} T
 * @param {T[]} rows in the store's order
 * @param {import("../lib/config.js").LibrarySort} sort
 * @param {string} [locale] the interface's language, for the titles; the runtime's own when left out
 * @returns {T[]}
 */
export function orderedRows(rows, sort, locale) {
  switch (sort) {
    case "started":
      return startedFirst(rows);
    case "added":
      return [...rows].sort((a, b) => b.savedAt - a.savedAt);
    case "added-oldest":
      return [...rows].sort((a, b) => a.savedAt - b.savedAt);
    case "title": {
      const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
      return [...rows].sort((a, b) => collator.compare(a.title, b.title));
    }
    case "shortest":
      return [...rows].sort((a, b) => byLength(a.words, b.words, 1));
    case "longest":
      return [...rows].sort((a, b) => byLength(a.words, b.words, -1));
    default:
      return rows;
  }
}

/**
 * Two counts of words in the order asked for, an uncounted text after a
 * counted one whichever way the order runs.
 *
 * @param {number | undefined} a
 * @param {number | undefined} b
 * @param {1 | -1} way 1 for the shortest first
 * @returns {number}
 */
function byLength(a, b, way) {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
  return (a - b) * way;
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
    // The reader's tags (D331), as on an article's row.
    ...(book.tags === undefined ? {} : { tags: book.tags }),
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
 * costs whole books. The reader's tags (D331) are their words about the
 * document in the same way, and stand here as they are written out on the
 * row - `#ai` - so a tag is found by its name and by the name with its
 * sign.
 *
 * @param {SavedMeta & { note?: string }} meta
 * @returns {string}
 */
export function searchableArticle(meta) {
  const tags = meta.tags === undefined ? "" : ` ${meta.tags.map(tagLabel).join(" ")}`;
  return `${meta.title} ${meta.hostname} ${meta.note ?? ""}${tags}`.toLowerCase();
}

/** Where a tag begins in what was typed: a sign that starts a word. */
const TAG_SIGN = /(?:^|\s)#/;

/**
 * Whether a row answers what was typed in the list's field (D331).
 *
 * Plain words are looked for in everything the row can be found by, each
 * of them, as before. A word that begins with `#` asks for a tag, and for
 * the whole of its name: `#ai` finds the documents tagged "ai" and not a
 * title with "Thailand" in it, nor the tag "aircraft". What follows the
 * sign up to the next sign is first read as one name, so a tag of two
 * words is found as it is written on a row (`#to read`); failing that, its
 * first word is the tag and the rest are plain words (`#ai rust`). A sign
 * with nothing after it asks for a document that wears any tag at all.
 *
 * @param {SavedMeta & { note?: string }} meta
 * @param {string} query
 * @returns {boolean}
 */
export function rowMatches(meta, query) {
  const searchable = searchableArticle(meta);
  const [plain = "", ...asked] = query.split(TAG_SIGN);
  if (!matchesFilter(searchable, plain)) return false;
  if (asked.length === 0) return true;
  const worn = new Set((meta.tags ?? []).map(tagKey));
  return asked.every((piece) => {
    const name = tagName(piece);
    if (name === null) return worn.size > 0;
    if (worn.has(tagKey(name))) return true;
    const [first = "", ...rest] = name.split(" ");
    return rest.length > 0 && worn.has(tagKey(first)) && matchesFilter(searchable, rest.join(" "));
  });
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
 * What the list is narrowed to by tags (D332): the documents that wear
 * every one of the chosen tags, or - the one choice that stands alone -
 * the documents that wear none. Nothing chosen is the whole list.
 *
 * @typedef {{ tags: readonly string[], untagged: boolean }} TagFilter
 */

/** @type {TagFilter} */
export const NO_TAG_FILTER = Object.freeze({ tags: Object.freeze(/** @type {string[]} */ ([])), untagged: false });

/**
 * Whether the filter narrows anything.
 *
 * @param {TagFilter} filter
 * @returns {boolean}
 */
export function tagFilterOn(filter) {
  return filter.untagged || filter.tags.length > 0;
}

/**
 * Whether a row passes the filter: all of the chosen tags, not any of them
 * - each press narrows, which is what a second choice is made for.
 *
 * @param {{ tags?: readonly string[] }} meta
 * @param {TagFilter} filter
 * @returns {boolean}
 */
export function passesTags(meta, filter) {
  const worn = meta.tags ?? [];
  if (filter.untagged) return worn.length === 0;
  return filter.tags.every((tag) => hasTag(worn, tag));
}

/**
 * The filter after a press on a tag: chosen, or let go. "No tags" goes
 * with the first tag chosen - a document cannot wear a tag and none.
 *
 * @param {TagFilter} filter
 * @param {string} name
 * @returns {TagFilter}
 */
export function withTagPressed(filter, name) {
  return {
    tags: hasTag(filter.tags, name) ? withoutTag(filter.tags, name) : withTag(filter.tags, name),
    untagged: false,
  };
}

/**
 * The filter after a press on "No tags": that alone, or nothing.
 *
 * @param {TagFilter} filter
 * @returns {TagFilter}
 */
export function withUntaggedPressed(filter) {
  return { tags: [], untagged: !filter.untagged };
}

/**
 * The filter held to the tags the reading list still has: a tag taken off
 * its last document - here or in another tab - is not a tag any more, and
 * a filter left on it would hide every row with no button to press. The
 * filter itself comes back when nothing was dropped.
 *
 * @param {TagFilter} filter
 * @param {readonly string[]} known every tag of the reading list
 * @returns {TagFilter}
 */
export function keptTagFilter(filter, known) {
  const kept = filter.tags.filter((tag) => hasTag(known, tag));
  if (kept.length === filter.tags.length) return filter;
  return { tags: kept.map((tag) => spelledAs(tag, known)), untagged: filter.untagged };
}

/**
 * The panel of tags over the list (D332): every tag of the reading list in
 * the alphabet's order - a fixed order, so no button moves under a finger
 * - each with the number of documents a press on it would leave. For a
 * chosen tag that is what the list shows now; for another it is what stays
 * once it is added to the choice, and a tag with none there is a press
 * that would empty the list. "No tags" stands apart: its number is the
 * documents of the tab that wear none.
 *
 * @param {readonly { tags?: readonly string[] }[]} rows the tab's rows as
 *   the search's words left them, before the tags narrowed them
 * @param {TagFilter} filter
 * @param {readonly string[]} known every tag of the reading list, in order
 * @returns {{
 *   tags: { name: string, count: number, chosen: boolean }[],
 *   untagged: { count: number, chosen: boolean },
 * }}
 */
export function tagFacets(rows, filter, known) {
  const shown = rows.filter((row) => passesTags(row, filter));
  // Added to "No tags", a tag starts a choice of its own.
  const base = filter.untagged ? rows : shown;
  return {
    tags: known.map((name) => {
      const chosen = hasTag(filter.tags, name);
      const count = chosen ? shown.length : base.filter((row) => hasTag(row.tags ?? [], name)).length;
      return { name, count, chosen };
    }),
    untagged: {
      count: rows.filter((row) => (row.tags ?? []).length === 0).length,
      chosen: filter.untagged,
    },
  };
}

/**
 * How many tags the panel over the list shows at most, besides the chosen
 * ones (D332). The tags dialog's reason, on the list (Michał, 2026-12-30:
 * every tag as a button is a wall dozens of lines high once there are a
 * great many): the panel is a few lines, and a field in it - there once
 * the open tab has more tags than this - finds the rest.
 */
export const PANEL_TAGS = 12;

/**
 * The buttons the panel shows, out of the numbers for every tag.
 *
 * With nothing typed in the panel's field: the chosen tags and the most
 * worn of the others, up to the limit, in the alphabet's order, so none of
 * them moves under a finger. Most worn on the open tab, whatever is
 * searched or chosen there: the set does not change with a press, and a
 * tag that only the other tab's documents have - an archive's, say - does
 * not take a place from one that can be pressed.
 *
 * With letters typed: the tags the letters find among all of them - the
 * very name, then the ones that begin with it, then the ones that hold it,
 * the open tab's and the more worn first - up to the limit. A tag of the
 * other tab alone is found too, greyed, with nothing to its name: that
 * says where it is, where no button would say it does not exist.
 *
 * @template {{ name: string, chosen: boolean }} F
 * @param {readonly F[]} facets every tag, in the alphabet's order
 * @param {readonly string[]} common the open tab's tags, the most worn first
 * @param {string} typed what the panel's field holds
 * @param {number} [limit]
 * @returns {F[]}
 */
export function panelTags(facets, common, typed, limit = PANEL_TAGS) {
  if (tagName(typed) !== null) {
    const here = new Set(common.map(tagKey));
    const order = [...common, ...facets.map((facet) => facet.name).filter((name) => !here.has(tagKey(name)))];
    const byKey = new Map(facets.map((facet) => [tagKey(facet.name), facet]));
    return tagCloud(order, typed)
      .tags.slice(0, limit)
      .flatMap((name) => byKey.get(tagKey(name)) ?? []);
  }
  const first = new Set(common.slice(0, limit).map(tagKey));
  return facets.filter((facet) => facet.chosen || first.has(tagKey(facet.name)));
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
 * The rows stand in the order the reader chose (`orderedRows`, D330) -
 * whatever was opened or added last first, unless they picked another. On
 * the read half "In progress first" is that default again: there the mark
 * has said the reading is over, whatever the percent.
 *
 * @template {SavedMeta & { lastReadAt?: number | null, percentRead?: number | null, kind?: "article" | "book" }} T
 * @param {T[]} metas as the stores answer, in any order
 * @param {{
 *   segment: SegmentValue,
 *   query: string,
 *   page: number,
 *   sort?: import("../lib/config.js").LibrarySort,
 *   locale?: string,
 *   tags?: TagFilter,
 * }} shown `sort` left out is the default order, `tags` left out is no
 *   filter by tags
 * @returns {{
 *   rows: T[],
 *   page: number,
 *   pages: number,
 *   matching: number,
 *   asked: number,
 *   inSegment: number,
 *   unread: number,
 *   read: number,
 *   selectable: string[],
 *   tags: TagFilter,
 *   facets: ReturnType<typeof tagFacets>,
 *   common: string[],
 * }} `asked` is how many rows of the tab the search's words left, before
 *   the tags; `tags` is the filter as it was held to the tags that exist;
 *   `common` is the tags of the open tab, the most worn there first
 */
export function libraryView(metas, { segment, query, page, sort = "opened", locale, tags = NO_TAG_FILTER }) {
  const ordered = listedRows(metas, segment);
  const inSegment = orderedRows(ordered, segment === Segment.READ && sort === "started" ? "opened" : sort, locale);
  const asked = inSegment.filter((meta) => rowMatches(meta, query));
  // Every tag of the reading list, both tabs: a chosen tag is held across
  // the tabs, and one the other tab alone wears has a number here - none.
  const known = allTags(
    metas.map((meta) => meta.tags),
    locale,
  );
  const filter = keptTagFilter(tags, known);
  const matching = asked.filter((meta) => passesTags(meta, filter));
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  const elsewhere = metas.length - inSegment.length;
  return {
    rows: matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    page: current,
    pages,
    matching: matching.length,
    asked: asked.length,
    inSegment: inSegment.length,
    unread: segment === Segment.UNREAD ? inSegment.length : elsewhere,
    read: segment === Segment.READ ? inSegment.length : elsewhere,
    selectable: matching.map((meta) => meta.url),
    tags: filter,
    facets: tagFacets(asked, filter, known),
    // By use on this tab, before the search's words and the chosen tags:
    // which buttons the panel shows does not change as the list narrows.
    common: commonTags(
      inSegment.map((meta) => meta.tags),
      locale,
    ),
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
