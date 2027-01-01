import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { installModel } from "../src/lib/models/install.js";
import { pairToInstall } from "../src/lib/reader/pair-install.js";

/**
 * @param {string} from
 * @param {string} to
 * @returns {import("../src/lib/models/registry.js").RegistryModel}
 */
function model(from, to) {
  return {
    pair: `${from}${to}`,
    from,
    to,
    downloadBytes: 1000,
    bytes: 2000,
    files: [
      { role: "model", url: `https://storage.googleapis.com/bucket/${from}-${to}/model.bin.gz`, downloadBytes: 600, bytes: 1200, sha256: "a".repeat(64) },
      { role: "shortlist", url: `https://storage.googleapis.com/bucket/${from}-${to}/lex.bin.gz`, downloadBytes: 200, bytes: 400, sha256: "b".repeat(64) },
      { role: "vocab", url: `https://storage.googleapis.com/bucket/${from}-${to}/vocab.spm.gz`, downloadBytes: 200, bytes: 400, sha256: "c".repeat(64) },
    ],
  };
}

/**
 * @param {string} from
 * @param {string} to
 * @returns {import("../src/lib/dict/catalog.js").CatalogDictionary}
 */
function dictionary(from, to) {
  return { from, to, url: `https://download.wikdict.com/dictionaries/stardict/wikdict-${from}-${to}.zip` };
}

/**
 * @param {string} source
 * @param {string} name
 * @returns {string}
 */
function bodyOf(source, name) {
  const from = source.search(new RegExp(`\\n(?:export )?(?:async )?function ${name}\\(`));
  assert.ok(from >= 0, `no function ${name}`);
  return source.slice(from, source.indexOf("\n}\n", from));
}

const MODELS = [model("en", "pl"), model("pl", "en"), model("de", "en"), model("en", "de")];
const BOOKS = [dictionary("en", "pl"), dictionary("de", "pl"), dictionary("de", "en")];

describe("the pair a text calls for (D326)", () => {
  it("is the chosen pair's model, whatever the text is in - and nothing when the list has none", () => {
    const offer = pairToInstall({ pair: { from: "en", to: "pl" }, language: "de", wanted: ["de"], models: MODELS, dictionaries: BOOKS });
    assert.equal(offer?.model.pair, "enpl");
    assert.equal(offer?.dictionary?.url, BOOKS[0]?.url);
    assert.equal(pairToInstall({ pair: { from: "pl", to: "de" }, language: "pl", wanted: ["en"], models: MODELS, dictionaries: BOOKS }), null);
  });

  it("goes from the text's language into the browser's first language, with no pair chosen", () => {
    const offer = pairToInstall({ pair: null, language: "en", wanted: ["pl-PL", "pl", "en-US", "en"], models: MODELS, dictionaries: BOOKS });
    assert.deepEqual([offer?.from, offer?.to], ["en", "pl"]);
    assert.equal(offer?.model.pair, "enpl");
  });

  it("lets the browser's next language stand in where the list has no model into the first", () => {
    // The list holds pairs with English on one side only: German under a
    // Polish browser that also reads English is German into English.
    const offer = pairToInstall({ pair: null, language: "de", wanted: ["pl", "en-GB"], models: MODELS, dictionaries: BOOKS });
    assert.deepEqual([offer?.from, offer?.to], ["de", "en"]);
    // The dictionary is the offered pair's, never the first language's.
    assert.equal(offer?.dictionary?.url, BOOKS[2]?.url);
    assert.equal(pairToInstall({ pair: null, language: "de", wanted: ["pl"], models: MODELS, dictionaries: BOOKS }), null);
  });

  it("offers nothing for a text in the browser's first language, nor for a text nobody could name", () => {
    assert.equal(pairToInstall({ pair: null, language: "pl", wanted: ["pl", "en"], models: MODELS, dictionaries: BOOKS }), null);
    assert.equal(pairToInstall({ pair: null, language: "", wanted: ["pl", "en"], models: MODELS, dictionaries: BOOKS }), null);
    assert.equal(pairToInstall({ pair: null, language: "en", wanted: [], models: MODELS, dictionaries: BOOKS }), null);
  });

  it("brings a dictionary only where the catalogue has the pair's and the device has none", () => {
    const facts = { pair: null, language: "en", wanted: ["pl"], models: MODELS, dictionaries: BOOKS };
    assert.equal(pairToInstall(facts)?.dictionary?.url, BOOKS[0]?.url);
    assert.equal(pairToInstall({ ...facts, shelved: [{ langFrom: "en", langTo: "pl" }] })?.dictionary, null);
    assert.equal(pairToInstall({ ...facts, shelved: [{ langFrom: "en", langTo: "de" }] })?.dictionary?.url, BOOKS[0]?.url);
    assert.equal(pairToInstall({ ...facts, dictionaries: [] })?.dictionary, null);
    // A dictionary alone is no offer: it does not make the translating bubble answer.
    assert.equal(pairToInstall({ ...facts, models: [] }), null);
  });
});

