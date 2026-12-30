import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { LIBRARY_SORTS } from "../src/lib/config.js";
import { Segment } from "../src/lib/store/saved-article.js";
import {
  DETAIL_JOIN,
  PAGE_SIZE,
  articleEntry,
  bookEntry,
  keptPicks,
  NOTE_LEAD_LIMIT,
  libraryView,
  noteLead,
  orderedRows,
  pickedState,
  searchButtonState,
  searchOptionsShown,
  searchableArticle,
  startedFirst,
  uncounted,
  withAllPicked,
} from "../src/reader/list-view.js";

/**
 * @typedef {import("../src/lib/store/saved-article.js").SavedMeta &
 *   { lastReadAt?: number | null, kind?: "article" | "book", note?: string }} ListedMeta
 */

/**
 * @param {number} at
 * @param {Partial<ListedMeta>} [rest]
 * @returns {ListedMeta}
 */
function meta(at, rest = {}) {
  return {
    url: `https://example.org/article/${at}`,
    hostname: "example.org",
    title: `Article ${at}`,
    savedAt: at,
    readAt: null,
    ...rest,
  };
}

describe("searchableArticle", () => {
  it("finds a row by its title and by the site it came from", () => {
    const searchable = searchableArticle(meta(1, { title: "Old Chinese", hostname: "en.wikipedia.org" }));
    for (const word of ["old", "chinese", "wikipedia"]) {
      assert.ok(searchable.includes(word), `misses ${word}`);
    }
  });

  it("finds a row by the reader's note on the document too (D283), and reads the same without one", () => {
    const noted = searchableArticle({ ...meta(1, { title: "Old Chinese" }), note: "Compare with Baxter" });
    assert.ok(noted.includes("baxter"));
    assert.equal(searchableArticle(meta(1, { title: "Old Chinese" })), searchableArticle({ ...meta(1, { title: "Old Chinese" }), note: undefined }));
  });
});

describe("the reader's note on a row (D283)", () => {
  it("rides the entry only when given, for an article and for a book alike", () => {
    const article = articleEntry(meta(1), null, "kept");
    assert.equal(article.note, "kept");
    assert.equal("note" in articleEntry(meta(1), null), false);
    const book = {
      id: "b1",
      title: "A Novel",
      author: null,
      lang: null,
      segmentCount: 3,
      totalChars: 30,
      addedAt: 5,
      readAt: null,
      toc: [],
    };
    assert.equal(bookEntry(book, null, "about the novel").note, "about the novel");
    assert.equal("note" in bookEntry(book, null), false);
  });

});

describe("noteLead - the note folded under a row (D308)", () => {
  it("shows a note of one sentence whole, with nothing behind a chevron", () => {
    assert.deepEqual(noteLead("O Signe Hammarsten Jansson - mamie autorki muminków"), {
      lead: "O Signe Hammarsten Jansson - mamie autorki muminków",
      more: false,
    });
    assert.deepEqual(noteLead("  Compare with Baxter.  "), { lead: "Compare with Baxter.", more: false });
  });

  it("folds a longer note to its first sentence, whole", () => {
    assert.deepEqual(noteLead("Read part 3 again. Compare with Baxter and Sagart."), {
      lead: "Read part 3 again.",
      more: true,
    });
    assert.deepEqual(noteLead("Why? Because of Ham."), { lead: "Why?", more: true });
  });

  it("does not end a sentence at an abbreviation or a number followed by a lowercase word", () => {
    assert.equal(noteLead("Ciekawy tekst, np. o tym, jak pracowały. Druga część.").lead, "Ciekawy tekst, np. o tym, jak pracowały.");
    assert.equal(noteLead("Tekst z 2024 r. o Ham. Reszta.").lead, "Tekst z 2024 r. o Ham.");
  });

  it("ends the opening at a line break the reader typed before a sentence ended", () => {
    assert.deepEqual(noteLead("Compare with Baxter\nand Sagart"), { lead: "Compare with Baxter", more: true });
    assert.deepEqual(noteLead("\n\nFirst line\n"), { lead: "First line", more: false });
  });

  it("cuts only an opening longer than the limit, at a space, with an ellipsis", () => {
    const words = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ");
    const { lead, more } = noteLead(words);
    assert.equal(more, true);
    assert.ok(lead.endsWith("…"));
    assert.ok(Array.from(lead).length <= NOTE_LEAD_LIMIT + 1);
    assert.ok(words.startsWith(lead.slice(0, -1)), "the cut is not at a space");
    assert.match(lead, /word\d+…$/, "the cut splits a word");
    // A long opening with no space at all is cut at the limit.
    const solid = "x".repeat(NOTE_LEAD_LIMIT + 20);
    assert.equal(noteLead(solid).lead, `${"x".repeat(NOTE_LEAD_LIMIT)}…`);
  });
});

