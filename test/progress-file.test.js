import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import {
  PROGRESS_ENTRY,
  bookProgress,
  fromProgressFile,
  plannedDocuments,
  plannedTagged,
  plannedTitled,
  progressOfIndex,
  progressPlan,
  toProgressFile,
} from "../src/lib/store/progress-file.js";

/**
 * Reading progress between a reader's own devices (D311): what the backup
 * of everything says about the books, and which of the file's places and
 * read marks a device takes into the documents it already has.
 */

/**
 * @param {string} id
 * @param {Partial<import("../src/lib/store/book.js").BookMeta>} [rest]
 * @returns {import("../src/lib/store/book.js").BookMeta}
 */
function book(id, rest = {}) {
  return {
    id,
    title: `Title of ${id}`,
    author: "An Author",
    lang: "en",
    segmentCount: 12,
    totalChars: 480000,
    addedAt: 100,
    readAt: null,
    toc: [],
    cut: 3,
    ...rest,
  };
}

/**
 * @param {string} docId
 * @param {number} updatedAt
 * @param {Partial<import("../src/lib/reader/position.js").ReadingPosition>} [rest]
 * @returns {import("../src/lib/reader/position.js").ReadingPosition}
 */
function place(docId, updatedAt, rest = {}) {
  return { docId, segmentIndex: 2, blockIndex: 7, updatedAt, ...rest };
}

/**
 * @param {string} path
 * @param {{
 *   readAt?: number | null,
 *   position?: import("../src/lib/reader/position.js").ReadingPosition,
 *   content?: string,
 *   tags?: string[],
 *   title?: string,
 *   originalTitle?: string,
 *   changed?: import("../src/lib/store/changed.js").Changed,
 * }} [rest]
 */
function fileArticle(path, rest = {}) {
  return { url: `https://example.com/${path}`, title: `Title of ${path}`, readAt: null, content: `<p>Body of ${path}</p>`, ...rest };
}

/**
 * @param {string} path
 * @param {number | null} [readAt]
 * @param {string[]} [tags]
 * @param {{ title?: string, originalTitle?: string, changed?: import("../src/lib/store/changed.js").Changed }} [rest]
 */
function hereArticle(path, readAt = null, tags, rest = {}) {
  return { url: `https://example.com/${path}`, title: `Title of ${path}`, readAt, ...(tags === undefined ? {} : { tags }), ...rest };
}

/** This device's clock in every plan below: later than every moment the rows use. */
const NOW = 1_000_000;

/**
 * The plan as the page makes it, at the clock above.
 *
 * @param {import("../src/lib/store/progress-file.js").FileProgress} file
 * @param {import("../src/lib/store/progress-file.js").ProgressLibrary} library
 * @param {number} [now]
 */
function planned(file, library, now = NOW) {
  return progressPlan(file, library, now);
}

describe("the books' progress in the backup of everything (D311)", () => {
  it("is written for every book that has a place or a read mark, named the way a book is found on another device", () => {
    const shelf = [
      book("a"),
      book("b", { readAt: 900 }),
      // A book nobody opened says nothing, and is left out.
      book("c"),
      // The name the book came with is what finds it again (D307).
      book("d", { title: "My own name for it", originalTitle: "The Title It Came With" }),
      // A row from before the cut had a version reads as the cut of 1.
      book("e", { cut: undefined }),
    ];
    const positions = new Map([
      ["a", place("a", 500, { percent: 40, offset: 12 })],
      ["d", place("d", 600)],
      ["e", place("e", 700)],
    ]);
    const text = toProgressFile(shelf, positions);
    assert.match(text, /"format": "reread-progress"/);
    assert.equal(PROGRESS_ENTRY, "progress.json");
    const { books, invalid } = fromProgressFile(text);
    assert.equal(invalid, 0);
    assert.deepEqual(
      books.map((entry) => entry.id),
      ["a", "b", "d", "e"],
    );
    assert.deepEqual(books[0], {
      id: "a",
      title: "Title of a",
      author: "An Author",
      cut: 3,
      segmentCount: 12,
      totalChars: 480000,
      readAt: null,
      position: place("a", 500, { percent: 40, offset: 12 }),
    });
    assert.equal(books[1]?.readAt, 900);
    assert.equal(books[1]?.position, undefined);
    assert.equal(books[2]?.title, "The Title It Came With");
    // The reader's own name travels beside it (D356), to reach the same
    // book on the other device.
    assert.equal(books[2]?.renamed, "My own name for it");
    assert.equal(books[1]?.renamed, undefined);
    assert.equal(books[3]?.cut, 1);
  });

  it("carries nothing of the book but its name, its cut and the reader's progress", () => {
    const text = toProgressFile([book("a", { readAt: 5, toc: [], words: 90000, lang: "pl" })], new Map());
    const row = JSON.parse(text).books[0];
    assert.deepEqual(Object.keys(row).sort(), ["author", "cut", "id", "readAt", "segmentCount", "title", "totalChars"]);
  });

  it("reads a text that is not the file as no progress, and drops a broken entry between good ones", () => {
    assert.deepEqual(fromProgressFile("not json"), { books: [], invalid: 0 });
    assert.deepEqual(fromProgressFile(JSON.stringify({ format: "reread-backup", books: [] })), { books: [], invalid: 0 });
    assert.deepEqual(fromProgressFile(JSON.stringify({ format: "reread-progress" })), { books: [], invalid: 0 });
    const good = { id: "a", title: "A", author: null, cut: 1, segmentCount: 3, totalChars: 900, readAt: 50 };
    const { books, invalid } = fromProgressFile(
      JSON.stringify({
        format: "reread-progress",
        version: 1,
        books: [
          good,
          // No name to find the book by.
          { ...good, id: "b", title: "" },
          // A cut that is not one.
          { ...good, id: "c", segmentCount: 0 },
          // Neither a place nor a mark: nothing said.
          { ...good, id: "d", readAt: null },
          // A torn place with a mark beside it: the mark stands alone.
          { ...good, id: "e", position: { segmentIndex: -1, blockIndex: 0, updatedAt: 9 } },
          // The same id again is one book, the first.
          { ...good, readAt: 99 },
          "nonsense",
        ],
      }),
    );
    assert.equal(invalid, 4);
    assert.deepEqual(
      books.map((entry) => [entry.id, entry.readAt, entry.position]),
      [
        ["a", 50, undefined],
        ["e", 50, undefined],
      ],
    );
  });

  it("is read off the books' index for a backup written before the entry existed", () => {
    const index = [
      { meta: book("a"), position: place("a", 500) },
      { meta: book("b") },
      { meta: book("c", { readAt: 7 }) },
    ];
    assert.deepEqual(progressOfIndex(index), [bookProgress(book("a"), place("a", 500)), bookProgress(book("c", { readAt: 7 }), undefined)]);
  });
});

