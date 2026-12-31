import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { asMark, inheritedChanges, markRecord, reanchorMarks, sameNote } from "../src/lib/reader/marks.js";
import { fromArticlesFile, toArticlesFile } from "../src/lib/store/articles-file.js";
import { MARK_PARTS, MarkPart } from "../src/lib/store/changed.js";
import { asMarksBackup, marksBackupOf } from "../src/lib/store/marks-backup.js";
import { fromMarksCopy, marksImportPlan, planWrites, rowsOfPlan, toMarksCopy } from "../src/lib/store/marks-copy.js";
import { notePartOf } from "../src/lib/store/marks.js";
import { savedArticle } from "../src/lib/store/saved-article.js";

/**
 * When the reader last changed a highlight's colour or note, and the note on
 * a whole document (D358): the moments a backup carried between the reader's
 * own devices tells the later version by.
 */

/** @typedef {import("../src/lib/reader/marks.js").Mark} Mark */
/** @typedef {import("../src/lib/store/marks-copy.js").CopyDoc} CopyDoc */

/** @param {string} path */
const source = (path) => readFile(new URL(`../src/${path}`, import.meta.url), "utf8");

/**
 * @param {string} script
 * @param {string} name
 * @returns {string} the function's text, to the next function at the margin
 */
function bodyOf(script, name) {
  const at = script.search(new RegExp(`\\n(?:export )?(?:async )?function\\*? ${name}\\(`));
  assert.notEqual(at, -1, `no function ${name}`);
  const rest = script.slice(at + 1);
  const end = rest.search(/\n(?:export )?(?:async )?function\*? /);
  return end === -1 ? rest : rest.slice(0, end);
}

const NOW = 100_000;
const URL_ONE = "https://example.com/one";

/**
 * A mark over `text` in block `block`; the quote's length places the end.
 * `colored` and `noted` are the moments its colour and its note were last
 * changed.
 *
 * @param {string} text
 * @param {{ block?: number, note?: string, color?: string, colored?: number, noted?: number }} [how]
 * @returns {Mark}
 */
function mark(text, { block = 0, note, color = "yellow", colored, noted } = {}) {
  const built = markRecord({
    segmentIndex: 0,
    start: { block, offset: 0 },
    end: { block, offset: text.length },
    color,
    createdAt: 500,
    text,
    ...(note === undefined ? {} : { note }),
    changed: { ...(colored === undefined ? {} : { color: colored }), ...(noted === undefined ? {} : { note: noted }) },
  });
  assert.ok(built !== null);
  return built;
}

/**
 * One article's document as a file carries it.
 *
 * @param {Mark[]} marks
 * @param {{ note?: string, noteAt?: number }} [words]
 * @returns {CopyDoc}
 */
function fileDoc(marks, words = {}) {
  return { kind: "article", url: URL_ONE, title: "One", marks, ...words };
}

/**
 * The library with that one article and what stands on it.
 *
 * @param {Mark[]} marks
 * @param {{ note?: string, noteAt?: number }} [words]
 * @returns {import("../src/lib/store/marks-copy.js").MarksLibrary}
 */
function here(marks, { note, noteAt } = {}) {
  return {
    articles: [{ url: URL_ONE, title: "One" }],
    books: [],
    marks: new Map(marks.length === 0 ? [] : [[URL_ONE, marks]]),
    notes: new Map(note === undefined ? [] : [[URL_ONE, note]]),
    noteMoments: new Map(noteAt === undefined ? [] : [[URL_ONE, noteAt]]),
  };
}

const ASKED = { newer: true, now: NOW };