describe("a model's road onto the device from the reader (D326)", () => {
  const files = /** @type {import("../src/lib/models/store.js").ModelFiles} */ ({
    pair: "enpl",
    model: new ArrayBuffer(8),
    shortlist: new ArrayBuffer(4),
    vocabs: [new ArrayBuffer(2)],
  });

  /**
   * @param {{ download?: import("../src/lib/models/download.js").DownloadResult, verdict?: import("../src/lib/models/validate.js").LoadVerdict, storing?: () => void, checking?: () => void }} [how]
   */
  function steps(how = {}) {
    /** @type {string[]} */
    const walked = [];
    return {
      walked,
      steps: {
        download: async () => {
          walked.push("download");
          return how.download ?? { ok: true, value: files };
        },
        check: async () => {
          walked.push("check");
          how.checking?.();
          return how.verdict ?? { ok: true };
        },
        /** @param {import("../src/lib/models/store.js").ModelFiles} _files @param {{ from: string, to: string, sourceUrl?: string }} languages */
        store: async (_files, languages) => {
          walked.push(`store ${languages.from}-${languages.to} ${languages.sourceUrl ?? "-"}`);
          how.storing?.();
          return { pair: "enpl", from: languages.from, to: languages.to, bytes: 14, addedAt: 1 };
        },
      },
    };
  }

  it("downloads, tries the files in the engine, and only then stores - with where they came from", async () => {
    const road = steps();
    let said = 0;
    const result = await installModel(model("en", "pl"), { steps: road.steps, onChecking: () => (said += 1) });
    assert.equal(result.ok, true);
    assert.equal(said, 1);
    assert.deepEqual(road.walked, ["download", "check", "store en-pl https://storage.googleapis.com/bucket/en-pl/model.bin.gz"]);
  });

  it("keeps nothing of a download that failed, and tells a cancel from a failure", async () => {
    const failed = steps({ download: { ok: false, problem: "checksum", detail: "model" } });
    const result = await installModel(model("en", "pl"), { steps: failed.steps });
    assert.deepEqual(failed.walked, ["download"]);
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.tone, "error");

    const cancelled = steps({ download: { ok: false, problem: "cancelled" } });
    const stopped = await installModel(model("en", "pl"), { steps: cancelled.steps });
    assert.equal(!stopped.ok && stopped.tone, "idle");
  });

  it("keeps nothing of a model the engine refused", async () => {
    const road = steps({ verdict: { ok: false, detail: "bad vocab" } });
    const result = await installModel(model("en", "pl"), { steps: road.steps });
    assert.deepEqual(road.walked, ["download", "check"]);
    assert.equal(!result.ok && result.tone, "error");
    assert.match(!result.ok ? result.text : "", /bad vocab/);
  });

  it("answers a cancel pressed during the trial load before anything is kept", async () => {
    const controller = new AbortController();
    const road = steps({ checking: () => controller.abort() });
    const result = await installModel(model("en", "pl"), { steps: road.steps, signal: controller.signal });
    assert.deepEqual(road.walked, ["download", "check"]);
    assert.equal(!result.ok && result.tone, "idle");
  });

  it("says a store that refused apart from a download that failed", async () => {
    const road = steps({
      storing: () => {
        throw new Error("QuotaExceededError");
      },
    });
    const result = await installModel(model("en", "pl"), { steps: road.steps });
    assert.equal(!result.ok && result.tone, "error");
    assert.match(!result.ok ? result.text : "", /QuotaExceededError/);
  });
});