describe("which of the file's progress a device takes (D311)", () => {
  /** @returns {import("../src/lib/store/progress-file.js").ProgressLibrary} */
  const empty = () => ({ articles: [], books: [], positions: new Map() });

  it("takes an article's place only when the reader moved to the file's later, or there is none here", () => {
    const later = fileArticle("later", { position: place("https://example.com/later", 900, { blockIndex: 9 }) });
    const earlier = fileArticle("earlier", { position: place("https://example.com/earlier", 100, { blockIndex: 9 }) });
    const same = fileArticle("same", { position: place("https://example.com/same", 500, { blockIndex: 9 }) });
    const fresh = fileArticle("fresh", { position: place("https://example.com/fresh", 5) });
    const plan = planned(
      { articles: [later, earlier, same, fresh], books: [] },
      {
        ...empty(),
        articles: [hereArticle("later"), hereArticle("earlier"), hereArticle("same"), hereArticle("fresh")],
        positions: new Map([
          ["https://example.com/later", place("https://example.com/later", 500)],
          ["https://example.com/earlier", place("https://example.com/earlier", 500)],
          ["https://example.com/same", place("https://example.com/same", 500)],
        ]),
      },
    );
    assert.deepEqual(
      plan.articlePlaces.map((entry) => entry.url),
      ["https://example.com/later", "https://example.com/fresh"],
    );
    // The file's text rides along: the page writes the place only where the
    // text stored here is the same one.
    assert.equal(plan.articlePlaces[0]?.content, "<p>Body of later</p>");
    assert.deepEqual(plan.articlePlaces[0]?.position, place("https://example.com/later", 900, { blockIndex: 9, movedAt: 900 }));
  });

  it("takes a read mark where the document is unread here, and from a file that keeps no moments never takes one away", () => {
    const plan = planned(
      {
        articles: [fileArticle("read-there", { readAt: 700 }), fileArticle("read-both", { readAt: 700 }), fileArticle("read-here")],
        books: [],
      },
      { ...empty(), articles: [hereArticle("read-there"), hereArticle("read-both", 300), hereArticle("read-here", 300)] },
    );
    // The mark is a moment itself, and that is the moment the row will say
    // it was changed at.
    assert.deepEqual(plan.articlesRead, [{ url: "https://example.com/read-there", readAt: 700, at: 700 }]);
    assert.deepEqual(plan.articlePlaces, []);
  });

  it("leaves alone an article that is not here - the import adds it with everything it has - and hears a twice-named one once", () => {
    const twice = [
      fileArticle("twice", { readAt: 10 }),
      fileArticle("twice", { readAt: 99, position: place("https://example.com/twice", 900) }),
    ];
    const plan = planned(
      { articles: [fileArticle("not-here", { readAt: 5, position: place("https://example.com/not-here", 9) }), ...twice], books: [] },
      { ...empty(), articles: [hereArticle("twice")] },
    );
    assert.deepEqual(plan.articlesRead, [{ url: "https://example.com/twice", readAt: 10, at: 10 }]);
    assert.deepEqual(plan.articlePlaces, []);
  });

  it("finds a book by its id, or by its name when exactly one book here answers to it", () => {
    const there = bookProgress(book("their-id", { title: "Dune", author: "Frank Herbert", readAt: 800 }), place("their-id", 900));
    // By name, under this device's own id - also when the reader renamed it here.
    const renamed = book("my-id", { title: "Dune (reread)", originalTitle: "Dune", author: "Frank Herbert" });
    const byName = planned({ articles: [], books: [there] }, { ...empty(), books: [renamed] });
    assert.deepEqual(byName.bookPlaces, [place("my-id", 900, { movedAt: 900 })]);
    assert.deepEqual(byName.booksRead, [{ id: "my-id", readAt: 800, at: 800 }]);
    // By id first, whatever the names say.
    const byId = planned(
      { articles: [], books: [there] },
      { ...empty(), books: [book("their-id", { title: "Another name", author: null }), renamed] },
    );
    assert.deepEqual(byId.bookPlaces, [place("their-id", 900, { movedAt: 900 })]);
    // Two copies of one book: nobody can say which the reader meant.
    const twins = planned(
      { articles: [], books: [there] },
      { ...empty(), books: [renamed, book("second", { title: "Dune", author: "Frank Herbert" })] },
    );
    assert.deepEqual(twins.bookPlaces, []);
    assert.deepEqual(twins.booksRead, []);
    // Another author is another book.
    const other = planned({ articles: [], books: [there] }, { ...empty(), books: [book("x", { title: "Dune", author: "Somebody Else" })] });
    assert.equal(plannedDocuments(other), 0);
  });

  it("takes a book's place only where the book is cut the same way, and says how many were not", () => {
    const there = bookProgress(book("a"), place("a", 900));
    for (const [name, mine] of /** @type {[string, import("../src/lib/store/book.js").BookMeta][]} */ ([
      ["another version of the cut", book("a", { cut: 2 })],
      ["another number of parts", book("a", { segmentCount: 13 })],
      ["another length", book("a", { totalChars: 480001 })],
    ])) {
      const plan = planned({ articles: [], books: [there] }, { ...empty(), books: [mine] });
      assert.deepEqual(plan.bookPlaces, [], name);
      assert.equal(plan.recut, 1, name);
    }
    // The read mark is about the book, not about a paragraph: it is taken
    // whatever the cut.
    const marked = bookProgress(book("a", { readAt: 400 }), place("a", 900));
    const plan = planned({ articles: [], books: [marked] }, { ...empty(), books: [book("a", { cut: 2 })] });
    assert.deepEqual(plan.booksRead, [{ id: "a", readAt: 400, at: 400 }]);
    // And an earlier place in a book cut otherwise is nobody's loss.
    const stale = planned(
      { articles: [], books: [there] },
      { ...empty(), books: [book("a", { cut: 2 })], positions: new Map([["a", place("a", 950)]]) },
    );
    assert.equal(stale.recut, 0);
  });

  it("counts a document once however much of it moves", () => {
    const plan = planned(
      {
        articles: [fileArticle("one", { readAt: 5, position: place("https://example.com/one", 9) }), fileArticle("two", { readAt: 6 })],
        books: [bookProgress(book("a", { readAt: 7 }), place("a", 9))],
      },
      { ...empty(), articles: [hereArticle("one"), hereArticle("two")], books: [book("a")] },
    );
    assert.equal(plannedDocuments(plan), 3);
    assert.equal(plannedDocuments(planned({ articles: [], books: [] }, empty())), 0);
  });
});