describe("the moments of a highlight's changes (D358)", () => {
  it("names a highlight's colour and its note, each with a moment of its own", () => {
    // And the moment it came to be as it is (D360), which the reader does not edit.
    assert.deepEqual({ ...MarkPart }, { COLOR: "color", NOTE: "note", RESTORED: "restored" });
    assert.deepEqual([...MARK_PARTS], ["color", "note", "restored"]);
  });

  it("are kept on the record only as moments, and a mark never changed has no field", () => {
    assert.equal("changed" in mark("a quote"), false);
    assert.deepEqual(mark("a quote", { colored: 7000 }).changed, { color: 7000 });
    assert.deepEqual(mark("a quote", { colored: 7000, noted: 8000 }).changed, { color: 7000, note: 8000 });
    for (const broken of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal("changed" in mark("a quote", { colored: broken }), false, String(broken));
    }
  });

  it("come back from a row or a file with the mark, and what is not a moment is dropped without the mark", () => {
    const stored = { ...mark("a quote", { note: "why", noted: 7000 }) };
    assert.deepEqual(asMark(stored), stored);
    for (const broken of [{ note: "7000" }, null, 5, { title: 5 }, {}]) {
      const narrowed = asMark({ ...stored, changed: broken });
      assert.ok(narrowed !== null, "a broken moment cost the mark");
      assert.equal("changed" in narrowed, false, JSON.stringify(broken));
      assert.equal(narrowed.note, "why");
    }
    assert.deepEqual(asMark({ ...stored, changed: { note: 7000, color: "x", read: 9 } })?.changed, { note: 7000 });
  });

  it("stay with a mark laid against another cut of its book", () => {
    const book = [["Before the quote. A line worth keeping. After it."]];
    const moved = mark("A line worth keeping.", { noted: 7000, note: "why" });
    const laid = reanchorMarks(book, [moved]);
    assert.equal(laid.marks.length, 1);
    assert.deepEqual(laid.marks[0]?.changed, { note: 7000 });
    assert.equal(laid.marks[0]?.note, "why");
  });

  it("tell a change of a note by the words, a missing note and an empty one reading alike", () => {
    assert.equal(sameNote(mark("q"), mark("q", { color: "green" })), true);
    assert.equal(sameNote(mark("q"), mark("q", { note: "why" })), false);
    assert.equal(sameNote({}, { note: "" }), true);
  });

  it("give a mark grown out of others the latest moment of the notes it inherits, and none for its colour", () => {
    assert.equal(inheritedChanges([]), undefined);
    assert.equal(inheritedChanges([mark("a"), mark("b", { block: 1, colored: 9000 })]), undefined);
    assert.deepEqual(
      inheritedChanges([mark("a", { noted: 3000 }), mark("b", { block: 1 }), mark("c", { block: 2, noted: 9000, colored: 9500 })]),
      { note: 9000 },
    );
  });
});

