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
  PANEL_ROWS,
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

describe("the filter by tags (D332) - the rows of its list", () => {
  const facet = (/** @type {string} */ name, chosen = false) => ({ name, count: 1, chosen });
  const names = (/** @type {{ name: string }[]} */ tags) => tags.map((one) => one.name);
  // Every tag of the reading list; "old" is on the other tab's documents alone.
  const facets = ["ai", "apart", "art", "old", "travel", "work", "zebra"].map((name) => facet(name));
  const common = ["work", "ai", "travel", "art", "apart", "zebra"];

  it("lists the open tab's tags, the ones most of its documents wear first", () => {
    assert.deepEqual(names(panelTags(facets, common, "")), common);
    // A box of seven rows and a half: over more tags than that, a field finds one.
    assert.equal(PANEL_ROWS, 7);
  });

  it("leaves out a tag that only the other tab's documents have, unless it is chosen", () => {
    assert.ok(!names(panelTags(facets, common, "")).includes("old"));
    const withChosen = facets.map((one) => (one.name === "old" ? facet("old", true) : one));
    assert.deepEqual(names(panelTags(withChosen, common, "")), [...common, "old"]);
  });

  it("finds among all the tags what the typed letters name, the best match and the open tab's first", () => {
    assert.deepEqual(names(panelTags(facets, common, "art")), ["art", "apart"]);
    assert.deepEqual(names(panelTags(facets, common, "a")), ["ai", "art", "apart", "travel", "zebra"]);
    assert.deepEqual(panelTags(facets, common, "xyz"), []);
    // The other tab's tag is found, after the open tab's.
    assert.deepEqual(names(panelTags(facets, common, "o")), ["old", "work"]);
    assert.deepEqual(names(panelTags(facets, common, "l")), ["travel", "old"]);
    // A sign and spaces alone name nothing: the list as it stands.
    assert.deepEqual(names(panelTags(facets, common, " # ")), common);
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
    assert.match(css, /\.list-tags \{[^}]*min-height: var\(--list-control\);/);
    assert.match(css, /\.list-tags\[aria-expanded="true"\] \{\s*border-color: var\(--page-pressed-frame\);\s*background: var\(--page-pressed-bg\);/);
    assert.match(css, /\.list-tags\[data-on\] \{\s*border-color: var\(--page-pressed-frame\);/);
  });

  it("has the list of tags as a drop-down under the line: a field that finds a tag, and the rows", () => {
    const from = page.indexOf('id="library-tag-panel"');
    assert.ok(from > page.indexOf('id="library-tools"') && from < page.indexOf('id="library-pick-line"'), "the drop-down is not between the line and the selection's bar");
    const panel = page.slice(page.indexOf('<div class="tag-panel-anchor">'), page.indexOf('id="library-pick-line"'));
    assert.match(panel, /^<div class="tag-panel-anchor">\s*<div\s+class="tag-panel"\s+id="library-tag-panel"\s+role="group"\s+aria-label="Tags"\s+data-i18n-aria-label="reader_tags"\s+hidden\s*>/);
    assert.match(panel, /id="library-tag-find"\s+class="tag-find"[\s\S]*?placeholder="Find a tag"\s+data-i18n-placeholder="reader_tags_find"\s+aria-label="Find a tag"\s+data-i18n-aria-label="reader_tags_find"\s+hidden/);
    assert.match(panel, /<div class="tag-list" id="library-tag-list"><\/div>/);
    // It lies over the rows and does not move them: out of the flow, in a
    // box of its own that scrolls, and ends on screen in a low window.
    assert.match(css, /\.tag-panel-anchor \{\s*position: relative;\s*\}/);
    assert.match(css, /\.tag-panel \{\s*position: absolute;\s*z-index: 3;\s*top: 0\.25rem;\s*left: 0;\s*box-sizing: border-box;\s*width: min\(22rem, 100%\);/);
    assert.match(css, /\.tag-panel > \.tag-list \{\s*max-height: min\(calc\(7\.5 \* 44px\), calc\(40dvh - 44px\)\);\s*margin: 0;\s*border: 0;/);
    // The search box's face: a field in the browser's default one is 13px,
    // which a phone zooms into on focus.
    assert.match(css, /\.tag-find \{[^}]*min-height: 44px;[^}]*font: inherit;/);
    assert.match(css, /\.tag-row:has\(input:disabled\) \{\s*color: var\(--page-disabled\);/);
    assert.match(css, /\.tag-row-rule \{\s*border-top: 1px solid var\(--ui-separator\);/);
    assert.doesNotMatch(css, /\.tag-chip|\.tag-panel-buttons/);
  });

  it("says the chosen tags on the narrowed line, each in the list controls' size, with the press that takes them all", () => {
    const line = page.slice(page.indexOf('id="library-narrowed"'), page.indexOf('id="library-empty"'));
    assert.match(line, /<span class="chosen-tags" id="library-chosen"><\/span>\s*<button type="button" id="library-tags-clear" class="quiet-link" data-i18n="reader_tags_filter_clear" hidden>\s*Clear the filter\s*<\/button>/);
    assert.match(css, /\.list-narrowed \{[^}]*display: flex;[^}]*flex-wrap: wrap;/);
    assert.match(css, /\.chosen-tag \{[^}]*min-height: var\(--list-control\);[^}]*border-color: var\(--page-pressed-frame\);\s*background: var\(--page-pressed-bg\);/);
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
    assert.match(css, /\.pick-acts \{\s*grid-area: 2 \/ 1 \/ 3 \/ -1;\s*display: flex;\s*flex-wrap: wrap;/);
    // No act's words break in two; an act that does not fit goes to the next line whole.
    assert.match(css, /\.pick-acts > \.pick-act \{\s*white-space: nowrap;\s*\}/);
    // Delete at the far end of the second line, away from the acts that take nothing away.
    assert.match(css, /\.pick-acts > \.pick-delete \{\s*margin-inline-start: auto;/);
    assert.match(css, /@media \(min-width: \d+px\) \{\s*\.pick-bar \{\s*display: flex;\s*\}\s*\.pick-acts \{\s*margin-inline-start: auto;\s*\}\s*\.pick-acts > \.pick-delete \{\s*margin-inline-start: 0;\s*\}\s*\}/);
  });

  it("says what the dash in a box is, over several documents and only then", () => {
    assert.match(
      page,
      /<p id="tags-mixed-hint" class="hint tags-empty" data-i18n="reader_tags_mixed_hint" hidden>\s*A dash marks a tag that only some of the selected documents have\. It stays as it is until you press it\.\s*<\/p>/,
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

  it("shows the door only over a reading list with a tag, and the drop-down only outside the selection", () => {
    const render = bodyOf(script, "renderTagFilter");
    assert.match(render, /const any = view !== null && view\.facets\.tags\.length > 0;/);
    assert.match(render, /libraryTagsButton\.hidden = !any;\s*libraryTagsButton\.setAttribute\("aria-expanded", String\(any && tagPanelOpen\)\);\s*libraryTagsButton\.toggleAttribute\("data-on", view !== null && tagFilterOn\(view\.tags\)\);/);
    assert.match(render, /const open = view !== null && any && tagPanelOpen && !picking;\s*if \(libraryTagPanel !== null\) libraryTagPanel\.hidden = !open;/);
    // The field only over a tab with more tags than the box shows.
    assert.match(render, /const crowded = view\.common\.length > PANEL_ROWS;\s*if \(libraryTagFind !== null\) \{\s*libraryTagFind\.hidden = !crowded;\s*if \(!crowded\) libraryTagFind\.value = "";\s*\}/);
    assert.match(render, /const tags = panelTags\(view\.facets\.tags, view\.common, libraryTagFind\?\.value \?\? ""\);/);
    // Drawn anew at a press, and still where it was scrolled to.
    assert.match(render, /const at = libraryTagList\.scrollTop;\s*libraryTagList\.replaceChildren\(\.\.\.tagPanelRows\(tags, view\.facets\.untagged, tagPresses\)\);\s*libraryTagList\.scrollTop = at;/);
    assert.match(render, /chosenTagButtons\(view\.tags, tagPresses\)/);
    assert.match(render, /libraryTagsClear\.hidden = view === null \|\| view\.tags\.tags\.length < 2;/);
    // No store is read to open the drop-down or to type in its field.
    assert.doesNotMatch(render, /await|listArticles|listBooks/);
  });

  it("narrows at a press, from the first page, and never while a name is typed", () => {
    const press = bodyOf(script, "pressTagFilter");
    assert.match(press, /libraryTags = next;\s*libraryPage = 1;\s*if \(librarySearchShown\(\)\) await startLibrarySearch\(libraryQuery, libraryTags\);\s*await refreshLibrary\(\);/);
    // The drop-down stays, with its letters: the pressed row is still there, ticked.
    assert.doesNotMatch(press, /libraryTagFind|tagPanelOpen/);
    assert.match(press, /const box = libraryTagList\.children\[at\]\?\.querySelector\("input"\);\s*if \(box instanceof HTMLElement\) box\.focus\(\{ preventScroll: true \}\);/);
    assert.match(script, /onTag: \(\/\*\* @type \{string\} \*\/ name\) => void pressTagFilter\(withTagPressed\(libraryTags, name\), name\),\s*onUntagged: \(\) => void pressTagFilter\(withUntaggedPressed\(libraryTags\), null\),/);
    // The field in the drop-down draws the rows again, and that is all.
    assert.match(script, /libraryTagFind\?\.addEventListener\("input", \(\) => \{\s*renderTagFilter\(\);\s*if \(libraryTagList !== null\) libraryTagList\.scrollTop = 0;\s*\}\);/);
    assert.match(script, /libraryTagsClear\?\.addEventListener\("click", \(\) => void pressTagFilter\(NO_TAG_FILTER, null\)\);/);
  });

  it("opens from its button, and shuts by the button, Escape, a press elsewhere, or the focus going elsewhere", () => {
    assert.match(
      script,
      /libraryTagsButton\?\.addEventListener\("click", \(\) => \{\s*if \(tagPanelOpen\) \{\s*closeTagPanel\(\);\s*return;\s*\}\s*tagPanelOpen = true;\s*renderTagFilter\(\);\s*if \(libraryTagList !== null\) libraryTagList\.scrollTop = 0;\s*if \(libraryTagFind !== null && !libraryTagFind\.hidden && navigator\.maxTouchPoints === 0\) libraryTagFind\.focus\(\);/,
      "a device a finger works is handed the keyboard over the rows",
    );
    assert.match(bodyOf(script, "closeTagPanel"), /if \(!tagPanelOpen\) return;\s*tagPanelOpen = false;\s*if \(libraryTagFind !== null\) libraryTagFind\.value = "";\s*renderTagFilter\(\);\s*if \(toDoor\) libraryTagsButton\?\.focus\(\);/);
    assert.match(script, /libraryTagPanel\?\.addEventListener\("keydown", \(event\) => \{\s*if \(event\.key === "Escape"\) \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);\s*closeTagPanel\(true\);\s*return;\s*\}\s*walkTagList\(event, libraryTagFind, libraryTagList\);/);
    assert.match(script, /document\.addEventListener\("pointerdown", \(event\) => \{\s*if \(!tagPanelOpen\) return;\s*const target = event\.target;\s*if \(target instanceof Node && \(libraryTagPanel\?\.contains\(target\) === true \|\| libraryTagsButton\?\.contains\(target\) === true\)\) return;\s*closeTagPanel\(\);/);
    // A press on a row's words blurs to nothing first: that is not leaving.
    assert.match(script, /const to = event\.relatedTarget;\s*if \(!\(to instanceof Node\)\) return;\s*if \(libraryTagPanel\.contains\(to\) \|\| libraryTagsButton\?\.contains\(to\) === true\) return;\s*closeTagPanel\(\);/);
    // Enter in the field presses the first tag the letters found.
    assert.match(script, /if \(event\.key !== "Enter" \|\| event\.isComposing \|\| libraryTagFind\.value\.trim\(\)\.length === 0\) return;\s*event\.preventDefault\(\);\s*const first = libraryTagList\?\.querySelector\("input:not\(:disabled\)"\);\s*if \(first instanceof HTMLElement\) first\.click\(\);/);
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

  it("builds the rows with the names as text and the numbers at their ends, greyed where a press would leave nothing", () => {
    const rows = bodyOf(furniture, "tagPanelRows");
    assert.match(rows, /tagRow\(name, facet\.chosen \? "true" : "false", onPress, \{\s*count: facet\.count\.toLocaleString\(\),\s*disabled: facet\.count === 0 && !facet\.chosen,\s*\}\);/);
    assert.match(rows, /const none = row\(t\("reader_tags_untagged"\), untagged, presses\.onUntagged\);\s*none\.classList\.add\("tag-row-rule"\);/);
    const list = file("src/reader/tag-list.js");
    assert.match(bodyOf(list, "tagRow"), /setBox\(box, state\);\s*box\.disabled = more\.disabled === true;/);
    assert.match(bodyOf(list, "tagRow"), /number\.className = "tag-row-count";\s*number\.textContent = more\.count;/);
    assert.match(bodyOf(list, "setBox"), /box\.checked = state === "true";\s*box\.indeterminate = state === "mixed";/);
    assert.match(furniture, /button\.className = "chosen-tag";\s*button\.title = says;\s*button\.setAttribute\("aria-label", says\);\s*const word = document\.createElement\("span"\);\s*word\.textContent = name;/);
    assert.match(furniture, /chosen\(name, t\("reader_tags_unchoose", name\), \(\) => presses\.onTag\(name\)\)/);
    assert.doesNotMatch(furniture + list, /innerHTML/);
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
    // One press, one moment for every document it reaches (D356).
    assert.match(apply, /const at = Date\.now\(\);\s*for \(const doc of docs\) \{/);
    assert.match(apply, /if \(doc\.kind === "book"\) await setBookTags\(doc\.id, next, at\);\s*else await setArticleTags\(doc\.id, next, at\);/);
    assert.match(apply, /if \(failed\) showNotice\(t\("reader_list_write_failed"\)\);\s*await refreshLibrary\(\);/);
    assert.doesNotMatch(apply, /picked = |picking = /);
  });

  it("gives a tag that began with a dash its three places in the dialog, and hands back what was left as it was", () => {
    const press = bodyOf(dialog, "press");
    assert.match(press, /const next = pressedNext\(stateOf\(tag\), hasTag\(beganMixed, tag\)\);/);
    assert.match(press, /worn = next === "true" \? withTag\(worn, tag\) : withoutTag\(worn, tag\);\s*mixed = next === "mixed" \? withTag\(mixed, tag\) : withoutTag\(mixed, tag\);/);
    assert.match(press, /setBox\(box, stateOf\(tag\)\);/);
    assert.match(bodyOf(dialog, "stateOf"), /if \(hasTag\(worn, tag\)\) return "true";\s*return hasTag\(mixed, tag\) \? "mixed" : "false";/);
    assert.match(bodyOf(dialog, "takeTyped"), /mixed = mixed\.filter\(\(tag\) => !hasTag\(worn, tag\)\);/);
    assert.match(bodyOf(dialog, "save"), /const tags = worn;\s*const left = mixed;\s*close\(\);\s*send\?\.\(tags, left\);/);
  });

  it("lists what the ticked documents have first - all of them, then some - and says the dash only over such a tag", () => {
    const open = bodyOf(dialog, "openTagsDialog");
    assert.match(open, /order = listOrder\(\[\.\.\.tags, \.\.\.some\], all\);\s*worn = tags;\s*mixed = some;\s*beganMixed = some;/);
    assert.match(open, /if \(mixedHint !== null\) mixedHint\.hidden = some\.length === 0;/);
    assert.match(bodyOf(dialog, "draw"), /tagRow\(tag, stateOf\(tag\), \(box\) => press\(tag, box\)\)/);
    // A tag left with its dash stays on the documents that have it.
    assert.deepEqual(withShared(["kept", "x"], ["new"], ["kept"]), ["kept", "new"]);
    assert.deepEqual(withShared(["x"], ["new"], ["kept"]), ["new"]);
  });
});

describe("the filter by tags in the user guide (D332)", () => {
  const guide = file("docs/GUIDE.md");

  it("is promised in the user guide: the list of tags, what a press does, and how long the filter lasts", () => {
    assert.ok(guide.includes("**Filter by tags.** Once a document has a tag, the line over the rows has a **Tags** button."));
    assert.ok(guide.includes("Ticking a tag narrows the reading list at once, and the list of tags stays open for the next one."));
    assert.ok(guide.includes("Several ticked tags leave the documents that have all of them"));
    assert.ok(guide.includes("**No tags**, the last row, shows the documents without any tag."));
    assert.ok(guide.includes("The list of tags scrolls, and when the tab has more than seven tags a **Find a tag** field"));
    assert.ok(guide.includes("A press outside the list of tags, `Escape` or the **Tags** button closes it."));
    assert.ok(guide.includes("The filter stays when you switch between **To read** and **Read** and when you go back from a document"));
    assert.ok(guide.includes("**Search in the texts too** searches the texts of those documents only."));
  });

  it("is promised in the user guide: tags on several documents, and the tag with a dash", () => {
    assert.ok(guide.includes("**Tags on several documents.** In the selection"));
    assert.ok(guide.includes("with a dash in the checkbox; such a tag stays as it is on each document until you press it"));
    assert.ok(guide.includes("the first press puts it on all of them, the second takes it off all of them, the third leaves it as it was."));
    assert.ok(guide.includes("On a narrow screen the bar has two lines"));
  });
});
