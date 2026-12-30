/**
 * The reading list narrowed by tags, and tags put on several documents at
 * once (D332): the rules, away from the page.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { pressedNext, sharedTags, withShared } from "../src/lib/store/tags.js";
import {
  NO_TAG_FILTER,
  keptTagFilter,
  libraryView,
  passesTags,
  tagFacets,
  tagFilterOn,
  withTagPressed,
  withUntaggedPressed,
} from "../src/reader/list-view.js";

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/**
 * @param {string} name
 * @param {string[]} [tags]
 * @param {number | null} [readAt]
 */
const row = (name, tags, readAt = null) => ({
  url: `https://example.org/${name}`,
  title: name,
  hostname: "example.org",
  savedAt: 1000,
  readAt,
  ...(tags === undefined ? {} : { tags }),
});

const ROWS = [
  row("one", ["ai", "work"]),
  row("two", ["ai"]),
  row("three", ["travel"]),
  row("four"),
  row("five", ["AI", "travel"], 5000),
];

describe("the filter by tags (D332) - what passes", () => {
  it("is off with nothing chosen, and lets every row through", () => {
    assert.equal(tagFilterOn(NO_TAG_FILTER), false);
    assert.ok(ROWS.every((meta) => passesTags(meta, NO_TAG_FILTER)));
  });

  it("asks for every chosen tag, whatever the case", () => {
    const filter = { tags: ["AI", "work"], untagged: false };
    assert.equal(tagFilterOn(filter), true);
    assert.deepEqual(ROWS.filter((meta) => passesTags(meta, filter)).map((meta) => meta.title), ["one"]);
    assert.deepEqual(
      ROWS.filter((meta) => passesTags(meta, { tags: ["ai"], untagged: false })).map((meta) => meta.title),
      ["one", "two", "five"],
    );
  });

  it("finds the documents with no tag at all", () => {
    const filter = { tags: [], untagged: true };
    assert.equal(tagFilterOn(filter), true);
    assert.deepEqual(ROWS.filter((meta) => passesTags(meta, filter)).map((meta) => meta.title), ["four"]);
  });
});

describe("the filter by tags (D332) - the presses", () => {
  it("chooses a tag and lets it go", () => {
    const one = withTagPressed(NO_TAG_FILTER, "ai");
    assert.deepEqual(one, { tags: ["ai"], untagged: false });
    assert.deepEqual(withTagPressed(one, "work"), { tags: ["ai", "work"], untagged: false });
    assert.deepEqual(withTagPressed(one, "AI"), { tags: [], untagged: false });
  });

  it("keeps No tags apart from the tags: either ends the other", () => {
    const none = withUntaggedPressed({ tags: ["ai"], untagged: false });
    assert.deepEqual(none, { tags: [], untagged: true });
    assert.deepEqual(withUntaggedPressed(none), { tags: [], untagged: false });
    assert.deepEqual(withTagPressed(none, "ai"), { tags: ["ai"], untagged: false });
  });

  it("drops a chosen tag the reading list no longer has, and is itself otherwise", () => {
    const filter = { tags: ["ai", "gone"], untagged: false };
    assert.deepEqual(keptTagFilter(filter, ["AI", "work"]), { tags: ["AI"], untagged: false });
    const whole = { tags: ["ai"], untagged: false };
    assert.equal(keptTagFilter(whole, ["ai", "work"]), whole);
  });
});

describe("the filter by tags (D332) - the numbers on the panel", () => {
  const known = ["ai", "travel", "work"];
  const tab = ROWS.filter((meta) => meta.readAt === null);

  it("says how many documents each tag has while nothing is chosen", () => {
    assert.deepEqual(tagFacets(tab, NO_TAG_FILTER, known), {
      tags: [
        { name: "ai", count: 2, chosen: false },
        { name: "travel", count: 1, chosen: false },
        { name: "work", count: 1, chosen: false },
      ],
      untagged: { count: 1, chosen: false },
    });
  });

  it("says what a press would leave: the list as it is for a chosen tag, the narrower one for another", () => {
    const facets = tagFacets(tab, { tags: ["ai"], untagged: false }, known);
    assert.deepEqual(facets.tags, [
      { name: "ai", count: 2, chosen: true },
      // No document wears "ai" and "travel" in this tab: a press that would empty the list.
      { name: "travel", count: 0, chosen: false },
      { name: "work", count: 1, chosen: false },
    ]);
    // No tags stands apart: its number is not narrowed by the choice.
    assert.deepEqual(facets.untagged, { count: 1, chosen: false });
  });

  it("counts a tag from scratch while No tags is chosen: the press starts a new choice", () => {
    const facets = tagFacets(tab, { tags: [], untagged: true }, known);
    assert.deepEqual(facets.tags.map((tag) => tag.count), [2, 1, 1]);
    assert.deepEqual(facets.untagged, { count: 1, chosen: true });
  });
});

