import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { bodyOf } from "./openings.js";

/**
 * The word about pictures (D321): said once over a text that shows pictures
 * of its own, while nobody has chosen in the Pictures row of the Aa panel.
 * The rule itself - null is nobody's choice, and large is what stands then
 * - has its tests in `config.test.js`; this reads the wiring in the reader
 * page, in the manner of `reader-pages-default.test.js`, which does the
 * same for the word about pages. What a smoke test sees one screen of at a
 * time: that the word is owed exactly as long as the setting says nobody
 * chose, that it never follows the word about pages over the same text,
 * that it stands before an opening lands on the reading position, and that
 * either answer is stored the way the Aa panel stores a choice.
 */

const ROOT = new URL("../", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

const LOCALES = ["en", "pl", "de", "fr", "es", "uk"];

describe("the word about pictures (D321) - when it is owed", () => {
  it("is owed while the setting says nobody chose, once the question about pages has its answer", async () => {
    const offer = bodyOf(await source("src/reader/reader.js"), "offerPicturesWord");
    assert.match(
      offer,
      /if \(!settingsAdopted \|\| settings\.reader\.pictures !== null \|\| settings\.reader\.layout === null\) return;/,
      "the word is said over defaults, after an answer, or beside the question about pages",
    );
    assert.match(
      offer,
      /if \(wordSaid \|\| article === null \|\| article\.hidden \|\| !notice\.hidden\) return;/,
      "the word is said twice over a text, over the list, or over another sentence",
    );
  });

  it("is said only over a document the menu offers the look through its pictures for, with the count that row wears", async () => {
    const reader = await source("src/reader/reader.js");
    const offer = bodyOf(reader, "offerPicturesWord");
    assert.match(
      offer,
      /if \(picturesRowOf === null \|\| picturesRowOf\.target !== shown \|\| picturesLooked === 0\) return;/,
      "the word names a menu row that is not there, or counts another document's pictures",
    );
    assert.match(offer, /noticeText\.textContent = t\("reader_pictures_notice", picturesLooked\.toLocaleString\(\)\);/);
    // The count is the row's own, kept as the row is drawn - and nothing of
    // the document drawn before it.
    const row = bodyOf(reader, "refreshPicturesRow");
    assert.match(row, /^\{\s*picturesRowOf = \{ target, row \};\s*picturesLooked = 0;/, "the count of the document before outlives it");
    assert.match(
      row,
      /navGallery\.hidden = looked === 0;\s*navGallery\.textContent = t\("reader_gallery", looked\.toLocaleString\(\)\);\s*(?:\/\/[^\n]*\n\s*)*picturesLooked = looked;/,
      "the sentence and the menu's row may name two different counts",
    );
  });

  it("has no button - only its close", async () => {
    const offer = bodyOf(await source("src/reader/reader.js"), "offerPicturesWord");
    assert.match(offer, /offerMarkRemoval\(null\);\s*noticeOffer = "pictures";\s*wordSaid = true;\s*notice\.hidden = false;/);
    assert.doesNotMatch(offer, /noticeAct\.(hidden = false|textContent)/, "the word wears a button");
  });

  it("keeps no record of its own: the stored setting is read by the word and by its leaving, and nowhere else", async () => {
    const reader = await source("src/reader/reader.js");
    // Every other reader asks for the way in force (`effectivePictures`): a
    // stored null read as a name would be pictures dressed by no rule.
    assert.equal((reader.match(/reader\.pictures\b/g) ?? []).length, 2, "somebody reads the stored setting besides the word about pictures");
    assert.doesNotMatch(reader, /picturesNoticeSeen|noticeSeen|wordSeen/, "a second record stands beside the setting");
    for (const path of ["src/lib/config.js", "src/lib/store/settings-file.js"]) {
      assert.doesNotMatch(await source(path), /noticeSeen|picturesNotice/, `${path} keeps a record of the word`);
    }
  });
});

describe("the word about pictures (D321) - when it is said", () => {
  it("is said as the document's rows are drawn, which an opening does before it lands on the reading position", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(
      bodyOf(reader, "refreshActions"),
      /refreshPicturesRow\(target, row\);\s*(?:\/\/[^\n]*\n\s*)*offerPicturesWord\(\);/,
      "the rows are drawn without the word they owe",
    );
    // The notice is part of the chrome the landing measures: a word that
    // stood up after the landing would move the restored line by its height.
    for (const opener of ["openSaved", "openBook"]) {
      const body = bodyOf(reader, opener);
      const drawn = body.indexOf("await refreshActions();");
      const landed = body.indexOf("restorePosition(position");
      assert.ok(drawn !== -1 && landed > drawn, `${opener} lands before the document's rows are drawn`);
    }
  });

  it("is said at most once a text, and never after the word about pages over the same text", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(bodyOf(reader, "renderArticle"), /wordSaid = false;\s*hideNotice\(\);/, "a text that stands up inherits the last one's word");
    assert.match(bodyOf(reader, "offerScrollLayout"), /wordSaid = true;\s*notice\.hidden = false;/, "the word about pages leaves room for a second word");
    // Nothing else clears it: a word a failed write took the place of waits
    // for the next text instead of coming back in the middle of this one.
    assert.equal((reader.match(/wordSaid = false;/g) ?? []).length, 2, "the one word a text is cleared somewhere besides its declaration and a text standing up");
  });

  it("is said when the stored settings arrive after the rows were drawn, and leaves when a choice does", async () => {
    const adopt = bodyOf(await source("src/reader/reader.js"), "adoptConfig");
    assert.match(
      adopt,
      /settingsAdopted = true;[\s\S]*?if \(noticeOffer === "pictures" && config\.reader\.pictures !== null\) hideNotice\(\);\s*else offerPicturesWord\(\);/,
      "the word outlives its answer, or is never said over a text that stood up before the settings",
    );
    // After the word about pages has had its turn in the same adoption.
    assert.ok(adopt.indexOf("else offerScrollLayout();") < adopt.indexOf("else offerPicturesWord();"));
  });
});

