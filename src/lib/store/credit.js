/**
 * Who wrote an article and what the site calls itself (D390): the line under
 * a title, as the page said it when the article was read there.
 *
 * Both are kept on the article's row, each in its own field and only where
 * the page named one. Without them the line stood over a page read live and
 * was gone over the same article opened from the list, whose text no longer
 * holds the name: the extractor takes the author's line out of the text it
 * returns.
 *
 * Pure, and with one rule for what is shown and what is stored, so that the
 * line reads the same through both doors.
 *
 * @typedef {{ byline?: string, siteName?: string }} Credit
 */

/**
 * The longest name kept, of either kind. A page's metadata is whatever the
 * page put there; a list of a dozen authors fits, a paragraph does not.
 */
export const CREDIT_LIMIT = 300;

/**
 * One name as it is worth showing and storing: whitespace of every kind
 * folded to one space, the ends trimmed, the length held without cutting a
 * character in half. Nothing when that leaves nothing.
 *
 * @param {unknown} value
 * @returns {string | undefined}
 */
function asName(value) {
  if (typeof value !== "string") return undefined;
  const folded = value.replace(/\s+/gu, " ").trim();
  const characters = Array.from(folded);
  const kept = characters.length <= CREDIT_LIMIT ? folded : characters.slice(0, CREDIT_LIMIT).join("").trimEnd();
  return kept.length > 0 ? kept : undefined;
}

/**
 * The two names out of anything that may carry them - what the extractor
 * returned, a row from the database, an entry of a file. A name that is not
 * there has no field, so a row without them keeps the shape it always had.
 *
 * @param {{ byline?: unknown, siteName?: unknown }} from
 * @returns {Credit}
 */
export function asCredit({ byline, siteName }) {
  const author = asName(byline);
  const site = asName(siteName);
  return {
    ...(author === undefined ? {} : { byline: author }),
    ...(site === undefined ? {} : { siteName: site }),
  };
}

/**
 * The names in the order the line under the title says them.
 *
 * @param {Credit} credit
 * @returns {string[]}
 */
export function creditNames({ byline, siteName }) {
  return [byline, siteName].filter((name) => name !== undefined);
}

/**
 * The row with the names the page gives now, or null when there is nothing to
 * write. Only for a row that holds neither - every article saved before the
 * fields: a row that has a name keeps what was stored with its text.
 *
 * @template {Credit} R
 * @param {R} row
 * @param {Credit} credit
 * @returns {R | null}
 */
export function credited(row, credit) {
  if (creditNames(row).length > 0 || creditNames(credit).length === 0) return null;
  return { ...row, ...credit };
}