describe("the later version of a highlight wins, part by part (D358)", () => {
  it("gives a mark that stands on both the colour and the note the file changed later, and nothing else of the file's mark", () => {
    const standing = mark("a quote", { note: "first thought", noted: 2000 });
    const theirs = { ...mark("a quote", { color: "green", note: "second thought", colored: 5000, noted: 6000 }), createdAt: 999 };
    const plan = marksImportPlan([fileDoc([theirs])], here([standing]), ASKED);
    assert.equal(plan.updated, 1);
    assert.equal(plan.added, 0);
    assert.equal(plan.twins, 0, "a mark that took the file's version is not one left out");
    assert.deepEqual(plan.targets[0]?.marks, [{ ...standing, color: "green", note: "second thought", changed: { color: 5000, note: 6000 } }]);
    assert.equal(plan.targets[0]?.updated, 1);
    assert.equal(planWrites(plan), true);
  });

  it("takes the colour and the note each by its own moment: a colour changed there does not undo a note written here", () => {
    // Here: a note written at 6000. There: the colour changed at 7000, on a mark that has no note.
    const standing = mark("a quote", { note: "written here", noted: 6000 });
    const theirs = mark("a quote", { color: "green", colored: 7000 });
    const taken = marksImportPlan([fileDoc([theirs])], here([standing]), ASKED).targets[0]?.marks[0];
    assert.deepEqual(taken, { ...standing, color: "green", changed: { note: 6000, color: 7000 } });
    // And back: the device that changed the colour takes the note.
    const back = marksImportPlan([fileDoc([standing])], here([theirs]), ASKED).targets[0]?.marks[0];
    assert.equal(back?.color, "green");
    assert.equal(back?.note, "written here");
    assert.deepEqual(back?.changed, { color: 7000, note: 6000 });
  });

  it("takes a note off a mark when the file took it off later", () => {
    const standing = mark("a quote", { note: "to delete", noted: 2000 });
    const plan = marksImportPlan([fileDoc([mark("a quote", { noted: 6000 })])], here([standing]), ASKED);
    const taken = plan.targets[0]?.marks[0];
    assert.ok(taken !== undefined);
    assert.equal("note" in taken, false);
    assert.deepEqual(taken.changed, { note: 6000 });
  });

  it("leaves a mark alone when the file's change is earlier, at the same moment, or has no moment", () => {
    const standing = mark("a quote", { color: "green", colored: 5000 });
    for (const colored of [4000, 5000, undefined]) {
      const theirs = mark("a quote", { color: "pink", ...(colored === undefined ? {} : { colored }) });
      const plan = marksImportPlan([fileDoc([theirs])], here([standing]), ASKED);
      assert.equal(plan.updated, 0, String(colored));
      assert.equal(plan.twins, 1, String(colored));
      assert.deepEqual(plan.targets, [], String(colored));
      assert.equal(planWrites(plan), false);
    }
    // A mark never changed here is older than any dated change there.
    const plain = marksImportPlan([fileDoc([mark("a quote", { color: "pink", colored: 4000 })])], here([mark("a quote")]), ASKED);
    assert.equal(plain.updated, 1);
    // The moment of another part says nothing of this one.
    const other = marksImportPlan([fileDoc([mark("a quote", { color: "pink", noted: 9000 })])], here([standing]), ASKED);
    assert.equal(other.updated, 0);
    // The note by the same rule: a tie is nobody's later version.
    const noted = mark("a quote", { note: "mine", noted: 5000 });
    for (const at of [4000, 5000]) {
      assert.equal(marksImportPlan([fileDoc([mark("a quote", { note: "theirs", noted: at })])], here([noted]), ASKED).updated, 0, String(at));
    }
  });

  it("changes nothing that stands without the reader asking - the import as it always was", () => {
    const standing = mark("a quote", { colored: 2000 });
    const theirs = mark("a quote", { color: "green", note: "later", colored: 6000, noted: 6000 });
    for (const how of [undefined, {}, { newer: false, now: NOW }]) {
      const plan = marksImportPlan([fileDoc([theirs, mark("another", { block: 3 })])], here([standing]), how);
      assert.equal(plan.updated, 0);
      assert.equal(plan.twins, 1);
      assert.equal(plan.added, 1, "a mark that is not here is still added");
      assert.deepEqual(plan.targets[0]?.marks[0], standing);
    }
  });

  it("writes nothing when the later version says what stands here", () => {
    const standing = mark("a quote", { color: "green", note: "same", colored: 2000, noted: 2000 });
    const plan = marksImportPlan([fileDoc([mark("a quote", { color: "green", note: "same", colored: 6000, noted: 6000 })])], here([standing]), ASKED);
    assert.equal(plan.updated, 0);
    assert.equal(planWrites(plan), false);
  });

  it("holds a moment from a clock set ahead to this device's present", () => {
    const standing = mark("a quote", { colored: 90_000 });
    const ahead = mark("a quote", { color: "pink", colored: 10_000_000 });
    const plan = marksImportPlan([fileDoc([ahead])], here([standing]), ASKED);
    assert.deepEqual(plan.targets[0]?.marks[0]?.changed, { color: NOW }, "written as changed now, never later");
    const present = marksImportPlan([fileDoc([ahead])], here([mark("a quote", { colored: NOW })]), ASKED);
    assert.equal(present.updated, 0, "what was changed here at this moment is not older than a date held to it");
    // A note's moment is held the same way.
    const noteAhead = mark("a quote", { note: "theirs", noted: 10_000_000 });
    const held = marksImportPlan([fileDoc([noteAhead])], here([mark("a quote", { note: "mine", noted: 90_000 })]), ASKED);
    assert.deepEqual(held.targets[0]?.marks[0]?.changed, { note: NOW });
    assert.equal(marksImportPlan([fileDoc([noteAhead])], here([mark("a quote", { note: "mine", noted: NOW })]), ASKED).updated, 0);
  });

  it("leaves both devices with the same colour and note after the file went each way", () => {
    const one = mark("a quote", { color: "green", colored: 3000 });
    const two = mark("a quote", { note: "written later", noted: 4000 });
    const onOne = marksImportPlan([fileDoc([two])], here([one]), ASKED).targets[0]?.marks[0];
    const onTwo = marksImportPlan([fileDoc([one])], here([two]), ASKED).targets[0]?.marks[0];
    assert.ok(onOne !== undefined && onTwo !== undefined);
    assert.equal(onOne.color, "green");
    assert.equal(onOne.note, "written later");
    assert.deepEqual([onTwo.color, onTwo.note, onTwo.changed], [onOne.color, onOne.note, { note: 4000, color: 3000 }]);
    assert.deepEqual(onOne.changed, { color: 3000, note: 4000 });
  });
});

