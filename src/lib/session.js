/**
 * Everything this extension keeps for the length of a browser session, which is
 * four numbers and nothing else.
 *
 * `storage.local` holds what has to survive a restart - the settings and the
 * copy of the vocabulary pages read. `storage.session` holds what must *not*:
 * tab ids. Ids start over when the browser does, so one written to `local`
 * would name a stranger's tab the next morning, and the toolbar button would
 * jump to it. Session storage lasts exactly as long as a tab id means anything,
 * and it survives the event page being killed, which a variable would not.
 *
 * No key carries anything about what is being read. The page the reader shows
 * travels as one answer to one question and is never written down - the
 * same answer O2 and O3 gave to storing context and source URLs, for the same
 * reason: an address is browsing history, and this extension does not keep any.
 */

import { webext } from "./browser.js";

/** Which tab the reader is, so pressing the button twice does not open two. */
export const READER_TAB_KEY = "readerTabId";

/** Which tab the saved-phrases page is, for the same reason. */
export const VOCAB_TAB_KEY = "vocabTabId";

/**
 * Which tab the settings are, for the same reason - since D147, when the
 * settings stopped being the browser's `openOptionsPage` and joined the
 * other two pages under one rule.
 */
export const SETTINGS_TAB_KEY = "settingsTabId";

/**
 * What the reader was last pointed at, and when: a tab to read, the
 * highlights page or the page of the sync (rows of the menu on the pages that
 * are not the reader). The
 * timestamp is not decoration: pressing the button twice on the same page has
 * to reach the reader, and a value that did not change is a
 * `storage.onChanged` that never fires.
 */
export const READER_SOURCE_KEY = "readerSource";

/** @typedef {{ tabId: number, at: number } | { marks: true, at: number } | { cloud: true, at: number }} ReaderSource */

/**
 * Whether the copy of the vocabulary has been looked for in this browser
 * session (D295). The background's start used to read the whole copy every
 * time, to write one for an installation that had none - half a megabyte
 * per thousand phrases, parsed and checked row by row, at every start of an
 * event page the browser puts down after half a minute of quiet. The case
 * it answers is one start per installation (`ensureBackup`), so once per
 * browser session is already generous; the flag goes with the session, and
 * the next browser start looks again.
 */
export const BACKUP_ENSURED_KEY = "vocabBackupEnsured";

/**
 * The marker the reader leaves in a tab's own `sessionStorage` as it walks to
 * the settings in that same tab (D139/D140), and the settings page's licence
 * to wear its back arrow. Not `storage.session`: the question is "did THIS
 * tab walk here from us", and the tab's own storage is the one store scoped
 * exactly like the question - shared by our two pages (same origin),
 * invisible to every other tab, gone with the tab. The referrer could not be
 * the witness: browsers carry referrers only between http(s) documents, and
 * an extension page's scheme is not one, so it reads empty on both engines
 * (the reason the arrow never showed, Michał's report from Chrome).
 */
export const BACK_ROAD_KEY = "reread.backRoad";

/**
 * @param {string} key
 * @param {WebExtBrowser["storage"]["session"]} session
 * @returns {Promise<number | null>}
 */
async function readTabId(key, session) {
  const stored = await session.get(key);
  const id = stored[key];
  return typeof id === "number" ? id : null;
}

/**
 * @param {string} key
 * @param {number | null} tabId
 * @param {WebExtBrowser["storage"]["session"]} session
 * @returns {Promise<void>}
 */
async function writeTabId(key, tabId, session) {
  if (tabId === null) await session.remove(key);
  else await session.set({ [key]: tabId });
}

/**
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<number | null>}
 */
export async function readReaderTab(session = webext().storage.session) {
  return readTabId(READER_TAB_KEY, session);
}

/**
 * @param {number | null} tabId
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function writeReaderTab(tabId, session = webext().storage.session) {
  await writeTabId(READER_TAB_KEY, tabId, session);
}

/**
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<number | null>}
 */
export async function readVocabTab(session = webext().storage.session) {
  return readTabId(VOCAB_TAB_KEY, session);
}

/**
 * @param {number | null} tabId
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function writeVocabTab(tabId, session = webext().storage.session) {
  await writeTabId(VOCAB_TAB_KEY, tabId, session);
}

/**
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<number | null>}
 */
export async function readSettingsTab(session = webext().storage.session) {
  return readTabId(SETTINGS_TAB_KEY, session);
}

/**
 * @param {number | null} tabId
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function writeSettingsTab(tabId, session = webext().storage.session) {
  await writeTabId(SETTINGS_TAB_KEY, tabId, session);
}

/**
 * The last press that pointed the reader somewhere: when it was made, and at
 * what. The reading list is no source (`clearReaderSource`) and still a
 * press, so the two are read apart (D401). With no press in this browser
 * session the stamp is 0.
 *
 * @typedef {{ at: number, source: ReaderSource | null }} ReaderPress
 */

/**
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<ReaderPress>}
 */
export async function readReaderPress(session = webext().storage.session) {
  const stored = await session.get(READER_SOURCE_KEY);
  const press = stored[READER_SOURCE_KEY];
  if (typeof press !== "object" || press === null) return { at: 0, source: null };
  const { tabId, at, marks, cloud } = /** @type {Record<string, unknown>} */ (press);
  if (typeof at !== "number") return { at: 0, source: null };
  if (marks === true) return { at, source: { marks: true, at } };
  if (cloud === true) return { at, source: { cloud: true, at } };
  return { at, source: typeof tabId === "number" ? { tabId, at } : null };
}

/**
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<ReaderSource | null>}
 */
export async function readReaderSource(session = webext().storage.session) {
  return (await readReaderPress(session)).source;
}

/**
 * @param {ReaderSource} source
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function writeReaderSource(source, session = webext().storage.session) {
  await session.set({ [READER_SOURCE_KEY]: source });
}

/**
 * Points the reader at nothing, which is how the reader ends up on its reading
 * list. Written rather than removed: the reader reacts to the key *changing*,
 * and removing a key that is already absent is a change nobody hears. The
 * value fails `readReaderSource`'s validation on purpose - a source with no
 * tab reads back as no source, and the timestamp is what makes each press an
 * event of its own.
 *
 * @param {() => number} [now]
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function clearReaderSource(now = Date.now, session = webext().storage.session) {
  await session.set({ [READER_SOURCE_KEY]: { at: now() } });
}

/**
 * Points the reader at the highlights page - the menu's Highlights row
 * pressed anywhere but the reader itself. Written for `clearReaderSource`'s
 * reason: the write is the signal a standing reader hears, and the timestamp
 * makes each press its own.
 *
 * @param {() => number} [now]
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function writeMarksSource(now = Date.now, session = webext().storage.session) {
  await session.set({ [READER_SOURCE_KEY]: { marks: true, at: now() } });
}

/**
 * Points the reader at the page of the sync (D393), on the terms of
 * `writeMarksSource`.
 *
 * @param {() => number} [now]
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function writeCloudSource(now = Date.now, session = webext().storage.session) {
  await session.set({ [READER_SOURCE_KEY]: { cloud: true, at: now() } });
}

/**
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<boolean>}
 */
export async function readBackupEnsured(session = webext().storage.session) {
  const stored = await session.get(BACKUP_ENSURED_KEY);
  return stored[BACKUP_ENSURED_KEY] === true;
}

/**
 * @param {WebExtBrowser["storage"]["session"]} [session]
 * @returns {Promise<void>}
 */
export async function writeBackupEnsured(session = webext().storage.session) {
  await session.set({ [BACKUP_ENSURED_KEY]: true });
}