describe("uncounted (D226)", () => {
  it("lists the rows without a count of words, skipping the ones already tried", () => {
    const rows = [
      meta(1, { words: 1200 }),
      meta(2),
      meta(3, { words: 0 }),
      meta(4),
      meta(5, { kind: "book" }),
    ];
    assert.deepEqual(
      uncounted(rows, new Set()).map((row) => row.url),
      [rows[1]?.url, rows[3]?.url, rows[4]?.url],
    );
    // Zero is a count - a text of pictures alone was counted and found empty.
    // A row tried once on this page is not asked again, whatever it holds.
    assert.deepEqual(
      uncounted(rows, new Set([rows[3]?.url ?? ""])).map((row) => row.url),
      [rows[1]?.url, rows[4]?.url],
    );
    assert.deepEqual(uncounted([], new Set()), []);
  });
});

describe("libraryView", () => {
  it("shows the segment asked for, most recent activity first", () => {
    const metas = [meta(1), meta(2, { readAt: 9 }), meta(3)];

    const unread = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 1 });
    assert.deepEqual(unread.rows.map((one) => one.savedAt), [3, 1]);
    assert.deepEqual([unread.matching, unread.inSegment], [2, 2]);

    const read = libraryView(metas, { segment: Segment.READ, query: "", page: 1 });
    assert.deepEqual(read.rows.map((one) => one.savedAt), [2]);
  });

  it("raises the row read last above rows saved after it, in both segments", () => {
    const metas = [
      meta(1, { lastReadAt: 50 }),
      meta(2),
      meta(3),
      meta(4, { readAt: 9, lastReadAt: 40 }),
      meta(5, { readAt: 9 }),
    ];

    const unread = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 1 });
    assert.deepEqual(unread.rows.map((one) => one.savedAt), [1, 3, 2]);

    const read = libraryView(metas, { segment: Segment.READ, query: "", page: 1 });
    assert.deepEqual(read.rows.map((one) => one.savedAt), [4, 5]);
  });

  it("cuts a long segment into pages and says how many there are", () => {
    const metas = Array.from({ length: 120 }, (_, at) => meta(at));

    const first = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 1 });
    assert.equal(first.rows.length, PAGE_SIZE);
    assert.equal(first.rows[0]?.savedAt, 119);
    assert.deepEqual([first.page, first.pages, first.matching], [1, 3, 120]);

    const third = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 3 });
    assert.equal(third.rows.length, 120 - 2 * PAGE_SIZE);
    assert.equal(third.rows[0]?.savedAt, 119 - 2 * PAGE_SIZE);
  });

  it("turns pages without losing a row at the seams", () => {
    const metas = Array.from({ length: 120 }, (_, at) => meta(at));

    const first = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 1 });
    const second = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 2 });
    assert.equal(second.rows[0]?.savedAt, (first.rows.at(-1)?.savedAt ?? 0) - 1);
  });

  it("clamps a page the list no longer reaches, instead of showing a blank one", () => {
    // A delete takes the last row of the last page; a filter narrows pages
    // away. Either way the reader must land on a page that exists.
    const metas = Array.from({ length: PAGE_SIZE + 10 }, (_, at) => meta(at));

    assert.equal(libraryView(metas, { segment: Segment.UNREAD, query: "", page: 9 }).page, 2);
    assert.equal(libraryView(metas, { segment: Segment.UNREAD, query: "", page: 0 }).page, 1);
  });

  it("has one page to offer even when it is empty", () => {
    const view = libraryView([], { segment: Segment.UNREAD, query: "", page: 3 });
    assert.deepEqual([view.page, view.pages, view.matching, view.inSegment], [1, 1, 0, 0]);
    assert.deepEqual(view.rows, []);
  });

  it("filters by title and by site, whichever the reader remembers", () => {
    const metas = [
      meta(1, { title: "Old Chinese" }),
      meta(2, { title: "Grand Tour", hostname: "cycling.example" }),
      meta(3, { title: "Varieties of Chinese" }),
    ];

    const byTitle = libraryView(metas, { segment: Segment.UNREAD, query: "CHINESE", page: 1 });
    assert.deepEqual(byTitle.rows.map((one) => one.savedAt), [3, 1]);

    const bySite = libraryView(metas, { segment: Segment.UNREAD, query: "cycling", page: 1 });
    assert.deepEqual(bySite.rows.map((one) => one.savedAt), [2]);
  });

  it("filters by the reader's note on the document as well (D283)", () => {
    const metas = [
      meta(1, { title: "Old Chinese", note: "compare with Baxter" }),
      meta(2, { title: "Grand Tour" }),
    ];
    const byNote = libraryView(metas, { segment: Segment.UNREAD, query: "baxter", page: 1 });
    assert.deepEqual(byNote.rows.map((one) => one.savedAt), [1]);
    // Every word somewhere in the row - the title and the note together.
    const across = libraryView(metas, { segment: Segment.UNREAD, query: "chinese baxter", page: 1 });
    assert.deepEqual(across.rows.map((one) => one.savedAt), [1]);
  });

  it("needs every word of the query somewhere in the row", () => {
    const metas = [meta(1, { title: "Old Chinese" }), meta(2, { title: "Varieties of Chinese" })];

    const view = libraryView(metas, { segment: Segment.UNREAD, query: "old chinese", page: 1 });
    assert.deepEqual(view.rows.map((one) => one.savedAt), [1]);
  });

  it("searches only the segment on screen", () => {
    const metas = [meta(1, { title: "Old Chinese", readAt: 9 }), meta(2, { title: "Grand Tour" })];

    const view = libraryView(metas, { segment: Segment.UNREAD, query: "chinese", page: 1 });
    assert.deepEqual([view.matching, view.inSegment], [0, 1]);
  });

  it("tells a filtered-out list from an empty segment", () => {
    // Two different sentences on screen hang on this: "no match" needs
    // `inSegment` to stay above zero when only the filter emptied the rows.
    const view = libraryView([meta(1)], { segment: Segment.UNREAD, query: "nothing like this", page: 1 });
    assert.deepEqual([view.matching, view.inSegment], [0, 1]);
    assert.deepEqual(view.rows, []);
  });

  it("counts both whole segments for the tabs, whichever one is showing", () => {
    const metas = [meta(1), meta(2, { readAt: 9 }), meta(3), meta(4, { readAt: 9 })];

    const unread = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 1 });
    const read = libraryView(metas, { segment: Segment.READ, query: "", page: 1 });
    assert.deepEqual([unread.unread, unread.read], [2, 2]);
    assert.deepEqual([read.unread, read.read], [2, 2]);
  });

  it("keeps the tab counts whole under a filter and across pages", () => {
    // The tab labels wear these numbers: a filter or a turned page narrows
    // the rows on screen, never what the tabs say they hold.
    const metas = Array.from({ length: PAGE_SIZE + 10 }, (_, at) =>
      meta(at, at % 2 === 0 ? { readAt: 9 } : {}),
    );

    const filtered = libraryView(metas, { segment: Segment.UNREAD, query: "article 1", page: 2 });
    assert.ok(filtered.matching < filtered.inSegment);
    assert.deepEqual([filtered.unread, filtered.read], [PAGE_SIZE / 2 + 5, PAGE_SIZE / 2 + 5]);
  });

  it("offers Select all the segment as filtered, every page of it, books included", () => {
    // Every page: the filter is how a reader says "these", a page is only
    // what fits on one screen - and since D218 a book is a document the
    // selection's file carries, so its row is offered like an article's.
    // 120 rows: the odd ones unread, the even ones read, every fourth a book.
    const metas = Array.from({ length: 120 }, (_, i) => i + 1).map((at) =>
      meta(at, { kind: at % 4 === 0 ? "book" : "article", readAt: at % 2 === 0 ? 9 : null }),
    );
    const unread = libraryView(metas, { segment: Segment.UNREAD, query: "", page: 2 });
    assert.equal(unread.rows.length, 10);
    assert.equal(unread.selectable.length, 60);
    // The read half holds the thirty books, offered like the articles.
    const read = libraryView(metas, { segment: Segment.READ, query: "", page: 1 });
    assert.equal(read.selectable.length, 60);
    const books = new Set(metas.filter((one) => one.kind === "book").map((one) => one.url));
    assert.equal(read.selectable.filter((url) => books.has(url)).length, 30);
  });
});

