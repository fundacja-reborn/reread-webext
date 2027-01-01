import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { bodyOf } from "./openings.js";

import { DEFAULT_PICTURES, isPictures } from "../src/lib/config.js";

/**
 * The Pictures row of the Aa panel (D318): pictures large, small or hidden,
 * and a small picture shown over the whole window on a press. The config's
 * rule has its tests in `config.test.js`, the line under the header's in
 * `reader-pictures.test.js` and the history entry's in
 * `history-state.test.js`; this reads the places they meet - the panel's
 * markup, the stamp on the root, the press that writes it, the stylesheet
 * with a rule under every name but the default, and the wiring of the
 * picture's dialog - because a name with no rule under it is a button that
 * does nothing, and no unit test catches that by asking a function.
 */

const ROOT = new URL("../", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

/** @param {string} css */
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const NAMES = ["large", "small", "hidden"];

describe("the Pictures row (D318) - the panel", () => {
  it("has a button for every name, between Paragraphs and Links", async () => {
    const html = await source("src/reader/reader.html");
    const paragraphs = html.indexOf('data-i18n="reader_paragraphs"');
    const links = html.indexOf('data-i18n="reader_links"');
    assert.ok(paragraphs !== -1 && links > paragraphs, "the Paragraphs and Links rows are not where they were");
    const row = html.indexOf('<span class="reader-setting-name" data-i18n="reader_pictures">');
    assert.ok(row > paragraphs && row < links, "the Pictures row does not stand between Paragraphs and Links");
    for (const name of NAMES) {
      const at = html.indexOf(`<button type="button" data-pictures="${name}" data-i18n="reader_pictures_${name}">`);
      assert.ok(at > row && at < links, `no button for pictures = ${name}`);
      assert.ok(isPictures(name), `the guard refuses the panel's own name ${name}`);
    }
  });

  it("names the row, its choices and what follows from them in all six catalogues", async () => {
    const keys = [
      "reader_pictures",
      ...NAMES.map((name) => `reader_pictures_${name}`),
      "reader_pictures_hidden_count",
      "reader_pictures_offer_button_hidden",
      "reader_pictures_hint_hidden",
      "reader_picture_open",
      "reader_picture_view",
    ];
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      for (const key of keys) {
        assert.equal(typeof catalogue[key]?.message, "string", `${locale} has no ${key}`);
        assert.ok(catalogue[key].message.length > 0, `${locale}: ${key} is empty`);
      }
      // The hint under the menu's row names the row and the choice by the
      // very words the panel shows.
      const hint = String(catalogue["reader_pictures_hint_hidden"].message);
      assert.ok(hint.includes(catalogue["reader_pictures"].message), `${locale}: the hint does not name the row`);
      assert.ok(hint.includes(catalogue["reader_pictures_hidden"].message), `${locale}: the hint does not name the choice`);
    }
  });
});

