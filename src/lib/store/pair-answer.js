/**
 * What the reader answered when a document asked about the language pair
 * (D327), kept on the document's own row.
 *
 * The pair is one setting for every page, and a text in another language
 * asks about it under the reader's bar (D324). Until D327 the answer lived
 * as long as the reader's tab: a book read over a month asked again every
 * day, and a pair switched for it had to be switched again after every
 * article read in between. The answer now stays with the document, both
 * ways round:
 *
 *   - `taken: true` - the reader pressed the switch. This pair is the
 *     document's own, and the reader takes it by itself when the document
 *     is opened under another one, saying so with the way back beside it.
 *   - `taken: false` - the reader closed the offer of this pair, or took
 *     the way back. This pair is not offered over the document again.
 *
 * It is a fact about this device - the pairs are the models and
 * dictionaries stored here - so it stays here: the row in the database and
 * its copy in the extension's storage carry it, the export files do not.
 * An answer whose pair this device no longer has reads as no answer for as
 * long as that is so.
 *
 * No imports, on purpose: the rows' own modules narrow with it, and they
 * are bundled into pages that have nothing to do with the reader.
 *
 * @typedef {{ from: string, to: string, taken: boolean }} PairAnswer
 */

/** A language tag as the settings keep one: `pl`, `pt-BR`, `zh-Hant`. */
const TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/**
 * The answer as it came back from a row, or nothing: both halves of the
 * pair and which way the answer went. Anything short of that reads as a
 * document nobody was asked about, which the next opening may ask again.
 *
 * @param {unknown} value
 * @returns {PairAnswer | null}
 */
export function asPairAnswer(value) {
  if (typeof value !== "object" || value === null) return null;
  const { from, to, taken } = /** @type {Record<string, unknown>} */ (value);
  if (typeof from !== "string" || !TAG.test(from)) return null;
  if (typeof to !== "string" || !TAG.test(to)) return null;
  if (typeof taken !== "boolean") return null;
  return { from, to, taken };
}
