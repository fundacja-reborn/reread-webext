import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { DEFAULTS } from "../src/lib/config.js";
import { pagesChanged, pagesWordStands } from "../src/lib/reader/pages-word.js";

/**
 * The word about ordinary pages (D329): the rule that says when it is owed,
 * tested where it lives, and the wiring in the reader page around it - what
 * a smoke test sees one screen of at a time.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

/**
 * The body of one top-level function.
 *
 * @param {string} script
 * @param {string} name
 */
function bodyOf(script, name) {
  const at = script.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
  assert.notEqual(at, -1, `no function ${name}`);
  return script.slice(at, script.indexOf("\n}\n", at));
}

/** @param {Partial<import("../src/lib/config.js").Config>} [patch] */
const settings = (patch = {}) => ({ ...DEFAULTS, ...patch });
const paired = { sourceLang: "en", targetLang: "pl" };

describe("when the word about ordinary pages is owed (D329)", () => {
  it("is owed by the first pair on a desktop, while nobody has set the switch", () => {
    for (const os of ["mac", "win", "linux", "cros", "openbsd"]) {
      assert.equal(pagesChanged(settings(), settings(paired), os), true, os);
    }
  });

  it("is not owed where the pages did not change", () => {
    // A pair was there before: the pages work as they did.
    assert.equal(pagesChanged(settings(paired), settings(paired), "mac"), false);
    assert.equal(pagesChanged(settings(paired), settings({ sourceLang: "de", targetLang: "en" }), "mac"), false);
    // No pair yet, or the pair taken away.
    assert.equal(pagesChanged(settings(), settings(), "mac"), false);
    assert.equal(pagesChanged(settings(paired), settings(), "mac"), false);
    // A phone or a tablet keeps the two buttons by default.
    for (const os of ["android", "ios", "ipados"]) {
      assert.equal(pagesChanged(settings(), settings(paired), os), false, os);
    }
    // A platform nobody knows is not guessed at.
    assert.equal(pagesChanged(settings(), settings(paired), ""), false);
  });

  it("is not owed to somebody who set the switch by hand, either way", () => {
    assert.equal(pagesChanged(settings(), settings({ ...paired, readerOnly: true }), "mac"), false);
    assert.equal(pagesChanged(settings(), settings({ ...paired, readerOnly: false }), "mac"), false);
    // On a phone a switch set to off is a choice too: the pages translate, by hand.
    assert.equal(pagesChanged(settings(), settings({ ...paired, readerOnly: false }), "android"), false);
  });

  it("is not owed where selecting text on a page shows nothing at all", () => {
    assert.equal(pagesChanged(settings(), settings({ ...paired, translationOff: true, bubbleOff: true }), "mac"), false);
    // With translation off and a pair, the page still reads with the dictionaries (D162).
    assert.equal(pagesChanged(settings(), settings({ ...paired, translationOff: true }), "mac"), true);
  });

  it("does not ask which sites are switched off: the word is about all the others", () => {
    assert.equal(pagesChanged(settings(), settings({ ...paired, disabledHosts: [""] }), "mac"), true);
    assert.equal(pagesWordStands(settings({ ...paired, disabledHosts: ["example.com"] }), "mac"), true);
  });

  it("stands until the switch is set anywhere, or the pair goes", () => {
    assert.equal(pagesWordStands(settings(paired), "mac"), true);
    assert.equal(pagesWordStands(settings({ ...paired, readerOnly: true }), "mac"), false);
    assert.equal(pagesWordStands(settings({ ...paired, readerOnly: false }), "mac"), false);
    assert.equal(pagesWordStands(settings(), "mac"), false);
    assert.equal(pagesWordStands(settings(paired), "android"), false);
    assert.equal(pagesWordStands(settings(paired), ""), false);
  });
});

