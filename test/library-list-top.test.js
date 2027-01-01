import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LIBRARY_SORTS } from "../src/lib/config.js";
import { originFacts } from "../src/reader/row-facts.js";
import { bodyOf } from "./openings.js";

// The reading list's top and its selection after the review of 2026-11-29
// (D313): one line fewer over the rows, a row that is its title and nothing
// to press beside it, a bar that says what can be done with what is ticked,
// and a step back that finds the list where it was left. What can be drawn
// wrong is checked in a browser; these are the wirings that would come
// apart quietly.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} path */
const file = (path) => readFileSync(join(ROOT, path), "utf8");

const page = file("src/reader/reader.html").replace(/<!--[\s\S]*?-->/g, "");
const script = file("src/reader/reader.js");
const styles = file("src/reader/reader.css");
const bare = styles.replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * The declarations of the first rule whose selector list holds `selector`.
 *
 * @param {string} selector
 * @returns {string}
 */
function ruleOf(selector) {
  for (const match of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const members = String(match[1])
      .split(",")
      .map((member) => member.trim());
    if (members.includes(selector)) return String(match[2]);
  }
  assert.fail(`no rule for ${selector}`);
}

/**
 * Where each of the given marks stands in the page, in the order given -
 * every one present, each after the one before it.
 *
 * @param {string[]} marks
 * @param {string} what
 */
function inOrder(marks, what) {
  let last = -1;
  for (const mark of marks) {
    const at = page.indexOf(mark);
    assert.ok(at !== -1, `${what}: ${mark} is missing`);
    assert.ok(at > last, `${what}: ${mark} stands out of order`);
    last = at;
  }
}

