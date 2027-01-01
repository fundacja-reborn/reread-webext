import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { archiveOf, httpDate, inPlaceOf, listingDate, sourceOf, updateFor } from "../src/lib/dict/updates.js";

// Whether a stored dictionary has a newer build in the catalogue (D320).
// WikDict rebuilds its archives in place, so the rule cannot be the models'
// "another address": it is a date against a date, and every way that can go
// wrong quietly - a date that is not one, a dictionary that is nobody's to
// update, a build that is already here - is a branch of a pure function.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = "https://download.wikdict.com/dictionaries/stardict/";

const NOV_26 = Date.UTC(2026, 10, 26, 10, 18);
const SEP_10 = Date.UTC(2026, 8, 10, 3, 14);

/**
 * @param {string} pair
 * @param {number} [modified]
 * @returns {import("../src/lib/dict/catalog.js").CatalogDictionary}
 */
function archive(pair, modified) {
  const [from = "", to = ""] = pair.split("-");
  return { from, to, url: `${SOURCE}wikdict-${pair}.zip`, ...(modified === undefined ? {} : { modified }) };
}

/**
 * @param {Partial<import("../src/lib/dict/updates.js").Held>} [over]
 * @returns {import("../src/lib/dict/updates.js").Held}
 */
function held(over = {}) {
  return {
    id: "one",
    name: "język polski-English FreeDict+WikDict dictionary (pl-en)",
    langFrom: "pl",
    langTo: "en",
    addedAt: SEP_10,
    ready: true,
    ...over,
  };
}

describe("listingDate", () => {
  it("reads the date an nginx listing writes, as UTC", () => {
    assert.equal(listingDate("26-Nov-2026 10:18"), NOV_26);
    assert.equal(listingDate(" 01-Jan-2027 00:00 "), Date.UTC(2027, 0, 1));
    // The month is English whatever the reader's language is, in any case.
    assert.equal(listingDate("26-NOV-2026 10:18"), NOV_26);
  });

  it("answers nothing for anything that is not such a date", () => {
    for (const text of [
      "",
      "4M",
      "2026-11-26 10:18", // another server's shape
      "26-Lis-2026 10:18", // a month in another language
      "31-Nov-2026 10:18", // a day November does not have
      "26-Nov-2026 25:00",
      "26-Nov-2026 10:75",
      "26-Nov-2026",
    ]) {
      assert.equal(listingDate(text), null, text);
    }
  });
});

describe("httpDate", () => {
  it("reads a Last-Modified header, and nothing out of an absent or broken one", () => {
    assert.equal(httpDate("Thu, 26 Nov 2026 10:18:57 GMT"), Date.UTC(2026, 10, 26, 10, 18, 57));
    assert.equal(httpDate(null), null);
    assert.equal(httpDate(""), null);
    assert.equal(httpDate("yesterday"), null);
  });
});

describe("sourceOf", () => {
  it("records the address and the later of the two dates said about the bytes", () => {
    const answered = Date.UTC(2026, 10, 26, 10, 18, 57);
    // A fresh list and the archive's own answer name the same build: the
    // answer is a few seconds later, and it is the one kept.
    assert.deepEqual(sourceOf(archive("pl-en", NOV_26), answered), {
      sourceUrl: `${SOURCE}wikdict-pl-en.zip`,
      sourceModified: answered,
    });
    // An old list in hand, a newer archive on the host: the archive's own
    // word is the truth, so the next list does not offer the same build again.
    assert.equal(sourceOf(archive("pl-en", SEP_10), answered).sourceModified, answered);
    // A listing written in a later clock than the archives' own: the list's
    // word is what the next list is compared with.
    const shifted = NOV_26 + 3_600_000;
    assert.equal(sourceOf(archive("pl-en", shifted), answered).sourceModified, shifted);
  });

  it("records the address alone when nobody said a date", () => {
    assert.deepEqual(sourceOf(archive("pl-en"), null), { sourceUrl: `${SOURCE}wikdict-pl-en.zip` });
    assert.equal(sourceOf(archive("pl-en"), NOV_26).sourceModified, NOV_26);
    assert.equal(sourceOf(archive("pl-en", NOV_26), null).sourceModified, NOV_26);
  });
});