describe("tags in the books' progress (D333)", () => {
  it("writes a book's tags, and a book that has only tags", () => {
    const file = toProgressFile(
      [book("read", { readAt: 400, tags: ["classics"] }), book("only-tags", { tags: ["to read", "ai"] }), book("silent")],
      new Map(),
    );
    const { books } = fromProgressFile(file);
    assert.deepEqual(
      books.map(({ id, tags }) => ({ id, tags })),
      [
        { id: "read", tags: ["classics"] },
        { id: "only-tags", tags: ["to read", "ai"] },
      ],
    );
  });

  it("leaves the field out of a book with no tags", () => {
    const file = toProgressFile([book("read", { readAt: 400 }), book("empty", { readAt: 400, tags: [] })], new Map());
    assert.doesNotMatch(file, /"tags"/);
    assert.deepEqual(
      fromProgressFile(file).books.map((entry) => "tags" in entry),
      [false, false],
    );
  });

  it("reads the names by the rule of every name, and anything else as no tags", () => {
    const entry = { id: "b", title: "T", author: null, cut: 3, segmentCount: 2, totalChars: 9, readAt: 5 };
    const read = (/** @type {unknown} */ tags) =>
      fromProgressFile(JSON.stringify({ format: "reread-progress", version: 1, books: [{ ...entry, tags }] })).books[0]?.tags;
    assert.deepEqual(read(["#one", " two ", "ONE", 3]), ["one", "two"]);
    assert.equal(read("one"), undefined);
    assert.equal(read([]), undefined);
  });

  it("drops an entry that has no place, no mark and no tags", () => {
    const entry = { id: "b", title: "T", author: null, cut: 3, segmentCount: 2, totalChars: 9, readAt: null };
    const file = JSON.stringify({ format: "reread-progress", version: 1, books: [entry, { ...entry, id: "c", tags: ["x"] }] });
    const parsed = fromProgressFile(file);
    assert.deepEqual(
      parsed.books.map(({ id }) => id),
      ["c"],
    );
    assert.equal(parsed.invalid, 1);
  });

  it("reads a book's tags off the index of a backup written before the entry", () => {
    const books = progressOfIndex([{ meta: book("tagged", { tags: ["x"] }) }, { meta: book("silent") }]);
    assert.deepEqual(
      books.map(({ id, tags }) => ({ id, tags })),
      [{ id: "tagged", tags: ["x"] }],
    );
  });
});

describe("which of the file's tags a device takes (D333)", () => {
  /** @returns {import("../src/lib/store/progress-file.js").ProgressLibrary} */
  const empty = () => ({ articles: [], books: [], positions: new Map() });

  it("adds the file's tags to an article already here, and writes its whole set", () => {
    const plan = planned(
      {
        articles: [
          fileArticle("more", { tags: ["there", "both"] }),
          fileArticle("same", { tags: ["both"] }),
          fileArticle("fewer", { tags: [] }),
          fileArticle("none"),
          fileArticle("not-here", { tags: ["there"] }),
        ],
        books: [],
      },
      {
        ...empty(),
        articles: [
          hereArticle("more", null, ["here", "both"]),
          hereArticle("same", null, ["both"]),
          hereArticle("fewer", null, ["here"]),
          hereArticle("none"),
        ],
      },
    );
    assert.deepEqual(plan.articleTags, [{ url: "https://example.com/more", tags: ["here", "both", "there"] }]);
    assert.equal(plannedTagged(plan), 1);
    // A tag is not reading progress: the offer's line about progress does
    // not count a document that only gets tags.
    assert.equal(plannedDocuments(plan), 0);
  });

  it("puts a tag on in the spelling the reading list here has, books' tags included", () => {
    const plan = planned(
      { articles: [fileArticle("a", { tags: ["ai", "TRAVEL"] })], books: [] },
      { ...empty(), articles: [hereArticle("a"), hereArticle("b", null, ["AI"])], books: [book("x", { tags: ["Travel"] })] },
    );
    assert.deepEqual(plan.articleTags, [{ url: "https://example.com/a", tags: ["AI", "Travel"] }]);
  });

  it("speaks for an article with the file's first row, as the places do", () => {
    const plan = planned(
      { articles: [fileArticle("twice", { tags: ["first"] }), fileArticle("twice", { tags: ["second"] })], books: [] },
      { ...empty(), articles: [hereArticle("twice")] },
    );
    assert.deepEqual(plan.articleTags, [{ url: "https://example.com/twice", tags: ["first"] }]);
  });

  it("adds a book's tags by its id or by its only namesake, under the id it has here", () => {
    const here = [book("mine", { tags: ["here"] }), book("named", { title: "One of a kind" })];
    const plan = planned(
      {
        articles: [],
        books: [
          { ...bookProgress(book("mine", { tags: ["there"] }), undefined) },
          { ...bookProgress(book("theirs", { title: "One of a kind", tags: ["there"] }), undefined) },
          { ...bookProgress(book("stranger", { title: "Nobody has it", tags: ["there"] }), undefined) },
        ],
      },
      { ...empty(), books: here },
    );
    assert.deepEqual(plan.bookTags, [
      { id: "mine", tags: ["here", "there"] },
      { id: "named", tags: ["there"] },
    ]);
    assert.equal(plannedTagged(plan), 2);
  });

  it("takes a book's tags whatever its cut - a tag is about the book, not about a place in it", () => {
    const plan = planned(
      { articles: [], books: [bookProgress(book("recut", { cut: 2, segmentCount: 99, tags: ["there"] }), place("recut", 900))] },
      { ...empty(), books: [book("recut")] },
    );
    assert.deepEqual(plan.bookTags, [{ id: "recut", tags: ["there"] }]);
    assert.equal(plan.recut, 1);
  });

  it("plans nothing where the file adds nothing", () => {
    const plan = planned(
      { articles: [fileArticle("a", { tags: ["x"] })], books: [bookProgress(book("b", { readAt: 5, tags: ["y"] }), undefined)] },
      { ...empty(), articles: [hereArticle("a", null, ["X"])], books: [book("b", { readAt: 5, tags: ["y", "z"] })] },
    );
    assert.deepEqual(plan.articleTags, []);
    assert.deepEqual(plan.bookTags, []);
    assert.equal(plannedTagged(plan), 0);
  });
});

