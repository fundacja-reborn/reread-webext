/**
 * The reading list narrowed by tags, and tags put on several documents at
 * once (D332): the rules, away from the page.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { SOME_SHOWN, pressedNext, sharedTags, withShared } from "../src/lib/store/tags.js";
import {
  NO_TAG_FILTER,
  PANEL_TAGS,
  keptTagFilter,
  libraryView,
  panelTags,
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

describe("the filter by tags (D332) - the panel stays a few lines", () => {
  const facet = (/** @type {string} */ name, chosen = false) => ({ name, count: 1, chosen });
  const names = (/** @type {{ name: string }[]} */ tags) => tags.map((one) => one.name);
  // Every tag of the reading list; "old" is on the other tab's documents alone.
  const facets = ["ai", "apart", "art", "old", "travel", "work", "zebra"].map((name) => facet(name));
  const common = ["work", "ai", "travel", "art", "apart", "zebra"];

  it("shows the open tab's most worn tags up to the limit, in the alphabet's order", () => {
    assert.deepEqual(panelTags(facets, common, "", 3), [facet("ai"), facet("travel"), facet("work")]);
    assert.equal(PANEL_TAGS, 12);
    // A tag that only the other tab's documents have takes no place.
    assert.deepEqual(names(panelTags(facets, common, "")), ["ai", "apart", "art", "travel", "work", "zebra"]);
  });

  it("keeps a chosen tag on the panel whatever its rank, and wherever its documents are", () => {
    const withChosen = facets.map((one) => (one.name === "zebra" || one.name === "old" ? facet(one.name, true) : one));
    assert.deepEqual(names(panelTags(withChosen, common, "", 3)), ["ai", "old", "travel", "work", "zebra"]);
  });

  it("finds among all the tags what the typed letters name, the best match and the open tab's first", () => {
    assert.deepEqual(names(panelTags(facets, common, "art", 3)), ["art", "apart"]);
    assert.deepEqual(names(panelTags(facets, common, "a", 2)), ["ai", "art"]);
    assert.deepEqual(panelTags(facets, common, "xyz", 3), []);
    // The other tab's tag is found, after the open tab's.
    assert.deepEqual(names(panelTags(facets, common, "o", 5)), ["old", "work"]);
    assert.deepEqual(names(panelTags(facets, common, "l", 5)), ["travel", "old"]);
    // A sign and spaces alone name nothing: the panel as it stands.
    assert.deepEqual(names(panelTags(facets, common, " # ", 3)), ["ai", "travel", "work"]);
  });

  it("is handed the open tab's tags by use with the list, whatever is searched or chosen", () => {
    const unread = libraryView(ROWS, { segment: "unread", query: "", page: 1, locale: "en" });
    const narrowed = libraryView(ROWS, { segment: "unread", query: "zzz", page: 1, locale: "en", tags: { tags: ["ai"], untagged: false } });
    assert.deepEqual(narrowed.common, unread.common);
    assert.ok(unread.common.length > 0);
    const read = libraryView(ROWS, { segment: "read", query: "", page: 1, locale: "en" });
    assert.notDeepEqual(read.common, unread.common);
    // Every tag has its number on either tab, the other tab's too.
    assert.deepEqual(names(read.facets.tags), names(unread.facets.tags));
  });
});

