import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { SAMPLE_CHARS, sample } from "../src/lib/detect.js";
import { pairForLanguage, pairRowStands, sampleOf, worthHearing } from "../src/lib/reader/pair-offer.js";

/**
 * @param {string} from
 * @param {string} to
 */
const choice = (from, to) => ({ pair: `${from}${to}`, from, to });

const enpl = choice("en", "pl");
const plen = choice("pl", "en");
const deen = choice("de", "en");
const depl = choice("de", "pl");
const pl = { from: "en", to: "pl" };

describe("pairRowStands", () => {
  it("stands with two pairs to choose from, and not with one or none", () => {
    assert.equal(pairRowStands(pl, []), false);
    assert.equal(pairRowStands(pl, [enpl]), false);
    assert.equal(pairRowStands(pl, [enpl, plen]), true);
  });

  it("does not stand while no pair is chosen: the select would show the first pair as the chosen one", () => {
    assert.equal(pairRowStands(null, [enpl, plen]), false);
  });
});

describe("pairForLanguage", () => {
  it("offers the pair that translates from the text's language", () => {
    assert.deepEqual(pairForLanguage(pl, "pl", [enpl, plen]), plen);
    assert.deepEqual(pairForLanguage({ from: "pl", to: "en" }, "en", [enpl, plen]), enpl);
  });

  it("offers nothing for a text in the pair's own language, whatever the tag's region", () => {
    assert.equal(pairForLanguage(pl, "en", [enpl, plen]), null);
    assert.equal(pairForLanguage(pl, "en-US", [enpl, plen]), null);
    assert.equal(pairForLanguage(pl, "EN_gb", [enpl, plen]), null);
  });

  it("reads a tag by its primary language", () => {
    assert.deepEqual(pairForLanguage(pl, "pl-PL", [enpl, plen]), plen);
    assert.deepEqual(pairForLanguage(pl, "de_AT", [deen]), deen);
  });

  it("offers nothing without a pair, without a language, or without a pair from that language", () => {
    assert.equal(pairForLanguage(null, "pl", [enpl, plen]), null);
    assert.equal(pairForLanguage(pl, "", [enpl, plen]), null);
    assert.equal(pairForLanguage(pl, "fr", [enpl, plen, deen]), null);
    assert.equal(pairForLanguage(pl, "pl", []), null);
    // A pair that translates INTO the language is no pair for reading it.
    assert.equal(pairForLanguage(pl, "pl", [enpl, depl]), null);
  });

  it("puts first the pair into the language the chosen pair translates into, then the chosen pair turned around", () => {
    // A German text under English to Polish: German to Polish, whatever the order.
    assert.deepEqual(pairForLanguage(pl, "de", [deen, depl]), depl);
    assert.deepEqual(pairForLanguage(pl, "de", [depl, deen]), depl);
    // A text in the reader's own language has no pair into it: the chosen pair turned around.
    const plde = choice("pl", "de");
    assert.deepEqual(pairForLanguage(pl, "pl", [plde, plen]), plen);
    assert.deepEqual(pairForLanguage({ from: "en", to: "de" }, "de", [depl, deen]), deen);
    // Without a pair into the own language, the one into the language being read.
    assert.deepEqual(pairForLanguage(pl, "de", [choice("de", "fr"), deen]), deen);
  });

  it("takes any other pair from the language in the order given", () => {
    const defr = choice("de", "fr");
    const dees = choice("de", "es");
    assert.deepEqual(pairForLanguage(pl, "de", [defr, dees]), defr);
    assert.deepEqual(pairForLanguage(pl, "de", [dees, defr]), dees);
  });

  it("takes a dictionary of the language in itself only when nothing else reads it", () => {
    const plpl = choice("pl", "pl");
    assert.deepEqual(pairForLanguage(pl, "pl", [plpl, plen]), plen);
    assert.deepEqual(pairForLanguage(pl, "pl", [plpl, choice("pl", "de")]), choice("pl", "de"));
    assert.deepEqual(pairForLanguage(pl, "pl", [enpl, plpl]), plpl);
  });
});