describe("the later version of a document's note wins (D358)", () => {
  it("lands the file's note where none stands and none was ever taken off, with the moment it carries - asked or not", () => {
    for (const how of [undefined, ASKED]) {
      const dated = marksImportPlan([fileDoc([], { note: "about it", noteAt: 6000 })], here([]), how);
      assert.equal(dated.notes, 1);
      assert.equal(dated.renoted, 0, "a note added where none stood is no change of a note");
      assert.equal(dated.targets[0]?.note, "about it");
      assert.equal(dated.targets[0]?.noteAt, 6000);
      const undated = marksImportPlan([fileDoc([], { note: "about it" })], here([]), how);
      assert.equal(undated.notes, 1);
      assert.equal("noteAt" in (undated.targets[0] ?? {}), false, "a file without a moment gives the note none");
    }
  });

  it("replaces the note standing here with the one written later in the file, only when asked", () => {
    const file = [fileDoc([], { note: "second version", noteAt: 6000 })];
    const mine = here([], { note: "first version", noteAt: 2000 });
    const plan = marksImportPlan(file, mine, ASKED);
    assert.equal(plan.renoted, 1);
    assert.equal(plan.notes, 0);
    assert.equal(plan.targets[0]?.note, "second version");
    assert.equal(plan.targets[0]?.noteAt, 6000);
    assert.equal(plan.targets[0]?.noted, true);
    const unasked = marksImportPlan(file, mine);
    assert.equal(unasked.renoted, 0);
    assert.deepEqual(unasked.targets, []);
    // A note never dated here is older than any dated one there.
    assert.equal(marksImportPlan(file, here([], { note: "first version" }), ASKED).renoted, 1);
  });

  it("takes the note off when the file took it off later, and keeps it off against an older file", () => {
    const gone = [fileDoc([mark("a quote")], { noteAt: 6000 })];
    const mine = here([mark("a quote")], { note: "to delete", noteAt: 2000 });
    const plan = marksImportPlan(gone, mine, ASKED);
    assert.equal(plan.renoted, 1);
    const target = plan.targets[0];
    assert.ok(target !== undefined);
    assert.equal("note" in target, false);
    assert.equal(target.noteAt, 6000);
    // The other way round: taken off here at 6000, the file still has the words from 2000.
    const stale = [fileDoc([mark("a quote")], { note: "to delete", noteAt: 2000 })];
    const removed = here([mark("a quote")], { noteAt: 6000 });
    for (const how of [undefined, ASKED]) {
      const kept = marksImportPlan(stale, removed, how);
      assert.equal(kept.notes + kept.renoted, 0, "a note the reader took off came back");
      assert.deepEqual(kept.targets, []);
    }
    // A file without a moment does not bring it back either: taken off is not "never had one".
    assert.deepEqual(marksImportPlan([fileDoc([mark("a quote")], { note: "to delete" })], removed, ASKED).targets, []);
    // Written again there after it was taken off here: the later words land, when asked.
    const rewritten = marksImportPlan([fileDoc([], { note: "new words", noteAt: 9000 })], removed, ASKED);
    assert.equal(rewritten.renoted, 1);
    assert.equal(rewritten.targets[0]?.note, "new words");
  });

  it("keeps the note here when the file's is earlier, at the same moment, or the file says nothing of a note", () => {
    const mine = here([], { note: "mine", noteAt: 5000 });
    for (const words of [{ note: "theirs", noteAt: 4000 }, { note: "theirs", noteAt: 5000 }, { note: "theirs" }, {}]) {
      const plan = marksImportPlan([fileDoc([mark("a quote")], words)], mine, ASKED);
      assert.equal(plan.renoted, 0, JSON.stringify(words));
      assert.equal(plan.targets[0]?.noted, false, JSON.stringify(words));
      assert.equal(plan.targets[0]?.note, "mine");
    }
  });

  it("holds a note's moment from a clock set ahead to this device's present", () => {
    const plan = marksImportPlan([fileDoc([], { note: "theirs", noteAt: 10_000_000 })], here([], { note: "mine", noteAt: 90_000 }), ASKED);
    assert.equal(plan.targets[0]?.noteAt, NOW);
    assert.equal(marksImportPlan([fileDoc([], { note: "theirs", noteAt: 10_000_000 })], here([], { note: "mine", noteAt: NOW }), ASKED).renoted, 0);
  });

  it("counts a document once, however many of the file's entries name it", () => {
    const file = [fileDoc([], { note: "second", noteAt: 6000 }), fileDoc([], { note: "third", noteAt: 7000 })];
    const plan = marksImportPlan(file, here([], { note: "first", noteAt: 2000 }), ASKED);
    assert.equal(plan.renoted, 1);
    assert.equal(plan.targets[0]?.note, "third");
  });
});

