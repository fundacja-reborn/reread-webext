import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

/**
 * The bar stuck to the top of every page (D219): the reading list, the
 * highlights, the saved phrases and the settings wear the article view's
 * stuck box now - one `.page-chrome` in page.css, the reader's own class
 * kept for what only the article view does (the ribbon that folds the bar
 * away). Its height is a token the pages lean on: `scroll-padding-top`
 * keeps anchors and focused rows out from under the bar, and the bar's box
 * takes the token as its height outright, so the number and the bar on
 * screen cannot quietly part. The rules are markup and stylesheets, so this
 * reads them the way `reader-fullscreen-tool` does.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

/**
 * The declarations of one rule, found by its selector standing alone on a
 * line - the first such rule in the sheet.
 *
 * @param {string} styles
 * @param {string} selector
 */
function ruleOf(styles, selector) {
  const at = styles.indexOf(`\n${selector} {`);
  assert.notEqual(at, -1, `no rule for ${selector}`);
  return styles.slice(at, styles.indexOf("}", at));
}

describe("the bar stuck to the top of every page", () => {
  it("is one box in one home: stuck at the window's top, on its own paper, above the page, with no transition", async () => {
    const box = ruleOf(await source("assets/page.css"), ".page-chrome");
    assert.match(box, /position: sticky;/, "the box scrolls away with the page");
    assert.match(box, /top: 0;/, "the box sticks somewhere below the window's top");
    assert.match(box, /background: var\(--page-bg\);/, "the page would show through the stuck box");
    // Above the scrim (1) and above everything in a list - the highlighter's
    // pins and badges stand at 0 for this reason.
    assert.match(box, /z-index: 2;/, "the box lost its place over the scrim and the lists");
    // The paper over the bar is the page's headroom plus whatever the
    // screen itself took (D269, `safe-area`): 0px in a tab and on a panel
    // with nothing to avoid, a phone's cutout in full screen.
    assert.match(box, /padding-top: calc\(var\(--safe-top\) \+ var\(--header-air\)\);/, "the stuck box holds no paper over the bar");
    assert.doesNotMatch(box, /transition/, "the box animates, which an e-ink panel draws as a smear");
    // The bar rests exactly where it sticks: the page's whole headroom is
    // the box's own paper, and the body keeps none - with half of it on
    // the body the box slid up by that half on the first scroll (Michał's
    // report, 2026-09-14).
    assert.match(ruleOf(await source("assets/page.css"), "body:has(> .page-chrome)"), /padding-top: 0;/, "the body keeps headroom over the box, which the first scroll eats");
    for (const [path, selector] of /** @type {[string, string][]} */ ([
      ["reader/reader.css", "body.reader"],
      ["vocab/vocab.css", "body"],
      ["options/options.css", "body"],
    ])) {
      assert.doesNotMatch(ruleOf(await source(path), selector), /padding-top/, `${path}: the body keeps a top padding of its own over the box`);
    }
  });

  it("wears the name drawn, in the bar's own ink, on the settings page (Michał, 2026-09-19)", async () => {
    const markup = await source("options/options.html");
    // The wordmark as the site draws it (reapps.eu/read), inlined rather than
    // linked: an <img> keeps one colour, and this bar is read on four papers.
    // Outlines only - a face the browser happens to have is not the name's
    // form, and a font, a script or a style inside the mark would be a second
    // thing shipped in the shape of a picture.
    const at = markup.indexOf('<svg class="page-wordmark"');
    assert.ok(at > 0, "the settings bar does not wear the drawn name");
    const mark = markup.slice(at, markup.indexOf("</svg>", at));
    assert.match(mark, /role="img" aria-label="re\/read"/, "the drawn name has no name of its own");
    assert.match(mark, /fill="currentColor"/, "the mark keeps an ink of its own instead of the bar's");
    assert.doesNotMatch(mark, /#000000|#ffffff/, "an ink from the site stayed in the mark");
    assert.doesNotMatch(mark, /<(script|style|image|text)\b|font-/, "the mark carries more than outlines");
    // Sized in `em`, so a browser told to render text larger grows the name
    // with the bar around it; and only where the bar shows a mark at all -
    // below 60rem the section being read stands in its place.
    const css = await source("options/options.css");
    assert.match(css.slice(css.indexOf("\n.page-wordmark {")), /height: 1\.15em/, "the drawn name does not grow with the text");
  });

  it("opens the reading list from the name in the bar, on every page that wears it (D304)", async () => {
    // The name in the corner opened the settings until D304, and nobody
    // looked for them there (Michał, 2026-11-17). One meaning on all three
    // pages: the mark's accessible name is the list, never the settings.
    for (const page of ["reader/reader.html", "vocab/vocab.html", "options/options.html"]) {
      const markup = await source(page);
      const at = markup.indexOf('id="brand"');
      assert.ok(at > 0, `${page}: the bar has no mark to press`);
      assert.equal(markup.indexOf('id="brand"', at + 1), -1, `${page}: two marks`);
      const tag = markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
      assert.match(tag, /^<button\s+type="button"/, `${page}: the mark is not a button`);
      assert.match(tag, /title="Offline reading list"\s+data-i18n-title="reading_list"/, `${page}: the mark's tooltip is not the list`);
      assert.match(tag, /aria-label="Offline reading list"\s+data-i18n-aria-label="reading_list"/, `${page}: the mark's accessible name is not the list`);
      assert.doesNotMatch(tag, /settings/, `${page}: the mark still names the settings`);
    }
    // Over an article or the highlights the reader's mark is the menu's list
    // row - the same steps back through the page's own entries - and on the
    // list it only scrolls: the rows are not read again under a selection.
    const reader = await source("reader/reader.js");
    assert.match(
      reader,
      /brandButton\?\.addEventListener\("click", \(\) => \{\s*closePanels\(\);\s*if \(library !== null && !library\.hidden\) scrollTo\(0, 0\);\s*else leaveToList\(\);\s*\}\);/,
      "the reader's mark is not the way to the list",
    );
    // The other two pages go the way their own list rows go: asking the
    // reader when they stand in its frame (D243), the background otherwise.
    for (const [path, press] of /** @type {[string, RegExp][]} */ ([
      ["vocab/vocab.js", /brandButton\?\.addEventListener\("click", \(\) => \{\s*closePanels\(\);\s*goToLibrary\(\);\s*\}\);/],
      ["options/options.js", /getElementById\("brand"\)\?\.addEventListener\("click", \(\) => \{\s*setMenu\(false\);\s*goToLibrary\(\);\s*\}\);/],
    ])) {
      const script = await source(path);
      assert.match(script, press, `${path}: the mark is not the way to the list`);
      const at = script.indexOf("function goToLibrary() {");
      assert.ok(at > 0, `${path}: no one road to the list`);
      const road = script.slice(at, script.indexOf("\n}\n", at));
      assert.match(road, /if \(inReader\) \{\s*askReader\(\{ act: "view", view: "library" \}\);\s*return;/, `${path}: a framed page navigates its own frame`);
      assert.match(road, /sendMessage\(\{ kind: Message\.OPEN_LIBRARY \}\)/, `${path}: the list is not asked of the background`);
    }
    // The drawn name has no text to underline, so it says the pointer with
    // the accent the written marks take.
    assert.match(await source("options/options.css"), /\n\.page-mark:hover \.page-wordmark \{\s*color: var\(--page-accent\);/, "the drawn mark does not answer the pointer");
    // The sentence the guide owes about it.
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /The name \*\*re\/read\*\* at the start of the bar opens the offline reading list from every page/, "the mark's press is promised in the user guide");
  });

  it("is the reader's box on the reading list and the highlights too, the folding kept to the article view", async () => {
    const markup = await source("reader/reader.html");
    assert.match(markup, /<div class="reader-chrome page-chrome">/, "the reader's box does not wear the shared class");
    assert.match(markup, /<header class="reader-bar page-bar">/, "the reader's bar does not wear the shared class");
    const styles = await source("reader/reader.css");
    // Two on this page, and neither is a box of chrome: the strip at the
    // foot of a panel that scrolls within itself (D246), and the buttons of
    // the import's frame, stuck inside that frame alone (D371).
    assert.doesNotMatch(styles.replace(/\.panel-more \{[^}]*\}/, "").replace(/\.import-foot \{[^}]*\}/, ""), /position: sticky/, "the reader sticks a box of its own beside the shared one");
    assert.doesNotMatch(styles, /\n\.reader-chrome \{/, "the reader dresses its box twice");
    assert.doesNotMatch(styles, /\n\.reader-bar \{/, "the reader dresses its bar twice");
    // The ribbon folds the bar only over an article: a list keeps its whole
    // chrome, and the shared rule must not fold it. A notice that stands
    // stays out with the ribbon (`reader-gallery.test.js`).
    assert.match(
      styles,
      /:root\[data-reader-chrome="hidden"\] body\.reader:has\(#article:not\(\[hidden\]\)\) \.reader-chrome > :not\(\.chrome-tab, \.notice\) \{\s*display: none;/,
      "the bar folds away outside the article view",
    );
    for (const page of ["vocab/vocab.html", "options/options.html"]) {
      const other = await source(page);
      assert.match(other, /<div class="page-chrome">/, `${page} has no shared box`);
      assert.match(other, /<div class="page-bar">/, `${page} has no shared bar`);
    }
  });

  it("has a height the stylesheet knows, as one token every page shares, which the bar's box takes outright", async () => {
    const styles = await source("assets/page.css");
    // The screen's inset stands first in the reach (D269): everything that
    // leans on the token moves down with the bar in full screen.
    assert.match(styles, /--header-h: calc\(var\(--safe-top\) \+ var\(--header-air\) \+ var\(--bar-h\)\);/, "the bar's reach is not one token");
    const bar = ruleOf(styles, ".page-bar");
    assert.match(bar, /height: var\(--bar-h\);/, "the bar's box is left to measure itself");
    assert.match(bar, /border-bottom: 1px solid var\(--ui-separator\);/, "the line under the bar is not the separators' token");
    assert.doesNotMatch(bar, /transition/, "the bar animates");
    // The bar is interface (D104): nothing in it follows the Aa panel's size.
    assert.doesNotMatch(bar, /--reader-size/, "the bar's height follows the text size");
    // The floor the token counts is the floor the tools stand on, on every
    // page - the reader's tools keep their own rule and must stand on the
    // same number.
    const parts = /--bar-h: calc\((\d+(?:\.\d+)?rem) \+ (\d+(?:\.\d+)?rem) \+ 1px\);/.exec(styles);
    assert.ok(parts !== null, "the bar's height is not the tools' floor, the air under them and the line");
    const [, floor, air] = parts;
    assert.match(ruleOf(styles, ".page-tools > button"), new RegExp(`min-height: ${floor};`), "the tools stand on another floor than the token counts");
    assert.match(bar, new RegExp(`padding-bottom: ${air};`), "the air under the tools is not what the token counts");
    // The reader's tools stand in the same frame: its span wears the class
    // (D221), and no floor of the reader's own is left to drift.
    assert.match(await source("reader/reader.html"), /<span class="reader-tools page-tools">/, "the reader's tools do not stand in the shared frame");
    const reader = await source("reader/reader.css");
    assert.doesNotMatch(reader, /#menu \{[^}]*min-height/, "the reader keeps a floor of its own for its tools");
    // And the tight dress under a phone's width is the shared bar's too:
    // kept as the reader's own, it left the phrases' tools a desktop's
    // distance apart on the same phone (Michał's screenshots, 2026-09-14).
    assert.doesNotMatch(reader, /\n\s*\.reader-tools \{|\n\s*\.reader-bar \{/, "the reader dresses its bar or its tools twice");
    assert.match(styles, /@media \(max-width: 30rem\) \{\s*\.page-bar \{\s*gap: 0\.5rem;\s*\}\s*\.page-tools \{\s*gap: 0\.4rem;/, "the bar has no tight dress under a phone's width shared by every page");
  });

  it("ends with the column: by the last tool's glyph, and on e-ink by its frame (D382)", async () => {
    const styles = (await source("assets/page.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(ruleOf(styles, ".page-tools"), /margin-inline-end: calc\(-1 \* var\(--tool-overhang\)\);/);
    // Half of what a tool's floor has over its glyph, on a wide window and
    // under a phone's width; the glyph is 1.15em of the bar's 0.85rem.
    const steps = [...styles.matchAll(/--tool-overhang: ([^;]+);/g)].map((match) => match[1]);
    assert.deepEqual(steps, ["calc((2.6rem - 1.15 * 0.85rem) / 2)", "calc((2.4rem - 1.15 * 0.85rem) / 2)", "0px"]);
    assert.match(ruleOf(styles, ".page-tools > button"), /min-width: 2\.6rem;/);
    assert.match(styles, /\.page-tools > button \{\s*min-width: 2\.4rem;/);
    // The frames came out 11px past the line under them (found in Chrome).
    assert.match(styles, /:root\[data-reader-theme="eink"\] \{\s*--tool-overhang: 0px;\s*\}/);
    // The settings' bar runs the window's width: past it there is nothing.
    const settings = await source("options/options.css");
    assert.match(settings, /\.page-tools \{\s*margin-inline-end: calc\(-1 \* min\(var\(--tool-overhang\), var\(--settings-side\)\)\);/);
    assert.match(settings, /\.page-tools \{[^}]*margin-inline: 0;\s*padding-inline-end: calc\(var\(--settings-side\) - var\(--tool-overhang\)\);/);
  });

  it("says a tool in hand by a real wash alone, so that 16 greys keep it and the bar stays quiet, on every page's bar", async () => {
    const styles = await source("assets/page.css");
    const lit = ruleOf(styles, '.page-tools > button[aria-pressed="true"],\n.page-tools > button[aria-expanded="true"]');
    // The wash is the root's token since D237, so a palette can say
    // otherwise: the lit rule reads nothing else, and draws nothing else.
    assert.match(lit, /background: var\(--page-pressed-bg\);/, "the lit tool lights itself by a wash of its own");
    assert.doesNotMatch(lit, /box-shadow/, "the lit tool wears a ring inside its frame again (D241)");
    // A quarter of the accent lands two greys under the paper; 12% rounded
    // back into it (Michał's photo from the Boox, 2026-09-14).
    const root = ruleOf(styles, ":root");
    const wash = /--page-pressed-bg: color-mix\(in srgb, var\(--page-accent\) (\d+)%, transparent\);/.exec(root);
    assert.ok(wash !== null, "the lit token has no wash of the accent");
    assert.ok(Number(wash[1]) >= 25, `the lit token's wash is ${wash[1]}% of the accent - back to invisible on e-ink`);
    // The frame stays the frame: D221's doubled accent ring was too loud
    // for a bar over an article (Michał's second photo from the Boox,
    // 2026-09-14), and D237's e-ink ring was too loud for the Aa panel in
    // its turn (D241) - the wash is the one signal on every paper, inside
    // the frame the control already wears.
    assert.doesNotMatch(styles, /--page-pressed-ring/, "a paper lights its controls with a ring again");
    assert.doesNotMatch(lit, /border-color|outline/, "the lit tool wears a frame of its own");
    assert.doesNotMatch(lit, /transition/, "the lit state animates");
    // One rule for every page's bar: the reader keeps none of its own.
    assert.doesNotMatch(await source("reader/reader.css"), /#marker\[aria-pressed="true"\]/, "the reader lights its tools by a rule of its own");
    // The full-screen tool is not lit: its glyph turns inward while the
    // page has the screen, and a wash on top of it lit the bar for the
    // whole of a reading for nothing.
    assert.doesNotMatch(styles, /:root:fullscreen #fullscreen(?:,|\s*\{)/, "the full-screen tool is lit in full screen, on top of its own glyph");
  });

  it("tells the browser where the visible page begins, so anchors, focus and the pages' own scrolls land under the bar, not behind it", async () => {
    const styles = await source("assets/page.css");
    const padding = ruleOf(styles, ":root:has(.page-chrome)");
    assert.match(padding, /scroll-padding-top: calc\(var\(--header-h\) \+ var\(--notice-h, 0px\) \+ 0\.25rem\);/, "the root's scroll padding is not the bar's reach, the notice under it and a breath");
    // The landing pads every anchor keeps add their air on top of the
    // padding; none of them may have grown into the bar's own measure.
    for (const [path, selector] of /** @type {[string, string][]} */ ([
      ["options/options.css", "h3"],
      ["vocab/vocab.css", ".filter-status"],
      ["vocab/vocab.css", ".transfer-section"],
      ["reader/reader.css", ".marks-transfer"],
      ["reader/reader.css", ".transfer-section"],
    ])) {
      assert.match(ruleOf(await source(path), selector), /scroll-margin-top: 0\.75rem;/, `${selector} in ${path} lost its landing pad`);
    }
    // The settings page's section headings land on the same pad as every
    // other anchor since D265: the 2px rule D258 stood over each of them is
    // gone with the flat page, and what an address lands on is the heading
    // and the cards under it.
    assert.match(
      ruleOf(await source("options/options.css"), "h2"),
      /scroll-margin-top: 0\.75rem;/,
      "a section heading lands against the bar's own line",
    );
    // The pages' own scrolls aim at the top of what they show and let the
    // padding place it: no arithmetic of their own against the bar.
    const reader = await source("reader/reader.js");
    assert.match(reader, /libraryRows\?\.scrollIntoView\(\{ behavior: "instant", block: "start" \}\)/, "a turned page of the list no longer starts at its top");
    assert.match(reader, /marksRowsList\?\.scrollIntoView\(\{ behavior: "instant", block: "start" \}\)/, "a turned page of the highlights no longer starts at its top");
    assert.match(await source("vocab/vocab.js"), /filterStatus\.scrollIntoView\(\{ block: "start" \}\)/, "\"Show in list\" no longer lands on the filter's line");
    // The shelf's fold measures the visible page from the same number: a
    // book's name under the bar is out of view as much as one past the
    // window's top.
    const shelf = await source("lib/lookup-shelf.js");
    assert.match(shelf, /book\.getBoundingClientRect\(\)\.top < coveredTop\(\)/, "the shelf's fold measures the visible page from the window's edge");
    assert.match(shelf, /getComputedStyle\(document\.documentElement\)\.scrollPaddingTop/, "the shelf's fold does not read the root's scroll padding");
  });

  it("leaves the article view to its own arithmetic: no scroll padding over an article", async () => {
    const styles = await source("reader/reader.css");
    const standDown = ruleOf(styles, ":root:has(body.reader #article:not([hidden]))");
    assert.match(standDown, /scroll-padding-top: auto;/, "the article view keeps the list views' scroll padding");
    // The position restore steps back from `scrollIntoView` by the bar's
    // measure; with the padding standing it would step back twice.
    const reader = await source("reader/reader.js");
    assert.match(reader, /block\.scrollIntoView\(\{ behavior: "instant", block: "start" \}\);\s*(?:\/\/[^\n]*\n\s*)*scrollBy\(0, -chromeFold\(\)\);/, "the position restore no longer steps back from under the bar by its own measure");
  });

  it("is the one stuck strip over a list: the selection's bar scrolls with the rows, under it", async () => {
    const styles = await source("reader/reader.css");
    const bar = ruleOf(styles, ".pick-bar");
    assert.doesNotMatch(bar, /position:/, "the selection's bar is stuck or lifted - a second strip of chrome over the list");
    assert.doesNotMatch(bar, /z-index:/, "the selection's bar carries a stacking of its own, which could paint over the stuck bar");
    // Nothing else on the page is stuck: the speech bar is fixed at the
    // bottom of the article view, and the two never meet - and the paged
    // layout's curtains, page count and edge line (D233, D239) are fixed
    // there too, over an article read by pages, never over a list. The
    // sixth is the room a settings or phrases visit stands in (D243),
    // which is the window while it stands, the seventh the strip at the
    // foot of a panel that scrolls within itself (D246), and the eighth
    // the band in ink for the beat a page turns on e-ink paper (D251).
    // The ninth is the black strip a room draws under a phone's cutout in
    // full screen (D269) - the bar's own strip stands at 2 and a room at
    // 4, so a room has to draw its own or the lens sits over white again.
    // The tenth is the foot of the import's frame (D371), at the bottom of
    // the window and only while the frame reaches it: it never meets the bar.
    assert.equal((styles.match(/position: (?:sticky|fixed)/g) ?? []).length, 10, "a strip of chrome beyond the speech bar, the two curtains, the page count, the edge line, the room and its cutout strip, the panel's foot, the turn's flash and the import frame's foot is stuck or fixed on the reader page");
    assert.match(ruleOf(styles, ".panel-more"), /position: sticky;\s*bottom: 0;/, "the panel's foot does not stand at the panel's foot");
    assert.match(ruleOf(styles, ".room"), /position: fixed;[\s\S]*?height: 100dvh;/, "the room does not fill the window as it stands - a fixed box runs under Android's toolbar");
    assert.match(ruleOf(styles, ".page-curtain"), /position: fixed;/, "the curtain is not fixed to the window");
    assert.match(ruleOf(styles, ".page-head"), /position: fixed;\s*inset-inline: 0;\s*top: 0;/, "the head's curtain is not fixed to the window's top");
    const footer = ruleOf(styles, ".page-footer");
    assert.match(footer, /position: fixed;/, "the page count is not fixed to the window");
    // The foot is the phone's safe area alone by default (D238): the strip
    // the bars' height that stood here read on the Boox as three or four
    // empty lines under every page (Michał's photos, 2026-09-17). The
    // count's line comes with the setting, and no touch floor with it -
    // the count is not a control.
    assert.match(footer, /height: env\(safe-area-inset-bottom, 0px\);\s*overflow: hidden;/, "the foot keeps a strip under every page with the count off");
    assert.doesNotMatch(footer, /min-height|--foot-h/, "the foot's strip is the bars' height again");
    const counted = ruleOf(styles, ':root[data-reader-page-number="true"] .page-footer');
    assert.match(counted, /height: auto;\s*min-height: calc\(1\.4rem \+ env\(safe-area-inset-bottom, 0px\)\);/, "the count's strip is not one line with a breath of air, standing as tall before the count is written as after");
    assert.doesNotMatch(counted, /44px|--foot-h/, "the count's line wears a touch floor");
    assert.match(ruleOf(styles, "body.reader:has(#speech-bar:not([hidden])),\nbody.reader:has(#mark-bar:not([hidden]))"), /padding-bottom: calc\(var\(--foot-h\) \+ var\(--page-air\)\);/, "the scroll layout's room under a bar is not counted from the foot's token");
    assert.doesNotMatch(styles, /\.page-footer \{\s*display: none;/, "the page count leaves under a bar, and the band with it");
    // The token counts what stands in a bar: the buttons' floor, the air
    // above and below them, the line - and both bars take it as their floor.
    const foot = /--foot-h: calc\((\d+px) \+ (\d+(?:\.\d+)?)rem \+ 1px\);/.exec(styles);
    assert.ok(foot !== null, "the foot's height is not the buttons' floor, the air around them and the line");
    const [, floor, air] = foot;
    const transport = ruleOf(styles, ".speech-bar");
    assert.match(ruleOf(styles, ".speech-bar button"), new RegExp(`min-height: ${floor};`), "the transport's buttons stand on another floor than the token counts");
    assert.match(transport, new RegExp(`padding: ${Number(air) / 2}rem 0\\.6rem;`), "the air around the buttons is not what the token counts");
    assert.match(transport, /min-height: var\(--foot-h\);/, "the transport bar does not take the token as its floor");
    assert.match(ruleOf(styles, ".speech-bar.mark-bar"), new RegExp(`padding: ${Number(air) / 2}rem 0\\.4rem;`), "the pen's bar keeps other air than the token counts");
    assert.match(styles, /--page-air: 0\.75rem;/, "the page's margin is not one declared number");
    // The page's bottom margin (D238): only what keeps the last line's
    // descenders off what stands at the foot, and smaller than the top's.
    assert.match(styles, /--page-foot-air: 0\.5rem;/, "the page's bottom margin is not one declared number");
    // The reader reads both margins off the stylesheet rather than repeating them.
    const reader = await source("reader/reader.js");
    assert.match(reader, /airToken\("--page-air", 0\.75\)/, "the reader keeps a margin of its own beside the stylesheet's");
    assert.match(reader, /airToken\("--page-foot-air", 0\.5\)/, "the reader keeps a bottom margin of its own beside the stylesheet's");
    assert.match(reader, /bottom: Math\.max\(top, band\.bottom - pageFootAir\(\)\), floor: band\.bottom/, "the band's foot is not the small margin above what stands lowest");
  });

  it("hangs the reader's panels under the bar as sheets over the text, and offers each Aa row once", async () => {
    // Opened in the box's flow the panels grew the box and pushed the
    // article down; read by pages (D233) that re-cut every page for a band
    // a few lines tall, and closing the menu landed on page one (Michał's
    // smoke, 2026-09-17).
    const styles = await source("reader/reader.css");
    const sheets = ruleOf(styles, ".reader-chrome > .reader-panel,\n.reader-chrome > .nav-menu");
    assert.match(sheets, /position: absolute;\s*top: 100%;/, "the panels stand in the box's flow and push the text down");
    assert.match(sheets, /background: var\(--page-bg\);/, "the dimmed page shows through a sheet");
    // The shadow that says which layer the sheet is - the other pages' box
    // casts the same one on the dimmed page (page.css); e-ink paper drops it.
    assert.match(sheets, /box-shadow: 0 1px 0 var\(--ui-sheet-edge\), 0 10px 24px -8px rgb\(0 0 0 \/ 0\.35\);/, "the sheet casts no shadow on the dimmed page");
    assert.match(styles, /:root\[data-reader-theme="eink"\] \.reader-chrome > :is\(\.reader-panel, \.nav-menu\) \{\s*box-shadow: none;/, "the sheet dithers a shadow on e-ink paper");
    // The curtains and the footer stand under the scrim: at zero, with the
    // pins and the badges, and never beside the scrim's 1 (a white strip
    // at the foot of a dimmed page, Michał's smoke 2026-09-17).
    for (const selector of [".page-curtain", ".page-head", ".page-footer"]) {
      assert.match(ruleOf(styles, selector), /z-index: 0;/, `${selector} stands beside or over the scrim`);
    }
    // The menu's own rule stands after the shared one, whose second line
    // `ruleOf` would find first.
    assert.match(styles, /\n\.reader-chrome > \.nav-menu \{\s*max-height: calc\(100dvh - var\(--header-h\) - 1rem\);\s*overflow-y: auto;/, "a long menu cannot scroll within itself");
    // The e-ink merge once doubled the Layout row (2026-09-17): every row of
    // the Aa panel stands once.
    const markup = await source("reader/reader.html");
    for (const id of ["theme-choices", "layout-choices", "font-choices", "line-height-choices", "align-choices", "hyphens-choices", "paragraphs-choices", "links-choices", "marker-color-choices"]) {
      assert.equal((markup.match(new RegExp(`id="${id}"`, "g")) ?? []).length, 1, `the ${id} row stands more than once, or not at all`);
    }
  });

  it("measures the visible text from the page's own top when read by pages: the voice, the position, the bubble", async () => {
    // The strip between the bar's edge and the page's first line is paper
    // over the tail of the page before; measured from the bar's edge, the
    // voice began a page on the paragraph before it and the position saved
    // under the curtain reopened a page early (Michał's smoke, 2026-09-17).
    const reader = await source("reader/reader.js");
    assert.match(reader, /function textFold\(\) \{\s*return paged\(\) \? pageBand\(\)\.top : chromeFold\(\);/, "the text's fold is not the page's top when read by pages");
    assert.match(reader, /fold: textFold,/, "the voice measures the first visible sentence from the bar's edge");
    assert.match(reader, /covered: textFold,/, "the bubble parks its line under the bar's edge, behind the page's curtain");
    assert.match(reader, /function topBlockIndex\(line = textFold\(\) \+ FOLD_REACH\) \{/, "the position is read under the bar's edge, behind the page's curtain");
    assert.match(reader, /function placeLine\(pages\) \{[\s\S]*?top === undefined \? textFold\(\) \+ FOLD_REACH : top - window\.scrollY \+ FOLD_REACH;/, "the position's line is not the page's own top when read by pages");
    // The e-ink sheet says its edge with a line where the others cast a shadow.
    const styles = await source("reader/reader.css");
    assert.match(styles, /:root\[data-reader-theme="eink"\] \.reader-chrome > :is\(\.reader-panel, \.nav-menu\) \{\s*box-shadow: none;\s*border-bottom: 1px solid var\(--page-border\);/, "the e-ink sheet has neither a shadow nor a line under its edge");
  });

  it("holds nothing any more: the hold module went with the offset it measured", async () => {
    await assert.rejects(source("lib/chrome-hold.js"), "the hold module is still in the package");
    for (const path of ["assets/page.css", "reader/reader.css", "reader/reader.js", "vocab/vocab.js", "options/options.js"]) {
      assert.doesNotMatch(await source(path), /--chrome-hold|holdChrome/, `${path} still holds the chrome`);
    }
  });
});