describe("archiveOf", () => {
  const catalog = [archive("en-pl", NOV_26), archive("pl-en", NOV_26)];

  it("goes by the recorded address when there is one, whatever the book is called", () => {
    const stored = held({ name: "My own name for it", sourceUrl: `${SOURCE}wikdict-en-pl.zip` });
    assert.equal(archiveOf(stored, catalog)?.url, `${SOURCE}wikdict-en-pl.zip`);
    // An address the list no longer holds is an archive that is gone.
    assert.equal(archiveOf(held({ sourceUrl: `${SOURCE}wikdict-pl-de.zip` }), catalog), null);
  });

  it("recognises a dictionary stored before addresses were recorded by what its file calls it", () => {
    assert.equal(archiveOf(held(), catalog)?.url, `${SOURCE}wikdict-pl-en.zip`);
    assert.equal(
      archiveOf(held({ name: "English-język polski FreeDict+WikDict dictionary (en-pl)", langFrom: "en", langTo: "pl" }), catalog)
        ?.url,
      `${SOURCE}wikdict-en-pl.zip`,
    );
  });

  it("claims nothing about a dictionary that does not call itself that archive's", () => {
    for (const name of [
      "WSJA dictionary", // added from files
      "reader.dict EN",
      "Wielki słownik (pl-en)", // a pair in brackets, and nobody's WikDict
      "FreeDict+WikDict dictionary (en-pl)", // WikDict's, of the other direction
      "WikDict pl-en", // no brackets: not the title WikDict writes
    ]) {
      assert.equal(archiveOf(held({ name }), catalog), null, name);
    }
    // And a pair the catalogue does not hold has no archive to be a build of.
    assert.equal(
      archiveOf(held({ name: "x FreeDict+WikDict dictionary (pl-xx)", langTo: "xx" }), catalog),
      null,
    );
  });
});

describe("updateFor", () => {
  const catalog = [archive("pl-en", NOV_26)];

  it("offers the archive when the list dates it after the build on this device", () => {
    const stored = held({ sourceUrl: `${SOURCE}wikdict-pl-en.zip`, sourceModified: SEP_10 });
    assert.equal(updateFor(stored, catalog)?.url, `${SOURCE}wikdict-pl-en.zip`);
  });

  it("offers nothing when the build here is the one the list names", () => {
    // The archive answers with seconds, the listing is written to the minute:
    // the same build must not read as a newer one.
    const sameBuild = held({ sourceUrl: `${SOURCE}wikdict-pl-en.zip`, sourceModified: NOV_26 + 57_000 });
    assert.equal(updateFor(sameBuild, catalog), null);
    assert.equal(updateFor(held({ sourceUrl: `${SOURCE}wikdict-pl-en.zip`, sourceModified: NOV_26 }), catalog), null);
  });

  it("goes by the day it was added for a dictionary that recorded no date", () => {
    // Added before the list's build was written: that build cannot be the one here.
    assert.equal(updateFor(held({ addedAt: SEP_10 }), catalog)?.url, `${SOURCE}wikdict-pl-en.zip`);
    // Added after it: the build here may well be that one, so nothing is claimed.
    assert.equal(updateFor(held({ addedAt: NOV_26 + 86_400_000 }), catalog), null);
    // The same bound for a recorded address with no date beside it.
    assert.equal(
      updateFor(held({ sourceUrl: `${SOURCE}wikdict-pl-en.zip`, addedAt: NOV_26 + 1 }), catalog),
      null,
    );
  });

  it("offers nothing off a list that carries no dates - the packaged one, or a cache from before them", () => {
    assert.equal(updateFor(held(), [archive("pl-en")]), null);
  });

  it("offers nothing for a dictionary the catalogue does not hold, or one still being written", () => {
    assert.equal(updateFor(held({ name: "WSJA dictionary" }), catalog), null);
    assert.equal(updateFor(held({ ready: false }), catalog), null);
  });

  it("does not offer an update twice while the first is on its way", () => {
    const stored = held({ id: "old" });
    const interrupted = held({ id: "new", ready: false, replaces: "old" });
    assert.equal(updateFor(stored, catalog, [stored, interrupted]), null);
    // Somebody else's unfinished import is no reason to hold this one back.
    const unrelated = held({ id: "other", ready: false });
    assert.equal(updateFor(stored, catalog, [stored, unrelated])?.url, `${SOURCE}wikdict-pl-en.zip`);
  });
});