describe("tags over several documents (D332)", () => {
  it("tells the tags every document wears from the ones only some do", () => {
    assert.deepEqual(sharedTags([["ai", "work"], ["AI"], ["ai", "travel"]]), { all: ["ai"], some: ["work", "travel"] });
    assert.deepEqual(sharedTags([["ai"], undefined]), { all: [], some: ["ai"] });
    assert.deepEqual(sharedTags([undefined, []]), { all: [], some: [] });
    assert.deepEqual(sharedTags([["ai", "work"]]), { all: ["ai", "work"], some: [] });
    // The ones only some wear: the more documents first, the order met among equals.
    assert.deepEqual(sharedTags([["rare", "b", "often"], ["often", "c"], ["often"], []]).some, ["often", "rare", "b", "c"]);
    assert.equal(SOME_SHOWN, 8);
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


/**
 * @param {string} source
 * @param {string} name
 */
function bodyOf(source, name) {
  const start = source.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(start !== -1, `no function ${name}`);
  const next = source.indexOf("\n}\n", start);
  assert.ok(next !== -1, `no end of ${name}`);
  return source.slice(start, next);
}

describe("the filter by tags (D332) - the page", () => {
  const page = file("src/reader/reader.html");
  const css = file("src/reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, "");

  it("has its door on the list's line after the order: a word, hidden until there is a tag", () => {
    const tools = page.slice(page.indexOf('id="library-tools"'), page.indexOf('id="library-tag-panel"'));
    const door = tools.indexOf('id="library-tags"');
    assert.ok(door > tools.indexOf('id="library-sort"') && door < tools.indexOf('id="library-pick"'), "the door is not between the order and Select");
    assert.match(
      tools,
      /id="library-tags"\s+class="list-tags"\s+aria-expanded="false"\s+aria-controls="library-tag-panel"\s+title="Filter the list by tags"\s+data-i18n-title="reader_tags_filter_title"\s+data-i18n="reader_tags"\s+hidden\s*>Tags<\/button>/,
    );
    assert.match(css, /\.list-tags \{[^}]*min-height: 44px;/);
    assert.match(css, /\.list-tags\[aria-expanded="true"\] \{\s*border-color: var\(--page-pressed-frame\);\s*background: var\(--page-pressed-bg\);/);
    assert.match(css, /\.list-tags\[data-on\] \{\s*border-color: var\(--page-pressed-frame\);/);
  });

  it("has the panel under the line, in place: a field that finds a tag, and the buttons", () => {
    const from = page.indexOf('id="library-tag-panel"');
    assert.ok(from > page.indexOf('id="library-tools"') && from < page.indexOf('id="library-pick-line"'), "the panel is not between the line and the selection's bar");
    const panel = page.slice(from, page.indexOf('id="library-pick-line"'));
    assert.match(panel, /id="library-tag-panel"\s+role="group"\s+aria-label="Tags"\s+data-i18n-aria-label="reader_tags"\s+hidden/);
    assert.match(panel, /id="library-tag-find"\s+class="tag-find"[\s\S]*?placeholder="Find a tag"\s+data-i18n-placeholder="reader_tags_find"\s+aria-label="Find a tag"\s+data-i18n-aria-label="reader_tags_find"\s+hidden/);
    assert.match(panel, /<div class="tag-panel-buttons" id="library-tag-buttons"><\/div>/);
    // In the flow: no box that scrolls inside the page.
    assert.doesNotMatch(css.slice(css.indexOf(".tag-panel {"), css.indexOf(".tag-find {")), /overflow|max-height|position:/);
    // The search box's own dress: a field in the browser's default face
    // is 13px, which a phone zooms into on focus.
    assert.match(css, /\.tag-find \{[^}]*min-height: 44px;[^}]*font: inherit;[^}]*border: 1px solid var\(--page-border\);\s*background: transparent;\s*color: var\(--page-fg\);/);
  });

  it("says the chosen tags on the narrowed line, each a finger high, with the press that takes them all", () => {
    const line = page.slice(page.indexOf('id="library-narrowed"'), page.indexOf('id="library-empty"'));
    assert.match(line, /<span class="chosen-tags" id="library-chosen"><\/span>\s*<button type="button" id="library-tags-clear" class="quiet-link" data-i18n="reader_tags_filter_clear" hidden>\s*Clear the filter\s*<\/button>/);
    assert.match(css, /\.list-narrowed \{[^}]*display: flex;[^}]*flex-wrap: wrap;/);
    assert.match(css, /\.chosen-tag \{[^}]*min-height: 44px;[^}]*border-color: var\(--page-pressed-frame\);\s*background: var\(--page-pressed-bg\);/);
  });

  it("gives the selection's bar two shapes by rule: two lines on a narrow screen, one on a wide", () => {
    const bar = page.slice(page.indexOf('id="library-pick-line"'), page.indexOf('id="library-narrowed"'));
    assert.match(
      bar,
      /<span class="pick-acts">\s*<button type="button" id="library-pick-export" class="quiet-link pick-act" disabled><\/button>\s*<button type="button" id="library-pick-tags" class="pick-tags pick-act" disabled><\/button>\s*<button type="button" id="library-pick-delete" class="pick-delete pick-act" disabled><\/button>\s*<\/span>/,
    );
    assert.match(css, /\.pick-bar \{\s*display: grid;\s*grid-template-columns: 1fr auto;/);
    assert.match(css, /\.pick-bar > \.search-toggle \{\s*grid-area: 1 \/ 1;/);
    assert.match(css, /\.pick-close \{\s*grid-area: 1 \/ 2;/);
    assert.match(css, /\.pick-acts \{\s*grid-area: 2 \/ 1 \/ 3 \/ -1;\s*display: flex;/);
    // Delete at the far end of the second line, away from the acts that take nothing away.
    assert.match(css, /\.pick-acts > \.pick-delete \{\s*margin-inline-start: auto;/);
    assert.match(css, /@media \(min-width: \d+px\) \{\s*\.pick-bar \{\s*display: flex;\s*\}\s*\.pick-acts \{\s*margin-inline-start: auto;\s*\}\s*\.pick-acts > \.pick-delete \{\s*margin-inline-start: 0;\s*\}\s*\}/);
  });

  it("draws a tag only some of several documents have half filled, and says what that is", () => {
    assert.match(css, /\.tag-chip\[aria-pressed="mixed"\] \{\s*border-color: var\(--page-pressed-frame\);\s*background: linear-gradient\(to right, var\(--page-pressed-bg\) 50%, transparent 50%\);/);
    assert.match(
      page,
      /<p id="tags-mixed-hint" class="hint tags-empty" hidden>\s*<span data-i18n="reader_tags_mixed_hint"\s*>A half-filled tag is on some of the selected documents\. It stays as it is until you press it\.<\/span\s*>\s*<span id="tags-mixed-more" hidden><\/span>\s*<\/p>/,
    );
  });
});

describe("the filter by tags (D332) - the reader page", () => {
  const script = file("src/reader/reader.js");
  const furniture = file("src/reader/tag-filter.js");
  const dialog = file("src/reader/tags-dialog.js");
  const deep = file("src/reader/library-search.js");

  it("narrows the list by the filter it holds, and holds it to the tags that exist", () => {
    const refresh = bodyOf(script, "refreshLibrary");
    assert.match(refresh, /tags: libraryTags,\s*\}\);\s*libraryPage = view\.page;/);
    assert.match(refresh, /libraryTags = view\.tags;\s*tagView = \{ facets: view\.facets, common: view\.common, tags: view\.tags \};/);
    assert.match(refresh, /: tagged\s*\? plural\(view\.inSegment, "reader_narrowed_status", \[view\.matching\.toLocaleString\(\)\]\)\s*: "";/);
    assert.match(refresh, /renderTagFilter\(\);\s*renderPickLine\(\);/);
  });

  it("has a sentence of its own for tags that left nothing, and takes the tags off, not the words", () => {
    const refresh = bodyOf(script, "refreshLibrary");
    assert.match(
      refresh,
      /if \(view\.asked > 0\) \{[\s\S]*?sentence\.textContent = t\("reader_tags_no_match"\);[\s\S]*?clear\.textContent = t\("reader_tags_filter_clear"\);\s*clear\.addEventListener\("click", \(\) => void pressTagFilter\(NO_TAG_FILTER, null\)\);[\s\S]*?\} else if \(view\.inSegment > 0\) \{/,
    );
  });

  it("shows the door only over a reading list with a tag, and the panel only outside the selection", () => {
    const render = bodyOf(script, "renderTagFilter");
    assert.match(render, /const any = view !== null && view\.facets\.tags\.length > 0;/);
    assert.match(render, /libraryTagsButton\.hidden = !any;\s*libraryTagsButton\.setAttribute\("aria-expanded", String\(any && tagPanelOpen\)\);\s*libraryTagsButton\.toggleAttribute\("data-on", view !== null && tagFilterOn\(view\.tags\)\);/);
    assert.match(render, /const open = view !== null && any && tagPanelOpen && !picking;\s*if \(libraryTagPanel !== null\) libraryTagPanel\.hidden = !open;/);
    // A few buttons, by the rule; the field only over more tags than the panel shows.
    assert.match(render, /const crowded = view\.common\.length > PANEL_TAGS;\s*if \(libraryTagFind !== null\) \{\s*libraryTagFind\.hidden = !crowded;\s*if \(!crowded\) libraryTagFind\.value = "";\s*\}/);
    assert.match(render, /const tags = panelTags\(view\.facets\.tags, view\.common, libraryTagFind\?\.value \?\? ""\);/);
    assert.match(render, /libraryTagButtons\.replaceChildren\(\.\.\.tagPanelButtons\(tags, view\.facets\.untagged, tagPresses\)\);/);
    assert.match(render, /chosenTagButtons\(view\.tags, tagPresses\)/);
    assert.match(render, /libraryTagsClear\.hidden = view === null \|\| view\.tags\.tags\.length < 2;/);
    // No store is read to open the panel or to type in its field.
    assert.doesNotMatch(render, /await|listArticles|listBooks/);
  });

  it("narrows at a press, from the first page, and never while a name is typed", () => {
    const press = bodyOf(script, "pressTagFilter");
    assert.match(press, /libraryTags = next;\s*libraryPage = 1;\s*if \(libraryTagFind !== null\) libraryTagFind\.value = "";/);
    assert.match(press, /if \(librarySearchShown\(\)\) await startLibrarySearch\(libraryQuery, libraryTags\);\s*await refreshLibrary\(\);/);
    assert.match(script, /onTag: \(\/\*\* @type \{string\} \*\/ name\) => void pressTagFilter\(withTagPressed\(libraryTags, name\), name\),\s*onUntagged: \(\) => void pressTagFilter\(withUntaggedPressed\(libraryTags\), null\),/);
    // The field in the panel draws the buttons again, and that is all.
    assert.match(script, /libraryTagFind\?\.addEventListener\("input", \(\) => renderTagFilter\(\)\);/);
    assert.match(script, /libraryTagsButton\?\.addEventListener\("click", \(\) => \{\s*tagPanelOpen = !tagPanelOpen;\s*if \(!tagPanelOpen && libraryTagFind !== null\) libraryTagFind\.value = "";\s*renderTagFilter\(\);\s*\}\);/);
    assert.match(script, /libraryTagsClear\?\.addEventListener\("click", \(\) => void pressTagFilter\(NO_TAG_FILTER, null\)\);/);
  });

  it("lives as the search does: kept across tabs and a step back, gone behind a door named for the list", () => {
    assert.match(bodyOf(script, "forgetTagFilter"), /libraryTags = NO_TAG_FILTER;\s*tagPanelOpen = false;/);
    assert.match(bodyOf(script, "startListOver"), /clearLibrarySearch\(\);\s*forgetTagFilter\(\);/);
    assert.equal(script.split("startListOver();").length - 1, 3, "the three doors");
    // The tabs and the button under "no match" leave the tags alone.
    const from = script.indexOf('librarySegments?.addEventListener("click"');
    assert.doesNotMatch(script.slice(from, script.indexOf("});", from)), /libraryTags|forgetTagFilter|startListOver/);
    assert.doesNotMatch(bodyOf(script, "clearLibrarySearch"), /libraryTags|forgetTagFilter/);
  });

  it("searches the saved texts in the documents the tags leave, and keeps the chosen tags over the results", () => {
    assert.match(bodyOf(script, "pressLibrarySearch"), /await startLibrarySearch\(query, libraryTags\);/);
    assert.match(deep, /export async function startLibrarySearch\(query, tags = NO_TAG_FILTER\) \{[\s\S]*?const docs = await loadDocs\(tags\);/);
    assert.match(bodyOf(deep, "loadDocs"), /\]\.filter\(\(entry\) => passesTags\(entry, tags\)\);/);
    const shown = bodyOf(script, "applyLibrarySearchVisibility");
    assert.match(shown, /if \(libraryNarrowed !== null\) libraryNarrowed\.hidden = !tagFilterOn\(libraryTags\);\s*if \(libraryCount !== null\) libraryCount\.hidden = true;/);
    assert.match(shown, /if \(libraryCount !== null\) libraryCount\.hidden = false;/);
  });

  it("builds the buttons with the names as text, greyed where a press would leave nothing", () => {
    assert.match(furniture, /button\.textContent = t\("reader_tag_count", \[name, count\.toLocaleString\(\)\]\);\s*button\.setAttribute\("aria-pressed", String\(chosen\)\);\s*button\.disabled = count === 0 && !chosen;/);
    assert.match(furniture, /panelButton\(t\("reader_tags_untagged"\), untagged\.count, untagged\.chosen, presses\.onUntagged\),/);
    assert.match(furniture, /button\.className = "chosen-tag";\s*button\.title = says;\s*button\.setAttribute\("aria-label", says\);\s*const word = document\.createElement\("span"\);\s*word\.textContent = name;/);
    assert.match(furniture, /chosen\(name, t\("reader_tags_unchoose", name\), \(\) => presses\.onTag\(name\)\)/);
    assert.doesNotMatch(furniture, /innerHTML/);
  });

  it("opens the tags dialog over the ticked documents, with what all of them have and what some do", () => {
    const press = bodyOf(script, "onPickTagsPress");
    assert.match(press, /if \(picked\.size === 0\) return;/);
    assert.match(press, /\.filter\(\(meta\) => picked\.has\(meta\.url\)\)/);
    assert.match(press, /\.filter\(\(book\) => picked\.has\(book\.id\)\)/);
    assert.match(press, /const shared = sharedTags\(docs\.map\(\(doc\) => doc\.tags\)\);\s*openTagsDialog\(\{\s*title: plural\(docs\.length, "reader_pick_count"\),\s*tags: shared\.all,\s*mixed: shared\.some,\s*all,\s*save: \(worn, mixed\) => void applyPickedTags\(docs, worn, mixed\),\s*\}\);/);
    assert.match(script, /libraryPickTags\?\.addEventListener\("click", \(\) => void onPickTagsPress\(\)\);/);
    const line = bodyOf(script, "renderPickLine");
    assert.match(line, /libraryPickTags\.textContent = t\("reader_pick_tags", picked\.size\.toLocaleString\(\)\);\s*libraryPickTags\.disabled = picked\.size === 0;/);
  });

  it("writes only the documents whose tags changed, keeps the selection, and says a write that failed", () => {
    const apply = bodyOf(script, "applyPickedTags");
    assert.match(apply, /const next = withShared\(doc\.tags, worn, mixed\);\s*if \(sameTags\(doc\.tags, next\)\) continue;/);
    assert.match(apply, /if \(doc\.kind === "book"\) await setBookTags\(doc\.id, next\);\s*else await setArticleTags\(doc\.id, next\);/);
    assert.match(apply, /if \(failed\) showNotice\(t\("reader_list_write_failed"\)\);\s*await refreshLibrary\(\);/);
    assert.doesNotMatch(apply, /picked = |picking = /);
  });

  it("gives a tag that began half on its three places in the dialog, and hands back what was left as it was", () => {
    assert.match(bodyOf(dialog, "press"), /const next = pressedNext\(stateOf\(tag\), hasTag\(beganMixed, tag\)\);\s*worn = next === "true" \? withTag\(worn, tag\) : withoutTag\(worn, tag\);\s*mixed = next === "mixed" \? withTag\(mixed, tag\) : withoutTag\(mixed, tag\);/);
    assert.match(bodyOf(dialog, "stateOf"), /if \(hasTag\(worn, tag\)\) return "true";\s*return hasTag\(mixed, tag\) \? "mixed" : "false";/);
    assert.match(bodyOf(dialog, "takeTyped"), /mixed = mixed\.filter\(\(tag\) => !hasTag\(worn, tag\)\);/);
    assert.match(bodyOf(dialog, "openTagsDialog"), /if \(mixedHint !== null\) mixedHint\.hidden = some\.length === 0;/);
  });

  it("shows a few of the tags only some of the documents have, and counts the others, which stay as they are", () => {
    const open = bodyOf(dialog, "openTagsDialog");
    assert.match(open, /own = \[\.\.\.tags, \.\.\.some\.slice\(0, SOME_SHOWN\)\];\s*worn = tags;\s*mixed = some;\s*beganMixed = some;\s*rest = all\.filter\(\(tag\) => !hasTag\(own, tag\)\);/);
    assert.match(
      bodyOf(dialog, "draw"),
      /const unseen = mixed\.filter\(\(tag\) => !hasTag\(own, tag\)\)\.length;\s*if \(mixedMore !== null\) \{\s*mixedMore\.hidden = unseen === 0;\s*mixedMore\.textContent = unseen === 0 \? "" : t\("reader_tags_mixed_more", unseen\.toLocaleString\(\)\);/,
    );
    // One sentence about typing, not two; and in a low window the offers
    // give way before the tags the documents have.
    assert.match(bodyOf(dialog, "draw"), /more\.hidden = !\(offers\.more && typed\.trim\(\)\.length === 0\) \|\| unseen > 0;/);
    assert.match(file("src/reader/reader.css"), /#tags-own \{\s*flex-shrink: 0;\s*max-height: 40dvh;\s*\}/);
    // A tag that is not shown is still held as mixed, so Save leaves it on
    // the documents that have it.
    assert.deepEqual(withShared(["hidden", "x"], ["new"], ["hidden"]), ["hidden", "new"]);
    assert.deepEqual(withShared(["x"], ["new"], ["hidden"]), ["new"]);
  });
});

describe("the filter by tags in the user guide (D332)", () => {
  const guide = file("docs/GUIDE.md");

  it("is promised in the user guide: the panel, what a press does, and how long the filter lasts", () => {
    assert.ok(guide.includes("**Filter by tags.** Once a document has a tag, the line over the rows has a **Tags** button."));
    assert.ok(guide.includes("Pressing a tag narrows the list at once."));
    assert.ok(guide.includes("Several chosen tags leave the documents that have all of them"));
    assert.ok(guide.includes("**No tags**, the last button, shows the documents without any tag."));
    assert.ok(guide.includes("The panel shows up to twelve tags"));
    assert.ok(guide.includes("The filter stays when you switch between **To read** and **Read** and when you go back from a document"));
    assert.ok(guide.includes("**Search in the texts too** searches the texts of those documents only."));
  });

  it("is promised in the user guide: tags on several documents, and the half-filled tag", () => {
    assert.ok(guide.includes("**Tags on several documents.** In the selection"));
    assert.ok(guide.includes("the first press puts it on all of them, the second takes it off all of them, the third leaves it as it was."));
    assert.ok(guide.includes("On a narrow screen the bar has two lines"));
  });
});