describe("the later change wins, part by part (D356)", () => {
  /** @returns {import("../src/lib/store/progress-file.js").ProgressLibrary} */
  const empty = () => ({ articles: [], books: [], positions: new Map() });

  it("takes a read mark off where the file took it off later than it was put on here", () => {
    const plan = planned(
      {
        articles: [
          // Marked unread again there at 900; read here since 300.
          fileArticle("unread-later", { changed: { read: 900 } }),
          // Marked unread there at 200, before it was read here at 300.
          fileArticle("unread-earlier", { changed: { read: 200 } }),
          // Read there at 700; marked unread again here at 800.
          fileArticle("unmarked-here-since", { readAt: 700 }),
          // Read there at 700; marked unread here at 600, before that.
          fileArticle("unmarked-here-before", { readAt: 700 }),
          // Read on both: the moments differ and the reader sees no difference.
          fileArticle("read-both", { readAt: 900, changed: { read: 900 } }),
        ],
        books: [],
      },
      {
        ...empty(),
        articles: [
          hereArticle("unread-later", 300),
          hereArticle("unread-earlier", 300),
          hereArticle("unmarked-here-since", null, undefined, { changed: { read: 800 } }),
          hereArticle("unmarked-here-before", null, undefined, { changed: { read: 600 } }),
          hereArticle("read-both", 300),
        ],
      },
    );
    assert.deepEqual(plan.articlesRead, [
      { url: "https://example.com/unread-later", readAt: null, at: 900 },
      { url: "https://example.com/unmarked-here-before", readAt: 700, at: 700 },
    ]);
    assert.equal(plannedDocuments(plan), 2);
  });

  it("does the same for a book, under the id it has here", () => {
    const there = bookProgress(book("theirs", { title: "One of a kind", changed: { read: 900 } }), undefined);
    const plan = planned({ articles: [], books: [there] }, { ...empty(), books: [book("mine", { title: "One of a kind", readAt: 300 })] });
    assert.deepEqual(plan.booksRead, [{ id: "mine", readAt: null, at: 900 }]);
  });

  it("takes the file's set of tags where it was changed later, tags taken off included", () => {
    const plan = planned(
      {
        articles: [
          // Changed there later: "old" came off, "new" was put on.
          fileArticle("later", { tags: ["kept", "new"], changed: { tags: 900 } }),
          // The last tag taken off there, later than the tags were set here.
          fileArticle("emptied", { changed: { tags: 900 } }),
          // Changed there before the change here.
          fileArticle("earlier", { tags: ["theirs"], changed: { tags: 400 } }),
          // The same moment on both: what is here stays.
          fileArticle("tie", { tags: ["theirs"], changed: { tags: 500 } }),
          // Changed there, never here: any moment is later than none.
          fileArticle("undated-here", { tags: ["theirs"], changed: { tags: 100 } }),
          // Changed here, and the file keeps no moment: the file's tags are
          // not even added - nobody knows they were not taken off here.
          fileArticle("undated-there", { tags: ["theirs"] }),
          // The same set, changed later there: nothing to write.
          fileArticle("same", { tags: ["one", "two"], changed: { tags: 900 } }),
        ],
        books: [],
      },
      {
        ...empty(),
        articles: [
          hereArticle("later", null, ["kept", "old"], { changed: { tags: 500 } }),
          hereArticle("emptied", null, ["mine"], { changed: { tags: 500 } }),
          hereArticle("earlier", null, ["mine"], { changed: { tags: 500 } }),
          hereArticle("tie", null, ["mine"], { changed: { tags: 500 } }),
          hereArticle("undated-here", null, ["mine"]),
          hereArticle("undated-there", null, ["mine"], { changed: { tags: 500 } }),
          hereArticle("same", null, ["two", "one"], { changed: { tags: 500 } }),
        ],
      },
    );
    assert.deepEqual(plan.articleTags, [
      { url: "https://example.com/later", tags: ["kept", "new"], at: 900 },
      { url: "https://example.com/emptied", tags: [], at: 900 },
      { url: "https://example.com/undated-here", tags: ["theirs"], at: 100 },
    ]);
    assert.equal(plannedTagged(plan), 3);
  });

  it("puts the file's later set on in the spelling the reading list here has", () => {
    const plan = planned(
      { articles: [fileArticle("a", { tags: ["ai", "TRAVEL"], changed: { tags: 900 } })], books: [] },
      { ...empty(), articles: [hereArticle("a", null, ["old"]), hereArticle("b", null, ["AI"])], books: [book("x", { tags: ["Travel"] })] },
    );
    assert.deepEqual(plan.articleTags, [{ url: "https://example.com/a", tags: ["AI", "Travel"], at: 900 }]);
  });

  it("takes a book's later set of tags, and a book's tags that both sides keep no moment for are still added", () => {
    const plan = planned(
      {
        articles: [],
        books: [
          bookProgress(book("dated", { tags: ["there"], changed: { tags: 900 } }), undefined),
          bookProgress(book("undated", { tags: ["there"] }), undefined),
        ],
      },
      { ...empty(), books: [book("dated", { tags: ["here"], changed: { tags: 500 } }), book("undated", { tags: ["here"] })] },
    );
    assert.deepEqual(plan.bookTags, [
      { id: "dated", tags: ["there"], at: 900 },
      { id: "undated", tags: ["here", "there"] },
    ]);
  });

  it("takes a title where it was changed later in the file: the reader's own, or the name the document came with", () => {
    const plan = planned(
      {
        articles: [
          // Renamed there at 900; untouched here.
          fileArticle("renamed", { title: "Their name", originalTitle: "Title of renamed", changed: { title: 900 } }),
          // The page's name brought back there at 900; renamed here at 500.
          fileArticle("reverted", { changed: { title: 900 } }),
          // Renamed there at 400; renamed here at 500.
          fileArticle("earlier", { title: "Their name", originalTitle: "Title of earlier", changed: { title: 400 } }),
          // Renamed to the same thing on both: nothing to write.
          fileArticle("same", { title: "One name", originalTitle: "Title of same", changed: { title: 900 } }),
          // Renamed there before the moments were kept; untouched here.
          fileArticle("undated-rename", { title: "Their name", originalTitle: "Title of undated-rename" }),
          // Renamed on both before the moments were kept: nobody knows which
          // came later, and what is here stays.
          fileArticle("both-undated", { title: "Their name", originalTitle: "Title of both-undated" }),
          // Renamed there before the moments; renamed here since.
          fileArticle("undated-there", { title: "Their name", originalTitle: "Title of undated-there" }),
        ],
        books: [],
      },
      {
        ...empty(),
        articles: [
          hereArticle("renamed"),
          hereArticle("reverted", null, undefined, { title: "My name", originalTitle: "Title of reverted", changed: { title: 500 } }),
          hereArticle("earlier", null, undefined, { title: "My name", originalTitle: "Title of earlier", changed: { title: 500 } }),
          hereArticle("same", null, undefined, { title: "One name", originalTitle: "Title of same", changed: { title: 500 } }),
          hereArticle("undated-rename"),
          hereArticle("both-undated", null, undefined, { title: "My name", originalTitle: "Title of both-undated" }),
          hereArticle("undated-there", null, undefined, { title: "My name", originalTitle: "Title of undated-there", changed: { title: 500 } }),
        ],
      },
    );
    assert.deepEqual(plan.articleTitles, [
      { url: "https://example.com/renamed", title: "Their name", at: 900 },
      // "" is what the store's writer reads as "the name it came with".
      { url: "https://example.com/reverted", title: "", at: 900 },
      // A change without a date is the earliest change there is.
      { url: "https://example.com/undated-rename", title: "Their name", at: 1 },
    ]);
    assert.equal(plannedTitled(plan), 3);
    // A title is not reading progress, and not a tag.
    assert.equal(plannedDocuments(plan), 0);
    assert.equal(plannedTagged(plan), 0);
  });

  it("takes a book's later title by the name the book came with, whatever it is called on either device", () => {
    const there = bookProgress(
      book("theirs", { title: "Dune (my copy)", originalTitle: "Dune", author: "Frank Herbert", changed: { title: 900 } }),
      undefined,
    );
    assert.equal(there.title, "Dune");
    assert.equal(there.renamed, "Dune (my copy)");
    const mine = book("mine", { title: "Dune - reread", originalTitle: "Dune", author: "Frank Herbert", changed: { title: 500 } });
    const plan = planned({ articles: [], books: [there] }, { ...empty(), books: [mine] });
    assert.deepEqual(plan.bookTitles, [{ id: "mine", title: "Dune (my copy)", at: 900 }]);
    // The book's own name brought back there, later: the same here.
    const reverted = bookProgress(book("theirs", { title: "Dune", author: "Frank Herbert", changed: { title: 900 } }), undefined);
    assert.equal(reverted.renamed, undefined);
    assert.deepEqual(planned({ articles: [], books: [reverted] }, { ...empty(), books: [mine] }).bookTitles, [{ id: "mine", title: "", at: 900 }]);
  });

  it("holds a moment from a clock that runs ahead to this device's present", () => {
    const ahead = NOW + 86_400_000;
    const plan = planned(
      {
        articles: [
          fileArticle("a", {
            title: "Their name",
            originalTitle: "Title of a",
            tags: ["theirs"],
            changed: { title: ahead, tags: ahead, read: ahead },
          }),
        ],
        books: [],
      },
      { ...empty(), articles: [hereArticle("a", 300, ["mine"], { changed: { tags: NOW - 5 } })] },
    );
    assert.deepEqual(plan.articlesRead, [{ url: "https://example.com/a", readAt: null, at: NOW }]);
    assert.deepEqual(plan.articleTags, [{ url: "https://example.com/a", tags: ["theirs"], at: NOW }]);
    assert.deepEqual(plan.articleTitles, [{ url: "https://example.com/a", title: "Their name", at: NOW }]);
    // And a change made here at this very moment is not behind it.
    const tie = planned(
      { articles: [fileArticle("a", { tags: ["theirs"], changed: { tags: ahead } })], books: [] },
      { ...empty(), articles: [hereArticle("a", null, ["mine"], { changed: { tags: NOW } })] },
    );
    assert.deepEqual(tie.articleTags, []);
  });
});