describe("the word about ordinary pages in the reader (D329)", () => {
  it("is owed by a change the page saw, never by the first settings to arrive", async () => {
    const reader = await source("reader/reader.js");
    const adopt = bodyOf(reader, "adoptConfig");
    assert.match(adopt, /if \(settingsAdopted && pagesChanged\(settings, config, platform\)\) pagesOwed = true;\n\s+settings = config;/);
    assert.ok(adopt.indexOf("pagesChanged(settings, config, platform)") < adopt.indexOf("settingsAdopted = true;"), "the defaults would pass for settings without a pair");
    // Nothing is stored to remember the word by.
    assert.equal((reader.match(/pagesOwed = true;/g) ?? []).length, 2, "owed by a change, and again by a write that failed");
    assert.match(reader, /\nlet platform = "";\n/);
    assert.match(reader, /void platformOs\(\)\.then\(\(os\) => \{\n\s+platform = os;\n\}\);/);
  });

  it("leaves with the state it is about, and goes after the word about the pair", async () => {
    const adopt = bodyOf(await source("reader/reader.js"), "adoptConfig");
    assert.match(
      adopt,
      /if \(pagesOwed && !pagesWordStands\(config, platform\)\) \{\n\s+pagesOwed = false;\n\s+if \(noticeOffer === "pages"\) hideNotice\(\);\n\s+\}\n\s+offerPagesWord\(\);/,
    );
    assert.ok(adopt.indexOf("offerPairWord();") < adopt.indexOf("offerPagesWord();"));
  });

  it("is said over a text, over no other sentence, and only in a calm moment", async () => {
    const reader = await source("reader/reader.js");
    const offer = bodyOf(reader, "offerPagesWord");
    assert.match(offer, /if \(!pagesOwed \|\| notice === null \|\| noticeText === null \|\| noticeAct === null\) return;/);
    assert.match(offer, /if \(article === null \|\| article\.hidden \|\| !notice\.hidden\) return;/);
    assert.match(offer, /if \(!installMaySpeak\(\)\) \{\n\s+awaitInstallCalm\(\);\n\s+return;\n\s+\}/);
    assert.match(offer, /noticeOffer = "pages";/);
    // The calm the fetch waits for is the calm this word waits for, behind
    // whatever the fetch had to say.
    assert.match(bodyOf(reader, "awaitInstallCalm"), /if \(installing === null && installSaid === null && !installHolds && !pagesOwed\) return;/);
    assert.match(bodyOf(reader, "installCalm"), /showNotice\(text\);\n\s+return;\n\s+\}\n(?:\s+\/\/[^\n]*\n)+\s+offerPagesWord\(\);$/);
    assert.match(bodyOf(reader, "renderArticle"), /offerPairWord\(\);\n(?:\s+\/\/[^\n]*\n)+\s+offerPagesWord\(\);/);
  });

  it("names its button and the switch by the catalogue's own words", async () => {
    const offer = bodyOf(await source("reader/reader.js"), "offerPagesWord");
    assert.match(offer, /const label = t\("reader_pages_only"\);/);
    assert.match(offer, /noticeText\.textContent = t\("reader_pages_notice", \[label, t\("options_reader_only"\)\]\);/);
    assert.match(offer, /noticeAct\.textContent = label;/);
    for (const lang of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await source(`_locales/${lang}/messages.json`));
      const word = catalogue["reader_pages_notice"]?.message ?? "";
      assert.ok(word.includes("$BUTTON$") && word.includes("$SWITCH$"), `${lang}: the word names neither the button nor the switch`);
      assert.ok(word.indexOf("$BUTTON$") < word.indexOf("$SWITCH$"), `${lang}: the button comes first, as its placeholder does`);
      assert.ok((catalogue["reader_pages_only"]?.message ?? "").length > 0, lang);
    }
  });

  it("turns the switch on with its button and stores nothing when closed", async () => {
    const reader = await source("reader/reader.js");
    assert.match(
      reader,
      /if \(noticeOffer === "pages"\) \{\n\s+pagesOwed = false;\n\s+hideNotice\(\);\n\s+void keepPagesToReader\(\);\n\s+return;\n\s+\}/,
    );
    assert.match(bodyOf(reader, "keepPagesToReader"), /adoptConfig\(await writeConfig\(\{ readerOnly: true \}\)\);/);
    // A listener of its own, ahead of the one that puts the notice away.
    assert.match(
      reader,
      /noticeClose\?\.addEventListener\("click", \(\) => \{\n\s+if \(noticeOffer === "pages"\) pagesOwed = false;\n\s+else if \(pagesOwed\) awaitInstallCalm\(\);\n\}\);/,
    );
    assert.ok(reader.indexOf('if (noticeOffer === "pages") pagesOwed = false;') < reader.indexOf("const answered = noticeOffer;"));
    // The switch is written in one place of the reader, and never to off.
    assert.equal((reader.match(/readerOnly:/g) ?? []).length, 1);
  });

  it("is promised in the user guide", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(
      guide,
      /On a desktop, when the pair is chosen while the reader is open, a note under the reader's bar tells you about this change once\. Its button, \*\*Only in the reader\*\*, turns on the setting \*\*Show the underlines and the bubble only in the reader\*\*/,
    );
    assert.match(guide, /Closing the note changes nothing\./);
  });
});

describe("the bubble's offer to download a pair says what the download is for (D329)", () => {
  it("ends, in every catalogue, on the sentence about translating offline on this device", async () => {
    /** @type {Record<string, RegExp>} */
    const offline = {
      en: / Translation then works offline, on this device\.$/,
      pl: / Tłumaczenie działa potem offline, na tym urządzeniu\.$/,
      de: / Die Übersetzung funktioniert danach offline, auf diesem Gerät\.$/,
      fr: / La traduction fonctionne ensuite hors ligne, sur cet appareil\.$/,
      es: / Después la traducción funciona sin conexión, en este dispositivo\.$/,
      uk: / Після цього переклад працює офлайн, на цьому пристрої\.$/,
    };
    for (const [lang, sentence] of Object.entries(offline)) {
      const catalogue = JSON.parse(await source(`_locales/${lang}/messages.json`));
      for (const key of ["bubble_install_pair", "bubble_install_model"]) {
        assert.match(catalogue[key].message, sentence, `${lang}/${key}`);
      }
    }
  });

  it("is promised in the user guide", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /It also says what the download is for: after it, translation works offline, on this device\./);
  });
});
