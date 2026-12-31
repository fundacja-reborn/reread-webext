import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULTS, withDefaults } from "../src/lib/config.js";
import { markRecord } from "../src/lib/reader/marks.js";
import {
  BACKUP_ENTRIES,
  BACKUP_VERSION,
  SELECTION_FILENAME,
  backupEntries,
  fromManifest,
  isNewerBackup,
  manifestOf,
} from "../src/lib/store/backup-file.js";
import { backupFilename, fileLabel } from "../src/lib/store/backup-name.js";
import { fromMarksCopy } from "../src/lib/store/marks-copy.js";
import { savedArticle } from "../src/lib/store/saved-article.js";
import { fromSettingsFile } from "../src/lib/store/settings-file.js";
import { fromVocabularyFile, vocabularyRows } from "../src/lib/store/vocabulary-file.js";

/**
 * The backup of everything (D213): a manifest and the parts, each exactly
 * the file its own module writes - so each comes back through its own
 * reader. The ZIP itself is the reader page's; here the entries are values.
 */

/**
 * @param {string} path
 * @returns {import("../src/lib/store/saved-article.js").SavedArticle}
 */
function article(path) {
  const built = savedArticle({
    url: `https://example.com/${path}`,
    title: `Title of ${path}`,
    content: `<p>Body of ${path}</p>`,
    savedAt: 1000,
  });
  assert.ok(built !== null);
  return { ...built, readAt: null };
}

/**
 * @param {string} text
 * @param {Partial<import("../src/lib/store/phrase.js").Phrase>} [rest]
 * @returns {import("../src/lib/store/phrase.js").Phrase}
 */
function phrase(text, rest = {}) {
  return {
    id: "id-" + text,
    langFrom: "en",
    langTo: "pl",
    phrase: text,
    normalized: text.toLowerCase(),
    translations: ["znaczenie"],
    createdAt: 10,
    ...rest,
  };
}

/** @returns {import("../src/lib/reader/marks.js").Mark} */
function mark() {
  const built = markRecord({
    segmentIndex: 0,
    start: { block: 0, offset: 0 },
    end: { block: 0, offset: 4 },
    color: "yellow",
    createdAt: 5,
    text: "Body",
  });
  assert.ok(built !== null);
  return built;
}

/** @returns {import("../src/lib/store/backup-file.js").BackupInput} */
function input() {
  const one = article("one");
  return {
    app: "0.5.56",
    now: 1234,
    articles: [one, article("two")],
    marks: new Map([[one.url, [mark()]]]),
    pictures: false,
    positions: new Map([[one.url, { docId: one.url, segmentIndex: 0, blockIndex: 3, updatedAt: 7 }]]),
    phrases: [phrase("bank", { recallCount: 2 }), phrase("Haus", { langFrom: "de" })],
    highlights: [{ kind: "article", url: one.url, title: one.title, marks: [mark()] }],
    // With a pair chosen: a pair of nulls is no choice, and no patch.
    settings: withDefaults({ ...DEFAULTS, sourceLang: "en", targetLang: "pl", ttsRate: 120 }),
  };
}

/** @param {Uint8Array} data */
const text = (data) => new TextDecoder().decode(data);

/**
 * @param {import("../src/lib/store/articles-archive.js").ArchiveEntry[]} entries
 * @param {string} name
 */
const byNameOf = (entries, name) => text(entries.find((entry) => entry.name === name)?.data ?? new Uint8Array());

