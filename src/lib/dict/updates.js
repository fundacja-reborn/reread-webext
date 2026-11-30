/**
 * Whether the catalogue holds a newer build of a dictionary than the one on
 * this device - the dictionaries' twin of `updateAvailable` in
 * `models/upstream.js`, and a different rule, because the two hosts publish
 * differently.
 *
 * Mozilla keeps every training run of a model at an address of its own, so a
 * model's address is its version. WikDict rebuilds an archive in place: the
 * address never changes and only its date does. So a dictionary's version is
 * a moment - when its archive was last written - and the listing the update
 * button already asks for says that moment for every archive it lists. No
 * request is made to learn it: the listing is read on the press it was always
 * read on, and the archive's own date arrives with the archive.
 *
 * Two things have to be known about a stored dictionary before anything is
 * claimed about it:
 *
 * - **which archive it is.** A dictionary downloaded from the catalogue since
 *   this rule was written carries the address it came from (`sourceUrl`). One
 *   stored before that carries nothing, and is recognised by what its own
 *   file calls it: WikDict ends every title with its pair in brackets -
 *   "język polski-English FreeDict+WikDict dictionary (pl-en)" - and a book
 *   that says so about itself is that archive's book, whichever way it got
 *   here. Any other dictionary - one added from files, one from a pasted
 *   address - is nobody's to update, and nothing is said about it.
 * - **how new it is.** The date recorded with the download (`sourceModified`)
 *   when there is one. For a dictionary stored before dates were recorded,
 *   the moment it was added: an archive cannot have been written after it was
 *   downloaded, so a listing dated later than that names a newer build. An
 *   upper bound, never a guess the other way - it can miss a rebuild that
 *   happened before the dictionary was added, and cannot invent one.
 *
 * Pure, so `node --test` can reach every branch.
 */

/**
 * @typedef {import("./catalog.js").CatalogDictionary} CatalogDictionary
 */

/**
 * What these rules read off a stored dictionary - less than the whole record,
 * so a test can say exactly what a verdict depends on.
 *
 * @typedef {object} Held
 * @property {string} id
 * @property {string} name what the .ifo calls it
 * @property {string} langFrom
 * @property {string} langTo
 * @property {number} addedAt epoch milliseconds
 * @property {boolean} ready
 * @property {string} [sourceUrl]
 * @property {number} [sourceModified]
 * @property {string} [replaces]
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * The date an nginx listing writes beside a file - `26-Nov-2026 10:18` - as a
 * moment. The listing is in UTC (nginx's default, and what WikDict's archives
 * confirm in their own `Last-Modified`), English month names always.
 *
 * @param {string} text
 * @returns {number | null} epoch milliseconds, or null for anything else
 */
export function listingDate(text) {
  const parts = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2})$/.exec(text.trim());
  if (parts === null) return null;
  const month = MONTHS.indexOf((parts[2] ?? "").toLowerCase());
  if (month < 0) return null;

  const day = Number(parts[1]);
  const year = Number(parts[3]);
  const hour = Number(parts[4]);
  const minute = Number(parts[5]);
  const at = Date.UTC(year, month, day, hour, minute);
  // `Date.UTC` rolls a 31st of November over into December rather than
  // refusing it; a date that does not read back as itself was not a date.
  const read = new Date(at);
  if (read.getUTCDate() !== day || read.getUTCMonth() !== month || read.getUTCHours() !== hour) return null;
  return at;
}

/**
 * A `Last-Modified` header as a moment.
 *
 * @param {string | null} header
 * @returns {number | null} epoch milliseconds, or null when there is no date in it
 */
export function httpDate(header) {
  if (header === null || header.trim() === "") return null;
  const at = Date.parse(header);
  return Number.isSafeInteger(at) && at > 0 ? at : null;
}

/**
 * What a download from the catalogue writes down about where it came from.
 *
 * The date is the later of the two things said about these bytes: what the
 * list in hand says of the archive, and what the archive's own answer said.
 * They are the same moment when the list is fresh. The answer's is the truth
 * when the list is old - it lists a build the host has replaced since. And
 * the list's own word is what the next list will be compared with, so should
 * a listing ever be written in another clock than the archives' own, the
 * later of the two still settles after one update instead of offering the
 * same one for ever.
 *
 * @param {CatalogDictionary} entry the catalogue row that was pressed
 * @param {number | null} answered the archive's own `Last-Modified`
 * @returns {{ sourceUrl: string, sourceModified?: number }}
 */
export function sourceOf(entry, answered) {
  const known = Math.max(entry.modified ?? 0, answered ?? 0);
  return known > 0 ? { sourceUrl: entry.url, sourceModified: known } : { sourceUrl: entry.url };
}

/**
 * The record of an update once it is whole: itself, where the dictionary it
 * replaces stood and under the name the reader gave that one.
 *
 * Those two are the reader's own work - the order arranged with the arrows
 * (D122), the name typed in the row's field (D199) - and an update that sent
 * the book to the end of the list under its file's name would undo both for
 * the sake of a newer word list.
 *
 * @template {{ rank: number, displayName?: string }} T
 * @param {T} fresh the new build's record
 * @param {{ rank: number, displayName?: string }} replaced the record it takes over from
 * @returns {T}
 */
export function inPlaceOf(fresh, replaced) {
  const { displayName: _, ...rest } = fresh;
  return /** @type {T} */ ({
    ...rest,
    rank: replaced.rank,
    ...(replaced.displayName === undefined ? {} : { displayName: replaced.displayName }),
  });
}

/**
 * The catalogue's archive a stored dictionary is a build of, if any.
 *
 * @param {Held} dictionary
 * @param {CatalogDictionary[]} catalog
 * @returns {CatalogDictionary | null}
 */
export function archiveOf(dictionary, catalog) {
  if (dictionary.sourceUrl !== undefined) {
    return catalog.find((entry) => entry.url === dictionary.sourceUrl) ?? null;
  }

  // Stored before sources were recorded: only the book's own word for what it
  // is. Both halves are asked for - the name of the project and the pair in
  // brackets at the very end - because a pair alone is what any dictionary of
  // two languages might end its title with.
  const name = dictionary.name.trim();
  const named = name.includes("WikDict") && name.endsWith(`(${dictionary.langFrom}-${dictionary.langTo})`);
  if (!named) return null;
  return catalog.find((entry) => entry.from === dictionary.langFrom && entry.to === dictionary.langTo) ?? null;
}

/**
 * The archive to update a stored dictionary from - or null, which is every
 * other case: not from the catalogue, the list has no date for it, the list's
 * build is the one already here, or its replacement is already on the way.
 *
 * @param {Held} dictionary
 * @param {CatalogDictionary[]} catalog the list on screen
 * @param {Held[]} [stored] every dictionary here, the unfinished ones included
 * @returns {CatalogDictionary | null}
 */
export function updateFor(dictionary, catalog, stored = []) {
  if (!dictionary.ready) return null;

  // An update that was interrupted stands in the list as a row with Continue
  // on it. Offering the update again beside it would start a second copy of
  // the same archive, and leave the first one behind as a duplicate.
  if (stored.some((other) => !other.ready && other.replaces === dictionary.id)) return null;

  const archive = archiveOf(dictionary, catalog);
  if (archive === null || archive.modified === undefined) return null;

  const held = dictionary.sourceModified ?? dictionary.addedAt;
  return archive.modified > held ? archive : null;
}
