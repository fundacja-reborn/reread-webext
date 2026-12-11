/**
 * A dictionary's road onto the device, from an archive's address or from
 * files in hand to rows in the database - the part of it that is the same
 * whichever page was pressed.
 *
 * It lived in the settings page until the reader learned to fetch the pair a
 * text calls for without leaving the text (D326): two pages that write
 * dictionaries must write them the same way - the staged files an interrupted
 * import is picked up from (D137), the one-import-at-a-time lock, the swap an
 * update ends with (D320), the promise a cancel keeps - and two copies of
 * that would be two promises to keep in step. What differs between the pages
 * stays with them: where the sentences are shown (`say`), and what a page
 * does once the dictionary is in - the function hands the record back for
 * that and does nothing of the kind itself.
 *
 * Extension pages only: the database is the extension's own, and the lock is
 * the browser's Web Lock, shared by every page of this origin.
 */

import { plural, megabytes, t } from "../i18n.js";
import { describeDictDownloadProblem, downloadArchive } from "./download.js";
import { shownName } from "./display-name.js";
import {
  aliasesOf,
  describeImportProblem,
  dictionaryFromZip,
  entriesOf,
  isDictionaryFile,
  openDictionary,
} from "./import.js";
import { entriesReadFrom, rowBatches } from "./rows.js";
import { beginImport, deleteDictionary, finishImport, listDictionaries, openWriter, stageSources } from "./store.js";
import { describeZipProblem, readZip } from "./zip.js";

/**
 * @param {unknown} error
 * @returns {string}
 */