describe("the filter by tags (D332) - the list", () => {
  const shown = { segment: /** @type {const} */ ("unread"), query: "", page: 1, locale: "en" };

  it("narrows the rows, the count and what Select all covers; the tabs keep the whole counts", () => {
    const view = libraryView(ROWS, { ...shown, tags: { tags: ["ai"], untagged: false } });
    assert.deepEqual(view.rows.map((meta) => meta.title).sort(), ["one", "two"]);
    assert.equal(view.matching, 2);
    assert.equal(view.asked, 4);
    assert.equal(view.inSegment, 4);
    assert.equal(view.unread, 4);
    assert.equal(view.read, 1);
    assert.deepEqual([...view.selectable].sort(), ["https://example.org/one", "https://example.org/two"]);
  });

  it("works under the search's words, and counts on the panel what the words left", () => {
    const view = libraryView(ROWS, { ...shown, query: "t", tags: { tags: ["ai"], untagged: false } });
    // "t" is in "two" and "three" of this tab; of those "ai" is on one.
    assert.equal(view.asked, 2);
    assert.deepEqual(view.rows.map((meta) => meta.title), ["two"]);
    assert.deepEqual(view.facets.tags.map((tag) => `${tag.name} ${tag.count}`), ["ai 1", "travel 0", "work 0"]);
    assert.equal(view.facets.untagged.count, 0);
  });

  it("lists every tag of the reading list on the panel, in the alphabet's order, on either tab", () => {
    const read = libraryView(ROWS, { ...shown, segment: "read" });
    assert.deepEqual(read.facets.tags, [
      { name: "ai", count: 1, chosen: false },
      { name: "travel", count: 1, chosen: false },
      // Worn on the other tab alone.
      { name: "work", count: 0, chosen: false },
    ]);
  });

  it("hands back the filter held to the tags that exist, and no filter when none is given", () => {
    const view = libraryView(ROWS, { ...shown, tags: { tags: ["gone"], untagged: false } });
    assert.deepEqual(view.tags, { tags: [], untagged: false });
    assert.equal(view.matching, 4);
    assert.equal(libraryView(ROWS, shown).tags, NO_TAG_FILTER);
    assert.deepEqual(libraryView([row("bare")], shown).facets.tags, []);
  });
});

describe("tags over several documents (D332)", () => {
  it("tells the tags every document wears from the ones only some do", () => {
    assert.deepEqual(sharedTags([["ai", "work"], ["AI"], ["ai", "travel"]]), { all: ["ai"], some: ["work", "travel"] });
    assert.deepEqual(sharedTags([["ai"], undefined]), { all: [], some: ["ai"] });
    assert.deepEqual(sharedTags([undefined, []]), { all: [], some: [] });
    assert.deepEqual(sharedTags([["ai", "work"]]), { all: ["ai", "work"], some: [] });
  });

  it("puts on what the dialog left on, leaves what it left half on, and takes the rest off", () => {
    // "new" on for all, "work" left as it was, "travel" pressed off.
    assert.deepEqual(withShared(["ai", "work", "travel"], ["new"], ["work"]), ["work", "new"]);
    assert.deepEqual(withShared(["ai"], ["new"], ["work"]), ["new"]);
    // A tag the document already wears keeps its place and its spelling.
    assert.deepEqual(withShared(["AI", "work"], ["ai", "work"], []), ["AI", "work"]);
    assert.deepEqual(withShared([], [], ["work"]), []);
  });

  it("turns a button on and off, with a place between for a tag that began half on", () => {
    assert.equal(pressedNext("false", false), "true");
    assert.equal(pressedNext("true", false), "false");
    assert.equal(pressedNext("mixed", true), "true");
    assert.equal(pressedNext("true", true), "false");
    assert.equal(pressedNext("false", true), "mixed");
  });
});