describe("the moments in the books' progress (D356)", () => {
  it("writes when a book's title, tags and read mark were changed, and the reader's own title", () => {
    const shelf = [
      book("renamed", { title: "My name", originalTitle: "Its name", changed: { title: 900 } }),
      // The last tag taken off, the read mark taken off: nothing is left on
      // the row but the moments, and they are what the other device needs.
      book("emptied", { changed: { tags: 800, read: 700 } }),
      book("silent"),
    ];
    const { books, invalid } = fromProgressFile(toProgressFile(shelf, new Map()));
    assert.equal(invalid, 0);
    assert.deepEqual(
      books.map(({ id, title, renamed, changed }) => ({ id, title, renamed, changed })),
      [
        { id: "renamed", title: "Its name", renamed: "My name", changed: { title: 900 } },
        { id: "emptied", title: "Title of emptied", renamed: undefined, changed: { tags: 800, read: 700 } },
      ],
    );
  });

  it("reads the moments by the row's own rule, and a title that says what the book's name says as no title", () => {
    const entry = { id: "b", title: "T", author: null, cut: 3, segmentCount: 2, totalChars: 9, readAt: 5 };
    const read = (/** @type {Record<string, unknown>} */ rest) =>
      fromProgressFile(JSON.stringify({ format: "reread-progress", version: 1, books: [{ ...entry, ...rest }] })).books[0];
    assert.deepEqual(read({ changed: { title: 9, tags: "soon", read: -1, other: 5 } })?.changed, { title: 9 });
    assert.equal(read({ changed: "yesterday" })?.changed, undefined);
    assert.equal(read({ changed: {} })?.changed, undefined);
    assert.equal(read({ renamed: "  My\n name " })?.renamed, "My name");
    assert.equal(read({ renamed: "T" })?.renamed, undefined);
    assert.equal(read({ renamed: 5 })?.renamed, undefined);
  });

  it("leaves both fields out of a book whose reader changed nothing", () => {
    const file = toProgressFile([book("a", { readAt: 5 })], new Map());
    assert.doesNotMatch(file, /"changed"|"renamed"/);
  });
});

