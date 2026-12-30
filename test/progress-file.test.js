import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import {
  PROGRESS_ENTRY,
  bookProgress,
  fromProgressFile,
  plannedDocuments,
  plannedTagged,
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
 * @param {{ readAt?: number | null, position?: import("../src/lib/reader/position.js").ReadingPosition, content?: string, tags?: string[] }} [rest]
 */
function fileArticle(path, rest = {}) {
  return { url: `https://example.com/${path}`, readAt: null, content: `<p>Body of ${path}</p>`, ...rest };
}

/** @param {string} path @param {number | null} [readAt] @param {string[]} [tags] */
function hereArticle(path, readAt = null, tags) {
  return { url: `https://example.com/${path}`, readAt, ...(tags === undefined ? {} : { tags }) };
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

  it("takes an article's place only when the file's was left later, or there is none here", () => {
    const later = fileArticle("later", { position: place("https://example.com/later", 900) });
    const earlier = fileArticle("earlier", { position: place("https://example.com/earlier", 100) });
    const same = fileArticle("same", { position: place("https://example.com/same", 500) });
    const fresh = fileArticle("fresh", { position: place("https://example.com/fresh", 5) });
    const plan = progressPlan(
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
    assert.deepEqual(plan.articlePlaces[0]?.position, place("https://example.com/later", 900));
  });

  it("takes a read mark where the document is unread here, and never takes one away", () => {
    const plan = progressPlan(
      {
        articles: [fileArticle("read-there", { readAt: 700 }), fileArticle("read-both", { readAt: 700 }), fileArticle("read-here")],
        books: [],
      },
      { ...empty(), articles: [hereArticle("read-there"), hereArticle("read-both", 300), hereArticle("read-here", 300)] },
    );
    assert.deepEqual(plan.articlesRead, [{ url: "https://example.com/read-there", readAt: 700 }]);
    assert.deepEqual(plan.articlePlaces, []);
  });

  it("leaves alone an article that is not here - the import adds it with everything it has - and hears a twice-named one once", () => {
    const twice = [
      fileArticle("twice", { readAt: 10 }),
      fileArticle("twice", { readAt: 99, position: place("https://example.com/twice", 900) }),
    ];
    const plan = progressPlan(
      { articles: [fileArticle("not-here", { readAt: 5, position: place("https://example.com/not-here", 9) }), ...twice], books: [] },
      { ...empty(), articles: [hereArticle("twice")] },
    );
    assert.deepEqual(plan.articlesRead, [{ url: "https://example.com/twice", readAt: 10 }]);
    assert.deepEqual(plan.articlePlaces, []);
  });

  it("finds a book by its id, or by its name when exactly one book here answers to it", () => {
    const there = bookProgress(book("their-id", { title: "Dune", author: "Frank Herbert", readAt: 800 }), place("their-id", 900));
    // By name, under this device's own id - also when the reader renamed it here.
    const renamed = book("my-id", { title: "Dune (reread)", originalTitle: "Dune", author: "Frank Herbert" });
    const byName = progressPlan({ articles: [], books: [there] }, { ...empty(), books: [renamed] });
    assert.deepEqual(byName.bookPlaces, [place("my-id", 900)]);
    assert.deepEqual(byName.booksRead, [{ id: "my-id", readAt: 800 }]);
    // By id first, whatever the names say.
    const byId = progressPlan(
      { articles: [], books: [there] },
      { ...empty(), books: [book("their-id", { title: "Another name", author: null }), renamed] },
    );
    assert.deepEqual(byId.bookPlaces, [place("their-id", 900)]);
    // Two copies of one book: nobody can say which the reader meant.
    const twins = progressPlan(
      { articles: [], books: [there] },
      { ...empty(), books: [renamed, book("second", { title: "Dune", author: "Frank Herbert" })] },
    );
    assert.deepEqual(twins.bookPlaces, []);
    assert.deepEqual(twins.booksRead, []);
    // Another author is another book.
    const other = progressPlan({ articles: [], books: [there] }, { ...empty(), books: [book("x", { title: "Dune", author: "Somebody Else" })] });
    assert.equal(plannedDocuments(other), 0);
  });

  it("takes a book's place only where the book is cut the same way, and says how many were not", () => {
    const there = bookProgress(book("a"), place("a", 900));
    for (const [name, mine] of /** @type {[string, import("../src/lib/store/book.js").BookMeta][]} */ ([
      ["another version of the cut", book("a", { cut: 2 })],
      ["another number of parts", book("a", { segmentCount: 13 })],
      ["another length", book("a", { totalChars: 480001 })],
    ])) {
      const plan = progressPlan({ articles: [], books: [there] }, { ...empty(), books: [mine] });
      assert.deepEqual(plan.bookPlaces, [], name);
      assert.equal(plan.recut, 1, name);
    }
    // The read mark is about the book, not about a paragraph: it is taken
    // whatever the cut.
    const marked = bookProgress(book("a", { readAt: 400 }), place("a", 900));
    const plan = progressPlan({ articles: [], books: [marked] }, { ...empty(), books: [book("a", { cut: 2 })] });
    assert.deepEqual(plan.booksRead, [{ id: "a", readAt: 400 }]);
    // And an earlier place in a book cut otherwise is nobody's loss.
    const stale = progressPlan(
      { articles: [], books: [there] },
      { ...empty(), books: [book("a", { cut: 2 })], positions: new Map([["a", place("a", 950)]]) },
    );
    assert.equal(stale.recut, 0);
  });

  it("counts a document once however much of it moves", () => {
    const plan = progressPlan(
      {
        articles: [fileArticle("one", { readAt: 5, position: place("https://example.com/one", 9) }), fileArticle("two", { readAt: 6 })],
        books: [bookProgress(book("a", { readAt: 7 }), place("a", 9))],
      },
      { ...empty(), articles: [hereArticle("one"), hereArticle("two")], books: [book("a")] },
    );
    assert.equal(plannedDocuments(plan), 3);
    assert.equal(plannedDocuments(progressPlan({ articles: [], books: [] }, empty())), 0);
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
    const plan = progressPlan(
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
    const plan = progressPlan(
      { articles: [fileArticle("a", { tags: ["ai", "TRAVEL"] })], books: [] },
      { ...empty(), articles: [hereArticle("a"), hereArticle("b", null, ["AI"])], books: [book("x", { tags: ["Travel"] })] },
    );
    assert.deepEqual(plan.articleTags, [{ url: "https://example.com/a", tags: ["AI", "Travel"] }]);
  });

  it("speaks for an article with the file's first row, as the places do", () => {
    const plan = progressPlan(
      { articles: [fileArticle("twice", { tags: ["first"] }), fileArticle("twice", { tags: ["second"] })], books: [] },
      { ...empty(), articles: [hereArticle("twice")] },
    );
    assert.deepEqual(plan.articleTags, [{ url: "https://example.com/twice", tags: ["first"] }]);
  });

  it("adds a book's tags by its id or by its only namesake, under the id it has here", () => {
    const here = [book("mine", { tags: ["here"] }), book("named", { title: "One of a kind" })];
    const plan = progressPlan(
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
    const plan = progressPlan(
      { articles: [], books: [bookProgress(book("recut", { cut: 2, segmentCount: 99, tags: ["there"] }), place("recut", 900))] },
      { ...empty(), books: [book("recut")] },
    );
    assert.deepEqual(plan.bookTags, [{ id: "recut", tags: ["there"] }]);
    assert.equal(plan.recut, 1);
  });

  it("plans nothing where the file adds nothing", () => {
    const plan = progressPlan(
      { articles: [fileArticle("a", { tags: ["x"] })], books: [bookProgress(book("b", { readAt: 5, tags: ["y"] }), undefined)] },
      { ...empty(), articles: [hereArticle("a", null, ["X"])], books: [book("b", { readAt: 5, tags: ["y", "z"] })] },
    );
    assert.deepEqual(plan.articleTags, []);
    assert.deepEqual(plan.bookTags, []);
    assert.equal(plannedTagged(plan), 0);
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
    assert.match(bodyOf(script, "exportList"), /settings: config,\s*books,[\s\S]*?shelf,\s*\}\),/, "the stream is not handed the whole shelf");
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
    assert.match(offering, /parts\.manifest\?\.scope === "everything" && \(articles\.length > 0 \|\| bookProgress\.length > 0 \|\| phrases\.length > 0\)/, "a selection, or a file with no manifest, is offered the box");
    // The offer counts only what the press could write: an article whose
    // text here is another one would otherwise bring the box back at every
    // import, for a place that cannot be taken.
    assert.match(offering, /const \{ same \} = await placesInSameText\(plan\.articlePlaces\);\s*[\s\S]*?progress = \{\s*books: bookProgress,\s*documents: plannedDocuments\(\{ \.\.\.plan, articlePlaces: same \}\),[\s\S]*?tagged: plannedTagged\(plan\),\s*learned,\s*\};/, "the offer counts places it cannot take, or does not count the tags");
    // The phrases learned on the other device (Michał: "it is the state of
    // my learning"), read from the store only for a file that holds one.
    assert.match(offering, /const learned = phrases\.some\(\(row\) => row\.learnedAt !== undefined\)\s*\? learnedElsewhere\(phrases, await allPhrases\(\)\.catch\(\(\) => \[\]\)\)\s*: 0;/, "the offer does not count the phrases learned in the file");
    assert.match(offering, /const bookProgress = parts\.progress\?\.books \?\? progressOfIndex\(filed\);/, "an older backup's books say nothing of their progress");
    const rendering = bodyOf(script, "renderBackupOffer");
    assert.match(rendering, /importReadingProgressRow\.hidden =\s*offer\.progress === null \|\|\s*\(offer\.progress\.documents === 0 && offer\.progress\.tagged === 0 && offer\.progress\.learned === 0\);/, "the box stands with nothing to take, or is missing over a file that has only tags to give");
    // Ticked for the reader (Michał's call): every rule moves one way, so
    // an old file can take nothing back.
    assert.match(rendering, /importReadingProgress\.checked = true;/, "the box is not ticked for the reader");
    assert.match(rendering, /plural\(offer\.progress\.learned, "reader_backup_part_learned"\)/, "the offer does not say how many phrases the box is about");
    assert.match(rendering, /plural\(offer\.progress\.documents, "reader_backup_part_progress"\)/, "the offer does not say how many documents the box is about");
    // The tags have a line of their own (D333): a tag is not reading
    // progress, and "newer progress for 3 documents" over three documents
    // that only get a tag would say what is not so.
    assert.match(rendering, /if \(offer\.progress !== null && offer\.progress\.tagged > 0\) \{\s*lines\.push\(plural\(offer\.progress\.tagged, "reader_backup_part_tags"\)\);/, "the offer does not say how many documents get tags");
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
      /const takesProgress =\s*offered\.progress !== null &&\s*importReadingProgress !== null &&\s*importReadingProgressRow\?\.hidden === false &&\s*importReadingProgress\.checked;/,
      "the box as it stands at the press does not decide",
    );
    assert.match(running, /if \(takesProgress && offered\.progress !== null\) \{\s*const report = await takeProgress\(/, "the progress is taken without the box");
    assert.match(running, /if \(report\.learned > 0\) sentences\.push\(plural\(report\.learned, "reader_backup_learned_done"\)\);/, "the report does not say how many phrases were marked learned");
    const taking = bodyOf(script, "takeProgress");
    assert.match(taking, /const plan = progressPlan\(\{ articles, books \}, \{ articles: metas, books: shelf, positions \}\);/, "the plan is not made against the library as it stands at the press");
    // An article's place counts paragraphs: it is written only where the
    // text stored here is the file's.
    assert.match(taking, /const \{ same, differing \} = await placesInSameText\(plan\.articlePlaces\);\s*const kept = plan\.recut \+ differing;\s*for \(const \{ url, position \} of same\) \{\s*await putPosition\(position\);/, "a place is written into another text");
    assert.match(bodyOf(script, "placesInSameText"), /if \(here !== null && here\.content === place\.content\) same\.push\(place\);\s*else differing \+= 1;/, "the texts are not compared");
    assert.match(taking, /await setReadAt\(url, readAt\)/, "an article's read mark does not go through the list's own writer");
    assert.match(taking, /await setBookReadAt\(id, readAt\)/, "a book's read mark does not go through the list's own writer");
    // The file's tags (D333) go through the writers the Tags window has,
    // which also patch the list's copy, and are counted on their own.
    assert.match(taking, /for \(const \{ url, tags \} of plan\.articleTags\) \{\s*if \(\(await setArticleTags\(url, tags\)\) !== null\) tagged \+= 1;/, "an article's tags do not go through the store's own writer");
    assert.match(taking, /for \(const \{ id, tags \} of plan\.bookTags\) \{\s*if \(\(await setBookTags\(id, tags\)\) !== null\) tagged \+= 1;/, "a book's tags do not go through the store's own writer");
    assert.match(taking, /return \{ documents: moved\.size, kept, tagged \};/);
    assert.match(running, /if \(report\.tagged > 0\) sentences\.push\(plural\(report\.tagged, "reader_backup_tags_done"\)\);/, "the report does not say how many documents took tags");
  });

  it("is promised in the user guide and in the privacy note", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /\*\*Take the newer reading progress, tags and learned phrases too\*\*/);
    assert.match(guide, /A phrase marked as learned in the file is marked as learned here as well/);
    assert.match(guide, /a phrase learned here is never brought back to the pages by a file/);
    assert.match(guide, /takes from the file the place you stopped at, when it was left later than the one here, and its read mark/);
    assert.match(guide, /A document deleted on one device is not deleted on the other/);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /the place you stopped at, the read mark and the tags of a document already here, and the learned mark of a phrase, follow the file only while the box for that is ticked/);
    // The tags (D333): added, never taken off, and the books' travel in
    // the backup of everything whether or not the books do.
    assert.match(guide, /The tags the document has in the file are added to the ones it has here; a file never takes a tag off\./);
    assert.match(guide, /the backup of everything always says where you stopped in each book and which tags the book has\./);
  });
});
