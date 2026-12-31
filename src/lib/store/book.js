/**
 * The shape of an imported book, with no database in sight - the same split
 * as `saved-article.js` next to `articles.js`, so that everything this module
 * decides runs under `node --test`.
 *
 * A book is metadata here and nothing else: its text lives as segments in
 * their own store, and the list must be renderable without a single one of
 * them entering memory. `readAt` means what it means for articles - set and
 * cleared only by hand, because opening a book is not reading it.
 */

import { asWordCount } from "../reader/length.js";
import { asPicturesSummary } from "../reader/pictures.js";
import { DOC_PARTS, asChanged } from "./changed.js";
import { asPairAnswer } from "./pair-answer.js";
import { asTags } from "./tags.js";
import { asOriginalTitle } from "./title.js";

/**
 * `toc` is the book's table of contents (D116): the h1-h3 rows of its own
 * segments, riding the metadata because it is read whenever the book is and
 * is dozens of entries at most (capped at import). Three states, and the
 * difference between the last two is what drives the backfill: an array is
 * a scanned book (possibly with nothing found - the empty array), `null` is
 * a row from before the TOC existed, still owed a scan.
 *
 * `pictures` is the row's account of the book's pictures (D183) - how many
 * rows stand under its id in the pictures store and what they take - the
 * same field, with the same meaning, an article's light row carries
 * (`saved-article.js`). Absent where there are none: a book from before
 * pictures, one whose file held none worth keeping, one whose reader
 * removed them.
 *
 * `cut` is the version of the cut the book's segments were made with
 * (D218, `BOOK_CUT_VERSION` at import; back from the backup as it was
 * written). Absent on rows from before the field, which read as the cut
 * of 1 - a book cut before pictures had a weight.
 *
 * `words` is how many words the whole book holds (D226), summed over its
 * segments at import - the same field, with the same meaning, an article's
 * light row carries (`saved-article.js`), so the list says how long a book
 * is the way it says it of an article. Absent on rows from before the
 * field, which the reader counts and fills the next time the book is
 * opened, the way it fills a missing table of contents.
 *
 * `originalTitle` is the title the book came with, kept where the reader
 * put one of their own in its place (D307, `title.js`) - an article's
 * field, and also the name the book is found by again between its two roads
 * into the list (`identityTitle`). Absent on a book whose title nobody
 * changed; an import never writes it.
 *
 * `pair` is what the reader answered when the book asked about the
 * language pair (D327, `pair-answer.js`) - an article's field. Absent on a
 * book nobody was asked about; an import never writes it, and the backup
 * file does not carry it (`books-file.js`).
 *
 * `tags` are the names the reader put on the book (D331, `tags.js`) - an
 * article's field. Absent on a book with none, and never empty.
 *
 * `changed` says when the reader last changed the title, the tags and the
 * read mark (D356, `changed.js`) - an article's field. Absent on a book
 * whose reader changed none of them; an import never writes it.
 *
 * @typedef {{
 *   id: string,
 *   title: string,
 *   originalTitle?: string,
 *   author: string | null,
 *   lang: string | null,
 *   segmentCount: number,
 *   totalChars: number,
 *   addedAt: number,
 *   readAt: number | null,
 *   toc: import("../book/toc.js").TocEntry[] | null,
 *   pictures?: import("../reader/pictures.js").PicturesSummary,
 *   cut?: number,
 *   words?: number,
 *   pair?: import("./pair-answer.js").PairAnswer,
 *   tags?: string[],
 *   changed?: import("./changed.js").Changed,
 * }} BookMeta
 */

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isCount(value) {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * A short token worth carrying, or nothing - the same rule the articles
 * apply to `dir` and `lang`, because these end up as attributes and labels.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function keptWord(value) {
  if (typeof value !== "string") return null;
  const word = value.trim();
  return word.length > 0 && word.length <= 80 ? word : null;
}

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isIndex(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * A table of contents narrowed entry by entry, or nothing. All or nothing
 * on purpose: one torn entry means the field cannot be trusted, and `null`
 * is the state the backfill heals - a partial list kept instead would read
 * as scanned and stand forever.
 *
 * @param {unknown} value
 * @returns {import("../book/toc.js").TocEntry[] | null}
 */
function asToc(value) {
  if (!Array.isArray(value)) return null;
  /** @type {import("../book/toc.js").TocEntry[]} */
  const entries = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) return null;
    const { title, level, segmentIndex, blockIndex } = /** @type {Record<string, unknown>} */ (
      entry
    );
    if (typeof title !== "string" || title.length === 0) return null;
    if (level !== 1 && level !== 2 && level !== 3) return null;
    if (!isIndex(segmentIndex) || !isIndex(blockIndex)) return null;
    entries.push({ title, level, segmentIndex, blockIndex });
  }
  return entries;
}

/**
 * Builds the row an import writes, or nothing when what came out of the file
 * is not a book anybody could open: no id to find it by again, no title to
 * show (the caller falls back to the file's name before asking), or not a
 * single segment of text.
 *
 * @param {{
 *   id: string,
 *   title: string,
 *   author?: string | null,
 *   lang?: string | null,
 *   segmentCount: number,
 *   totalChars: number,
 *   addedAt: number,
 *   toc?: import("../book/toc.js").TocEntry[],
 *   pictures?: import("../reader/pictures.js").PicturesSummary | null,
 *   cut?: number,
 *   words?: number,
 *   tags?: readonly string[],
 * }} input
 * @returns {BookMeta | null}
 */
