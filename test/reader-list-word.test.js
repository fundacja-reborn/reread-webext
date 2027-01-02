import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { DEFAULTS, withDefaults } from "../src/lib/config.js";
import { bodyOf } from "./openings.js";

/**
 * The word about the reading list (D335): said once, over the list, to a
 * profile that had the list before its order changed (D330) and before
 * documents had tags (D331). The setting `libraryWordSaid` says whether it
 * is owed; closing it is the answer. A profile that starts with a version
 * that has the setting is answered for at install - nothing changed under
 * it. The rule of the setting is tested by value; the wiring in the reader
 * page and in the background is read off the source, in the manner of
 * `reader-pictures-notice.test.js`.
 */

const ROOT = new URL("../", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

const LOCALES = ["en", "pl", "de", "fr", "es", "uk"];

describe("the word about the reading list (D335) - the setting", () => {
  it("is owed by default, and by a profile from before the field", () => {
    assert.equal(DEFAULTS.libraryWordSaid, false);
    assert.equal(withDefaults(undefined).libraryWordSaid, false);
    assert.equal(withDefaults({ sourceLang: "en", librarySort: "title" }).libraryWordSaid, false);
  });

  it("is said only by `true`: anything else is a profile that was not told", () => {
    assert.equal(withDefaults({ libraryWordSaid: true }).libraryWordSaid, true);
    for (const libraryWordSaid of [false, "true", 1, null, {}, []]) {
      assert.equal(withDefaults({ libraryWordSaid }).libraryWordSaid, false);
    }
  });

  it("is answered for at install, and left alone by an update", async () => {
    const background = await source("src/background/index.js");
    assert.match(
      background,
      /webext\(\)\.runtime\.onInstalled\.addListener\(\(details\) => \{\s*(?:\/\/[^\n]*\s*)*if \(details\?\.reason === "install"\) \{\s*void writeConfig\(\{ libraryWordSaid: true, cloudWordSaid: true \}\)\.catch\(\(\) => \{/,
    );
    // The one write of the field outside the reader's page.
    assert.equal(background.split("libraryWordSaid").length - 1, 1);
  });
});

describe("the word about the reading list (D335) - when it is said", () => {
  it("is said over the list while the setting says it is owed, never before the stored settings are in", async () => {
    const offer = bodyOf(await source("src/reader/reader.js"), "offerListWord");
    assert.match(offer, /if \(!settingsAdopted \|\| settings\.libraryWordSaid\) return;/, "the word is said over defaults, or after its answer");
    assert.match(
      offer,
      /if \(document\.body\.dataset\["view"\] !== "list" \|\| !notice\.hidden\) return;/,
      "the word is said over a text, or over another sentence",
    );
  });

  it("needs a list with an order to speak of: two documents or more", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(bodyOf(reader, "offerListWord"), /if \(listDocuments < 2\) return;/);
    // Counted over the whole list, both tabs and whatever the filter shows.
    assert.match(bodyOf(reader, "refreshLibrary"), /listDocuments = entries\.length;\s*offerListWord\(\);/);
  });

  it("has no button, and takes the notice as its own", async () => {
    const offer = bodyOf(await source("src/reader/reader.js"), "offerListWord");
    assert.match(offer, /noticeText\.textContent = t\("reader_list_notice"\);\s*offerMarkRemoval\(null\);\s*noticeOffer = "list";\s*listWordSaid = true;\s*notice\.hidden = false;/);
    assert.doesNotMatch(offer, /noticeAct/);
  });

  it("is said when the stored settings arrive after the list, and leaves when another tab closed it", async () => {
    const adopt = bodyOf(await source("src/reader/reader.js"), "adoptConfig");
    assert.match(adopt, /if \(noticeOffer === "list" && config\.libraryWordSaid\) hideNotice\(\);\s*else offerListWord\(\);/);
    assert.ok(adopt.indexOf("settingsAdopted = true;") < adopt.indexOf("else offerListWord();"), "the word is asked for before the settings count as arrived");
  });

  it("leaves with the list and comes back with it", async () => {
    const enter = bodyOf(await source("src/reader/reader.js"), "enterView");
    assert.match(enter, /if \(\(noticeOffer === "list" \|\| noticeOffer === "cloud"\) && room !== "list"\) hideNotice\(\);/);
  });
});

describe("the word about the reading list (D335) - its answer", () => {
  it("takes a close as the answer, and stores it", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(reader, /else if \(answered === "pictures"\) void answerPictures\(\);\s*else if \(answered === "list"\) void answerListWord\(\);/);
    const answer = bodyOf(reader, "answerListWord");
    assert.match(answer, /adoptConfig\(await writeConfig\(\{ libraryWordSaid: true \}\)\);/);
    // A write that fails leaves the word owed.
    assert.match(answer, /\} catch \{/);
  });

  it("is given up to any other sentence, with its offer", async () => {
    const reader = await source("src/reader/reader.js");
    assert.match(bodyOf(reader, "showNotice"), /noticeOffer = null;/, "a sentence about a failed write would store the answer on its close");
    assert.match(reader, /@type \{"layout" \| "place" \| "pictures" \| "pair" \| "pair-back" \| "install" \| "pages" \| "list" \| "cloud" \| "came" \| "deletions" \| null\}/);
  });
});

describe("the word about the reading list (D335) - its words", () => {
  it("is one plain sentence a catalogue, with nothing to fill in", async () => {
    for (const locale of LOCALES) {
      const catalogue = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      const entry = catalogue["reader_list_notice"];
      const word = String(entry?.message ?? "");
      assert.ok(word.length > 60, `${locale} has no reader_list_notice`);
      assert.equal(entry.placeholders, undefined, `${locale}: the word takes something to fill in`);
      assert.doesNotMatch(word, /\$[A-Z_]+\$/, `${locale}: the word has a placeholder`);
      assert.ok(!word.includes(String.fromCodePoint(0x2014)), `${locale}: the word has a long dash`);
    }
  });

  it("is promised in the user guide: who is told, what, and what closing does", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(
      guide,
      /If you used the reading list before it had this order, a note over the list says once what stands first now, where the order is changed and where tags are added; closing the note means it is not shown again\./,
    );
  });
});