function message(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * @param {number} count
 * @returns {string}
 */
function words(count) {
  return plural(count, "words");
}

/**
 * Downloads an archive and takes the files of one dictionary out of it.
 *
 * A function of its own so that what it returns is all that survives it: the
 * archive and the unpacked members it was cut from live in this frame, and
 * this frame is gone by the time the dictionary is being written. The caller's
 * frame lives for the whole import, and an archive held there would be an
 * archive held in memory for the whole import.
 *
 * @param {string} url
 * @param {AbortSignal} signal
 * @param {((progress: import("./download.js").DictDownloadProgress) => void) | undefined} onProgress
 * @param {{ anyHost?: boolean }} [options] `anyHost` for an address the reader pasted (D187): followed wherever its host sends it
 * @returns {Promise<{ ok: true, value: { base: string, files: import("./import.js").DictionaryFiles, host: string, modified: number | null } } | { ok: false, text: string, tone: "idle" | "error" }>}
 *   `host` is the one that answered - the one asked, unless the address led elsewhere;
 *   `modified` is when it says the archive was last written, or null when it does not say
 */
export async function fetchDictionaryFiles(url, signal, onProgress, { anyHost = false } = {}) {
  const result = await downloadArchive(url, { signal, onProgress, anyHost });
  if (!result.ok) {
    return {
      ok: false,
      text: describeDictDownloadProblem(result.problem, result.detail),
      tone: result.problem === "cancelled" ? "idle" : "error",
    };
  }

  // Only the dictionary's own files are inflated: the pictures a Wiktionary
  // build ships beside them by the hundred stay packed and cost nothing.
  const zip = await readZip(result.value, { wanted: isDictionaryFile });
  if (!zip.ok) return { ok: false, text: describeZipProblem(zip.problem, zip.detail), tone: "error" };

  const sorted = dictionaryFromZip(zip.value);
  if (!sorted.ok) {
    return { ok: false, text: describeImportProblem(sorted.problem, sorted.detail), tone: "error" };
  }

  return { ok: true, value: { ...sorted.value, host: result.host, modified: result.modified } };
}

/**
 * @returns {Promise<void>} a turn of the event loop, so the status line can paint
 */
function breathe() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * One import at a time across every page of this extension, not just this one.
 *
 * The settings page can be open twice, the reader writes dictionaries too
 * (D326), and since D137 an unfinished import is
 * a row with a Continue button on it: a second page pressing that while the
 * first is still writing would have two writers on one dictionary. A Web Lock
 * is held for the length of an import and released by the browser the moment
 * the page holding it is gone - killed, closed or navigated away - which is
 * exactly the distinction a resume needs: a lock still held means "being
 * added somewhere else", a lock free means "nobody is, go on". No permission,
 * no timer, nothing to go stale. Where the API is missing, imports run
 * unguarded, as they did before.
 */
const IMPORT_LOCK = "reread-dictionary-import";

/**
 * @param {() => Promise<void>} work
 * @returns {Promise<boolean>} false when another page holds the lock, and the work did not run
 */
export async function withImportLock(work) {
  if (!("locks" in navigator)) {
    await work();
    return true;
  }
  return await navigator.locks.request(IMPORT_LOCK, { ifAvailable: true }, async (lock) => {
    if (lock === null) return false;
    await work();
    return true;
  });
}

/**
 * @returns {Promise<boolean>} whether some page - this one included - is importing right now
 */
export async function importHeld() {
  if (!("locks" in navigator)) return false;
  const { held = [] } = await navigator.locks.query();
  return held.some((lock) => lock.name === IMPORT_LOCK);
}

/**
 * @param {import("./import.js").FileSource} source
 * @returns {Blob} the same bytes as something the database stores as a file
 */
function blobOf(source) {
  if (source instanceof Blob) return source;
  // Nothing here is backed by shared memory; the narrower type is what a
  // Blob part has to be.
  return new Blob([/** @type {Uint8Array<ArrayBuffer> | ArrayBuffer} */ (source)]);
}

/**
 * The half of an import every source shares: files in, a dictionary in the
 * database or a sentence about why not. The file picker and the catalogue
 * differ only in where the files and the languages come from - and in which
 * status line they talk to, which is why `say` travels as an argument.
 *
 * The files are kept in the database before anything is read from them
 * (D137): an import on a small tablet can be killed at any moment, and what
 * it needs to go on is the files the page no longer has. The dictionary's row
 * exists from this moment as well, unready and with a provisional name - its
 * real one arrives with the first batch.
 *
 * A download from the catalogue says two more things, and both go on the
 * dictionary's record before its first row: where its archive came from
 * (`source`), and - for an update - which dictionary it takes the place of
 * (`replaces`). On the record, because an import picked up after the page
 * was killed (D137) is finished by a page that never saw the press.
 *
 * @param {import("./import.js").DictionaryFiles} files
 * @param {{ base: string, langFrom: string, langTo: string, say: (text: string, tone?: "idle" | "busy" | "error") => void, signal?: AbortSignal,
 *   source?: { sourceUrl: string, sourceModified?: number }, replaces?: string }} job
 * @returns {Promise<import("./store.js").Dictionary | null>} the dictionary now stored, or null when none is
 */
export async function storeDictionary(files, { base, langFrom, langTo, say, signal, source, replaces }) {
  /** @type {import("./store.js").Dictionary | null} */
  let dictionary = null;
  try {
    say(t("options_reading_file", base), "busy");
    dictionary = await beginImport({
      name: base,
      langFrom,
      langTo,
      credit: null,
      ...(source === undefined ? {} : { source }),
      ...(replaces === undefined ? {} : { replaces }),
    });
    await stageSources(dictionary.id, {
      ifo: blobOf(files.ifo),
      idx: blobOf(files.idx),
      dict: blobOf(files.dict),
      ...(files.syn === undefined ? {} : { syn: blobOf(files.syn) }),
    });

    // Staging the files is the slowest thing written before a single row is;
    // a press during it takes everything staged away with it rather than
    // waiting for the first batch to notice.
    if (signal?.aborted) {
      await deleteDictionary(dictionary.id);
      say(t("download_cancelled"));
      return null;
    }

    const opened = await openDictionary(files, { fallbackName: base });
    if (!opened.ok) {
      await deleteDictionary(dictionary.id);
      say(describeImportProblem(opened.problem, opened.detail), "error");
      return null;
    }

    return await runImport(opened.value, dictionary, { say, progress: null, signal });
  } catch (error) {
    // Whatever went wrong, the half-written dictionary is invisible and now
    // also gone, files and all: an import that failed with a sentence is not
    // one to offer going on with.
    if (dictionary !== null) await deleteDictionary(dictionary.id).catch(() => undefined);
    say(t("options_add_dictionary_failed", message(error)), "error");
    return null;
  }
}

/**
 * The rows, batch after batch, from wherever the import stands.
 *
 * The dictionary is read and written in step, one batch at a time: a batch
 * is handed to the database, the next one is keyed while the first is being
 * written, and nothing of either outlives its write. Whatever the files
 * weigh, what this page holds is the unpacked .dict file and one batch. Each
 * batch lands together with where the import stands after it, so a page
 * killed between two batches has lost nothing but the batch in flight.
 *
 * @param {import("./import.js").OpenDictionary} opened
 * @param {import("./store.js").Dictionary} dictionary
 * @param {{ say: (text: string, tone?: "idle" | "busy" | "error") => void, progress: import("./store.js").ImportProgress | null, signal?: AbortSignal }} job
 * @returns {Promise<import("./store.js").Dictionary | null>} the dictionary as it is now stored - for the
 *   page to act on: the pair it may bring, the lists that show it - or null when it is not
 */
export async function runImport(opened, dictionary, { say, progress, signal }) {
  const { name, credit } = opened;
  const total = opened.words + opened.synonyms;
  const batches = rowBatches(
    dictionary.id,
    {
      entries: entriesOf(opened, { readFrom: entriesReadFrom(progress) }),
      aliases: aliasesOf(opened),
    },
    { resume: progress },
  );

  const writer = await openWriter(dictionary.id);
  let appended = progress?.appended ?? 0;
  /** @type {import("./rows.js").RowSummary | null} */
  let summary = null;
  try {
    let step = batches.next();
    while (!step.done) {
      // Where a cancel lands: the batch in flight is finished and written -
      // an abandoned write is exactly what D137's resume was built to avoid
      // - and nothing after it is read.
      if (signal?.aborted) break;
      const batch = step.value;
      const writing = writer.put(batch.rows, batch.additions, {
        name,
        credit,
        progress: { ...batch.progress, total, appended },
      });
      say(t("options_storing_dictionary", [name, batch.done.toLocaleString(), total.toLocaleString()]), "busy");
      // The next batch is keyed while this one is on its way to the disk.
      step = batches.next();
      appended += await writing;
      // Waiting on the write yields too, but not for long enough to be sure
      // the status line painted; a hidden page has nobody to paint for, and
      // its timers are throttled to a second each.
      if (document.visibilityState === "visible") await breathe();
    }
    if (step.done) summary = step.value;
  } finally {
    writer.close();
  }

  if (summary === null) {
    // Cancelled. Nothing of it stays: the rows written so far, the files
    // staged beside them and the unready row itself go together, because
    // "Download cancelled. Nothing was saved." is a promise and a dictionary
    // half in the database is not nothing.
    await deleteDictionary(dictionary.id);
    say(t("download_cancelled"));
    return null;
  }

  if (summary.entryCount === 0) {
    // Every entry pointed past the end of the file, or none had a word in
    // it: what the index promised turned out to be nothing, and nothing is
    // what stays.
    await deleteDictionary(dictionary.id);
    say(describeImportProblem("no_entries", summary.skipped === 0 ? undefined : `${summary.skipped}`), "error");
    return null;
  }

  // Asked before the last word is written, because that is what takes the
  // old dictionary away: whether there still is one to take the place of.
  // One deleted while its update was on the way leaves the new build simply
  // added, and the line below says which of the two happened.
  const replacing =
    dictionary.replaces !== undefined && (await listDictionaries()).some((one) => one.id === dictionary.replaces);

  const ready = await finishImport(dictionary.id, {
    entryCount: summary.entryCount,
    aliasCount: summary.aliasCount,
    bytes: summary.bytes + appended,
  });

  const unreadable = summary.skipped === 0 ? "" : ` ${plural(summary.skipped, "options_skipped_entries")}`;
  // An update says so, under the name the dictionary goes on being shown by
  // (`finishImport` has just handed it the old one's); a new dictionary is
  // still known only by what its file calls it.
  say(
    (replacing
      ? t("options_updated_dictionary", [shownName(ready), words(ready.entryCount), megabytes(ready.bytes)])
      : t("options_added_dictionary", [ready.name, words(ready.entryCount), megabytes(ready.bytes)])) + unreadable,
  );
  return ready;
}