describe("inPlaceOf", () => {
  it("gives the new build the old one's place and the name the reader gave it", () => {
    const fresh = { id: "new", name: "from the file", rank: 7, ready: true };
    assert.deepEqual(inPlaceOf(fresh, { rank: 1, displayName: "en-pl FreeDict+WikDict" }), {
      id: "new",
      name: "from the file",
      rank: 1,
      ready: true,
      displayName: "en-pl FreeDict+WikDict",
    });
  });

  it("leaves a dictionary nobody named under what its file calls it", () => {
    const taken = inPlaceOf({ id: "new", rank: 7, displayName: "stale" }, { rank: 0 });
    assert.deepEqual(taken, { id: "new", rank: 0 });
  });
});

describe("the settings page's side of an update", () => {
  const script = readFileSync(join(ROOT, "src/options/options.js"), "utf8");
  const store = readFileSync(join(ROOT, "src/lib/dict/store.js"), "utf8");
  // The road every page shares since the reader fetches dictionaries too (D326).
  const install = readFileSync(join(ROOT, "src/lib/dict/install.js"), "utf8");

  /**
   * @param {string} text
   * @param {string} opening the function's first line, up to its name
   * @returns {string} that function, to its closing brace
   */
  function body(text, opening) {
    const from = text.indexOf(opening);
    assert.ok(from >= 0, `no ${opening}`);
    return text.slice(from, text.indexOf("\n}\n", from));
  }

  it("offers Update on a stored dictionary's row where the rule says so, and nowhere else", () => {
    const row = body(script, "function renderDictionary(");
    assert.match(row, /const newer = updateFor\(dictionary, availableDictionaries\(\), stored\);/);
    assert.match(row, /if \(newer !== null\) \{[\s\S]*?t\("action_update"\)[\s\S]*?downloadDictionary\(newer, dictionary\)/);
    // Held like every other button of the list while something is being written.
    assert.match(row, /update\.disabled = running !== null \|\| importing;/);
    // Named for the book it updates, and renamed with it.
    assert.match(row, /t\("options_update_dictionary_aria", shown\)/);
    assert.match(body(script, "function refreshRowName("), /t\("options_update_dictionary_aria", shown\)/);
  });

  it("writes down where a catalogue download came from, a first one as much as an update", () => {
    const journey = body(script, "async function downloadDictionary(");
    assert.match(journey, /source: sourceOf\(entry, fetched\.value\.modified\),/);
    assert.match(journey, /\.\.\.\(replacing === null \? \{\} : \{ replaces: replacing\.id \}\),/);
    // A pasted address stays the reader's own (D187): nothing of it is kept.
    assert.doesNotMatch(body(script, "async function downloadFromLink("), /sourceOf|source:/);
    assert.doesNotMatch(body(script, "async function addSelectedDictionary("), /sourceOf|source:/);
  });

  it("keeps the old dictionary answering until the new one is whole, then swaps them at once", () => {
    const finish = body(store, "export async function finishImport(");
    // One transaction over all three stores: no lookup sees both builds, or neither.
    assert.match(finish, /withStores\(\[META, SOURCES, ENTRIES\], "readwrite"/);
    assert.match(finish, /ready = inPlaceOf\(ready, replaced\);/);
    assert.match(finish, /transaction\.objectStore\(ENTRIES\)\.delete\(rowsOf\(replaced\.id\)\);/);
    assert.match(finish, /store\.delete\(replaced\.id\);/);
    // The mark is spent with the swap, and never outlives an import.
    assert.match(finish, /const \{ progress: _, replaces, \.\.\.rest \} = existing;/);
    // And it is on the record from the first moment, for a resume to find.
    const begin = body(store, "export async function beginImport(");
    assert.match(begin, /\.\.\.\(source === undefined \? \{\} : source\),/);
    assert.match(begin, /\.\.\.\(replaces === undefined \? \{\} : \{ replaces \}\),/);
  });

  it("rebuilds the row an update was pressed in, and moves what it said in under it", () => {
    // A dictionary's and a model's alike: the row is the thing's own, on the
    // device before the press and after it - so it is drawn again whole, with
    // its buttons, where the spent row used to stand in its place with none.
    const journey = body(script, "async function downloadDictionary(");
    assert.match(
      journey,
      /if \(replacing !== null\) \{[\s\S]*?await renderCatalog\(\);\n\s*carryLine\(container, dictionaryRowId\(added\.id \?\? replacing\.id\), dictionaryStatus\);/,
    );
    const model = body(script, "async function fetchAndKeep(");
    assert.match(
      model,
      /if \(row\.installed !== null\) \{\n\s*await renderModels\(\);\n\s*carryLine\(container, `model-\$\{row\.pair\}`, status\);\n\s*return;/,
      "a model's row loses its size and its Delete to the update that just went through",
    );
    const carry = body(script, "function carryLine(");
    assert.match(carry, /row\.append\(line\);/);
    assert.match(carry, /if \(row === null\) fallback\(/, "a sentence with no row left to stand in is dropped");
  });

  it("says an update as an update, under the name the dictionary keeps", () => {
    const run = body(install, "async function runImport(");
    assert.match(run, /\(replacing\n\s*\? t\("options_updated_dictionary", \[shownName\(ready\), /);
    assert.match(run, /: t\("options_added_dictionary", \[ready\.name, /);
    // "Updated" only where a dictionary was there to be replaced: one deleted
    // while its update was on the way leaves the new build added, and said so.
    // Asked before `finishImport`, which is what takes the old one away.
    assert.match(
      run,
      /const replacing =\n\s*dictionary\.replaces !== undefined && \(await listDictionaries\(\)\)\.some\(\(one\) => one\.id === dictionary\.replaces\);\n\n\s*const ready = await finishImport\(/,
    );
  });

  it("is promised in the user guide", () => {
    const guide = readFileSync(join(ROOT, "docs/GUIDE.md"), "utf8");
    assert.match(
      guide,
      /When the fetched listing has a newer build of a dictionary you downloaded from the catalogue, that dictionary's row shows an \*\*Update\*\* button\./,
    );
    assert.match(guide, /the dictionary keeps its position in the order and the name you gave it\./);
    assert.match(guide, /The old build keeps answering until the new one is complete, so a failed or cancelled update changes nothing\./);
    assert.match(guide, /A dictionary added from files or from a link has no \*\*Update\*\* button\./);
  });

  it("names every press that reaches the two hosts, Update among them", () => {
    // The notes under both catalogues said "two presses and no others" while
    // a third one - Update on a model's row - had been there since D69. A
    // sentence about what reaches the network has to list all of it.
    const page = readFileSync(join(ROOT, "src/options/options.html"), "utf8");
    assert.doesNotMatch(page, /two\s+presses and no others/);
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalogue = JSON.parse(readFileSync(join(ROOT, `src/_locales/${locale}/messages.json`), "utf8"));
      const update = catalogue["action_update"].message;
      for (const key of ["options_model_note_rest", "options_dictionary_note_rest"]) {
        assert.ok(catalogue[key].message.includes(update), `${locale}: ${key} does not name ${update}`);
        assert.ok(catalogue[key].message.includes(catalogue["action_download"].message), `${locale}: ${key} lost Download`);
      }
    }
  });

  it("never tells the reader a model is 0.0 MB when its list entry does not say", () => {
    const model = body(script, "async function fetchAndKeep(");
    assert.match(model, /const size = offeredBytes\(model\);/);
    assert.match(model, /size > 0\n\s*\? t\("options_downloading_model", \[pairLabel\(model\.from, model\.to\), megabytes\(size\)\]\)\n\s*: t\("options_downloading_model_unsized", pairLabel\(model\.from, model\.to\)\)/);
    // The row's own number and the line's are one rule.
    assert.match(body(script, "function renderRow("), /const size = offeredBytes\(available\);/);
    assert.match(body(script, "function offeredBytes("), /return model\.downloadBytes > 0 \? model\.downloadBytes : model\.bytes;/);
  });
});