describe("the rows a plan hands to the store (D358)", () => {
  it("names the note only where the plan changes it - the words and their moment, or no words for a note taken off", () => {
    const landing = marksImportPlan([fileDoc([mark("a quote")], { note: "about it", noteAt: 6000 })], here([]), ASKED);
    assert.deepEqual(rowsOfPlan(landing), [{ docId: URL_ONE, marks: [mark("a quote")], noted: true, note: "about it", noteAt: 6000 }]);
    const removal = marksImportPlan([fileDoc([], { noteAt: 6000 })], here([mark("a quote")], { note: "old", noteAt: 2000 }), ASKED);
    assert.deepEqual(rowsOfPlan(removal), [{ docId: URL_ONE, marks: [mark("a quote")], noted: true, noteAt: 6000 }]);
    // A target that only receives marks says nothing of the note: the store keeps what stands.
    const marksOnly = marksImportPlan([fileDoc([mark("another", { block: 2 })])], here([mark("a quote")], { note: "mine" }), ASKED);
    assert.deepEqual(rowsOfPlan(marksOnly), [{ docId: URL_ONE, marks: [mark("a quote"), mark("another", { block: 2 })] }]);
  });
});

describe("the moments in every copy (D358)", () => {
  it("travel in the highlights file: a mark's with the mark, a document's note's beside the note", () => {
    const doc = fileDoc([mark("a quote", { color: "green", colored: 7000 })], { note: "about it", noteAt: 6000 });
    const text = toMarksCopy([doc]);
    assert.match(text, /"note": "about it",\s*"noteAt": 6000,/);
    assert.match(text, /"changed": \{\s*"color": 7000\s*\}/);
    assert.deepEqual(fromMarksCopy(text).documents, [doc]);
  });

  it("write a document left with nothing but the moment its note was taken off, and read it back", () => {
    const gone = fileDoc([], { noteAt: 6000 });
    const { documents, invalid } = fromMarksCopy(toMarksCopy([gone, fileDoc([])]));
    assert.equal(invalid, 0);
    assert.deepEqual(documents, [gone], "a document with nothing at all is still not written");
    // What is not a moment is no moment: the entry then holds nothing, and is counted as unreadable.
    const broken = fromMarksCopy(JSON.stringify({ format: "reread-highlights", version: 1, documents: [{ kind: "article", url: URL_ONE, title: "One", marks: [], noteAt: "6000" }] }));
    assert.deepEqual(broken, { documents: [], invalid: 1 });
  });

  it("travel with an article's marks in the reading list's file", () => {
    const article = savedArticle({ url: URL_ONE, title: "One", content: "<p>a quote</p>", dir: null, lang: "en", savedAt: 10 });
    assert.ok(article !== null);
    const marks = new Map([[URL_ONE, [mark("a quote", { colored: 7000 })]]]);
    const { articles } = fromArticlesFile(toArticlesFile([article], marks));
    assert.deepEqual(articles[0]?.marks?.[0]?.changed, { color: 7000 });
  });

  it("come back from the copy in storage.local, also for a note that is gone", () => {
    const marks = new Map([[URL_ONE, [mark("a quote", { noted: 7000 })]]]);
    const notes = new Map([[URL_ONE, "about it"]]);
    const moments = new Map([[URL_ONE, 6000], ["https://example.com/two", 8000]]);
    const titles = new Map([[URL_ONE, { kind: /** @type {const} */ ("article"), title: "One" }]]);
    const backup = marksBackupOf(marks, titles, 42, notes, moments);
    assert.deepEqual(backup.docs.map((doc) => [doc.docId, doc.note, doc.noteAt, doc.marks.length]), [
      [URL_ONE, "about it", 6000, 1],
      ["https://example.com/two", undefined, 8000, 0],
    ]);
    const back = asMarksBackup(JSON.parse(JSON.stringify(backup)));
    assert.deepEqual(back, backup);
    assert.deepEqual(back?.docs[0]?.marks[0]?.changed, { note: 7000 });
    // A moment that is not one is dropped; an entry left with nothing is no entry.
    const narrowed = asMarksBackup({ version: 1, writtenAt: 1, docs: [{ docId: "x", kind: "article", title: "X", marks: [], noteAt: "8000" }] });
    assert.deepEqual(narrowed?.docs, []);
    // Without the moments the copy is what it was.
    assert.deepEqual(marksBackupOf(marks, titles, 42, notes).docs[0], { docId: URL_ONE, kind: "article", title: "One", marks: marks.get(URL_ONE), note: "about it" });
  });

  it("are read off a stored row as the fields a row is written with", () => {
    assert.deepEqual(notePartOf({ docId: "x", marks: [], note: "words", noteAt: 6000 }), { note: "words", noteAt: 6000 });
    assert.deepEqual(notePartOf({ docId: "x", marks: [], noteAt: 6000 }), { noteAt: 6000 }, "a note taken off keeps its moment");
    assert.deepEqual(notePartOf({ docId: "x", marks: [], note: "words" }), { note: "words" });
    assert.deepEqual(notePartOf({ docId: "x", marks: [], note: "words", noteAt: "6000" }), { note: "words" });
    assert.deepEqual(notePartOf(undefined), {});
    assert.deepEqual(notePartOf({ docId: "x", marks: [] }), {});
  });
});

