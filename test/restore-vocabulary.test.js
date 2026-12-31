import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { bodyOf } from "./openings.js";

/**
 * The vocabulary of the backup of everything written back (D213): the rules
 * have their own tests (`restored`, `withRestoredCounts`, the file, the
 * protocol); this reads the call sites they meet at - the background
 * building each row from the file's own pair and day, handing it the counts,
 * rebuilding the copies when anything moved - and the router's door.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

describe("restoring the vocabulary from the backup of everything", () => {
  it("builds every row from the file's own pair and day, with its sentence and counts, whatever the settings say", async () => {
    const restoring = bodyOf(await source("background/vocabulary.js"), "restoreFromBackup");
    assert.notEqual(restoring.length, 0, "no restoreFromBackup in the background");
    assert.match(restoring, /langFrom: row\.langFrom,\s*langTo: row\.langTo,/, "the row does not land in its own pair");
    assert.match(restoring, /now: row\.createdAt \?\? now \+ at,/, "the file's day is not the row's");
    assert.match(restoring, /context: row\.context,/, "the sentence does not reach the row");
    // The counts, the learned mark (D224) over them - a phrase the file
    // says was learned comes back learned - and the moments of the reader's
    // changes (D357), the file's own and never this moment.
    assert.match(restoring, /rows\.push\(withMoments\(withLearnedAt\(withRestoredCounts\(built\.value, row\), row\.learnedAt\), row\.changed\)\);/, "the counts, the learned mark or the moments do not reach the row");
    assert.doesNotMatch(restoring, /withChange\(/, "a row from a file is dated as if the reader had just decided it");
    assert.doesNotMatch(restoring, /pairOf\(config\)|chosenPair|saveSentence/, "the restore is gated by the pair being read or by the sentence setting");
    // What the file decided later only when the request says the reader
    // asked (D311, D357), compared at this device's clock.
    assert.match(restoring, /const report = await restorePhrases\(rows, request\.newer === true, now\);/, "the rows do not go through the store's restore, or what is newer is taken unasked");
    // A phrase marked learned leaves the mirror, and with it the pages'
    // underlines; one put back to learning returns to it; a changed meaning
    // is what the bubble shows.
    assert.match(restoring, /const written =\s*report\.added \+ report\.sentenced \+ report\.counted \+ report\.learned \+ report\.relearned \+ report\.meanings \+ removed;\s*if \(written > 0 \|\| restored > 0\) await afterWrite\(config\);/, "a change never reaches the mirror and the copy");
    assert.match(restoring, /return ok\(\{ \.\.\.report, removed, invalid \}\);/, "the report leaves the broken rows out");
  });

  it("answers at the router's door, and nowhere a content script listens", async () => {
    const router = await source("background/index.js");
    assert.match(router, /case Message\.RESTORE_VOCABULARY:\s*return await restoreFromBackup\(request\);/, "the message has no door");
  });

  it("keeps the store's promise: a saved row is rewritten by the restore rule alone, never unasked, and nothing is written when nothing rises", async () => {
    const store = bodyOf(await source("lib/store/vocab.js"), "restorePhrases");
    assert.match(store, /const merged = restored\(existing, phrase, takeNewer, now\);\s*if \(merged === existing\) continue;\s*await promisify\(store\.put\(merged\)\);/, "a saved row is rewritten by something other than the restore rule, or rewritten unchanged");
    assert.match(await source("lib/store/vocab.js"), /export async function restorePhrases\(phrases, takeNewer = false, now = Number\.POSITIVE_INFINITY\)/, "what the file decided later is taken by default");
    assert.match(store, /if \(isLearned\(merged\) && !isLearned\(existing\)\) learned \+= 1;/, "the report does not count the phrases the file marked learned");
    // What the box changes is counted for the report (D357).
    assert.match(store, /if \(!isLearned\(merged\) && isLearned\(existing\)\) relearned \+= 1;/, "the report does not count the phrases the file put back to learning");
    assert.match(store, /if \(!sameMeanings\(merged, existing\)\) meanings \+= 1;/, "the report does not count the phrases whose meanings the file changed");
    assert.match(store, /return \{ added, skipped, sentenced, counted: risen, learned, relearned, meanings \};/, "the report leaves out what the box changed");
    assert.doesNotMatch(store, /resaved\(|translations:/, "a restore re-saves a phrase as a bubble would");
  });
});