describe("the progress box on the reading list page (D311)", () => {
  /** @param {string} path */
  const source = (path) => readFile(new URL(`../src/${path}`, import.meta.url), "utf8");

  /**
   * @param {string} script
   * @param {string} name
   * @returns {string} the function's text, to the next function at the margin
   */
  function bodyOf(script, name) {
    const at = script.search(new RegExp(`\\n(?:async )?function\\*? ${name}\\(`));
    assert.notEqual(at, -1, `no function ${name}`);
    const rest = script.slice(at + 1);
    const end = rest.search(/\n\}\n/);
    return rest.slice(0, end);
  }

  it("writes the whole shelf's progress into the backup of everything, and none into a selection", async () => {
    const script = await source("reader/reader.js");
    assert.match(bodyOf(script, "exportList"), /settings: config,\s*books,[\s\S]*?shelf,[\s\S]*?removed: keptRemovals\(\[\.\.\.removed, \.\.\.removedPhrases\], Date\.now\(\)\),\s*\}\),/, "the stream is not handed the whole shelf");
    const backup = await source("lib/store/backup-file.js");
    assert.match(
      backup,
      /if \(input\.selection !== true\) entries\.push\(textEntry\(PROGRESS_ENTRY, toProgressFile\(input\.shelf \?\? \[\], input\.positions\)\)\);/,
      "the progress entry is written for a selection, or not at all",
    );
  });

  it("offers the box only for a backup of everything with something newer for what is already here, ticked by the script and never by the markup", async () => {
    const markup = await source("reader/reader.html");
    assert.match(
      markup,
      /<p class="hint transfer-option" id="library-import-reading-progress-row" hidden>\s*<label>\s*<input type="checkbox" id="library-import-reading-progress" \/>\s*<span data-i18n="reader_backup_progress_take">/,
      "the frame lacks the progress box, or the markup ticks it",
    );
    // One id, one element: the import's own progress bar has the shorter name.
    assert.equal((markup.match(/id="library-import-progress"/g) ?? []).length, 1, "two elements answer to the bar's id");
    const script = await source("reader/reader.js");
    const offering = bodyOf(script, "offerParts");
    assert.match(offering, /parts\.manifest\?\.scope === "everything" &&\s*\(articles\.length > 0 \|\| bookProgress\.length > 0 \|\| phrases\.length > 0 \|\| highlights\.length > 0 \|\| removal !== null \|\| phraseRemoval !== null\)/, "a selection, or a file with no manifest, is offered the box");
    // The offer counts only what the press could write: an article whose
    // text here is another one would otherwise bring the box back at every
    // import, for a place that cannot be taken.
    assert.match(offering, /const \{ same \} = await placesInSameText\(plan\.articlePlaces\);\s*[\s\S]*?progress = \{\s*books: bookProgress,\s*documents: plannedDocuments\(\{ \.\.\.plan, articlePlaces: same \}\),[\s\S]*?tagged: plannedTagged\(plan\),[\s\S]*?titled: plannedTitled\(plan\),\s*\.\.\.newer,\s*\.\.\.newerMarks,[\s\S]*?removing: [\s\S]*?leftOut: [\s\S]*?removingMarks: [\s\S]*?leftOutMarks: [\s\S]*?removingPhrases: [\s\S]*?leftOutPhrases: [^\n]*\s*\};/, "the offer counts places it cannot take, or does not count the tags, the titles, the phrases and the highlights");
    // The highlights and the documents' notes changed later in the file
    // (D358), counted by the plan the press makes - a book's marks laid
    // against its text first - and only for a file that dates a change.
    assert.match(offering, /const newerMarks = \{ marks: news\?\.updated \?\? 0, docNotes: news\?\.renoted \?\? 0 \};\s*if \(news === null && highlights\.some\(\(doc\) => doc\.noteAt !== undefined \|\| doc\.marks\.some\(\(mark\) => mark\.changed !== undefined\)\)\) \{/, "the highlights are planned for a file that dates nothing");
    assert.match(offering, /const laid = await layBookMarks\(highlights, shelf, new Set\(\)\);\s*const plan = marksImportPlan\(\s*laid\.documents,\s*\{ articles: here, books: shelf, \.\.\.standing \},\s*\{ newer: true, now: Date\.now\(\) \},\s*\);\s*newerMarks\.marks = plan\.updated;\s*newerMarks\.docNotes = plan\.renoted;/, "the offer does not count the highlights by the plan of the press");
    // The plan is made at this device's clock (D356): a moment the file
    // dates later than now is held to it.
    assert.match(offering, /positions: await allPositions\(\),\s*\},\s*Date\.now\(\),\s*\);/, "the offer's plan is made without the device's clock");
    // The phrases learned on the other device (Michał: "it is the state of
    // my learning"), and since D357 the ones put back to learning there and
    // the ones saved there with other meanings - read from the store only
    // for a file that holds a learned phrase or a dated change, and counted
    // at this device's clock, by the rule the write follows.
    assert.match(offering, /const dated = phrases\.some\(\(row\) => row\.learnedAt !== undefined \|\| row\.changed !== undefined\);\s*const newer = dated\s*\? newerPhrases\(phrases, await allPhrases\(\)\.catch\(\(\) => \[\]\), Date\.now\(\)\)\s*: \{ learned: 0, relearned: 0, meanings: 0 \};/, "the offer does not count what the file decided later about the phrases");
    assert.match(offering, /const bookProgress = parts\.progress\?\.books \?\? progressOfIndex\(filed\);/, "an older backup's books say nothing of their progress");
    const rendering = bodyOf(script, "renderBackupOffer");
    assert.match(rendering, /importReadingProgressRow\.hidden =\s*offer\.progress === null \|\|\s*\(offer\.progress\.documents === 0 &&\s*offer\.progress\.tagged === 0 &&\s*offer\.progress\.titled === 0 &&\s*offer\.progress\.learned === 0 &&\s*offer\.progress\.relearned === 0 &&\s*offer\.progress\.meanings === 0 &&\s*offer\.progress\.marks === 0 &&\s*offer\.progress\.docNotes === 0 &&\s*offer\.progress\.removing\.length === 0 &&\s*offer\.progress\.leftOut === 0 &&\s*offer\.progress\.removingMarks\.length === 0 &&\s*offer\.progress\.leftOutMarks === 0 &&\s*offer\.progress\.removingPhrases\.length === 0 &&\s*offer\.progress\.leftOutPhrases === 0\);/, "the box stands with nothing to take, or is missing over a file that has only tags, only a title, only a phrase or only a highlight to give");
    assert.match(rendering, /if \(offer\.progress !== null && offer\.progress\.marks > 0\) \{\s*lines\.push\(plural\(offer\.progress\.marks, "reader_backup_part_newer_marks"\)\);/, "the offer does not say how many highlights change");
    assert.match(rendering, /if \(offer\.progress !== null && offer\.progress\.docNotes > 0\) \{\s*lines\.push\(plural\(offer\.progress\.docNotes, "reader_backup_part_newer_doc_notes"\)\);/, "the offer does not say how many document notes change");
    // Ticked for the reader (Michał's call): every rule moves one way, so
    // an old file can take nothing back.
    assert.match(rendering, /importReadingProgress\.checked = true;/, "the box is not ticked for the reader");
    assert.match(rendering, /plural\(offer\.progress\.learned, "reader_backup_part_learned"\)/, "the offer does not say how many phrases the box is about");
    // The phrases put back to learning in the file and the newer meanings
    // have lines of their own (D357): each says another thing the press does.
    assert.match(rendering, /if \(offer\.progress !== null && offer\.progress\.relearned > 0\) \{\s*lines\.push\(plural\(offer\.progress\.relearned, "reader_backup_part_relearned"\)\);/, "the offer does not say how many phrases go back to learning");
    assert.match(rendering, /if \(offer\.progress !== null && offer\.progress\.meanings > 0\) \{\s*lines\.push\(plural\(offer\.progress\.meanings, "reader_backup_part_meanings"\)\);/, "the offer does not say how many phrases get newer meanings");
    assert.match(rendering, /plural\(offer\.progress\.documents, "reader_backup_part_progress"\)/, "the offer does not say how many documents the box is about");
    // The tags have a line of their own (D333): a tag is not reading
    // progress, and "newer progress for 3 documents" over three documents
    // that only get a tag would say what is not so.
    assert.match(rendering, /if \(offer\.progress !== null && offer\.progress\.tagged > 0\) \{\s*lines\.push\(plural\(offer\.progress\.tagged, "reader_backup_part_tags"\)\);/, "the offer does not say how many documents get tags");
    // And the titles theirs (D356), for the same reason.
    assert.match(rendering, /if \(offer\.progress !== null && offer\.progress\.titled > 0\) \{\s*lines\.push\(plural\(offer\.progress\.titled, "reader_backup_part_titles"\)\);/, "the offer does not say how many documents get a title");
  });

  it("takes the progress at the press only with the box ticked, after every part that adds and before the settings", async () => {
    const script = await source("reader/reader.js");
    const running = bodyOf(script, "runBackup");
    const marks = running.indexOf("marksImportPlan(");
    const progress = running.indexOf("takeProgress(offered.articles, offered.progress.books)");
    const settings = running.indexOf("writeConfig(offered.settings)");
    assert.ok(marks > 0 && progress > marks && settings > progress, "the progress is not taken between the highlights and the settings");
    assert.match(
      running,
      /const takesProgress =\s*offered\.progress !== null &&\s*importReadingProgress !== null &&\s*\(importReadingProgressRow\?\.hidden === false \|\| cloud !== undefined\) &&\s*importReadingProgress\.checked;/,
      "the box as it stands at the press does not decide",
    );
    assert.match(running, /if \(takesProgress && !cut && offered\.progress !== null\) \{\s*const report = await takeProgress\(/, "the progress is taken without the box");
    assert.match(running, /if \(report\.learned > 0\) sentences\.push\(plural\(report\.learned, "reader_backup_learned_done"\)\);/, "the report does not say how many phrases were marked learned");
    const taking = bodyOf(script, "takeProgress");
    assert.match(taking, /const plan = progressPlan\(\{ articles, books \}, \{ articles: metas, books: shelf, positions \}, Date\.now\(\)\);/, "the plan is not made against the library as it stands at the press, at the device's clock");
    // An article's place counts paragraphs: it is written only where the
    // text stored here is the file's.
    assert.match(taking, /const \{ same, differing \} = await placesInSameText\(plan\.articlePlaces\);\s*const kept = plan\.recut \+ differing;\s*for \(const \{ url, position \} of same\) \{\s*await putPosition\(position\);/, "a place is written into another text");
    assert.match(bodyOf(script, "placesInSameText"), /if \(here !== null && here\.content === place\.content\) same\.push\(place\);\s*else differing \+= 1;/, "the texts are not compared");
    // Each with the moment the plan gives it (D356): the row goes on
    // saying when the reader made the change, not when the file was read.
    assert.match(taking, /for \(const \{ url, readAt, at \} of plan\.articlesRead\) \{\s*if \(\(await setReadAt\(url, readAt, at\)\) !== null\) moved\.add\(url\);/, "an article's read mark does not go through the list's own writer with its moment");
    assert.match(taking, /for \(const \{ id, readAt, at \} of plan\.booksRead\) \{\s*if \(\(await setBookReadAt\(id, readAt, at\)\) !== null\) moved\.add\(id\);/, "a book's read mark does not go through the list's own writer with its moment");
    // The file's tags (D333) go through the writers the Tags window has,
    // which also patch the list's copy, and are counted on their own.
    assert.match(taking, /for \(const \{ url, tags, at \} of plan\.articleTags\) \{\s*if \(\(await setArticleTags\(url, tags, at\)\) !== null\) tagged \+= 1;/, "an article's tags do not go through the store's own writer");
    assert.match(taking, /for \(const \{ id, tags, at \} of plan\.bookTags\) \{\s*if \(\(await setBookTags\(id, tags, at\)\) !== null\) tagged \+= 1;/, "a book's tags do not go through the store's own writer");
    // The titles (D356) through the writers the title's dialog has, which
    // also rebuild the highlights' copy.
    assert.match(taking, /for \(const \{ url, title, at \} of plan\.articleTitles\) \{\s*if \(\(await setArticleTitle\(url, title, at\)\) !== null\) titled \+= 1;/, "an article's title does not go through the store's own writer");
    assert.match(taking, /for \(const \{ id, title, at \} of plan\.bookTitles\) \{\s*if \(\(await setBookTitle\(id, title, at\)\) !== null\) titled \+= 1;/, "a book's title does not go through the store's own writer");
    assert.match(taking, /return \{ documents: moved\.size, kept, tagged, titled \};/);
    assert.match(running, /if \(report\.titled > 0\) sentences\.push\(plural\(report\.titled, "reader_backup_titles_done"\)\);/, "the report does not say how many documents took a title");
    assert.match(running, /if \(report\.tagged > 0\) sentences\.push\(plural\(report\.tagged, "reader_backup_tags_done"\)\);/, "the report does not say how many documents took tags");
  });

  it("is promised in the user guide and in the privacy note", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /\*\*Take what is newer in the copy too\*\*/);
    assert.match(guide, /A phrase marked as learned in the file is marked as learned here as well/);
    // The phrases follow the rule of the later change too (D357), and the
    // guide says what a backup without dates still does.
    assert.match(guide, /A phrase you put back to learning there, later than you marked it as learned here, is underlined here again\./);
    assert.match(guide, /A phrase whose meanings or spelling you saved there later than here takes them from the file\./);
    assert.match(guide, /A backup from an older version of re\/read has no dates for phrases: it can mark a phrase as learned, it never brings a learned phrase back to the pages, and it never changes meanings\./);
    assert.match(guide, /A backup of everything from another device of yours brings it back only when you put the phrase back to learning there later than you marked it as learned here, and only while the box \*\*Take what is newer in the copy too\*\* is ticked/);
    assert.match(guide, /takes from the file the place you stopped at, when you read on there later than here\./);
    // The later change wins, part by part (D356), and the guide says what
    // that costs: the earlier change, and for tags the whole set.
    assert.match(guide, /Its read mark, its tags and its title follow the file when you changed them there later than here: a document you marked as unread again there becomes unread here, a tag you took off there comes off here, and a title you changed there is changed here\./);
    assert.match(guide, /If you changed the same thing on both devices, the later change stays and the earlier one is lost; for tags this is the document's whole set of tags\./);
    assert.match(guide, /The dates are taken from the clocks of your devices\./);
    // What a file from before the moments still does - the rules it had.
    assert.match(guide, /A change made in an older version of re\/read has no date, and for it the earlier rule holds: a read mark in the file is put on a document that is unread here and is never taken off, the tags the document has in the file are added to the ones it has here, and a title you changed there is taken where you did not change it here\./);
    // The deletions follow too since D359 (`test/removed.test.js`).
    assert.doesNotMatch(guide, /A document deleted on one device is not deleted on the other/);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /the place you stopped at, the read mark, the tags and the title of a document already here, the meanings and the learned mark of a phrase already here, and the colour and the note of a highlight and the note on a whole document already here, follow the file only while the box for that is ticked/);
    // The moments are data about the reader's own doing, kept on the device
    // and written into the file: the privacy note says so.
    assert.match(privacy, /re\/read keeps the date on which you last changed a document's title, its tags and its read mark, a phrase's meanings and its learned mark, a highlight's colour and note, and the note on a whole document, on your device and in the backup file\./);
    assert.match(privacy, /the dates on which you last changed its meanings and whether it is learned/);
    // The books' tags and names travel in the backup of everything whether
    // or not the books do (D333, D356).
    assert.match(guide, /the backup of everything always says where you stopped in each book, which tags the book has and what you named it\./);
  });
});