describe("sampleOf", () => {
  const long = "To jest pierwszy akapit zwykłej prozy, dość długi, żeby dało się po nim poznać język całego tekstu.";

  it("is the first paragraph of running prose, and nothing after it", () => {
    assert.equal(sampleOf(["Jan Kowalski", "11 grudnia 2026", long, "Drugi długi akapit, którego wykrywacz nie dostaje, bo jeden wystarcza do rozpoznania języka."]), long);
  });

  it("squeezes white space and skips empty paragraphs", () => {
    assert.equal(sampleOf(["  ", `  ${long.replace(/ /g, "\n  ")}  `]), long);
  });

  it("is the beginning of a text that has short lines only", () => {
    assert.equal(sampleOf(["Wers pierwszy", "", "wers drugi", "wers trzeci"]), "Wers pierwszy wers drugi wers trzeci");
  });

  it("is empty for a text with nothing to read", () => {
    assert.equal(sampleOf([]), "");
    assert.equal(sampleOf(["", "   "]), "");
  });

  it("reaches the detector cut to the characters PRIVACY.md promises", () => {
    const handed = sample(sampleOf([long.repeat(12)]));
    assert.equal(handed.length, SAMPLE_CHARS);
    assert.equal(SAMPLE_CHARS, 400);
  });
});

describe("worthHearing", () => {
  it("asks only about a text that declares nothing", () => {
    assert.equal(worthHearing(pl, "", [enpl, plen]), true);
    assert.equal(worthHearing(pl, "pl", [enpl, plen]), false);
    assert.equal(worthHearing(pl, "en-US", [enpl, plen]), false);
  });

  it("does not ask without a pair, or where no answer could become an offer", () => {
    assert.equal(worthHearing(null, "", [enpl, plen]), false);
    assert.equal(worthHearing(pl, "", []), false);
    assert.equal(worthHearing(pl, "", [enpl]), false);
    // Every pair here reads English: whatever the text is in, nothing else can be offered.
    assert.equal(worthHearing(pl, "", [enpl, choice("en", "de")]), false);
    assert.equal(worthHearing(pl, "", [enpl, deen]), true);
  });
});

/**
 * The text of a function in a source file, from its name to the next
 * top-level declaration.
 *
 * @param {string} source
 * @param {string} name
 */