describe("the order the list stands in (D330)", () => {
  /**
   * A row as the list holds it: when it was saved, how far it is read and
   * when it was read last.
   *
   * @param {number} at
   * @param {number | null} percent
   * @param {number | null} read
   * @param {Partial<ListedMeta>} [rest]
   */
  const row = (at, percent, read, rest = {}) => ({ ...meta(at, rest), percentRead: percent, lastReadAt: read });

  /** @param {{ savedAt: number }[]} rows */
  const saved = (rows) => rows.map((one) => one.savedAt);

  it("is by default whatever was opened or added last - a page added a moment ago leads three started documents", () => {
    const rows = [
      row(100, 27, 500),
      row(50, 5, 600),
      row(30, 60, 700),
      row(900, null, null), // added last, opened from its site: no place in it yet
      row(20, 100, 800), // read to its end a moment before that
    ];
    const view = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1 });
    assert.deepEqual(saved(view.rows), [900, 20, 30, 50, 100]);
    // The order by name is the same order.
    const named = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "opened" });
    assert.deepEqual(saved(named.rows), saved(view.rows));
  });

  it("is the default for a name it does not know", () => {
    const rows = [row(1, 30, 3), row(900, null, null)];
    const sort = /** @type {import("../src/lib/config.js").LibrarySort} */ (/** @type {unknown} */ ("by-colour"));
    assert.deepEqual(saved(orderedRows(rows, sort)), [1, 900]);
    assert.equal(orderedRows(rows, "opened"), rows, "the default order is the rows as they came");
  });

  it("'In progress first' puts every started document first, the one read last on top, and the rest keep their order", () => {
    const rows = [
      row(900, null, null), // saved last, never opened
      row(800, null, null),
      row(100, 27, 500), // started long ago
      row(700, null, null),
      row(50, 5, 600), // started, read later than the one above
      row(40, 40, 400),
      row(30, 40, 300), // a fourth started one: no three-row limit any more
    ];
    const view = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "started" });
    assert.deepEqual(saved(view.rows), [50, 100, 40, 30, 900, 800, 700]);
  });

  it("counts as started neither a row never opened, nor one read to its end, nor one with no reading on record", () => {
    const rows = [
      row(1, 0, 900), // opened, nothing read
      row(2, 100, 800), // read to the end, the mark not set
      row(3, null, 700),
      row(4, 50, null), // a percent with no clock under it
      row(5, 12, 100),
    ];
    assert.deepEqual(saved(startedFirst(rows)), [5, 1, 2, 3, 4]);
    // Nothing started: the very rows, untouched.
    const plain = [row(1, null, null), row(2, 100, 5)];
    assert.equal(startedFirst(plain), plain);
  });

  it("'In progress first' leads the first page only, under a filter too, and never the read half", () => {
    /** @type {ReturnType<typeof row>[]} */
    const many = [];
    for (let at = 1; at <= PAGE_SIZE + 5; at += 1) many.push(row(at * 10, null, null));
    many.push(row(1, 30, 3)); // the oldest row of all, in the middle of being read
    const first = libraryView(many, { segment: Segment.UNREAD, query: "", page: 1, sort: "started" });
    assert.equal(first.rows[0]?.savedAt, 1);
    const second = libraryView(many, { segment: Segment.UNREAD, query: "", page: 2, sort: "started" });
    assert.ok(!second.rows.some((one) => one.savedAt === 1), "the started row stands on two pages");
    assert.equal(first.rows.length + second.rows.length, many.length);

    const named = [row(900, null, null, { title: "Alpha" }), row(1, 30, 3, { title: "Alpha two" }), row(800, 60, 9, { title: "Beta" })];
    const filtered = libraryView(named, { segment: Segment.UNREAD, query: "alpha", page: 1, sort: "started" });
    assert.deepEqual(saved(filtered.rows), [1, 900]);

    // A read row's mark has said the reading is over: the read half stands
    // in the default order under this name.
    const read = [row(900, null, null, { readAt: 5 }), row(1, 30, 3, { readAt: 5 })];
    assert.deepEqual(
      saved(libraryView(read, { segment: Segment.READ, query: "", page: 1, sort: "started" }).rows),
      [900, 1],
    );
  });

  it("orders by the day of adding in both directions, whatever was read since", () => {
    const rows = [row(200, 40, 9000), row(300, null, null), row(100, null, 8000)];
    const newest = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "added" });
    assert.deepEqual(saved(newest.rows), [300, 200, 100]);
    const oldest = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "added-oldest" });
    assert.deepEqual(saved(oldest.rows), [100, 200, 300]);
  });

  it("orders titles as the language does: case and accents aside, numbers by value, like titles as they came", () => {
    const rows = [
      row(1, null, null, { title: "Zebra" }),
      row(2, null, null, { title: "część 10" }),
      row(3, null, null, { title: "Część 2" }),
      row(4, null, null, { title: "alfa" }),
      row(5, null, null, { title: "Łódź" }),
      row(6, null, null, { title: "Alfa" }), // the same title to the collator: added later, so it stands first
    ];
    const view = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "title", locale: "pl" });
    assert.deepEqual(
      view.rows.map((one) => one.title),
      ["Alfa", "alfa", "Część 2", "część 10", "Łódź", "Zebra"],
    );
  });

  it("orders by length in both directions, a text not counted yet after the counted ones either way", () => {
    const rows = [
      row(1, null, null, { words: 5000 }),
      row(2, null, null), // from before the count
      row(3, null, null, { words: 300 }),
      row(4, null, null, { words: 0 }), // pictures alone: counted, and nothing to read
      row(5, null, null, { words: 300 }), // as long as another: added later, so it stands first
    ];
    const shortest = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "shortest" });
    assert.deepEqual(saved(shortest.rows), [4, 5, 3, 1, 2]);
    const longest = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "longest" });
    assert.deepEqual(saved(longest.rows), [1, 5, 3, 4, 2]);
  });

  it("never rearranges the rows it was handed", () => {
    const rows = [row(1, null, null, { title: "b", words: 2 }), row(2, 30, 5, { title: "a", words: 1 })];
    const before = saved(rows);
    for (const sort of LIBRARY_SORTS) orderedRows(rows, sort, "en");
    assert.deepEqual(saved(rows), before);
  });

  it("counts the rows like any other order: the tabs, the pages and Select all see the same list", () => {
    const rows = [row(900, null, null), row(1, 30, 3), row(800, null, null, { readAt: 7 })];
    const view = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1 });
    assert.equal(view.unread, 2);
    assert.equal(view.read, 1);
    assert.deepEqual(view.selectable, [meta(900).url, meta(1).url]);
    const started = libraryView(rows, { segment: Segment.UNREAD, query: "", page: 1, sort: "started" });
    assert.deepEqual(started.selectable, [meta(1).url, meta(900).url]);
  });
});

