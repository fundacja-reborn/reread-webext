import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { bodyOf } from "./openings.js";

import {
  boxSide,
  captionActs,
  firstSegments,
  galleryTurn,
  openingPicture,
  pictureBlocks,
  rememberedPicture,
  segmentSide,
  steppedPicture,
} from "../src/lib/reader/gallery.js";

/**
 * The pictures of a document looked through one at a time (D319): the
 * rules, which run here without a DOM, and the places where they meet the
 * page - the menu's row, the dialog's foot, the reads of a book's pictures,
 * the way into the text and back - read as text, because a rule nobody
 * calls is a button that does nothing, and no unit test catches that by
 * asking a function. The dialog itself, as one picture over the window, has
 * its tests in `reader-picture-size.test.js` (D318).
 */

const ROOT = new URL("../", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

/** @param {string} css */
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** @param {Partial<Parameters<typeof galleryTurn>[0]> & { key: string }} press */
const key = (press) => galleryTurn({ shift: false, alt: false, ctrl: false, meta: false, tag: "", ...press });

describe("a look through a document's pictures (D319) - the keys", () => {
  it("steps by the keys that turn a page - an e-reader's page buttons among them", () => {
    for (const name of ["PageDown", "ArrowRight", "ArrowDown", " "]) assert.equal(key({ key: name }), "next", name);
    for (const name of ["PageUp", "ArrowLeft", "ArrowUp"]) assert.equal(key({ key: name }), "previous", name);
    assert.equal(key({ key: " ", shift: true }), "previous");
    assert.equal(key({ key: "Home" }), "first");
    assert.equal(key({ key: "End" }), "last");
  });

  it("leaves a button its own space bar, and the browser its chords", () => {
    assert.equal(key({ key: " ", tag: "BUTTON" }), null, "the space bar on a focused button stepped instead of pressing it");
    assert.equal(key({ key: "PageDown", tag: "BUTTON" }), "next", "a page key means nothing to a button");
    for (const chord of [{ alt: true }, { ctrl: true }, { meta: true }]) {
      assert.equal(key({ key: "ArrowRight", ...chord }), null);
    }
    // Escape is the engine's: a dialog closes on it by itself.
    assert.equal(key({ key: "Escape" }), null);
    assert.equal(key({ key: "a" }), null);
  });
});

describe("a look through a document's pictures (D319) - the steps", () => {
  it("goes on and back by one, and to either end", () => {
    assert.equal(steppedPicture(2, 9, "next"), 3);
    assert.equal(steppedPicture(2, 9, "previous"), 1);
    assert.equal(steppedPicture(2, 9, "first"), 0);
    assert.equal(steppedPicture(2, 9, "last"), 8);
  });

  it("does not wrap, and does not step onto the picture already shown", () => {
    assert.equal(steppedPicture(8, 9, "next"), null, "the last picture stepped on to the first");
    assert.equal(steppedPicture(0, 9, "previous"), null, "the first picture stepped back to the last");
    assert.equal(steppedPicture(0, 9, "first"), null);
    assert.equal(steppedPicture(8, 9, "last"), null);
    assert.equal(steppedPicture(0, 1, "next"), null, "a document with one picture has nowhere to step");
  });

  it("answers nothing for a count that is no count", () => {
    assert.equal(steppedPicture(0, 0, "next"), null);
    assert.equal(steppedPicture(0, Number.NaN, "next"), null);
    assert.equal(steppedPicture(1.5, 9, "next"), null);
  });
});

describe("a look through a document's pictures (D319) - the picture it opens on", () => {
  it("is the first one on the page being read", () => {
    assert.equal(openingPicture(["before", "before", "here", "here", "after"]), 2);
  });

  it("is the last one the reading has passed when the page has none", () => {
    assert.equal(openingPicture(["before", "before", "after", "after"]), 1);
    assert.equal(openingPicture(["before", "before"]), 1, "past the last picture the look opened somewhere else");
  });

  it("is the document's first when none stands behind the reading", () => {
    assert.equal(openingPicture(["after", "after", "after"]), 0);
    assert.equal(openingPicture([]), null, "a document without pictures opened a look");
  });

  it("tells a picture's side by its box against the band the text is read in", () => {
    const view = { top: 100, bottom: 600 };
    assert.equal(boxSide({ top: 20, bottom: 100 }, view), "before", "a picture ending at the band's top is still being read");
    assert.equal(boxSide({ top: 600, bottom: 800 }, view), "after", "a picture beginning at the band's foot is on the page");
    assert.equal(boxSide({ top: 300, bottom: 400 }, view), "here");
    // Cut by either edge of the visible text, it is what the reader looks at.
    assert.equal(boxSide({ top: 50, bottom: 150 }, view), "here");
    assert.equal(boxSide({ top: 550, bottom: 900 }, view), "here");
    // A hidden picture's stand-in may have no height: it is where it stands.
    assert.equal(boxSide({ top: 300, bottom: 300 }, view), "here");
  });

  it("tells the side of a book's picture outside the text on screen by where it is first shown", () => {
    assert.equal(segmentSide(3, 7), "before");
    assert.equal(segmentSide(12, 7), "after");
    assert.equal(segmentSide(7, 7), "here");
    // A row no stretch names is reachable by stepping, never opened on.
    assert.equal(segmentSide(undefined, 7), "after");
  });
});

describe("a look through a document's pictures (D319) - where a book's pictures stand", () => {
  it("places each row in the first stretch that names it", () => {
    const first = firstSegments([
      { index: 0, pictures: [0, 1, 2] },
      { index: 5, pictures: [3] },
      // An ornament shown again at every chapter is one row, named often.
      { index: 9, pictures: [2, 4] },
      { index: 12, pictures: [2] },
    ]);
    assert.deepEqual([...first.entries()].sort((a, b) => a[0] - b[0]), [[0, 0], [1, 0], [2, 0], [3, 5], [4, 9]]);
  });

  it("does not depend on the order the stretches come in", () => {
    const first = firstSegments([
      { index: 9, pictures: [2] },
      { index: 0, pictures: [2] },
    ]);
    assert.equal(first.get(2), 0);
    assert.equal(firstSegments([]).size, 0);
  });

  it("finds the blocks worth parsing by their markup alone", () => {
    assert.deepEqual(
      pictureBlocks(["<p>Text</p>", '<figure><img data-src="a.jpg"><figcaption>A</figcaption></figure>', "<p>More</p>", '<img data-src="b.png">']),
      [1, 3],
    );
    assert.deepEqual(pictureBlocks(["<p>An image of a thing</p>"]), [], "a word of the text was taken for a picture");
    assert.deepEqual(pictureBlocks([]), []);
  });
});

describe("a look through a document's pictures (D319) - the picture a look comes back to", () => {
  const place = { segmentIndex: 4, block: 17, offset: 120 };
  const last = { url: "book-1", at: 20, place };

  it("is the one the last look was closed on, while the text has not moved", () => {
    assert.equal(rememberedPicture(last, "book-1", { ...place }, 35), 20);
    // An offset that is absent on both sides is the same place.
    assert.equal(
      rememberedPicture({ ...last, place: { segmentIndex: 4, block: 17 } }, "book-1", { segmentIndex: 4, block: 17, offset: null }, 35),
      20,
    );
  });

  it("is forgotten once the text has moved - by a stretch, a block or a line", () => {
    assert.equal(rememberedPicture(last, "book-1", { ...place, segmentIndex: 5 }, 35), null);
    assert.equal(rememberedPicture(last, "book-1", { ...place, block: 18 }, 35), null);
    assert.equal(rememberedPicture(last, "book-1", { ...place, offset: 300 }, 35), null);
  });

  it("is another document's, or nobody's", () => {
    assert.equal(rememberedPicture(last, "book-2", place, 35), null);
    assert.equal(rememberedPicture(null, "book-1", place, 35), null);
    assert.equal(rememberedPicture(last, "book-1", null, 35), null, "a page with no place came back to a picture");
    assert.equal(rememberedPicture({ ...last, place: null }, "book-1", place, 35), null);
    // The pictures were removed, or fewer read this time.
    assert.equal(rememberedPicture(last, "book-1", place, 20), null);
  });
});

describe("a look through a document's pictures (D319) - the dialog", () => {
  it("has a foot under the picture: the caption, a book's chapter, the two steps round the count, and the way into the text", async () => {
    const html = (await source("src/reader/reader.html")).replace(/<!--[\s\S]*?-->/g, "");
    const at = html.indexOf('<div id="picture-foot" class="picture-foot" hidden>');
    assert.ok(at !== -1, "the dialog has no foot");
    const foot = html.slice(at, html.indexOf("</dialog>", at));
    const order = ['id="picture-caption"', 'id="picture-chapter"', 'id="picture-bar"', 'id="picture-prev"', 'id="picture-count"', 'id="picture-next"', 'id="picture-in-text"'];
    let from = 0;
    for (const name of order) {
      const found = foot.indexOf(name, from);
      assert.ok(found !== -1, `${name} is missing, or out of its place`);
      from = found;
    }
    // The steps are named for whoever hears the page; the words between
    // them are set by script, with the count spoken in a sentence.
    assert.match(foot, /id="picture-prev"[\s\S]*?data-i18n-aria-label="reader_picture_previous"/);
    assert.match(foot, /id="picture-next"[\s\S]*?data-i18n-aria-label="reader_picture_next"/);
    assert.match(foot, /<button type="button" id="picture-in-text" class="picture-in-text" data-i18n="reader_picture_in_text" hidden>/);
  });

  it("stands the foot at the window's edge whatever the picture's shape, so a step pressed again lands on the same button", async () => {
    const css = bare(await source("src/reader/reader.css"));
    assert.match(css, /\.picture-dialog\[open\] \{\s*display: flex;\s*flex-direction: column;\s*\}/);
    assert.match(css, /\.picture-stage \{\s*flex: 1 1 0;\s*min-height: 0;\s*display: flex;\s*align-items: center;\s*justify-content: center;\s*\}/);
    assert.match(css, /\.picture-foot \{\s*flex: none;/);
    assert.match(css, /\.picture-bar \{\s*display: grid;\s*grid-template-columns: 1fr auto 1fr;/);
    assert.match(css, /\.picture-steps \{\s*grid-column: 2;/, "the steps move when the way into the text is offered beside them");
    // A finger's reach, on paper: no veil, no shadow, nothing an e-ink
    // panel has to dither.
    assert.match(css, /\.picture-step,\s*\.picture-in-text \{\s*min-height: 44px;\s*border: 1px solid var\(--page-line\);/);
    assert.match(css, /\.picture-step \{[^}]*min-width: 44px;/);
    assert.doesNotMatch(/\.picture-foot \{[^}]*\}/.exec(css)?.[0] ?? "", /box-shadow|rgba\(/);
    // The caption is cut at three lines; the whole of it stands in the text.
    assert.match(css, /\.picture-caption \{[^}]*-webkit-line-clamp: 3;/);
  });

  it("paints the picture, the count and the caption together, and shows the foot only where it has something to say", async () => {
    const gallery = await source("src/reader/picture-gallery.js");
    const paint = bodyOf(gallery, "paint");
    assert.match(paint, /picture\.src = view\.address;\s*picture\.alt = view\.alt;/);
    assert.match(paint, /captionLine\.textContent = view\.caption \?\? "";\s*captionLine\.hidden = view\.caption === null;/, "the caption enters as anything but text");
    assert.match(paint, /countLabel\.textContent = `\$\{shown\} \/ \$\{all\}`;\s*countLabel\.setAttribute\("aria-label", t\("reader_picture_of", \[shown, all\]\)\);/);
    assert.match(paint, /steps\.hidden = !several;/);
    assert.match(paint, /inTextButton\.hidden = view\.place === null;/);
    assert.match(paint, /foot\.hidden = !several && view\.place === null && view\.caption === null && view\.chapter === null;/, "a document's one picture, pressed in its text, is no longer shown as before");
    // Dimmed, never disabled: a disabled button drops the focus it holds.
    assert.match(paint, /previousButton\?\.setAttribute\("aria-disabled", String\(at === 0\)\);\s*nextButton\?\.setAttribute\("aria-disabled", String\(at === source\.count - 1\)\);/);
    assert.doesNotMatch(gallery, /\.disabled = /);
    assert.doesNotMatch(gallery, /innerHTML/);
  });

  it("steps one picture at a time, after it has decoded, and gives back the address it made for the one that left", async () => {
    const gallery = await source("src/reader/picture-gallery.js");
    const step = bodyOf(gallery, "stepGallery");
    assert.match(step, /if \(mine === null \|\| mine\.busy\) return;\s*mine\.busy = true;/, "a second press starts a second read");
    assert.match(step, /await pictureReady\(view\.address\);/, "the picture is put in before it can be painted whole");
    assert.match(step, /const left = mine\.view;\s*mine\.at = to;\s*mine\.view = view;\s*paint\(\);\s*release\(left\);/);
    // A look closed while a step was reading: the picture it read is let go.
    assert.equal(step.match(/if \(look !== mine\) \{/g)?.length, 2);
    // A row that will not read is walked past, in the step's own direction.
    assert.match(step, /if \(view === null\) continue;/);
    assert.match(bodyOf(gallery, "release"), /if \(view\.owned\) URL\.revokeObjectURL\(view\.address\);/);
    assert.match(gallery, /dialog\?\.addEventListener\("close", \(\) => \{[\s\S]*?release\(left\.view\);/, "a close leaves the shown picture's address standing");
  });

  it("hears the keys on the document, and the two buttons and the way into the text in the foot", async () => {
    const gallery = await source("src/reader/picture-gallery.js");
    assert.match(gallery, /document\.addEventListener\("keydown", \(event\) => \{\s*if \(look === null \|\| !galleryOpen\(\)\) return;[\s\S]*?const turn = galleryTurn\(\{[\s\S]*?if \(turn === null\) return;\s*event\.preventDefault\(\);\s*event\.stopImmediatePropagation\(\);\s*void stepGallery\(turn\);\s*\}\);/);
    // Loaded before the reader page's own key listeners, so a key it takes
    // is not also the voice's under the dialog.
    const reader = await source("src/reader/reader.js");
    assert.ok(reader.indexOf('from "./picture-gallery.js";') !== -1 && reader.indexOf('from "./picture-gallery.js";') < reader.indexOf('document.addEventListener("keydown", onSpeechKey);'));
    assert.match(gallery, /previousButton\?\.addEventListener\("click", \(\) => void stepGallery\("previous"\)\);\s*nextButton\?\.addEventListener\("click", \(\) => void stepGallery\("next"\)\);/);
    assert.match(gallery, /inTextButton\?\.addEventListener\("click", \(\) => \{\s*const place = look\?\.view\.place \?\? null;\s*if \(place !== null\) context\?\.onInText\(place\);\s*\}\);/);
  });

  it("takes for a caption the figure's own and nothing else", async () => {
    const caption = bodyOf(await source("src/reader/picture-gallery.js"), "captionOf");
    assert.match(caption, /shownPicture\.closest\("figure"\)\?\.querySelector\("figcaption"\)\?\.textContent \?\? ""/);
    assert.doesNotMatch(caption, /nextElementSibling|getAttribute\("alt"\)|\.alt\b/, "a paragraph or an alt is taken for a caption");
  });
});

describe("a look through a document's pictures (D319) - the reader page", () => {
  it("has a row in the menu over a document that shows pictures, with their count - the whole book's, an article's as they stand in its text", async () => {
    const reader = await source("src/reader/reader.js");
    const row = bodyOf(reader, "refreshPicturesRow");
    assert.match(row, /const looked = book \? \(row\?\.pictures\?\.count \?\? 0\) : row === null \? 0 : shownPictureElements\(\)\.length;/);
    assert.match(row, /navGallery\.hidden = looked === 0;\s*navGallery\.textContent = t\("reader_gallery", looked\.toLocaleString\(\)\);/);
    assert.match(reader, /navGallery\?\.addEventListener\("click", \(\) => \{\s*setPanel\(menuButton, menuPanel, false\);\s*void openGallery\(\);\s*\}\);/);
    // Gone with the document, in both places that take the pictures row away.
    assert.equal(reader.match(/if \(navGallery !== null\) navGallery\.hidden = true;/g)?.length, 2);
    const html = await source("src/reader/reader.html");
    assert.match(html, /<button id="nav-gallery" type="button" data-group="text" hidden>Pictures<\/button>/);
  });

  it("counts a picture once however often the text shows it, and only the ones that are shown", async () => {
    const shown = bodyOf(await source("src/reader/reader.js"), "shownPictureElements");
    assert.match(shown, /contentElement\.querySelectorAll\("img\[src\]"\)/);
    assert.match(shown, /if \(address\.length === 0 \|\| seen\.has\(address\)\) continue;/);
  });

  it("opens on the pressed picture, else on the one the last look was closed on, else on the nearest to the reading", async () => {
    const open = bodyOf(await source("src/reader/reader.js"), "openGallery");
    assert.match(open, /if \(target === null \|\| galleryOpening \|\| galleryOpen\(\)\) return;/, "a second press opens a second look");
    assert.match(open, /source = target\.origin === "book" \? await bookPictures\(target\) : articlePictures\(\);/);
    assert.match(open, /let from = source === null \|\| pressed === undefined \? null : source\.find\(pressed\);/);
    assert.match(open, /from \?\?=\s*rememberedPicture\(lastPicture, target\.url, placeNow\(\), source\.count\) \?\? openingPicture\(await source\.sides\(\)\);/);
    // Every await is followed by a look at what stands on screen now.
    assert.ok((open.match(/shown !== target/g) ?? []).length >= 3, "a look opens over a document that has left");
    assert.match(open, /if \(first\.view\.owned\) URL\.revokeObjectURL\(first\.view\.address\);/, "a look overtaken leaves its first picture's address standing");
  });

  it("reads a book's pictures one at a time, by their keys, and the text on screen's from the text", async () => {
    const reader = await source("src/reader/reader.js");
    const book = bodyOf(reader, "bookPictures");
    assert.match(book, /const indexes = await bookPictureIndexes\(book\);/);
    assert.match(book, /const here = onScreen\(\)\.get\(index\);\s*if \(here !== undefined\) \{/, "a picture of the text on screen is read from the database again");
    assert.match(book, /getBookPicture\(book\.id, index\),\s*segmentIndex === undefined \? null : getBookSegment\(book\.id, segmentIndex\),/);
    assert.match(book, /address: URL\.createObjectURL\(new Blob\(\[row\.data\], \{ type: row\.mime \}\)\),[\s\S]*?owned: true,/);
    assert.doesNotMatch(book, /allBookPictures|getBookPictures\(/, "the whole book's pictures are read at once");
    // Where the pictures stand is read once for the book, on demand, and
    // nothing about it is written anywhere.
    assert.match(book, /bookPicturePlaces = \{ url: book\.id, segments: firstSegments\(await bookPictureSegments\(book\)\) \};/);
    assert.doesNotMatch(book, /putBook|setBook/, "a look through the pictures writes to the book's row");
    // The rows of the stretch on screen are said by the opening, and
    // forgotten by the render that replaces its text.
    assert.match(reader, /shownPictures = shownSet\.addresses;\s*shownBookRows = new Map\(pictures\.map\(\(row\) => \[row\.src, row\.index\]\)\);/);
    assert.match(reader, /shownBookRows = new Map\(\);\s*if \(bookPicturePlaces !== null && bookPicturePlaces\.url !== piece\.url\) bookPicturePlaces = null;/);
    assert.match(reader, /await deleteBookPictures\(target\.url\);\s*bookPicturePlaces = null;/, "removed pictures leave their places standing");
  });

  it("reads where a book's pictures stand in one transaction, a stretch at a time, keeping the names alone", async () => {
    const store = await source("src/lib/store/books.js");
    const scan = bodyOf(store, "bookPictureSegments");
    assert.match(scan, /return withLibrary\("readonly", async \(stores\) => \{/);
    assert.match(scan, /const segment = asSegment\(await promisify\(stores\.bookSegments\.get\(\[book\.id, index\]\)\)\);\s*if \(segment !== null && segment\.pictures !== undefined\) named\.push\(\{ index, pictures: segment\.pictures \}\);/);
    assert.doesNotMatch(scan, /getAll\(|blocks/, "a book's whole text stands in memory for its pictures' places");
    assert.match(bodyOf(store, "readPictureIndexes"), /stores\.pictures\.getAllKeys\(pictureRange\(id\)\)/, "the pictures are counted by reading them");
    assert.match(bodyOf(store, "getBookPicture"), /stores\.pictures\.get\(\[id, index\]\)/);
  });

  it("steps by a finger that travels over the picture, whatever the setting says about pages, and never from the foot", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(
      reader,
      /if \(galleryOpen\(\)\) \{\s*const turn = swipeIntent\(liftedTap, true\);\s*const onFoot = down\.target instanceof Element && down\.target\.closest\("\.picture-foot"\) !== null;\s*if \(turn !== null && !onFoot\) void stepGallery\(turn === "down" \? "next" : "previous"\);\s*return;\s*\}\s*const gesture = touchTurnNow\(\);/,
    );
    // No zones: a tap on the picture closes it (D318), in either third.
    assert.doesNotMatch(await source("src/reader/picture-gallery.js"), /tapZone|tapIntent/);
  });

  it("remembers the picture a close left, with where the text stood under it", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(reader, /onClosed: \(at\) => \{\s*if \(shown !== null\) lastPicture = \{ url: shown\.url, at, place: placeNow\(\) \};/);
    assert.match(bodyOf(reader, "placeNow"), /const position = positionNow\(\);/);
  });

  it("offers the way into the text only for a picture that is not on the page under the dialog", async () => {
    const view = bodyOf(await source("src/reader/reader.js"), "shownPictureView");
    assert.match(view, /block === null \|\| sideOf\(picture\) === "here"\s*\? null\s*: \{ segmentIndex, block, src: picture\.getAttribute\(SOURCE_ATTRIBUTE\) \?\? "" \},/);
  });

  it("lands the text on the picture, keeps where the reading stood, and offers it back", async () => {
    const reader = await source("src/reader/reader.js");
    const show = bodyOf(reader, "showPictureInText");
    assert.match(show, /const before = positionNow\(\);\s*const scrolled = window\.scrollY;\s*closePicture\(\);/, "where the reading stood is measured after the text has moved");
    assert.match(show, /if \(target\.origin === "book" && place\.segmentIndex !== target\.segmentIndex\) \{\s*await openBook\(target\.url, place\.segmentIndex, place\);\s*\}/);
    assert.match(show, /if \(standing\.origin === "book" && standing\.segmentIndex !== place\.segmentIndex\) return;/, "an opening that was overtaken is landed on all the same");
    // The notice first: it is part of the chrome the landing measures.
    assert.match(show, /if \(before !== null\) offerReading\(\{ url: target\.url, position: before, view: target, scrolled \}\);\s*if \(landOnPicture\(place\)\) savePositionNow\(\);/);
    assert.match(bodyOf(reader, "openBook"), /: "src" in target\s*\? landOnPicture\(target\)\s*: scrollToBlock\(target\.block\);/, "another stretch opens on the block's head, not on the picture");
    const land = bodyOf(reader, "landOnPicture");
    assert.match(land, /if \(picture\.getAttribute\(SOURCE_ATTRIBUTE\) !== place\.src\) continue;\s*const box = pictureBox\(picture\);\s*if \(box !== null\) return scrollToRect\(box\);/);
    assert.match(land, /return scrollToBlock\(place\.block\);/);
    const offer = bodyOf(reader, "offerReading");
    // No sentence over the press: the notice is one line, the press alone.
    assert.match(offer, /noticeText\.textContent = "";\s*offerMarkRemoval\(null\);/);
    assert.doesNotMatch(reader, /reader_picture_in_text_notice/);
    assert.match(offer, /noticeOffer = "place";\s*readingBefore = before;\s*const label = t\("reader_picture_return"\);/);
  });

  it("goes back to where the reading stood on the notice's press, and forgets it with the notice", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(reader, /if \(noticeOffer === "place"\) \{\s*void returnToReading\(\);\s*return;\s*\}/);
    const back = bodyOf(reader, "returnToReading");
    // The notice first: it is part of the chrome the restore measures.
    assert.match(back, /const before = readingBefore;\s*const target = shown;[\s\S]*?hideNotice\(\);\s*if \(before === null \|\| target === null \|\| target\.url !== before\.url\) return;/);
    assert.match(back, /const now = Date\.now\(\);\s*await putPosition\(\{ \.\.\.position, updatedAt: now, movedAt: now \}\)\.catch\(\(\) => undefined\);\s*if \(shown === target\) await openBook\(target\.url, position\.segmentIndex\);/);
    // Scrolled over the same render, to the very line of the window: a
    // place counted in blocks cannot name the title over the first
    // paragraph (found in Chrome before the first review - the way back to
    // an article's top landed under its header).
    assert.match(back, /if \(!paged\(\) && before\.view === target\) scrollTo\(0, before\.scrolled\);\s*else restorePosition\(position, target\.origin === "book" \? target\.segmentIndex : 0\);\s*readerMoved = true;\s*savePositionNow\(\);/);
    assert.match(bodyOf(reader, "hideNotice"), /noticeOffer = null;\s*readingBefore = null;/);
    assert.match(bodyOf(reader, "showNotice"), /noticeOffer = null;\s*readingBefore = null;/, "another sentence leaves the old way back standing under it");
  });

  it("finds a hidden picture's place by what stands where it would", async () => {
    const box = bodyOf(await source("src/reader/reader.js"), "pictureBox");
    assert.match(box, /if \(node\.getClientRects\(\)\.length > 0\) return node\.getBoundingClientRect\(\);/);
    assert.match(box, /for \(let next = node\.nextElementSibling; next !== null; next = next\.nextElementSibling\) \{/, "a hidden picture that is a block by itself has no place");
  });
});

describe("a look through a document's pictures (D319) - the words and the promises", () => {
  const KEYS = [
    "reader_gallery",
    "reader_picture_of",
    "reader_picture_previous",
    "reader_picture_next",
    "reader_picture_in_text",
    "reader_pictures_view",
    "reader_caption_picture",
    "reader_picture_return",
  ];

  it("is named in all six catalogues, the count in its place", async () => {
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      for (const name of KEYS) {
        assert.equal(typeof catalogue[name]?.message, "string", `${locale} has no ${name}`);
        assert.ok(catalogue[name].message.length > 0, `${locale}: ${name} is empty`);
      }
      assert.ok(String(catalogue["reader_gallery"].message).includes("$COUNT$"), `${locale}: the menu's row does not say how many`);
      const spoken = String(catalogue["reader_picture_of"].message);
      assert.ok(spoken.includes("$AT$") && spoken.includes("$OF$"), `${locale}: the spoken count names no numbers`);
      // No em-dash in anything a reader is shown.
      for (const name of KEYS) assert.ok(!String(catalogue[name].message).includes(String.fromCodePoint(0x2014)), `${locale}: ${name}`);
    }
  });

  it("is promised in the user guide, and named in the README", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /\*\*Pictures \(9\)\*\* in the reader's menu shows the pictures of the open article or book one at a time over the whole window/);
    assert.match(guide, /a picture the text shows more than once is counted once\./);
    assert.match(guide, /The view opens on a picture of the page you are reading, or, when that page has none, on the last picture before it\./);
    assert.match(guide, /\*\*Show in the text\*\* closes the view and moves the text to the place where the picture is; a notice then offers \*\*Go back to where you were reading\*\*\./);
    assert.match(guide, /Pressing the picture, the ✕, `Esc` or going back closes the view, and the text is where you left it\./);
    assert.match(guide, /A caption is shown only where the article or book marks a text as the picture's caption\./);
    assert.match(guide, /In a book the pictures are read from the device one at a time/);
    assert.match(guide, /- \*\*Pictures \(9\)\*\*, for a document that keeps pictures: its pictures one at a time over the whole window \(see \[Pictures\]\(#pictures\)\)\./);
    assert.match(await source("README.md"), /The reader's menu has the table of contents, search, the document's pictures one at a time, full screen, export and a link to the original page\./);
    // The words the guide quotes are the catalogue's own.
    const en = JSON.parse(await source("src/_locales/en/messages.json"));
    assert.ok(guide.includes(`**${en["reader_picture_in_text"].message}**`));
    assert.ok(guide.includes(`**${en["reader_picture_return"].message}**`));
    assert.ok(guide.includes(`**${en["reader_pictures_view"].message}** button`));
    assert.equal(String(en["reader_gallery"].message).replace("$COUNT$", "9"), "Pictures (9)");
  });
});

// The notice the way back stands in (Michał's look at it, 2026-11-30: "the
// gap between its top edge and the header's bottom edge"). It stood 0.75rem
// under the bar's rule, two rows tall - a sentence and a framed button - and
// was gone with a folded bar.
describe("the notice with the way back (D319) - its place and its shape", () => {
  it("hangs on the bar's own rule, with no room between the two", async () => {
    const css = bare(await source("src/reader/reader.css"));
    assert.match(css, /\.reader-chrome \.note \{\s*margin: -1px 0 0;/, "a strip of bare paper stands between the header's line and the notice");
  });

  it("is one line when it has no sentence: the act a word of the line, on a finger-sized target", async () => {
    const css = bare(await source("src/reader/reader.css"));
    assert.match(css, /\.notice p:empty \{\s*display: none;\s*\}/);
    const act = css.match(/\.notice p:empty \+ \.notice-act \{([^}]*)\}/)?.[1] ?? "";
    assert.match(act, /margin-block: -0\.6rem;/, "the act's 44px make the notice taller than its line");
    assert.match(act, /border-color: transparent;/);
    assert.match(act, /text-decoration: underline;/, "nothing says the words act");
    assert.match(act, /white-space: normal;/, "the longest catalogue's words run out of a phone's notice");
    // The act under a sentence is drawn in the list controls' size (D382);
    // this one has no frame to draw, and keeps the whole target itself.
    assert.match(act, /min-height: 44px;/);
    // Under the pointer and the keyboard, the frame of every act over the text.
    assert.match(css, /\.notice p:empty \+ \.notice-act:hover,\s*\.notice p:empty \+ \.notice-act:focus-visible \{\s*border-color: var\(--ui-outline\);/);
  });

  it("stays over a folded bar, where the way back was offered on a line nobody could see", async () => {
    const css = bare(await source("src/reader/reader.css"));
    assert.match(
      css,
      /:root\[data-reader-chrome="hidden"\] body\.reader:has\(#article:not\(\[hidden\]\)\) \.reader-chrome > :not\(\.chrome-tab, \.notice\) \{\s*display: none;\s*\}/,
    );
    assert.doesNotMatch(css, /\.reader-chrome > :not\(\.chrome-tab\) \{/);
  });
});

// The mark a hidden picture leaves in the text (Michał, 2026-11-30: with
// pictures hidden, two captions in a row read as grey paragraphs that
// belonged to nothing - "a small icon in the caption's line?"). A picture
// glyph at the head of the caption, pressed to see the picture.
describe("the act a caption carries while its picture is hidden", () => {
  it("is one for a caption, for the first kept picture under it", () => {
    const first = { name: "first" };
    const second = { name: "second" };
    assert.deepEqual([...captionActs([first, second])], [[first, 0], [second, 1]]);
    // A figure of three pictures under one caption: one act, its first picture's.
    assert.deepEqual([...captionActs([first, first, first, second])], [[first, 0], [second, 3]]);
  });

  it("is none for a picture without a caption - no line is added to the text for it", () => {
    const caption = { name: "caption" };
    assert.deepEqual([...captionActs([null, caption, null])], [[caption, 1]]);
    assert.equal(captionActs([null, null]).size, 0);
    assert.equal(captionActs([]).size, 0);
  });

  it("is put at the head of the captions that want one, and only what differs is touched", async () => {
    const module = await source("src/reader/caption-acts.js");
    const dress = bodyOf(module, "dressCaptions");
    // Kept pictures only - one nobody downloaded cannot be shown - and none
    // at all unless the pictures are hidden.
    assert.match(module, /const KEPT = "img\[src\]";/);
    assert.match(dress, /const kept = hidden \? Array\.from\(root\.querySelectorAll\(KEPT\)\) : \[\];/);
    assert.match(dress, /const wanted = new Set\(captionActs\(kept\.map\(captionOver\)\)\.keys\(\)\);/);
    assert.match(dress, /if \(caption !== null && wanted\.has\(caption\)\) wanted\.delete\(caption\);\s*else old\.remove\(\);/, "an act that stands right is taken out and put back");
    assert.match(dress, /const caption = old\.closest\("figcaption"\);/, "an act put inside a caption's paragraph is not found again, and a second one joins it");
    assert.match(dress, /for \(const caption of wanted\) headOf\(caption\)\.prepend\(act\(\)\);/, "the act stands after the caption's words, or outside its first line");
    assert.match(bodyOf(module, "captionOver"), /return picture\.closest\("figure"\)\?\.querySelector\("figcaption"\) \?\? null;/);
  });

  it("stands in the caption's first line of words, wherever in the caption that line is laid out", async () => {
    // A caption's words often stand in a paragraph of their own inside it;
    // the act put before that paragraph was a line by itself over the words
    // (Michał's screenshot of a real article, 2026-11-30).
    const module = await source("src/reader/caption-acts.js");
    const head = bodyOf(module, "headOf");
    assert.match(head, /const first = firstLaidOut\(box\);\s*if \(first === null \|\| first\.display === null\) return box;/, "a caption that begins with words is walked into");
    assert.match(head, /if \(first\.display\.startsWith\("inline"\) \|\| first\.display === "contents"\) return box;/, "the act is put inside a word's own element");
    assert.match(head, /if \(first\.node\.matches\(NOT_A_LINE\)\) return box;\s*box = first\.node;/);
    assert.match(module, /const NOT_A_LINE = "a, button, summary, ul, ol, dl, table, pre";/);
    const first = bodyOf(module, "firstLaidOut");
    // Space between tags is no line, a box not shown is no box, and an act
    // already standing there is not what the caption begins with.
    assert.match(first, /if \(node\.data\.trim\(\)\.length > 0\) return \{ node, display: null \};/);
    assert.match(first, /node instanceof Element && !node\.classList\.contains\(CAPTION_ACT\)/);
    assert.match(first, /if \(display !== "none"\) return \{ node, display \};/);
    assert.match(bodyOf(module, "captionActPicture"), /const caption = pressed === null \? null : pressed\.closest\("figcaption"\);/, "an act inside a caption's paragraph shows nothing");
  });

  it("is a button with a name and a drawn glyph, and no text of its own", async () => {
    const module = await source("src/reader/caption-acts.js");
    const act = bodyOf(module, "act");
    assert.match(act, /button\.type = "button";\s*button\.className = CAPTION_ACT;/);
    assert.match(act, /const label = t\("reader_caption_picture"\);\s*button\.title = label;\s*button\.setAttribute\("aria-label", label\);/);
    // A text node in it would move every highlight and reading position
    // counted in the caption's prose.
    assert.doesNotMatch(act, /textContent|createTextNode|innerHTML|append\("/);
    assert.match(bodyOf(module, "glyph"), /svg\.setAttribute\("aria-hidden", "true"\);/);
    assert.match(module, /export const CAPTION_ACT = "caption-act";/);
  });

  it("is dressed with the pictures row, and its press shows its own picture", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(
      bodyOf(reader, "refreshPicturesRow"),
      /picturesRowOf = \{ target, row \};[\s\S]*?const standing = effectivePictures\(settings\.reader\);[\s\S]*?if \(contentElement !== null\) dressCaptions\(contentElement, standing === "hidden"\);/,
    );
    assert.match(reader, /contentElement\?\.addEventListener\("click", onCaptionPress\);/);
    const press = bodyOf(reader, "onCaptionPress");
    assert.match(press, /const picture = captionActPicture\(event\.target\);\s*if \(picture === null\) return;/);
    // With the pen in the hand the press is the marker's, as on a small picture.
    assert.match(press, /if \(event\.detail === 0 \? markerOn : pressWithPen\) return;\s*void openGallery\(picture\);/);
    const picture = bodyOf(await source("src/reader/caption-acts.js"), "captionActPicture");
    assert.match(picture, /if \(picture instanceof HTMLImageElement && captionOver\(picture\) === caption\) return picture;/, "the act shows a picture another caption stands under");
    // A button never turns the page it stands on - by the tap or by the swipe.
    assert.match(reader, /const TURN_STOPS =\s*"button, /);
  });

  it("is a finger-sized target that takes no room from the text, down the page or along the line", async () => {
    const css = bare(await source("src/reader/reader.css"));
    const act = css.match(/#content figcaption \.caption-act \{([^}]*)\}/)?.[1] ?? "";
    assert.match(act, /width: 44px;\s*height: 44px;/);
    // One line tall to the line it stands in: read by pages, a taller first
    // line of a caption moves every line under it.
    assert.match(act, /margin-block: calc\(\(1lh - 44px\) \/ 2\);/, "the caption's first line is taller than its others");
    assert.match(act, /vertical-align: top;/);
    assert.match(act, /font: inherit;/, "the line the margin counts in is the button's, not the caption's");
    // The glyph flush with the column's edge, 0.45em before the first word.
    assert.match(act, /margin-inline: calc\(\(1\.15em - 44px\) \/ 2\) calc\(\(1\.15em - 44px\) \/ 2 \+ 0\.45em\);/);
    assert.match(css, /\.reader-icon \{\s*width: 1\.15em;\s*height: 1\.15em;/, "the glyph is not the width the margins count on");
    assert.match(act, /border-color: transparent;[\s\S]*color: inherit;/, "the act is louder than the caption it stands in");
    assert.match(css, /#content figcaption \.caption-act:hover,\s*#content figcaption \.caption-act:focus-visible \{\s*border-color: var\(--ui-outline\);/);
  });

  it("is promised in the user guide", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /A caption of a hidden picture has a small picture icon in front of it: press the icon to see that picture over the whole window\./);
  });
});