function bodyOf(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} is not in the file`);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start, end);
}

describe("the pair in the reader (D324)", () => {
  it("lists the popup's own choices: the models, and under the trim the ready dictionaries' pairs", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const offered = bodyOf(script, "pairsOffered");
    assert.match(offered, /const installed = await listModels\(\)\.catch\(\(\) => \[\]\);/);
    assert.match(offered, /if \(config\.translationOff\) \{/);
    assert.match(offered, /\.filter\(\(dictionary\) => dictionary\.ready\)/);
    assert.match(offered, /return pairChoices\(config, installed, dictionaries\);/);
  });

  it("writes both halves of the pair in one write, and only a pair it offered", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const choose = bodyOf(script, "choosePair");
    assert.match(choose, /const choice = pairsKnown\.find\(\(one\) => one\.pair === pair\);\n\s+if \(choice === undefined\) return;/);
    assert.match(choose, /void writeConfig\(\{ sourceLang: choice\.from, targetLang: choice\.to \}\)\.then\(adoptConfig\);/);
    // Both doors go through it. One more write of the pair stands on this
    // page since D326 - the pair a fetched model brings where none was chosen
    // (`test/reader-pair-install.test.js`) - and nothing else writes it.
    assert.match(script, /bookNoteSwitch\?\.addEventListener\("click", \(\) => choosePair\(bookNoteSwitch\.dataset\["pair"\] \?\? ""\)\);/);
    assert.match(script, /pairChoice\?\.addEventListener\("change", \(\) => choosePair\(pairChoice\.value\)\);/);
    assert.equal(script.match(/sourceLang: /g)?.length, 2);
    assert.match(
      bodyOf(script, "fetchPair"),
      /if \(chosenPair\(settings\) === null\) \{\n\s+adoptConfig\(await writeConfig\(\{ sourceLang: offer\.from, targetLang: offer\.to \}\)\);/,
    );
  });

  it("shows the row only with something to choose, and never paints an older read over a newer one", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const render = bodyOf(script, "renderPairChoice");
    assert.match(render, /const asked = \+\+pairsAsked;/);
    assert.match(render, /if \(asked !== pairsAsked\) return;/);
    assert.match(render, /pairSetting\.hidden = !pairRowStands\(chosenPair\(config\), choices\);/);
    assert.match(render, /option\.selected = choice\.from === config\.sourceLang && choice\.to === config\.targetLang;/);
    // The word and the book's line are said again from what was just read.
    assert.match(render, /offerPairWord\(\);\n\s+showBookNote\(notedBook\);/);
  });

  it("follows the pair wherever it was chosen, and reads the stores again when the Aa panel opens", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const adopt = bodyOf(script, "adoptConfig");
    assert.match(adopt, /offerPairWord\(\);\n\s+showBookNote\(notedBook\);\n\s+void renderPairChoice\(\);/);
    assert.match(bodyOf(script, "setPanel"), /if \(open && panel === displayPanel\) void renderPairChoice\(\);/);
  });

  it("offers the book's pair in the book's line only while the line is said, by the pair's name", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    assert.match(bodyOf(script, "showBookNote"), /offerBookPair\(mismatch \? declared : ""\);/);
    const offer = bodyOf(script, "offerBookPair");
    assert.match(offer, /const offered = pairForLanguage\(chosenPair\(settings\), declared, pairsKnown\);/);
    assert.match(offer, /bookNoteSwitch\.hidden = offered === null;/);
    assert.match(offer, /t\("reader_pair_switch", pairLabel\(offered\.from, offered\.to\)\)/);
  });

  it("offers the pair in the notice under the bar as a text stands up, wherever the reading stands", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    // Asked as the text stands up, by the name of the text itself: `shown` still names the one that left.
    assert.match(bodyOf(script, "renderArticle"), /offerScrollLayout\(\);[\s\S]*?pairWordText = piece\.url;\n\s+offerPairWord\(\);/);
    const word = bodyOf(script, "offerPairWord");
    // Never over another sentence, the word about pictures excepted.
    assert.match(word, /if \(!notice\.hidden && !standing && noticeOffer !== "pictures"\) return;/);
    // From what the text declares, among the pairs this device has, and not over a text it was closed on.
    assert.match(word, /pairWordClosed\.has\(pairWordText\)/);
    assert.match(word, /const language = asked \? pairWordLanguage\(\) : "";/);
    assert.match(word, /const offered = asked \? pairForLanguage\(pair, language, pairsKnown\) : null;/);
    // A word that no longer holds leaves; nothing else is taken down.
    assert.match(word, /if \(offered === null \|\| pair === null\) \{\n\s+if \(standing\) hideNotice\(\);\n\s+return;/);
    assert.match(word, /t\("reader_pair_notice", \[/);
    assert.match(word, /noticeOffer = "pair";/);
    assert.match(word, /noticeAct\.dataset\["pair"\] = offered\.pair;/);
    assert.match(word, /t\("reader_pair_switch", pairLabel\(offered\.from, offered\.to\)\)/);
  });

  it("takes a text at its word, and asks the detector only about one that declares nothing", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const language = bodyOf(script, "pairWordLanguage");
    // The declaration first; then what was heard; the detector only where an offer could follow.
    assert.match(language, /if \(declared !== ""\) return declared;\n\s+const heard = pairWordHeard\.get\(pairWordText\);\n\s+if \(heard !== undefined\) return heard;/);
    assert.match(language, /if \(worthHearing\(chosenPair\(settings\), declared, pairsKnown\)\) void hearText\(pairWordText\);/);
    // The asking itself is a function of its own since D326, which asks from
    // one more place (the offer to fetch a pair); the word about the pair is
    // said again from the answer as before.
    assert.match(bodyOf(script, "hearText"), /const heard = await hearLanguage\(text\);\n\s+if \(heard !== "" && pairWordText === text\) offerPairWord\(\);/);
    const hear = bodyOf(script, "hearLanguage");
    // Asked once per text: the name is taken before the answer is awaited.
    assert.ok(hear.indexOf('pairWordHeard.set(text, "");') < hear.indexOf("await detectLanguage("));
    // One paragraph, through the module that cuts what the detector gets.
    assert.match(hear, /const sample = sampleOf\(paragraphs\.length > 0 \? paragraphs : \[article\.textContent \?\? ""\]\);/);
    assert.match(hear, /const heard = textLanguage\(await detectLanguage\(sample\)\);/);
    // Never for a text whose word was closed, a page without settings or a pair: the word asks first.
    const word = bodyOf(script, "offerPairWord");
    assert.ok(word.indexOf("!pairWordClosed.has(pairWordText)") < word.indexOf("pairWordLanguage()"));
    // The detector is reached through the one module that samples.
    assert.equal(script.match(/detectLanguage\(/g)?.length, 1);
  });

  it("is promised in the privacy policy: what the detector is handed in the reader, and when", async () => {
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /In the reader it is also handed one paragraph of an opened book or article, cut to the same 400\s+characters: the first paragraph of at least 80 characters/);
    assert.match(privacy, /only when the text declares no language, a language pair is chosen\s+and the device has a pair that translates from another language/);
    assert.match(privacy, /once per text for as long as the reader page stays open\. The answer is\s+used to show the offer of another pair and is not stored\./);
    const offer = await readFile(new URL("../src/lib/reader/pair-offer.js", import.meta.url), "utf8");
    assert.match(offer, /const TELLING_CHARS = 80;/);
  });

  it("switches on the notice's press, and stays closed over the text it was closed on", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    assert.match(
      script,
      /if \(noticeOffer === "pair"\) \{\n\s+const pair = noticeAct\.dataset\["pair"\] \?\? "";\n\s+hideNotice\(\);\n\s+choosePair\(pair\);\n\s+return;/,
    );
    assert.match(script, /if \(answered === "pair"\) pairWordClosed\.add\(pairWordText\);\n\s+hideNotice\(\);/);
    // Nothing about the closing is stored: the set lives with the page.
    assert.match(script, /const pairWordClosed = new Set\(\);/);
  });

  it("keeps the book's line back while the word stands, and brings it back when the word goes", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    assert.match(bodyOf(script, "showBookNote"), /bookNote\.hidden = !mismatch \|\| noticeOffer === "pair";/);
    for (const name of ["showNotice", "hideNotice"]) {
      const body = bodyOf(script, name);
      assert.match(body, /const pairWord = noticeOffer === "pair";\n\s+noticeOffer = null;/, name);
      assert.match(body, /if \(pairWord\) showBookNote\(notedBook\);/, name);
    }
  });

  it("stands in the markup as a row of the Aa panel above the underline, hidden until there is a choice", async () => {
    const page = await readFile(new URL("../src/reader/reader.html", import.meta.url), "utf8");
    // No scope: a row over a document, and on no other view of the page.
    const row = page.indexOf('<div class="reader-setting" id="pair-setting" hidden>');
    const underline = page.indexOf('<div class="reader-setting" id="underline-setting" data-scope="quotes">');
    assert.ok(row !== -1 && underline > row);
    assert.match(page, /<label class="reader-setting-name" for="pair-choice" data-i18n="language_pair">Language pair<\/label>/);
    assert.match(page, /<select id="pair-choice"><\/select>/);
    // The line's link comes before the way to the settings, and says nothing until the script names a pair.
    assert.match(
      page,
      /<button type="button" id="book-note-switch" hidden><\/button>\n\s+<button type="button" id="book-note-settings" data-i18n="settings">Settings<\/button>/,
    );
  });

  it("is promised in the user guide", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(
      guide,
      /\*\*Language pair\*\*: the pair the bubble translates with and saves phrases under\. It is the same setting as in the toolbar popup and on the settings page/,
    );
    assert.match(guide, /it is shown only when a pair is chosen and there is more than one to choose from\./);
    assert.match(
      guide,
      /a note under the reader's bar says both and offers that pair by name: one press switches to it\. The note is shown wherever in the text the reading stands, not only at its beginning\. Nothing is switched without that press\./,
    );
    assert.match(guide, /the note is not shown over that text again until the reader page is loaded anew\./);
    assert.match(guide, /For a text that declares none \(a Markdown file, for example\) the browser's own language detector reads one paragraph of it, on the device/);
  });
});