describe("the bubble that found no model (D326)", () => {
  it("offers the pair only where the page handed both hands in, and keeps the settings beside it", async () => {
    const reading = await readFile(new URL("../src/content/reading.js", import.meta.url), "utf8");
    // Somebody else's page: the one door it had.
    assert.match(reading, /if \(pairOffer === null \|\| installPair === null\) \{\n\s+plain\(\);\n\s+return;\n\s+\}/);
    // Nothing is said before the offer is known, and no offer falls back to the settings.
    assert.match(reading, /void pairOffer\(\)\.then\(\(offer\) => \{\n\s+if \(mine !== generation \|\| !tooltip\.isOpen\(\)\) return;\n\s+if \(offer === null\) \{\n\s+plain\(\);/);
    assert.match(reading, /tooltip\.setBody\(instead \?\? offer\.text, "normal"\);\n\s+tooltip\.setActions\(\["install", "settings"\]\);/);
    // A fetch under way is joined, never started twice from the bubble.
    assert.match(reading, /if \(running !== null\) \{\n\s+awaitModel\(offer\.text, \(watch\) => \{\n\s+watchPair\?\.\(watch\);\n\s+return running;/);
    // The model in, the same question is asked again in the same bubble; a
    // fetch that came to nothing brings the offer back, under its last sentence.
    assert.match(reading, /if \(!ready\) \{\n\s+withoutModel\(said\);\n\s+return;\n\s+\}\n\s+tooltip\.setBody\(t\("bubble_translating"\), "pending"\);\n\s+tooltip\.setActions\(\[\]\);\n\s+translateNow\(\);/);
    // The press reaches only the bubble that offered it.
    assert.match(reading, /if \(action === "install"\) \{\n[^}]*pressInstall\?\.\(\);\n\s+return;/);
    assert.match(bodyOf(reading, "stop"), /pairOffer = null;\n\s+installPair = null;\n\s+watchPair = null;\n\s+cancelPair = null;\n\s+bubbleClosed = null;\n\s+pressInstall = null;/);
  });

  it("shows the fetch in the bubble that waits for it, with Cancel, so that nothing moves under the bubble", async () => {
    const reading = await readFile(new URL("../src/content/reading.js", import.meta.url), "utf8");
    // The watch the page is handed: alive only while this bubble waits.
    assert.match(reading, /const watch = \(text\) => \{\n\s+if \(!waiting \|\| mine !== generation \|\| !tooltip\.isOpen\(\)\) return false;\n\s+said = text;\n\s+tooltip\.setBody\(text, "pending"\);\n\s+return true;\n\s+\};/);
    assert.match(reading, /tooltip\.setBody\(line, "pending"\);\n\s+tooltip\.setActions\(\["stop"\]\);\n\s+tooltip\.reveal\(\);\n\s+void begin\(watch\)\.then\(\(ready\) => \{\n\s+waiting = false;/);
    assert.match(reading, /awaitModel\(t\("bubble_installing"\), install\);/);
    // Cancel is the page's to carry out, and a bubble leaving is told to it.
    assert.match(reading, /if \(action === "stop"\) \{\n[^}]*cancelPair\?\.\(\);\n\s+return;/);
    assert.match(reading, /onHide: \(\) => \{\n\s+stopSpeaking\(\);\n\s+unmark\(\);\n\s+bubbleClosed\?\.\(\);\n\s+\},/);
    const tooltip = await readFile(new URL("../src/content/tooltip.js", import.meta.url), "utf8");
    assert.match(tooltip, /case "stop":\n\s+return t\("action_cancel"\);/);
    // A label of the row like any other: no rule of its own to keep in step.
    assert.doesNotMatch(tooltip, /data-action="stop"/);
  });

  it("costs a page that is not the reader nothing: no list and no download code in the content script", async () => {
    for (const file of ["content/reading.js", "content/index.js", "content/launcher.js", "content/tooltip.js"]) {
      const source = await readFile(new URL(`../src/${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(source, /from "[^"]*(models\/(install|registry|download|live)|dict\/(install|catalog|download|live))\.js"/, file);
    }
  });

  it("dresses Download as the filled press beside the framed Settings", async () => {
    const tooltip = await readFile(new URL("../src/content/tooltip.js", import.meta.url), "utf8");
    assert.match(tooltip, /case "install":\n\s+return t\("bubble_install"\);/);
    assert.match(
      tooltip,
      /\.actions button\[data-action="install"\] \{[^}]*color: var\(--door-paper\);\n\s+background: var\(--door-ink\);\n\s+border: 1px solid var\(--door-ink\);/,
    );
    assert.match(tooltip, /\.actions button\[data-action="install"\]:active:not\(:disabled\),[^{]*\{\n\s+background: var\(--press-filled\);/);
  });
});

describe("the reader fetching a pair (D326)", () => {
  it("hands the bubble both hands, and reads the lists only when a bubble asks", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    assert.match(script, /openSettings: \(section\) => goToSettings\(section\),\n(?:\s+\/\/[^\n]*\n)+\s+pairOffer,\n\s+installPair,\n\s+watchPair,\n\s+cancelPair,\n\s+onBubbleClosed: awaitInstallCalm,/);
    const facts = bodyOf(script, "pairToFetch");
    assert.match(facts, /models: liveModels\?\.models \?\? registryModels\(\),/);
    assert.match(facts, /dictionaries: liveDictionaries\?\.dictionaries \?\? catalogDictionaries\(\),/);
    assert.match(facts, /wanted: navigator\.languages,/);
    // The lists are the stored ones or the package's: nothing here asks the network.
    assert.doesNotMatch(facts, /refreshLive|fetch\(/);
    assert.equal(script.match(/pairToFetch\(\)/g)?.length, 2, "asked from the bubble's question alone");
    // The text's language: declared, else heard - once per text (PRIVACY.md).
    const language = bodyOf(script, "textLanguageNow");
    assert.match(language, /if \(shown === null \|\| article === null \|\| article\.hidden\) return "";/);
    assert.match(language, /if \(declared !== ""\) return declared;/);
    assert.match(language, /return heard !== undefined \? heard : await hearLanguage\(pairWordText\);/);
  });

  it("fetches what the bubble named, once, and answers the bubble when the model and the dictionary are in", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const press = bodyOf(script, "installPair");
    assert.match(press, /if \(installing !== null\) \{\n\s+watchPair\(watcher\);\n\s+return installing\.ready;\n\s+\}\n\s+const offer = installOffered;/);
    // Whatever happens the bubble is released and the fetch ends on an outcome.
    assert.match(press, /modelSettled\(run\.modelIn\);\n\s+installing = null;\n\s+endInstalling\(outcome, run\.told \|\| shown\);/);
    // A bubble that showed all of a fetch that went well is not told again under the bar.
    assert.match(press, /const shown = run\.modelIn && !run\.owed && run\.watcher !== null && run\.watcher\(run\.line\);/);
    const fetch = bodyOf(script, "fetchPair");
    const order = ["await installModel(offer.model", "run.modelIn = true;", "await fetchDictionaryFiles(", "await withImportLock(", "storeDictionary("];
    const at = order.map((step) => fetch.indexOf(step));
    assert.ok(at.every((index) => index >= 0), `a step is missing: ${at}`);
    assert.deepEqual([...at].sort((a, b) => a - b), at, "the model is not stored before its dictionary is fetched");
    // The bubble waits for the dictionary too (Michał, 2026-12-11): nothing
    // inside the road releases it, only the end of the road does.
    assert.doesNotMatch(fetch, /modelSettled/);
    // A dictionary that failed is said under the bar whatever the bubble showed.
    assert.match(fetch, /run\.owed = !cancelled;/);
    // A model that failed: the waiting bubble is given the reason before it hears "no".
    assert.match(fetch, /if \(!model\.ok\) \{\n(?:\s+\/\/[^\n]*\n)*\s+run\.told = run\.watcher !== null && run\.watcher\(model\.text\);\n\s+return model\.text;\n\s+\}/);
    // The dictionary is written down as a catalogue download, so the settings page can update it.
    assert.match(fetch, /source: dictionarySource\(entry, fetched\.value\.modified\),/);
    // Its failure never unsays the model.
    assert.match(fetch, /return cancelled \? t\("reader_install_ready", pair\) : t\("reader_install_dictionary_failed", \[pair, last\]\);/);
  });

  it("says the progress in the notice, with Cancel, and never over a sentence about something else", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    const say = bodyOf(script, "showInstalling");
    assert.match(say, /if \(notice === null \|\| noticeText === null \|\| noticeAct === null \|\| run\.quiet\) return;/);
    assert.match(say, /if \(!notice\.hidden && noticeOffer !== "pair" && noticeOffer !== "pictures"\) return;/);
    assert.match(say, /noticeOffer = "install";/);
    assert.match(say, /const label = t\("action_cancel"\);/);
    assert.match(script, /if \(noticeOffer === "install"\) \{\n\s+installing\?\.controller\.abort\(\);\n\s+return;\n\s+\}/);
    // Closed by the reader's own hand, the progress is not said again.
    assert.match(script, /noticeClose\?\.addEventListener\("click", \(\) => \{\n\s+if \(noticeOffer === "install" && installing !== null\) installing\.quiet = true;\n\}\);/);
  });

  it("never brings the notice in under an open bubble or a hand at work: it moves the text", async () => {
    const script = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    assert.match(bodyOf(script, "installMaySpeak"), /return roomShown === null && !bubbleOpen\(\) && !pointerHeld && performance\.now\(\) - pointerLiftedAt >= INSTALL_CALM_MS;/);
    // The bubble first; under the bar only what `showInstalling` lets through.
    assert.match(bodyOf(script, "sayInstalling"), /run\.line = text;\n\s+if \(run\.watcher !== null && !run\.watcher\(text\)\) run\.watcher = null;\n\s+showInstalling\(run\);/);
    const show = bodyOf(script, "showInstalling");
    const standing = show.indexOf('if (noticeOffer === "install" && !notice.hidden) {');
    const calm = show.indexOf("if (!installMaySpeak()) return;");
    assert.ok(standing !== -1 && calm > standing, "a progress already standing is not kept up to date, or a new one skips the calm");
    assert.ok(calm < show.indexOf('noticeOffer = "install";'));
    // The outcome: in the progress's place, or not a second time, or held for a calm moment.
    const end = bodyOf(script, "endInstalling");
    assert.match(end, /if \(noticeOffer === "install" && notice !== null && !notice\.hidden\) \{\n\s+const height = installMaySpeak\(\) \? null : notice\.getBoundingClientRect\(\)\.height;\n\s+showNotice\(text\);\n\s+if \(height !== null\) \{\n\s+notice\.style\.boxSizing = "border-box";\n\s+notice\.style\.minHeight = `\$\{height\}px`;\n\s+installHolds = true;\n\s+awaitInstallCalm\(\);\n\s+\}\n\s+return;\n\s+\}\n\s+if \(told\) return;\n\s+if \(installMaySpeak\(\)\) \{\n\s+showNotice\(text\);\n\s+return;\n\s+\}\n\s+installSaid = text;\n\s+awaitInstallCalm\(\);/);
    // The calm is waited for from a bubble closing and from every lift of a pointer.
    assert.match(bodyOf(script, "onPointerLift"), /pointerHeld = false;\n\s+pointerLiftedAt = performance\.now\(\);\n\s+awaitInstallCalm\(\);/);
    assert.match(bodyOf(script, "awaitInstallCalm"), /if \(installing === null && installSaid === null && !installHolds && !pagesOwed\) return;\n\s+window\.clearTimeout\(installCalmTimer\);\n\s+installCalmTimer = window\.setTimeout\(installCalm, INSTALL_CALM_MS\);/);
    assert.match(bodyOf(script, "installCalm"), /if \(!installMaySpeak\(\)\) return;\n\s+if \(installHolds\) \{\n\s+installHolds = false;\n\s+notice\?\.style\.removeProperty\("min-height"\);\n\s+notice\?\.style\.removeProperty\("box-sizing"\);/);
  });

  it("shares the dictionary's road with the settings page instead of keeping a second one", async () => {
    const options = await readFile(new URL("../src/options/options.js", import.meta.url), "utf8");
    const reader = await readFile(new URL("../src/reader/reader.js", import.meta.url), "utf8");
    for (const page of [options, reader]) {
      assert.match(page, /import \{[^}]*storeDictionary[^}]*\} from "\.\.\/lib\/dict\/install\.js";/);
      assert.doesNotMatch(page, /\basync function storeDictionary\(/);
      assert.doesNotMatch(page, /\b(beginImport|stageSources|openWriter|finishImport)\(/);
    }
    // (The reader's `runImport` is its own: a library file's import.)
    assert.doesNotMatch(options, /\basync function runImport\(/);
    // What a page does once the dictionary is in stays with the page.
    assert.match(bodyOf(options, "keepDictionary"), /const ready = await storeDictionary\(files, job\);\n\s+if \(ready === null\) return null;\n\s+await dictionaryArrived\(ready\);\n\s+return ready\.id;/);
    assert.match(bodyOf(options, "dictionaryArrived"), /await adoptDictionaryPair\(ready\.langFrom, ready\.langTo\);/);
  });

  it("names the pair after a colon in every catalogue, so no language has to bend it", async () => {
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(await readFile(new URL(`../src/_locales/${locale}/messages.json`, import.meta.url), "utf8"));
      for (const key of ["bubble_install_pair", "bubble_install_model"]) {
        // Named as it is written, in apposition or before the colon - never as a word of the sentence.
        assert.match(catalogue[key].message, /\$PAIR\$[^.,]*: .*\(\$SIZE\$\)/, `${locale}/${key}`);
      }
      for (const key of ["reader_install_ready", "reader_install_ready_dictionary", "reader_install_dictionary_failed"]) {
        assert.match(catalogue[key].message, /^\$PAIR\$ ?: /, `${locale}/${key}`);
      }
    }
  });

  it("is promised in the user guide, the README and the privacy policy", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /the bubble shows one language pair and the size of its model, with a \*\*Download\*\* button beside \*\*Open settings\*\*\./);
    assert.match(guide, /With no language pair chosen, the pair is from the language of the text into the first of your browser's languages that a model exists for\./);
    assert.match(guide, /When the model is stored, the pair is chosen if none was\. When the dictionary is stored too, a bubble left open shows the translation with the dictionary's entries\./);
    assert.match(guide, /The progress is shown in the bubble, with \*\*Cancel\*\* above it\. When you close the bubble, the progress moves to a note under the reader's bar, with a \*\*Cancel\*\* button, and you can go on reading\./);
    assert.match(guide, /Nothing is offered for a text in your browser's first language, for a text whose language is not known, or when no model exists for the pair/);
    const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
    assert.match(readme, /Every request to them happens only when you click a button: on the settings page, or \*\*Download\*\* in the reader's bubble/);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /only after you click a button: on the Settings page, or \*\*Download\*\* in the reader's bubble,/);
    assert.match(privacy, /no language pair is chosen, the\s+text declares no language, and you select text in the reader while no translation model is\s+installed\./);
  });
});