describe("the word about pictures (D321) - its answers", () => {
  it("takes a close as the pictures staying as they stand, stored the way the Aa panel stores a choice", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(
      reader,
      /noticeClose\?\.addEventListener\("click", \(\) => \{\s*const answered = noticeOffer;\s*(?:\/\/[^\n]*\s*)*if \(answered === "pair"\) declinePair\(\);\s*hideNotice\(\);\s*if \(answered === "layout"\) void answerLayout\("paged"\);\s*else if \(answered === "pictures"\) void answerPictures\(\);\s*else if \(answered === "list"\) void answerListWord\(\);\s*else if \(answered === "cloud"\) void answerCloudWord\(\);\s*\}\);/,
    );
    assert.match(
      bodyOf(reader, "answerPictures"),
      /adoptConfig\(await writeConfig\(\{ reader: \{ pictures: effectivePictures\(settings\.reader\) \} \}\)\);/,
      "a close stores something other than what stands on the screen",
    );
    // A press on the row is the other answer, through the row's own road.
    assert.match(bodyOf(reader, "onDisplayPress"), /else if \(isPictures\(pictures\)\) patch = \{ pictures \};/);
  });

  it("is given up to any other sentence, with its offer", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(bodyOf(reader, "showNotice"), /noticeOffer = null;/, "a sentence about a failed write would store a choice on its close");
    assert.match(bodyOf(reader, "hideNotice"), /noticeOffer = null;/);
  });
});

describe("the word about pictures (D321) - its words", () => {
  it("names the Aa panel's row and the menu's row the way each catalogue does, with one number to fill in", async () => {
    for (const locale of LOCALES) {
      const catalogue = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      const entry = catalogue["reader_pictures_notice"];
      const word = String(entry?.message ?? "");
      assert.ok(word.length > 0, `${locale} has no reader_pictures_notice`);
      assert.ok(word.includes("Aa"), `${locale}: the word does not name the Aa panel`);
      const row = String(catalogue["reader_pictures"]?.message ?? "");
      assert.ok(row.length > 0 && word.includes(row), `${locale}: the word does not say "${row}"`);
      // The menu's row whole, placeholder and all: what the reader is sent
      // to look for is what stands there.
      const gallery = String(catalogue["reader_gallery"]?.message ?? "");
      assert.ok(gallery.includes("$COUNT$") && word.includes(gallery), `${locale}: the word does not say "${gallery}"`);
      assert.deepEqual(Object.keys(entry.placeholders ?? {}), ["count"], `${locale}: the word takes something other than the count`);
      assert.equal((word.match(/\$[A-Z_]+\$/g) ?? []).join(), "$COUNT$", `${locale}: the count is said twice, or something else is filled in`);
    }
  });

  it("is promised in the user guide: when the note is shown, what it says and what closing it does", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(
      guide,
      /While you have not chosen anything in the \*\*Pictures\*\* row, a text that shows pictures opens with a note at the top: it says that the pictures can be made small or hidden in the Aa panel, and that \*\*Pictures \(9\)\*\* in the menu shows them one at a time\./,
    );
    assert.match(guide, /The note is shown until you close it or choose in the \*\*Pictures\*\* row; closing it keeps the pictures as they are\./);
    assert.match(guide, /It is never shown over the same text as the note about pages\./);
  });
});