describe("the backup of everything", () => {
  it("is named for what it is and the day it was written on (D310)", () => {
    // The reader's own day, on both sides of midnight: half past midnight is
    // the day before in UTC east of Greenwich, and half past eleven at night
    // the day after west of it.
    assert.equal(backupFilename(new Date(2026, 10, 29, 0, 30).getTime()), "reread-backup-2026-11-29.zip");
    assert.equal(backupFilename(new Date(2026, 10, 29, 23, 30).getTime()), "reread-backup-2026-11-29.zip");
    // Month and day in two digits, so a folder of backups sorts by age.
    assert.equal(backupFilename(new Date(2027, 0, 5, 12).getTime()), "reread-backup-2027-01-05.zip");
  });

  it("carries the name the reader gave this device after the day, and nothing when they gave none (D310)", () => {
    const noon = new Date(2026, 10, 29, 12).getTime();
    assert.equal(backupFilename(noon, "mac"), "reread-backup-2026-11-29-mac.zip");
    assert.equal(backupFilename(noon, ""), "reread-backup-2026-11-29.zip");
    assert.equal(backupFilename(noon), "reread-backup-2026-11-29.zip");
    // A name of nothing a file name can hold is no name: no hyphen left
    // hanging before the ending.
    assert.equal(backupFilename(noon, " / . "), "reread-backup-2026-11-29.zip");
  });

  it("turns the device's name into a piece of a file name in plain ASCII: accents off, one hyphen for the rest", () => {
    assert.equal(fileLabel("mac"), "mac");
    assert.equal(fileLabel("My Mac"), "My-Mac");
    assert.equal(fileLabel("Boox Page_2"), "Boox-Page_2");
    // A letter with an accent loses it, and the letters that have none to
    // lose are written out: the file crosses devices, and a name outside
    // ASCII is the one that goes wrong on the way.
    assert.equal(fileLabel("Mój Boox"), "Moj-Boox");
    assert.equal(fileLabel("Łódź, żółw"), "Lodz-zolw");
    assert.equal(fileLabel("Büro Straße"), "Buro-Strasse");
    assert.equal(fileLabel("Cœur à côté"), "Coeur-a-cote");
    assert.equal(fileLabel("Señor Ñandú"), "Senor-Nandu");
    // Another script has no plain spelling here: its letters are hyphens,
    // and a name of nothing else is no name.
    assert.equal(fileLabel("планшет"), "");
    assert.equal(fileLabel("мій mac"), "mac");
    assert.match(fileLabel("Mój Mac / praca 2"), /^[A-Za-z0-9_-]+$/);
    // Composed and decomposed spellings of one letter make one name.
    assert.equal(fileLabel("Mo" + String.fromCodePoint(0x0301) + "j"), "Moj");
    assert.equal(fileLabel("M" + String.fromCodePoint(0x00f3) + "j"), "Moj");
    // Nothing typed can add a folder, climb out of one, or add an ending of
    // its own: every run of such characters is one hyphen, none at the ends.
    assert.equal(fileLabel("../../etc/passwd"), "etc-passwd");
    assert.equal(fileLabel("mac.exe"), "mac-exe");
    assert.equal(fileLabel('a\\b:c*d?e"f<g>h|i'), "a-b-c-d-e-f-g-h-i");
    assert.equal(fileLabel("  -- mac --  "), "mac");
    assert.equal(fileLabel(""), "");
  });

  it("says in its manifest what it holds", () => {
    const manifest = manifestOf(input());
    assert.deepEqual(manifest, {
      format: "reread-backup",
      scope: "everything",
      version: BACKUP_VERSION,
      createdAt: 1234,
      app: "0.5.56",
      holds: { phrases: 2, pairs: 2, highlights: 1, articles: 2, pictures: false, settings: true, books: 0, bookPictures: false },
    });
  });

  it("writes the manifest first, then each light part exactly as its own module writes it - the reading list is the page's stream (D222)", () => {
    const entries = backupEntries(input());
    assert.deepEqual(
      entries.map((entry) => entry.name),
      // The books' progress last of the light parts (D311) - written even with no
      // book to speak of, like every part of a backup of everything.
      // What the reader deleted after them (D359), the same way.
      [
        BACKUP_ENTRIES.manifest,
        BACKUP_ENTRIES.vocabulary,
        BACKUP_ENTRIES.highlights,
        BACKUP_ENTRIES.settings,
        BACKUP_ENTRIES.progress,
        BACKUP_ENTRIES.removed,
      ],
    );
    assert.deepEqual(JSON.parse(byNameOf(entries, BACKUP_ENTRIES.removed)), { format: "reread-removed", version: 1, removed: [] });
    assert.deepEqual(JSON.parse(byNameOf(entries, BACKUP_ENTRIES.progress)), { format: "reread-progress", version: 1, books: [] });
    const byName = new Map(entries.map((entry) => [entry.name, text(entry.data)]));
    const manifest = fromManifest(byName.get(BACKUP_ENTRIES.manifest) ?? "");
    assert.ok(manifest !== null);
    assert.equal(manifest.holds.phrases, 2);
    // Each part comes back through the reader it always had.
    assert.deepEqual(fromVocabularyFile(byName.get(BACKUP_ENTRIES.vocabulary) ?? "").rows, vocabularyRows(input().phrases));
    assert.equal(fromMarksCopy(byName.get(BACKUP_ENTRIES.highlights) ?? "").documents.length, 1);
    // Every setting but the device's name, which stays with the device (D310).
    const { deviceName: _stays, ...travels } = input().settings ?? DEFAULTS;
    assert.deepEqual(fromSettingsFile(byName.get(BACKUP_ENTRIES.settings) ?? ""), travels);
  });

  it("says whether the articles' pictures ride along by the light rows' account, before any is read (D222)", () => {
    const base = input();
    const illustrated = { ...article("three"), pictures: { count: 2, bytes: 4096 } };
    // Not asked for: none, whatever the rows say.
    assert.equal(manifestOf({ ...base, articles: [...base.articles, illustrated] }).holds.pictures, false);
    // Asked for, but no row promises any: none.
    assert.equal(manifestOf({ ...base, pictures: true }).holds.pictures, false);
    assert.equal(manifestOf({ ...base, pictures: true, articles: [...base.articles, illustrated] }).holds.pictures, true);
    assert.equal(fromManifest(JSON.stringify(manifestOf({ ...base, pictures: true, articles: [illustrated] })))?.holds.pictures, true);
  });

  it("leaves the settings out when not asked for, and still says so in the manifest", () => {
    const without = { ...input(), settings: null };
    assert.equal(manifestOf(without).holds.settings, false);
    assert.equal(backupEntries(without).some((entry) => entry.name === BACKUP_ENTRIES.settings), false);
  });

  it("reads a manifest with its claims healed, and none out of a text that is not one", () => {
    assert.equal(fromManifest("not json"), null);
    assert.equal(fromManifest(JSON.stringify({ format: "reread-articles" })), null);
    const healed = fromManifest(JSON.stringify({ format: "reread-backup", version: "2", holds: { phrases: -1, pictures: "yes" } }));
    assert.deepEqual(healed, {
      format: "reread-backup",
      scope: "everything",
      version: BACKUP_VERSION,
      createdAt: 0,
      app: "",
      holds: { phrases: 0, pairs: 0, highlights: 0, articles: 0, pictures: false, settings: false, books: 0, bookPictures: false },
    });
  });

  it("knows a file written by a newer re/read - the one thing the version gates", () => {
    const newer = fromManifest(JSON.stringify({ format: "reread-backup", version: BACKUP_VERSION + 1 }));
    assert.ok(newer !== null);
    assert.equal(isNewerBackup(newer), true);
    assert.equal(isNewerBackup(manifestOf(input())), false);
  });
});