describe("the mark between the facts under a title (D313)", () => {
  it("is one middle dot with air around it", () => {
    assert.equal(DETAIL_JOIN, ` ${String.fromCodePoint(0x00b7)} `);
  });
});

describe("the selection (D152)", () => {
  const covered = ["a", "b", "c"];

  it("shows Select all clear, half-ticked or ticked over the rows it covers", () => {
    assert.equal(pickedState(covered, new Set()), "none");
    assert.equal(pickedState(covered, new Set(["b"])), "some");
    assert.equal(pickedState(covered, new Set(["a", "b", "c"])), "all");
    // A tick elsewhere is not one of these rows.
    assert.equal(pickedState(covered, new Set(["z"])), "none");
    assert.equal(pickedState([], new Set(["a"])), "none");
  });

  it("ticks and clears only the rows Select all covers, keeping the others", () => {
    // A tick made on the other segment or under another filter was the
    // reader's own; the box over this view must not take it away.
    const ticked = withAllPicked(new Set(["z"]), covered, true);
    assert.deepEqual([...ticked].sort(), ["a", "b", "c", "z"]);

    const cleared = withAllPicked(ticked, covered, false);
    assert.deepEqual([...cleared], ["z"]);
  });

  it("drops a tick whose document is gone, and holds a book like an article", () => {
    const entries = [
      { url: "a", kind: /** @type {const} */ ("article") },
      { url: "book:1", kind: /** @type {const} */ ("book") },
    ];
    const kept = keptPicks(new Set(["a", "deleted", "book:1"]), entries);
    assert.deepEqual([...kept].sort(), ["a", "book:1"]);
  });
});