describe("the lines over the reading list's rows", () => {
  it("are the tabs, the search field, its box and the list's own line - the fold stands under the list", () => {
    inOrder(
      [
        'id="library-segments"',
        'id="library-how-top"',
        'class="filter-line"',
        'class="search-line"',
        'id="library-tools"',
        'id="library-pick-line"',
        'id="library-rows"',
        'id="library-pager"',
        'id="library-how-end"',
        'id="library-how"',
        'id="transfer"',
      ],
      "the list's page",
    );
    assert.doesNotMatch(page, /class="fold-row"/, "the fold's old line survives over the list");
    // The fold is written under the list, and the box over it starts empty.
    assert.match(page, /<div id="library-how-top"><\/div>/);
    assert.match(page, /<div id="library-how-end">\s*<details class="fold-line" id="library-how">/);
  });

  it("move the fold over an empty list, unfolded, and back under a list with a row", () => {
    const place = bodyOf(script, "placeHow");
    assert.match(place, /const home = empty \? libraryHowTop : libraryHowEnd;/);
    assert.match(place, /if \(home === null \|\| libraryHow\.parentElement === home\) return;/, "the fold is moved on every refresh");
    assert.match(place, /home\.append\(libraryHow\);\s*[\s\S]*?libraryHow\.open = empty;/);
    assert.match(bodyOf(script, "refreshLibrary"), /placeHow\(entries\.length === 0\);/);
    assert.match(ruleOf("#library-how-top:empty"), /display: none/);
  });

  it("keep the anchor to the transfer section at the end of the line that names the page: a glyph on a narrow screen, its words on a wide one (D330)", () => {
    const head = page.slice(page.indexOf('<div class="library-head">'), page.indexOf('id="library-segments"'));
    assert.match(head, /^<div class="library-head">\s*<h1 id="library-title" data-i18n="reading_list">Offline reading list<\/h1>\s*<a\s/);
    assert.match(
      head,
      /<a\s+href="#transfer"\s+class="quiet-link transfer-link"\s+id="library-transfer-link"\s+title="Import and export \(backup or EPUB\)"\s+data-i18n-title="reader_transfer_link"\s*>/,
    );
    // The words are the anchor's name whether or not they are on screen.
    assert.match(head, /<span class="transfer-link-word" data-i18n="reader_transfer_link">Import and export \(backup or EPUB\)<\/span>/);
    // Off the list's line: beside the order it read as one of the list's own controls.
    const tools = page.slice(page.indexOf('id="library-tools"'), page.indexOf('id="library-pick-line"'));
    assert.doesNotMatch(tools, /library-transfer-link|href="#transfer"/);
    // One line; the name may break on a phone, the anchor keeps its width.
    assert.match(ruleOf(".library-head"), /display: flex;\s*align-items: center/);
    assert.doesNotMatch(ruleOf(".library-head"), /flex-wrap/);
    assert.match(ruleOf(".library-head h1"), /flex: 1 1 auto;\s*min-width: 0;\s*margin: 0/);
    // Narrow: the quiet act's dress, in the list controls' size with no frame
    // at rest, and after it the door to the sync in the same dress (D383).
    // Lower than the name's line, so neither takes height from the page.
    for (const glyph of [".transfer-link", ".cloud-door"]) {
      const narrow = ruleOf(glyph);
      assert.match(narrow, /flex: none;\s*min-width: var\(--list-control\);\s*min-height: var\(--list-control\);/, glyph);
      assert.match(narrow, /border: 1px solid transparent/, glyph);
      assert.match(ruleOf(`${glyph}:hover`), /border-color: var\(--ui-outline\);\s*color: var\(--page-accent\);\s*background: var\(--ui-fill-hover\);/, glyph);
      assert.match(ruleOf(`${glyph} .reader-icon`), /width: 1\.25rem;\s*height: 1\.25rem/, glyph);
    }
    assert.match(head, /<\/a>\s*<button\s+type="button"\s+id="library-cloud-door"\s+class="cloud-door"[\s\S]*<\/button>\s*<\/div>\s*<!--|<\/button>\s*<\/div>/);
    // The last glyph stands flush with the column's edge, and the last one
    // is the anchor where the door does not stand: in a private window.
    assert.match(bare, /\.cloud-door \{\s*display: inline-flex;\s*align-items: center;\s*margin-inline: -0\.25rem calc\(\(1\.25rem - var\(--list-control\)\) \/ 2\);/);
    assert.match(bare, /\.transfer-link:has\(\+ \.cloud-door\[hidden\]\) \{\s*margin-inline-end: calc\(\(1\.25rem - var\(--list-control\)\) \/ 2\);/);
    assert.match(ruleOf(".transfer-link-word"), /clip-path: inset\(50%\)/);
    // Wide: the words back, the glyph and the frame gone; the name does not give way.
    const wide = bare.slice(bare.indexOf("@media (min-width: 600px)"));
    assert.match(wide, /\.library-head h1 \{\s*flex: 1 0 auto;\s*\}/);
    assert.match(wide, /\.transfer-link,\s*\.transfer-link:has\(\+ \.cloud-door\[hidden\]\) \{[^}]*flex: 0 1 auto;[^}]*margin-inline-end: 0;[^}]*border: none;[^}]*text-decoration: underline;[^}]*\}/);
    assert.match(wide, /\.transfer-link \.reader-icon \{\s*display: none;\s*\}/);
    assert.match(wide, /\.transfer-link-word \{[^}]*position: static;[^}]*clip-path: none;[^}]*\}/);
    // The anchor stands whatever the list is narrowed to: nothing takes its place now.
    assert.doesNotMatch(script, /libraryTransferLink/);
    // Quiet at rest: the pages' rule for links would dress an anchor in the
    // accent, over the titles it leads past.
    assert.match(ruleOf("a.quiet-link[href]"), /color: var\(--page-muted\)/);
    assert.match(ruleOf("a.quiet-link[href]:hover"), /color: var\(--page-accent\)/);
  });

  it("stand the three lines of controls one step apart (D330)", () => {
    // The tabs, the search and the list's line: the step that parts two
    // controls on a line. The list's line gives back the pixel its floor
    // leaves over the controls.
    assert.match(ruleOf(".library-segments"), /gap: 0\.5rem/);
    assert.match(ruleOf(".filter-line"), /gap: 0\.5rem;\s*margin: 0\.5rem 0 0/);
    assert.match(ruleOf(".list-tools"), /min-height: calc\(var\(--list-control\) \+ 2px\);\s*margin: calc\(0\.5rem - 1px\) 0 0/);
  });

  it("hold the list's order and the door into the selection on the list's line (D330)", () => {
    const tools = page.slice(page.indexOf('id="library-tools"'), page.indexOf('id="library-pick-line"'));
    const sort = tools.indexOf('id="library-sort"');
    const pick = tools.indexOf('id="library-pick"');
    assert.ok(sort !== -1 && sort < pick, "the line is not the order, then Select");
    assert.match(tools, /<label for="library-sort" class="visually-hidden" data-i18n="reader_sort_label">/);
    // Every order the settings can hold, by its name, the default first.
    const options = [...tools.matchAll(/<option value="([^"]+)" data-i18n="(reader_sort_[a-z_]+)">/g)];
    assert.deepEqual(
      options.map((option) => option[1]),
      [...LIBRARY_SORTS],
    );
    assert.deepEqual(
      options.map((option) => option[2]),
      LIBRARY_SORTS.map((sort) => `reader_sort_${sort.replace("-", "_")}`),
    );
    // The door is its glyph alone, named for a screen reader and a pointer at rest.
    const door = tools.slice(pick);
    assert.match(door, /title="Select"\s+data-i18n-title="reader_pick_start"\s+aria-label="Select"\s+data-i18n-aria-label="reader_pick_start"/);
    assert.doesNotMatch(door, /<span/, "the door wears its word again");
    assert.match(ruleOf(".pick-toggle"), /min-width: var\(--list-control\);\s*min-height: var\(--list-control\)/);
    assert.match(ruleOf(".list-sort"), /min-width: 0;[\s\S]*min-height: var\(--list-control\)/);
  });

  it("stand the list in the order the settings hold, read fresh before the page's own copy arrives", () => {
    const chosen = bodyOf(script, "chosenSort");
    assert.match(chosen, /settingsAdopted\s*\? settings\.librarySort\s*: await readConfig\(\)/);
    assert.match(chosen, /if \(librarySort !== null\) librarySort\.value = sort;/);
    const refresh = bodyOf(script, "refreshLibrary");
    assert.match(refresh, /chosenSort\(\),\s*\]\);/);
    assert.match(refresh, /libraryView\(entries, \{\s*segment,\s*query: libraryQuery,\s*page: libraryPage,\s*sort,\s*locale: uiLocale\(\),\s*tags: libraryTags,\s*\}\)/);
    // The choice goes to the settings and comes back through them - the
    // road an order chosen in another tab takes - from the first page.
    assert.match(
      script,
      /librarySort\?\.addEventListener\("change", \(\) => \{\s*const sort = librarySort\.value;\s*if \(!isLibrarySort\(sort\) \|\| sort === settings\.librarySort\) return;\s*libraryPage = 1;\s*void writeConfig\(\{ librarySort: sort \}\)\.then\(adoptConfig,/,
    );
    const adopt = bodyOf(script, "adoptConfig");
    assert.match(adopt, /const sortMoved = settingsAdopted && settings\.librarySort !== config\.librarySort;/);
    assert.match(adopt, /if \(sortMoved && !paceMoved && document\.body\.dataset\["view"\] === "list"\) void refreshLibrary\(\);/);
  });

  it("say what the list is narrowed to on a line that stands only while it is (D330)", () => {
    inOrder(['id="library-pick-line"', 'id="library-narrowed"', 'id="library-empty"', 'id="library-rows"'], "the narrowed line");
    assert.match(
      page,
      /<div class="list-narrowed" id="library-narrowed" hidden>\s*<p class="hint" id="library-count" role="status"><\/p>/,
      "the count is not said as it changes, or the line stands over a whole list",
    );
    const refresh = bodyOf(script, "refreshLibrary");
    // By the search's words or, since D332, by tags.
    assert.match(refresh, /if \(libraryNarrowed !== null\) libraryNarrowed\.hidden = !filtering && !tagged;/);
    assert.match(
      refresh,
      /plural\(view\.inSegment, "reader_filter_status", \[view\.matching\.toLocaleString\(\), libraryQuery\.trim\(\)\]\)/,
      "the count is not said in the saved phrases page's words",
    );
    // The texts' results stand in the rows' place, and the line goes with the rows.
    assert.match(bodyOf(script, "applyLibrarySearchVisibility"), /libraryNarrowed,/);
  });

  it("wind the clock of a saved page opened again from its site, and of no other (D330)", () => {
    const wind = bodyOf(script, "windOpened");
    assert.match(wind, /if \(\(await getArticleMeta\(target\.url\)\) === null\) return;/, "a page the list does not hold gets a row of its own");
    assert.match(wind, /openedAgain\(await getPosition\(target\.url\), target\.url, Date\.now\(\)\)/);
    assert.match(wind, /if \(record !== null\) await putPosition\(record\);/);
    // Before the default keep: a row that keep writes is new, and needs no winding.
    assert.match(bodyOf(script, "openLiveActions"), /void windOpened\(target\);\s*try \{\s*const \{ keepArticles \} = await readConfig\(\);/);
  });

  it("offer the saved texts where the titles answered nothing", () => {
    const refresh = bodyOf(script, "refreshLibrary");
    assert.match(
      refresh,
      /if \(librarySearchToggle !== null && !librarySearchToggle\.checked && isSearchableQuery\(libraryQuery\)\) \{/,
      "the offer stands over a ticked box, or over words too short to scan for",
    );
    assert.match(refresh, /librarySearchToggle\.checked = true;\s*librarySearchToggle\.dispatchEvent\(new Event\("change"\)\);/);
  });
});

describe("a row of the reading list", () => {
  it("is its title and its line of detail, with no Delete beside them", () => {
    const row = bodyOf(script, "libraryRow");
    assert.doesNotMatch(row, /library-delete|action_delete|reader_delete_aria/);
    assert.match(row, /text\.append\(open, detailLine\(entry\), \.\.\.noteLine\(entry\)\);\s*item\.append\(text\);/);
    for (const [where, text] of [
      ["the script", script],
      ["the stylesheet", bare],
      ["the page", page],
    ]) {
      assert.ok(!String(text).includes("library-delete"), `${where} still knows the row's Delete`);
    }
    assert.ok(!script.includes("function removeRow("), "the row's deletion survives its button");
    assert.match(ruleOf(".library-row"), /grid-template-columns: minmax\(0, 1fr\);/, "the row keeps a second column");
  });

  it("closes its line with the place in the reading, in the text's ink", () => {
    const from = script.indexOf("function detailLine(entry) {");
    const line = script.slice(from, script.indexOf("\n}\n", from));
    // The line is the facts and, last, the place in the reading (D315:
    // each a box of its own, `row-facts.js`).
    // The reader's tags stand between the two (D331).
    assert.match(line, /detail\.append\(rowFacts\(facts, progress, entry\.tags\)\);/);
    assert.match(file("src/reader/row-facts.js"), /fact\.className = "library-item-fact library-item-progress";\s*fact\.textContent = progress;/);
    assert.match(ruleOf(".library-item-progress"), /color: var\(--page-fg\)/);
  });

  it("is joined by the one mark, like a search result's line and a quote's", () => {
    assert.match(file("src/reader/library-search.js"), /return \[\.\.\.originFacts\(entry\), tab\]\.filter\(\(part\) => part\.length > 0\)\.join\(DETAIL_JOIN\);/);
    assert.match(bodyOf(script, "markRowElement"), /\.join\(DETAIL_JOIN\);/);
    assert.ok(!file("src/reader/library-search.js").includes('.join(" - ")'));
  });

  it("names an article's site without its www., and leaves a book's author as written", () => {
    // One rule for every place that says what a document is (D369).
    assert.match(file("src/reader/row-facts.js"), /facts: \[\.\.\.originFacts\(entry\), saved, length, pictures\], progress/);
    assert.deepEqual(originFacts({ kind: "article", hostname: "www.example.com" }), ["example.com"]);
    assert.deepEqual(originFacts({ kind: "book", hostname: "www.Somebody" }), ["www.Somebody"]);
    // A file without an author says that it is one, and no row says "Book"
    // (D385): a Markdown note wore the word too.
    assert.deepEqual(originFacts({ kind: "book", hostname: "" }), ["File"]);
  });
});

describe("the selection's bar", () => {
  it("holds Select all, the two acts over what is ticked and the cross, with the count for a screen reader", () => {
    const bar = page.slice(page.indexOf('id="library-pick-line"'), page.indexOf('id="library-empty"'));
    const marks = [
      'id="library-pick-all"',
      'id="library-pick-all-label"',
      'id="library-pick-count"',
      'id="library-pick-export"',
      // Tags, between the two (D332).
      'id="library-pick-tags"',
      'id="library-pick-delete"',
      'id="library-pick-close"',
    ];
    let last = -1;
    for (const mark of marks) {
      const at = bar.indexOf(mark);
      assert.ok(at > last, `${mark} is missing from the bar or out of order`);
      last = at;
    }
    assert.match(bar, /<span class="visually-hidden" id="library-pick-count" role="status"><\/span>/);
    // Greyed with nothing ticked, never taken away: both are written disabled
    // and no rule hides them.
    assert.match(bar, /<button type="button" id="library-pick-export" class="quiet-link pick-act" disabled><\/button>/);
    assert.match(bar, /<button type="button" id="library-pick-delete" class="pick-delete pick-act" disabled><\/button>/);
  });

  it("stands in the list's line's own box, so the rows do not move on the way in or out", () => {
    const render = bodyOf(script, "renderPickLine");
    assert.match(render, /if \(libraryTools !== null\) libraryTools\.hidden = picking;/, "the line stays under the bar");
    assert.match(render, /if \(libraryPickLine !== null\) libraryPickLine\.hidden = !picking;/);
    const tools = ruleOf(".list-tools");
    const pickBar = ruleOf(".pick-bar");
    assert.equal(/margin: ([^;]+);/.exec(tools)?.[1], /margin: ([^;]+);/.exec(pickBar)?.[1], "the two boxes start at different heights");
    // The bar is the list's controls inside a one-pixel frame; the line's
    // floor is the same sum.
    assert.match(pickBar, /border: 1px solid/);
    assert.match(tools, /min-height: calc\(var\(--list-control\) \+ 2px\)/);
    assert.match(ruleOf(".pick-delete"), /min-height: var\(--list-control\)/);
    assert.match(ruleOf(".pick-close"), /min-height: var\(--list-control\)/);
    // The deep search's results take the whole line away, and bring it back.
    const visible = bodyOf(script, "applyLibrarySearchVisibility");
    assert.match(
      visible,
      /const plain = \[\s*librarySegments,\s*libraryTools,\s*libraryTagPanel,\s*libraryNarrowed,\s*libraryEmpty,\s*libraryRows,\s*libraryPager,\s*libraryPickLine,\s*\];/,
    );
    assert.match(visible, /if \(libraryTools !== null\) libraryTools\.hidden = picking;/);
  });

  it("says how many Select all covers, and counts what is ticked on both acts", () => {
    const render = bodyOf(script, "renderPickLine");
    assert.match(render, /t\("reader_pick_all_count", libraryShown\.selectable\.length\.toLocaleString\(\)\)/);
    assert.match(render, /libraryPickExport\.textContent = t\("reader_pick_export", picked\.size\.toLocaleString\(\)\);/);
    assert.match(render, /libraryPickExport\.disabled = picked\.size === 0;/);
    assert.match(render, /libraryPickDelete\.textContent = t\("reader_pick_delete", picked\.size\.toLocaleString\(\)\);/);
    assert.match(render, /libraryPickDelete\.disabled = picked\.size === 0 \|\| pickDeleting;/);
    // A list of books alone can be selected from as well.
    assert.match(render, /libraryPickToggle\.disabled = libraryShown\.metas\.length \+ libraryShown\.bookRows\.length === 0;/);
  });

  it("leads down to the export by scrolling, never by a fragment of its own", () => {
    assert.match(
      script,
      /libraryPickExport\?\.addEventListener\("click", \(\) => \{\s*document\.getElementById\("transfer"\)\?\.scrollIntoView\(\{ behavior: "instant", block: "start" \}\);\s*exportButton\?\.focus\(\{ preventScroll: true \}\);\s*\}\);/,
    );
  });

  it("deletes what is ticked on the second press: asked in the page's own word, answered for every kind", () => {
    assert.match(
      script,
      /libraryPickDelete\?\.addEventListener\("click", \(\) => \{\s*if \(libraryPickDelete === null \|\| picked\.size === 0\) return;\s*if \(libraryPickDelete\.hasAttribute\("data-armed"\)\) void deletePicked\(\);\s*else armPickDelete\(\);\s*\}\);/,
    );
    const arm = bodyOf(script, "armPickDelete");
    assert.match(arm, /libraryPickDelete\.style\.minWidth = `\$\{libraryPickDelete\.offsetWidth\}px`;/, "the question may land beside the first press");
    assert.match(arm, /libraryPickDelete\.textContent = t\("reader_delete_confirm"\);/);
    assert.match(arm, /plural\(picked\.size, "reader_pick_delete_confirm_aria"\)/);

    const gone = bodyOf(script, "deletePicked");
    assert.match(gone, /if \(books\.has\(url\)\) await deleteBook\(url, Date\.now\(\)\);\s*else \{\s*await deleteArticle\(url, Date\.now\(\)\);[\s\S]*?setKeepDeclined\(url, true\);\s*\}/);
    assert.match(gone, /picked\.delete\(url\);/, "a deleted document stays ticked");
    assert.match(gone, /catch \{\s*showNotice\(t\("reader_list_write_failed"\)\);\s*\}/);
    assert.match(gone, /plural\(gone, "reader_pick_deleted"\)/);

    // Standing down: the counted word again, in the width it had.
    const down = bodyOf(script, "disarmDelete");
    assert.match(
      down,
      /if \(armed === libraryPickDelete\) \{\s*armed\.style\.removeProperty\("min-width"\);\s*armed\.removeAttribute\("aria-label"\);\s*armed\.textContent = t\("reader_pick_delete", picked\.size\.toLocaleString\(\)\);\s*return;\s*\}/,
    );
    // The asking button wears the armed dress of every Delete on the page.
    assert.match(bare, /button\[data-armed\],\s*\.pick-delete\[data-armed\],/);
  });

  it("closes on Escape - after a panel, a dialog and an asking Delete have had the key", () => {
    const pick = script.indexOf('if (event.key !== "Escape" || !picking) return;');
    const panel = script.indexOf('if (event.key !== "Escape" || !anyPanelOpen()) return;');
    const disarm = script.indexOf('if (event.key === "Escape") disarmDelete();');
    assert.ok(pick !== -1 && panel !== -1 && disarm !== -1);
    // Listeners run in the order they were added: this one must still see
    // the panel open and the Delete armed, so it is written before both.
    assert.ok(pick < panel && pick < disarm, "the selection's Escape is added after the listeners it yields to");
    const listener = script.slice(pick, script.indexOf("});", pick));
    assert.match(listener, /if \(library === null \|\| library\.hidden\) return;/);
    assert.match(listener, /if \(anyPanelOpen\(\) \|\| armedDelete\(\) !== null \|\| document\.querySelector\("dialog\[open\]"\) !== null\) return;\s*closePick\(\);/);
    assert.match(script, /libraryPickClose\?\.addEventListener\("click", \(\) => closePick\(\)\);/);
  });
});

describe("the list's place", () => {
  it("is kept on every way out of the list that a step back retraces", () => {
    assert.match(bodyOf(script, "keepListPlace"), /if \(library !== null && !library\.hidden\) listPlace = scrollY;/);
    // A row's press, a search result's two presses, and the highlights.
    const kept = script.match(/keepListPlace\(\);\s*history\.pushState\(docState\(/g) ?? [];
    assert.equal(kept.length, 3, "a way from the list to a document does not keep the list's place");
    // Matched in the script itself: the function's default parameter is a
    // brace `bodyOf` would take for its body.
    assert.match(script, /async function showMarks\(scope, \{ fresh = false \} = \{\}\) \{\s*keepListPlace\(\);\s*leaveDocView\(\);/);
  });

  it("is returned to by the step back alone, set before the first paint and again after the refresh", () => {
    const show = bodyOf(script, "showLibrary");
    assert.match(show, /const place = visit\?\.keepPlace === true \? listPlace : 0;\s*listPlace = 0;/, "a place is kept for a second return");
    assert.match(show, /scrollTo\(0, place\);\s*await refreshLibrary\(\);\s*void refreshBackupLine\(\);\s*if \(place > 0\) scrollTo\(0, place\);/);
    const kept = script.match(/showLibrary\(\{ keepPlace: true \}\)/g) ?? [];
    assert.equal(kept.length, 1, "more than the step back keeps the place");
    // The doors named for the list still open it from its top.
    assert.match(script, /unwindToList = false;\s*hideNotice\(\);\s*void showLibrary\(\);/);
  });
});

describe("the words the new furniture speaks", () => {
  it("are in all six catalogues, with every plural form the language counts in", () => {
    /** @type {Record<string, string[]>} */
    const forms = {
      en: ["one", "other"],
      pl: ["one", "few", "many", "other"],
      de: ["one", "other"],
      fr: ["one", "many", "other"],
      es: ["one", "many", "other"],
      uk: ["one", "few", "many", "other"],
    };
    for (const [code, categories] of Object.entries(forms)) {
      const catalogue = JSON.parse(file(`src/_locales/${code}/messages.json`));
      for (const key of ["reader_pick_all_count", "reader_pick_export", "reader_pick_delete"]) {
        assert.match(String(catalogue[key]?.message ?? ""), /\(\$COUNT\$\)$/, `${code}: ${key} does not end in its count`);
      }
      assert.ok(String(catalogue["reader_pick_export_title"]?.message ?? "").length > 0, `${code}: reader_pick_export_title`);
      for (const family of ["reader_pick_delete_confirm_aria", "reader_pick_deleted", "reader_filter_status"]) {
        for (const category of categories) {
          assert.ok(String(catalogue[`${family}_${category}`]?.message ?? "").length > 0, `${code}: ${family}_${category}`);
        }
      }
      const status = String(catalogue["reader_filter_status_other"].message);
      for (const slot of ["$SHOWN$", "$TOTAL$", "$QUERY$"]) assert.ok(status.includes(slot), `${code}: the status has no ${slot}`);
    }
  });
});