describe("who writes the moments of highlights and document notes (D358)", () => {
  it("the reader dates a mark's note and its colour with the press, and only a real change is written", async () => {
    const reader = await source("reader/reader.js");
    const noting = bodyOf(reader, "applyNoteInDoc");
    assert.match(noting, /const next = markRecord\(withChange\(\{ \.\.\.mark, note: text \}, MarkPart\.NOTE, Date\.now\(\)\)\);\s*if \(next === null \|\| \(next\.note \?\? ""\) === \(mark\.note \?\? ""\)\) return;/, "a note saved unchanged is dated, or a changed one is not");
    const byAnchor = bodyOf(reader, "writeNoteByAnchor");
    assert.match(byAnchor, /const next = markRecord\(withChange\(\{ \.\.\.found, note: text \}, MarkPart\.NOTE, Date\.now\(\)\)\);\s*if \(next === null \|\| \(next\.note \?\? ""\) === \(found\.note \?\? ""\)\) return false;/);
    assert.match(reader, /if \(target === null \|\| active\.color === ink\) return;\s*\/\/ A new colour is a change of the mark, dated by the press \(D358\)\.\s*const next = markRecord\(withChange\(\{ \.\.\.active, color: ink \}, MarkPart\.COLOR, Date\.now\(\)\)\);/, "a new colour is not dated, or the same colour is");
    // No other place rebuilds a mark with another colour or note, and none without a moment.
    assert.equal([...reader.matchAll(/markRecord\(withChange\(\{ \.\.\.\w+, (?:note|color): \w+ \}, MarkPart\.(?:NOTE|COLOR), Date\.now\(\)\)\)/g)].length, 3);
    assert.equal([...reader.matchAll(/markRecord\(\{ \.\.\.\w+, (?:note|color): /g)].length, 0, "a mark is rebuilt with another colour or note and no moment");
  });

  it("a mark grown out of others keeps the moment of the note it inherits", async () => {
    const reader = await source("reader/reader.js");
    assert.match(reader, /note: mergedNote\(plan\.absorbed\),[\s\S]{0,400}?changed: \{\s*\.\.\.inheritedChanges\(plan\.absorbed\),/);
  });

  it("the document's note is dated by its three writers, and the store keeps the moment only when the note changes", async () => {
    const reader = await source("reader/reader.js");
    const applying = bodyOf(reader, "applyDocNote");
    assert.match(applying, /const at = Date\.now\(\);/);
    assert.equal([...applying.matchAll(/await putDocNote\(target\.url, text, at\);/g)].length, 2);
    assert.match(bodyOf(reader, "onMarksDocNotePress"), /await putDocNote\(scope, text, Date\.now\(\)\);/);
    assert.equal([...reader.matchAll(/putDocNote\(/g)].length, 3, "a writer of the document's note is not checked here");
    const store = await source("lib/store/marks.js");
    const putting = bodyOf(store, "putDocNote");
    assert.match(putting, /const noteAt = note !== row\?\.note && isMoment\(at\) \? at : row\?\.noteAt;/, "a note saved unchanged takes a new moment, or a changed one takes none");
  });

  it("the store carries the note's moment wherever it carries the note", async () => {
    const store = await source("lib/store/marks.js");
    // A row survives as long as it says anything: a mark, a note, or when a note was taken off.
    assert.match(bodyOf(store, "writeRow"), /if \(marks\.length === 0 && note === undefined && noteAt === undefined\) \{\s*await promisify\(stores\.marks\.delete\(docId\)\);/);
    assert.match(bodyOf(store, "putMarks"), /await writeRow\(stores, docId, marks, notePartOf\(await promisify\(stores\.marks\.get\(docId\)\)\)\);/, "writing the marks drops the note's moment");
    const rows = bodyOf(store, "putMarksRows");
    assert.match(rows, /if \(noted !== true\) \{\s*await writeRow\(stores, docId, marks, notePartOf\(await promisify\(stores\.marks\.get\(docId\)\)\)\);\s*continue;/, "a row that says nothing of the note does not keep the one standing");
    assert.match(rows, /\.\.\.\(isMoment\(noteAt\) \? \{ noteAt \} : \{\}\),/);
    // The copy's restore and the article writes that replace a row.
    assert.match(store, /\.\.\.\(doc\.noteAt === undefined \? \{\} : \{ noteAt: doc\.noteAt \}\),/, "the copy restores a note without its moment");
    const articles = await source("lib/store/articles.js");
    assert.match(articles, /const words = notePartOf\(await promisify\(stores\.marks\.get\(article\.url\)\)\);\s*await promisify\(stores\.marks\.delete\(article\.url\)\);\s*if \(words\.note !== undefined \|\| words\.noteAt !== undefined\) \{\s*await promisify\(stores\.marks\.put\(\{ docId: article\.url, marks: \[\], \.\.\.words \}\)\);/, "an article saved again loses the moment of its note");
    assert.match(articles, /stores\.marks\.put\(\{ docId: article\.url, marks: written, \.\.\.notePartOf\(standing\) \}\)/);
    assert.doesNotMatch(articles, /noteOfRow/);
  });

  it("the export hands the note's moment to the backup, and a book's note moves to its new copy with its moment", async () => {
    const reader = await source("reader/reader.js");
    const docs = bodyOf(reader, "marksDocs");
    assert.match(docs, /const noteAt = noteMoments\.get\(docId\);\s*if \(\(kept === undefined && note === undefined && noteAt === undefined\) \|\| !wanted\(docId\)\) return null;/);
    assert.match(bodyOf(reader, "copyDocOf"), /\.\.\.\(doc\.noteAt === undefined \? \{\} : \{ noteAt: doc\.noteAt \}\),/);
    // The notes file is for reading: a document that holds only the moment
    // its note was taken off has no words to show there.
    assert.match(bodyOf(reader, "exportMarksPage"), /\.filter\(\s*\(doc\) => doc\.marks\.length > 0 \|\| doc\.note !== undefined,\s*\);/);
    const replacing = bodyOf(reader, "runReplace");
    assert.match(replacing, /getDocNotePart\(older\.id\),/);
    assert.match(replacing, /marks: laid\.marks,[\s\S]{0,120}?\.\.\.words,/);
  });

  it("is promised in the user guide and in the privacy note", async () => {
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /A highlight that is on both devices takes the colour you changed there later than here, and the note you changed there later than here, each on its own\./);
    assert.match(guide, /The note on a whole document follows the file when you changed it there later than here, also when you deleted it there\./);
    assert.match(guide, /A highlight or a note changed in an older version of re\/read has no date and stays as it is here\./);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /a highlight's colour and note, and the note on a whole document/);
  });
});