describe("the books in the manifest (D218)", () => {
  it("says how many books the archive holds and whether their pictures ride along, and reads it back", () => {
    /** @type {import("../src/lib/store/book.js").BookMeta} */
    const plain = { id: "b-1", title: "A Novel", author: null, lang: null, segmentCount: 1, totalChars: 10, addedAt: 1, readAt: null, toc: [] };
    const base = { app: "0.5.60", now: 5, articles: [], marks: new Map(), pictures: false, positions: new Map(), phrases: [], highlights: [], settings: null };
    const without = manifestOf(base);
    assert.equal(without.holds.books, 0);
    assert.equal(without.holds.bookPictures, false);
    const withBooks = manifestOf({ ...base, books: [plain, { ...plain, id: "b-2", pictures: { count: 1, bytes: 100 } }] });
    assert.equal(withBooks.holds.books, 2);
    assert.equal(withBooks.holds.bookPictures, true);
    const read = fromManifest(JSON.stringify(withBooks));
    assert.equal(read?.holds.books, 2);
    assert.equal(read?.holds.bookPictures, true);
    // A manifest from before books says none.
    const older = fromManifest(JSON.stringify({ format: "reread-backup", version: 1, createdAt: 1, app: "0.5.59", holds: { articles: 3 } }));
    assert.equal(older?.holds.books, 0);
    assert.equal(older?.holds.bookPictures, false);
    assert.equal(BACKUP_ENTRIES.books, "books.json");
  });
});

describe("a selection in the backup's format (D218)", () => {
  it("says so in its manifest and leaves the vocabulary's entry out rather than writing it empty", () => {
    const base = { app: "0.5.60", now: 5, articles: [], marks: new Map(), pictures: false, positions: new Map(), phrases: [], highlights: [], settings: null };
    assert.equal(manifestOf(base).scope, "everything");
    const selection = manifestOf({ ...base, selection: true });
    assert.equal(selection.scope, "selection");
    assert.equal(fromManifest(JSON.stringify(selection))?.scope, "selection");
    assert.equal(fromManifest(JSON.stringify({ format: "reread-backup", version: 1 }))?.scope, "everything");
    const names = backupEntries({ ...base, selection: true }).map((entry) => entry.name);
    assert.deepEqual(names, [BACKUP_ENTRIES.manifest, BACKUP_ENTRIES.highlights]);
    assert.ok(backupEntries(base).map((entry) => entry.name).includes(BACKUP_ENTRIES.vocabulary), "the backup of everything lost its vocabulary");
    assert.equal(SELECTION_FILENAME, "reread-selection.zip");
  });
});