export function bookRecord({ id, title, author, lang, segmentCount, totalChars, addedAt, toc, pictures, cut, words, tags }) {
  if (typeof id !== "string" || id.length === 0) return null;
  const shown = typeof title === "string" ? title.trim() : "";
  if (shown.length === 0) return null;
  if (!isCount(segmentCount)) return null;
  if (typeof totalChars !== "number" || !Number.isFinite(totalChars) || totalChars <= 0) return null;
  if (typeof addedAt !== "number" || !Number.isFinite(addedAt)) return null;
  const kept = asPicturesSummary(pictures);
  const tagged = asTags(tags);

  return {
    id,
    title: shown,
    author: keptWord(author),
    lang: keptWord(lang),
    segmentCount,
    totalChars: Math.floor(totalChars),
    addedAt,
    readAt: null,
    // An import always scanned - a torn list is written as "scanned, nothing
    // found", never as the null that would put a fresh book in the backfill
    // queue for a list the import itself could not produce.
    toc: asToc(toc) ?? [],
    // The field stands only where there are pictures, as on an article's row.
    ...(kept === null ? {} : { pictures: kept }),
    // The cut's version rides only as a count - anything else is no version.
    ...(isCount(cut) ? { cut } : {}),
    // The words as the import summed them (D226); zero is a count too.
    ...(asWordCount(words) === null ? {} : { words }),
    // The tags a text came with (D333: a Markdown file's front matter), by
    // the store's own rule; the field stands only on a book that has some.
    ...(tagged.length === 0 ? {} : { tags: tagged }),
  };
}

/**
 * A row as it came back from the database, narrowed field by field. The lean
 * is toward keeping it - the segments behind it are somebody's book - but a
 * row without an id or without a single segment names nothing to open, and
 * reads as absent.
 *
 * @param {unknown} value
 * @returns {BookMeta | null}
 */
export function asBookMeta(value) {
  if (typeof value !== "object" || value === null) return null;
  const { id, title, originalTitle, author, lang, segmentCount, totalChars, addedAt, readAt, toc, pictures, cut, words, pair, tags, changed } =
    /** @type {Record<string, unknown>} */ (value);
  if (typeof id !== "string" || id.length === 0) return null;
  if (!isCount(segmentCount)) return null;
  const kept = asPicturesSummary(pictures);
  const counted = asWordCount(words);
  const shown = typeof title === "string" && title.length > 0 ? title : id;
  const original = asOriginalTitle(originalTitle, shown);
  const answered = asPairAnswer(pair);
  const tagged = asTags(tags);
  const moments = asChanged(changed, DOC_PARTS);

  return {
    id,
    title: shown,
    // Only where the reader changed the title (D307), as on an article's row.
    ...(original === undefined ? {} : { originalTitle: original }),
    author: keptWord(author),
    lang: keptWord(lang),
    segmentCount: /** @type {number} */ (segmentCount),
    totalChars:
      typeof totalChars === "number" && Number.isFinite(totalChars) && totalChars > 0
        ? totalChars
        : 0,
    addedAt: typeof addedAt === "number" && Number.isFinite(addedAt) ? addedAt : 0,
    readAt: typeof readAt === "number" && Number.isFinite(readAt) ? readAt : null,
    // Absent on rows from before D116 and whenever an entry does not narrow;
    // both read as "still owed a scan", which the next open provides.
    toc: asToc(toc),
    // As on an article's row: the field stands only where there are pictures.
    ...(kept === null ? {} : { pictures: kept }),
    // Absent on rows from before D218, and whenever what stands there is
    // not a count; both read as the cut of 1.
    ...(isCount(cut) ? { cut } : {}),
    // Absent on rows from before D226, and whenever what stands there is
    // not a count; both read as "not counted yet", owed to the next open.
    ...(counted === null ? {} : { words: counted }),
    // Only where the reader answered the word about the pair (D327).
    ...(answered === null ? {} : { pair: answered }),
    // Only on a book that wears tags (D331), as on an article's row.
    ...(tagged.length === 0 ? {} : { tags: tagged }),
    // Only where the reader changed the title, the tags or the read mark
    // since the moments are kept (D356), as on an article's row.
    ...(moments === undefined ? {} : { changed: moments }),
  };
}

/**
 * A stored segment: its blocks of markup, its weight, and - where its
 * blocks show any (D183) - which of the book's pictures they ask for, by
 * their rows' indexes, so an opening of one part reads that part's
 * pictures and no other's.
 *
 * @typedef {{ blocks: string[], charCount: number, pictures?: number[] }} StoredSegment
 */

/**
 * A stored segment's blocks, or null for a row not worth rendering. The
 * blocks are our own rebuilt markup, but they are narrowed all the same -
 * the same wariness the article content gets on its way out. A list of
 * pictures that will not read is no list: the part opens with its pictures
 * hidden, as a torn row of theirs would leave it.
 *
 * @param {unknown} value
 * @returns {StoredSegment | null}
 */
export function asSegment(value) {
  if (typeof value !== "object" || value === null) return null;
  const { blocks, charCount, pictures } = /** @type {Record<string, unknown>} */ (value);
  if (!Array.isArray(blocks) || blocks.length === 0) return null;
  if (!blocks.every((block) => typeof block === "string")) return null;
  const shown = asPictureIndexes(pictures);
  return {
    blocks: /** @type {string[]} */ (blocks),
    charCount: typeof charCount === "number" && Number.isFinite(charCount) ? charCount : 0,
    ...(shown === null ? {} : { pictures: shown }),
  };
}

/**
 * The picture indexes a segment names, each once and in order, or nothing
 * for an absent or torn list - and for an empty one, which is one shape
 * with absent.
 *
 * @param {unknown} value
 * @returns {number[] | null}
 */
function asPictureIndexes(value) {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (!value.every(isIndex)) return null;
  return [...new Set(/** @type {number[]} */ (value))].sort((a, b) => a - b);
}