describe("the Pictures row (D318) - the reader page", () => {
  it("stamps the name on the root, lights the pressed button and dresses the pictures from the same name", async () => {
    const apply = bodyOf(await source("src/reader/reader.js"), "applyAppearance");
    // The way in force - large while nobody has chosen (D321): a stored null
    // is no name, and the stylesheet, the row and the pictures' own press
    // would all be handed it.
    assert.match(apply, /const pictures = effectivePictures\(reader\);\s*root\.dataset\["readerPictures"\] = pictures;/, "how pictures stand is not stamped, or stamped as stored");
    assert.match(apply, /\["data-pictures", pictures\]/, "the row's buttons never light, or none is lit while nobody has chosen");
    assert.match(apply, /applyPictureStops\(pictures\);/, "a setting that moved leaves the pictures dressed for the last one");
    assert.doesNotMatch(apply, /reader\.pictures/, "the stored setting is read past the one rule");
    // The dialog a picture is shown in is opened from the menu too (D319),
    // under any setting: a setting written somewhere must not close it.
    assert.doesNotMatch(apply, /closePicture\(\)/, "a setting that moved closes the shown picture");
    // The line under the header says how the pictures stand: drawn again,
    // from what it was last drawn from, never from a fresh read.
    assert.match(apply, /if \(picturesRowOf !== null && picturesRowOf\.target === shown\) refreshPicturesRow\(picturesRowOf\.target, picturesRowOf\.row\);/);
  });

  it("writes a press on the row's button through the config's own guard", async () => {
    const press = bodyOf(await source("src/reader/reader.js"), "onDisplayPress");
    assert.match(press, /const pictures = button\.getAttribute\("data-pictures"\);/);
    assert.match(press, /else if \(isPictures\(pictures\)\) patch = \{ pictures \};/, "a pictures press is not written");
  });

  it("keeps the row off the shared appearance module - it is the article's alone", async () => {
    assert.doesNotMatch(await source("src/lib/appearance.js"), /readerPictures|data-reader-pictures/);
  });

  it("dresses the pictures of every text that stands up, and only the ones that are shown", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(reader, /applyLinkStops\(settings\.reader\.links\);\s*applyPictureStops\(effectivePictures\(settings\.reader\)\);/, "a text standing up leaves its pictures undressed");
    const walk = bodyOf(reader, "applyPictureStops");
    // A picture nobody downloaded has no `src`: it takes no room and answers
    // nothing - and a live page, the one text read back to be stored, has
    // no other kind, so nothing put on here is ever written into a copy.
    assert.match(walk, /contentElement\.querySelectorAll\("img\[src\]"\)/);
    assert.match(walk, /picture\.style\.setProperty\("--picture-ratio", ratio\);/, "the stylesheet is not told a picture's proportions");
    // A press only while small, and taken back whole otherwise.
    assert.match(walk, /if \(pictures === "small"\) \{\s*picture\.setAttribute\("tabindex", "0"\);\s*picture\.setAttribute\("role", "button"\);\s*picture\.title = t\("reader_picture_open"\);/);
    for (const attribute of ["tabindex", "role", "title"]) {
      assert.ok(walk.includes(`picture.removeAttribute("${attribute}");`), `${attribute} outlives the small pictures`);
    }
  });

  it("says in the menu's hint and on the line's press what a download comes to while pictures are hidden", async () => {
    const row = bodyOf(await source("src/reader/reader.js"), "refreshPicturesRow");
    assert.match(row, /const standing = effectivePictures\(settings\.reader\);/, "the row reads the stored setting, null and all");
    assert.match(row, /const downloadHint = standing === "hidden" \? t\("reader_pictures_hint_hidden"\) : t\("reader_pictures_hint"\);/);
    // Under the offer and under the removal alike: "shown in the article"
    // stood under Remove pictures while the pictures were hidden (found in
    // Chrome before the first review). A book's hint promises nothing.
    assert.match(row, /navPicturesHint\.textContent = note \?\? \(book \? t\("reader_pictures_book_hint"\) : downloadHint\);/);
    assert.match(row, /navPicturesHint\.textContent = note \?\? downloadHint;/);
    assert.equal(row.match(/t\("reader_pictures_hint"\)/g)?.length, 1, "a hint about shown pictures is said past the one rule");
    assert.match(row, /const line = picturesLine\(state, standing\);/);
    assert.match(row, /line\.shows\s*\? t\("reader_pictures_offer_button"\)\s*: t\("reader_pictures_offer_button_hidden"\)/, "the press promises to show pictures that will stay hidden");
    // The count of hidden pictures has a press of its own since D319: the
    // look through them, which the click reads off the flag set here.
    assert.match(row, /t\("reader_pictures_hidden_count", line\.count\.toLocaleString\(\)\);\s*picturesOfferButton\.textContent = t\("reader_pictures_view"\);/);
    assert.match(row, /picturesLineLooks = line\.kind === "kept-hidden";\s*picturesOffer\.hidden = line\.kind === "none";/);
    assert.doesNotMatch(row, /picturesOfferButton\.hidden/, "a line stands with its press hidden");
  });
});