describe("the line with the box for the saved texts (D315)", () => {
  const nothing = { entered: false, query: "", texts: false, results: false };

  it("is not there over a list nobody is searching", () => {
    assert.equal(searchOptionsShown(nothing), false);
  });

  it("comes once the field has been entered, and stays for as long as anything of a search is on screen", () => {
    assert.equal(searchOptionsShown({ ...nothing, entered: true }), true);
    assert.equal(searchOptionsShown({ ...nothing, query: "x" }), true);
    assert.equal(searchOptionsShown({ ...nothing, texts: true }), true);
    assert.equal(searchOptionsShown({ ...nothing, results: true }), true);
  });

  it("counts a field holding only air as holding something - the field shows it, and the cross takes it back", () => {
    assert.equal(searchOptionsShown({ ...nothing, query: " " }), true);
  });
});

describe("searchButtonState", () => {
  it("has nothing to press over an empty box, whichever the scope", () => {
    for (const texts of [false, true]) {
      assert.deepEqual(
        searchButtonState({ query: "", applied: "", texts }),
        { enabled: false, stale: false },
      );
    }
  });

  it("takes any word over the titles, but two characters over the texts", () => {
    assert.deepEqual(searchButtonState({ query: "t", applied: "", texts: false }), {
      enabled: true,
      stale: true,
    });
    assert.deepEqual(searchButtonState({ query: "t", applied: "", texts: true }), {
      enabled: false,
      stale: false,
    });
    assert.equal(searchButtonState({ query: "te", applied: "", texts: true }).enabled, true);
  });

  it("is lit while the box holds words the list was not narrowed by", () => {
    assert.equal(searchButtonState({ query: "test", applied: "", texts: false }).stale, true);
    assert.equal(searchButtonState({ query: "testy", applied: "test", texts: true }).stale, true);
    assert.equal(searchButtonState({ query: "test", applied: "test", texts: false }).stale, false);
    assert.equal(searchButtonState({ query: "test", applied: "test", texts: true }).stale, false);
  });

  it("does not light up over trailing air", () => {
    assert.equal(searchButtonState({ query: "test ", applied: "test", texts: false }).stale, false);
    assert.equal(searchButtonState({ query: " test", applied: "test ", texts: true }).stale, false);
  });

  it("never lights a greyed button", () => {
    // A single character over the texts: not pressable, so not a cue either,
    // even though the list stands narrowed by something else.
    assert.deepEqual(searchButtonState({ query: "t", applied: "test", texts: true }), {
      enabled: false,
      stale: false,
    });
  });
});