describe("the Pictures row (D318) - the stylesheet", () => {
  it("has a rule under every name but the default, and none under the default", async () => {
    const css = await source("src/reader/reader.css");
    assert.equal(DEFAULT_PICTURES, "large");
    // The default is the picture as it was drawn before the row existed.
    assert.ok(!css.includes(':root[data-reader-pictures="large"]'), "a rule stands under the default");
    for (const name of ["small", "hidden"]) {
      assert.ok(css.includes(`:root[data-reader-pictures="${name}"]`), `no rule dresses pictures = ${name}`);
    }
  });

  it("hides the pictures and leaves their captions", async () => {
    const css = bare(await source("src/reader/reader.css"));
    assert.match(css, /:root\[data-reader-pictures="hidden"\] #content img \{\s*display: none;\s*\}/);
    assert.doesNotMatch(css, /data-reader-pictures="hidden"\][^{]*(figure|figcaption)/, "a caption goes with its hidden picture");
  });

  it("holds a small picture to a quarter of the page - the band read by pages, the window scrolled", async () => {
    const css = bare(await source("src/reader/reader.css"));
    assert.match(css, /:root\[data-reader-pictures="small"\] \{\s*--picture-cap: 25vh;\s*\}/);
    assert.match(
      css,
      /:root\[data-reader-pictures="small"\]\[data-reader-layout="paged"\] \{\s*--picture-cap: calc\(var\(--page-band-h, calc\(100dvh - var\(--header-h\) - var\(--foot-h\) - 4rem\)\) \/ 4\);\s*\}/,
    );
  });

  it("ends a small picture's box where the picture ends, and outranks both caps of the paged layout", async () => {
    const css = bare(await source("src/reader/reader.css"));
    // Two ids: the paged layout's caps carry one, the captioned picture's
    // with three type selectors behind it - order in the file must not be
    // what decides between them.
    const rule = /:root\[data-reader-pictures="small"\] #article #content img \{([^}]*)\}/.exec(css);
    assert.ok(rule !== null, "no rule sizes a small picture");
    assert.match(String(rule[1]), /max-width: min\(100%, calc\(var\(--picture-cap\) \* var\(--picture-ratio, 100\)\)\);/);
    assert.match(String(rule[1]), /max-height: var\(--picture-cap\);/);
    // The box must not be given a width of its own: the stored width is
    // what reserves the room before a byte is decoded (D145).
    assert.doesNotMatch(String(rule[1]), /(^|\s)width:/);
    const html = await source("src/reader/reader.html");
    assert.match(html, /<article id="article"[\s\S]*<div id="content"><\/div>\s*<\/article>/, "the content no longer stands inside the article");
  });

  it("shows one picture over the whole window on the page's own paper, never larger than the window", async () => {
    const css = bare(await source("src/reader/reader.css"));
    const dialog = /\n\.picture-dialog \{([^}]*)\}/.exec(css);
    assert.ok(dialog !== null);
    for (const declaration of ["width: 100%;", "height: 100%;", "max-width: none;", "max-height: none;", "margin: 0;", "background: var(--page-bg);"]) {
      assert.ok(String(dialog[1]).includes(declaration), `the dialog lacks ${declaration}`);
    }
    // Fixed by the engine, as every modal dialog is; said here it would be
    // one more fixed strip for `page-header.test.js` to count.
    assert.doesNotMatch(String(dialog[1]), /position:/);
    assert.match(css, /#picture-shown \{[^}]*max-width: 100%;\s*max-height: 100%;\s*object-fit: contain;/);
    assert.match(css, /\.picture-dialog::backdrop \{\s*background: transparent;\s*\}/);
  });
});

describe("a small picture shown over the window (D318)", () => {
  it("is a native dialog with the cross and the picture in a room of its own, named for a screen reader", async () => {
    const html = (await source("src/reader/reader.html")).replace(/<!--[\s\S]*?-->/g, "");
    assert.match(
      html,
      /<dialog id="picture-dialog" class="picture-dialog" aria-label="Picture" data-i18n-aria-label="reader_picture_view">\s*<button\s+type="button"\s+id="picture-close"\s+class="toc-close picture-close"\s+title="Close"\s+data-i18n-title="close"\s+aria-label="Close"\s+data-i18n-aria-label="close"\s*>[\s\S]*?<\/button>\s*<div id="picture-stage" class="picture-stage">\s*<img id="picture-shown" alt="" \/>\s*<\/div>\s*<div id="picture-foot" class="picture-foot" hidden>[\s\S]*?<\/div>\s*<\/dialog>/,
    );
  });

  it("opens on a press on a small picture alone - a click, Enter or Space - and never with the pen in the hand", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(reader, /contentElement\?\.addEventListener\("click", onPicturePress\);\s*contentElement\?\.addEventListener\("keydown", onPicturePress\);/);
    const press = bodyOf(reader, "onPicturePress");
    assert.match(press, /^\{\s*if \(effectivePictures\(settings\.reader\) !== "small"\) return;/, "a picture answers a press while large or hidden");
    assert.match(press, /if \(!\(picture instanceof HTMLImageElement\) \|\| !picture\.hasAttribute\("src"\)\) return;/);
    assert.match(press, /if \(markerOn \|\| \(event\.key !== "Enter" && event\.key !== " "\)\) return;/);
    // Space would otherwise turn the page under the picture just opened.
    assert.match(press, /event\.preventDefault\(\);\s*event\.stopPropagation\(\);/);
    assert.match(press, /if \(event\.button !== 0\) return;/);
    // The pen as it was when the press began: the press itself puts it
    // down before its click arrives, and a mouse opened the picture on the
    // press that was the marker's (found in Chrome before the first review).
    assert.match(press, /if \(event\.detail === 0 \? markerOn : pressWithPen\) return;\s*\}\s*void openGallery\(picture\);/, "the pen is asked about after the press has put it down");
    assert.match(reader, /pressHadWork = anyPanelOpen\(\) \|\| noteMarkShown !== null \|\| activeMark !== null;\s*pressWithPen = markerOn;/, "the pen is not read as the pointer lands");
  });

  it("shows the picture already in the text, behind the same address, and writes an entry to step back from", async () => {
    const reader = await source("src/reader/reader.js");
    // A picture of the text on screen is the one already standing there.
    const view = bodyOf(reader, "shownPictureView");
    assert.match(view, /address: picture\.getAttribute\("src"\) \?\? "",\s*alt: picture\.alt,/);
    assert.match(view, /owned: false,/, "the text's own address is given back under the text");
    assert.doesNotMatch(view, /createObjectURL|fetch\(/, "the picture is read or decoded a second time");
    const open = bodyOf(reader, "openGallery");
    // The entry and the dialog together, once the first picture is ready.
    assert.match(open, /history\.pushState\(pictureState\(history\.state\), ""\);\s*showGallery\(source, first\.at, first\.view\);/);
    assert.match(open, /await pictureReady\(first\.view\.address\);/, "the dialog opens before its picture can be painted");
    // Whatever stood open is put away first: the dialog covers it.
    assert.match(open, /closePanels\(\);\s*dismiss\(\);/);
    // A press on a picture never comes to nothing, whatever the document's
    // other pictures answer.
    assert.match(open, /if \(pressed !== undefined && from === null\) \{\s*source = lonePicture\(pressed\);\s*from = 0;\s*\}/);
    assert.match(bodyOf(await source("src/reader/picture-gallery.js"), "showGallery"), /paint\(\);\s*dialog\.showModal\(\);/);
  });

  it("closes on a press on the picture or the paper, and steps off its own entry wherever the close came from", async () => {
    const gallery = await source("src/reader/picture-gallery.js");
    // The foot holds the buttons: a press there is its own (D319).
    assert.match(
      gallery,
      /dialog\?\.addEventListener\("click", \(event\) => \{\s*const target = event\.target;\s*if \(target instanceof Element && target\.closest\("\.picture-foot"\) !== null\) return;\s*closeGallery\(\);\s*\}\);/,
    );
    assert.match(gallery, /dialog\?\.addEventListener\("close", \(\) => \{[\s\S]*?picture\?\.removeAttribute\("src"\);[\s\S]*?context\?\.onClosed\(left\.at\);\s*\}\);/);
    assert.match(
      await source("src/reader/reader.js"),
      /onClosed: \(at\) => \{[\s\S]*?if \(asPictureState\(history\.state\) === null\) return;\s*pictureStep = true;\s*history\.back\(\);\s*\},/,
      "a close by hand leaves the picture's entry standing",
    );
  });

  it("is closed by a step back, which stops there - and an entry with no picture to show is turned back into the document's", async () => {
    const reader = await source("src/reader/reader.js");
    const at = reader.indexOf('window.addEventListener("popstate", (event) => {');
    assert.ok(at !== -1);
    const step = reader.slice(at, reader.indexOf("const room = asRoomState(event.state);", at));
    // Read before the room, the highlights and the document: the document
    // under a picture never left, and a step read by them would leave it.
    assert.match(step, /if \(pictureStep\) \{\s*pictureStep = false;\s*return;\s*\}\s*if \(galleryOpen\(\)\) \{\s*closePicture\(\);\s*return;\s*\}/);
    assert.match(step, /const picture = asPictureState\(event\.state\);\s*if \(picture !== null\) \{\s*history\.replaceState\(underPicture\(picture\), ""\);\s*return;\s*\}/);
    // A reload standing on a picture's entry: turned back before the
    // load-time ask reads the state.
    assert.match(
      reader,
      /const pictureStanding = asPictureState\(history\.state\);\s*if \(pictureStanding !== null\) history\.replaceState\(underPicture\(pictureStanding\), ""\);[\s\S]{0,1200}?void showPage\(true\);/,
    );
  });

  it("leaves with the text it was opened over, before that text's addresses are given back", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(reader, /closePicture\(\);\s*(?:\/\/[^\n]*\n\s*)*if \(picturesTask !== null && picturesTask\.url !== piece\.url\) picturesTask\.controller\.abort\(\);\s*for \(const address of shownPictures\) URL\.revokeObjectURL\(address\);/, "a render gives the shown picture's address back under it");
    assert.match(bodyOf(reader, "leaveDocView"), /closePicture\(\);\s*if \(picturesTask !== null\) picturesTask\.controller\.abort\(\);\s*for \(const address of shownPictures\) URL\.revokeObjectURL\(address\);/);
  });

  it("stops a tap on a small picture from also turning the page, and leaves a swipe over it a swipe", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(reader, /const PICTURE_PRESS = ':root\[data-reader-pictures="small"\] #content img\[src\]';/);
    assert.match(bodyOf(reader, "onBareTap"), /if \(target instanceof Element && target\.closest\(PICTURE_PRESS\) !== null\) return;/, "a tap on a small picture opens it and turns the page");
    assert.doesNotMatch(bodyOf(reader, "swipeTurn"), /PICTURE_PRESS/, "a swipe that began over a small picture turns nothing");
    assert.doesNotMatch(/const TURN_STOPS =\s*"([^"]*)"/.exec(reader)?.[1] ?? "img", /img/, "a picture stands on the list both roads into a turn read");
  });
});

describe("the Pictures row (D318) - the promises", () => {
  it("is named in the README, explained in the user guide, and said to make no request in PRIVACY", async () => {
    assert.match(await source("README.md"), /links as plain text, and pictures large, small or hidden\./);
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /- \*\*Pictures\*\*: large, small or hidden \(see \[Pictures\]\(#pictures\)\)\./);
    assert.match(guide, /With \*\*Small\*\*, no picture is taller than a quarter of the page; press a picture to see it over the whole window, and press the picture, press `Esc` or go back to close it\./);
    assert.match(guide, /With \*\*Hidden\*\*, pictures are not shown in the text and their captions stay;/);
    assert.match(guide, /The setting does not change what is stored: the pictures stay with the document in the reading list, in an exported file and in a backup\./);
    assert.match(await source("PRIVACY.md"), /only changes how stored\s+pictures are shown - large, small or hidden - and makes no request/);
  });
});
