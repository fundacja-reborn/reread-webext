/**
 * What a device says about itself in the cloud (D364): its state, a ZIP of
 * the light things alone - and the names of the heavy ones, which are files
 * of their own (`layout.js`).
 *
 * The state is the backup of everything with nothing heavy in it: the same
 * manifest, vocabulary, highlights, books' progress and removals, each
 * written by the module that writes it into a file (`backup-file.js`). So
 * another device lays it against its own library by the rules an import
 * has, and a reader who opened one with `tools/decrypt.mjs` can hand it to
 * Import as it is. One entry is the cloud's own, `documents.json`: every
 * article and book of the list as its row, with where the reader stopped,
 * and under which name its text and its pictures stand in the folder.
 *
 * The settings are not in it: a device's theme, text size and voices are
 * that device's (D310). Nor is a document's answer about the language pair
 * (D327). The models and the dictionaries can be downloaded again.
 *
 * A name in the state is not a promise that the file is there. The state is
 * written first and the contents after it (`send.js`), and what is there is
 * said by the folder's own list - the only account of it that is never out
 * of date.
 */

import { asPosition } from "../reader/position.js";
import { filePosition } from "../store/articles-file.js";
import { backupEntries } from "../store/backup-file.js";
import { asBookMeta } from "../store/book.js";
import { isBookId } from "../store/books-file.js";
import { articleIdentity, bookIdentity } from "../store/removed.js";
import { asSavedMeta, savedArticle } from "../store/saved-article.js";
import { contentName } from "./layout.js";

/**
 * @typedef {import("./key.js").CloudKeys} CloudKeys
 * @typedef {import("../store/articles-archive.js").ArchiveEntry} ArchiveEntry
 * @typedef {import("../store/saved-article.js").SavedMeta} SavedMeta
 * @typedef {import("../store/book.js").BookMeta} BookMeta
 * @typedef {import("../reader/position.js").ReadingPosition} ReadingPosition
 */

/** The cloud's own entry, beside the backup's. */
export const DOCUMENTS_ENTRY = "documents.json";

const FORMAT = "reread-documents";
/** A higher one was written by a later re/read, and what it names is not known here. */
const VERSION = 1;

/** The one shape a content's name has (`layout.js`); a state naming another names nothing. */
const CONTENT_NAME = /^content-[0-9a-f]{64}$/;

/**
 * One content of this device's documents: the name it stands under, what it
 * is, and the row it belongs to. `weight` is about how many bytes it takes,
 * off the light row - for the bar, and for the order.
 *
 * @typedef {{ name: string, weight: number } & (
 *     { kind: "article", row: SavedMeta }
 *   | { kind: "article-pictures", row: SavedMeta }
 *   | { kind: "book", row: BookMeta }
 *   | { kind: "book-pictures", row: BookMeta }
 * )} Content
 */

/** What a text takes when its row does not say how long it is, and what a word of one does. */
const UNSAID_TEXT = 8_000;
const WORD_BYTES = 7;

/** The texts before the pictures: a sending cut short has then left the most there is to read. */
const ORDER = ["article", "book", "article-pictures", "book-pictures"];

/**
 * The names of an article's text and pictures. The address and the moment
 * of saving are the same on every device that got the article from another
 * one, and new when the page is saved again; the pictures say how many and
 * how large they are as well, because they can be downloaded later than the
 * text, or removed.
 *
 * @param {CloudKeys} keys
 * @param {SavedMeta} row
 * @returns {Promise<Content[]>}
 */
async function articleContents(keys, row) {
  const identity = articleIdentity(row.url);
  /** @type {Content[]} */
  const contents = [
    {
      name: await contentName(keys, "article", identity, [row.savedAt]),
      kind: "article",
      row,
      weight: row.words === undefined ? UNSAID_TEXT : row.words * WORD_BYTES,
    },
  ];
  if (row.pictures !== undefined) {
    const { count, bytes } = row.pictures;
    contents.push({
      name: await contentName(keys, "article-pictures", identity, [row.savedAt, count, bytes]),
      kind: "article-pictures",
      row,
      weight: bytes,
    });
  }
  return contents;
}

/**
 * The names of a book's text and pictures: by its title and author and by
 * how it is cut, never by its id. One `.epub` imported on two devices is
 * two ids and one text, and goes to the server once.
 *
 * @param {CloudKeys} keys
 * @param {BookMeta} row
 * @returns {Promise<Content[]>}
 */
async function bookContents(keys, row) {
  const identity = bookIdentity(row);
  const cut = [row.cut ?? 1, row.segmentCount, row.totalChars];
  /** @type {Content[]} */
  const contents = [{ name: await contentName(keys, "book", identity, cut), kind: "book", row, weight: row.totalChars }];
  if (row.pictures !== undefined) {
    const { count, bytes } = row.pictures;
    contents.push({
      name: await contentName(keys, "book-pictures", identity, [...cut, count, bytes]),
      kind: "book-pictures",
      row,
      weight: bytes,
    });
  }
  return contents;
}

/**
 * Every content of the device's documents, each name once, in the order
 * they are sent in: the texts, then the pictures, the newest documents
 * first.
 *
 * @param {CloudKeys} keys
 * @param {{ articles: SavedMeta[], books: BookMeta[] }} library
 * @returns {Promise<Content[]>}
 */
export async function contentsOf(keys, { articles, books }) {
  /** @type {Map<string, Content>} */
  const contents = new Map();
  for (const row of articles) for (const content of await articleContents(keys, row)) contents.set(content.name, content);
  for (const row of books) for (const content of await bookContents(keys, row)) contents.set(content.name, content);
  /** @param {Content} content */
  const bornAt = (content) => ("savedAt" in content.row ? content.row.savedAt : content.row.addedAt);
  return [...contents.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || bornAt(b) - bornAt(a));
}

/**
 * `documents.json`: which device this is by the reader's own name for it,
 * and every document's row.
 *
 * @param {{ articles: SavedMeta[], books: BookMeta[], positions: Map<string, ReadingPosition>, device: string }} library
 * @param {Content[]} contents
 * @returns {string}
 */
function documentsText({ articles, books, positions, device }, contents) {
  /** @type {Map<SavedMeta | BookMeta, { text?: string, pictures?: string }>} */
  const names = new Map();
  for (const { name, kind, row } of contents) {
    names.set(row, { ...names.get(row), [kind === "article" || kind === "book" ? "text" : "pictures"]: name });
  }
  /**
   * @param {SavedMeta | BookMeta} row
   * @param {string} docId
   */
  const rest = (row, docId) => {
    const position = positions.get(docId);
    const named = names.get(row) ?? {};
    return {
      ...(position === undefined ? {} : { position: filePosition(position) }),
      ...(named.text === undefined ? {} : { text: named.text }),
      ...(row.pictures === undefined || named.pictures === undefined
        ? {}
        : { pictures: { ...row.pictures, content: named.pictures } }),
    };
  };
  return `${JSON.stringify(
    {
      format: FORMAT,
      version: VERSION,
      device,
      articles: articles.map((article) => {
        const { pictures, pair, hostname, ...row } = article;
        void pictures;
        void pair;
        void hostname;
        return { ...row, ...rest(article, article.url) };
      }),
      books: books.map((book) => {
        const { pictures, pair, ...row } = book;
        void pictures;
        void pair;
        return { ...row, ...rest(book, book.id) };
      }),
    },
    null,
    2,
  )}\n`;
}

/**
 * What one sending says about the device, gathered in one moment.
 *
 * @typedef {{
 *   app: string,
 *   now: number,
 *   device: string,
 *   articles: SavedMeta[],
 *   books: BookMeta[],
 *   positions: Map<string, ReadingPosition>,
 *   phrases: import("../store/phrase.js").Phrase[],
 *   highlights: import("../store/marks-copy.js").CopyDoc[],
 *   removed: import("../store/removed.js").Removal[],
 * }} Library `device` is the reader's name for it, or empty
 */

/**
 * The entries of the state's archive.
 *
 * @param {Library} library
 * @param {Content[]} contents from `contentsOf`, over the same library
 * @returns {ArchiveEntry[]}
 */
export function stateEntries(library, contents) {
  const { app, now, positions, phrases, highlights, books, removed } = library;
  return [
    ...backupEntries({
      app,
      now,
      // The rows are in `documents.json`: `articles.json` is a file of whole
      // articles, and one without a text is not an article to it.
      articles: [],
      marks: new Map(),
      pictures: false,
      positions,
      phrases,
      highlights,
      settings: null,
      shelf: books,
      removed,
    }),
    { name: DOCUMENTS_ENTRY, data: new TextEncoder().encode(documentsText(library, contents)), deflate: true },
  ];
}

/**
 * One document of another device's list: its row as that device has it,
 * where its reader stopped there, and the names its text and its pictures
 * stand under - null for a name that is not one, which reads as a content
 * that is not on the server.
 *
 * @template Row
 * @typedef {{ row: Row, position: ReadingPosition | null, text: string | null, pictures: string | null }} Listed
 */

/**
 * @param {unknown} name
 * @returns {string | null}
 */
const asContentName = (name) => (typeof name === "string" && CONTENT_NAME.test(name) ? name : null);

/**
 * @template Row
 * @param {Record<string, unknown>} entry
 * @param {Row} row
 * @param {string} docId
 * @returns {Listed<Row>}
 */
function listed(entry, row, docId) {
  const { position, text, pictures } = entry;
  const named = /** @type {{ content?: unknown } | null | undefined} */ (pictures)?.content;
  return {
    row,
    position: typeof position === "object" && position !== null ? asPosition({ ...position, docId }) : null,
    text: asContentName(text),
    pictures: asContentName(named),
  };
}

/**
 * Reads what `documentsText` writes: every document another device has.
 * The rows go through the rules a row from the database does, an article's
 * address through the one a save does as well - it becomes a link. A row
 * that is no document is counted and left out, the rule of every file here.
 *
 * @param {string} text
 * @returns {{ ok: true, device: string, articles: Listed<SavedMeta>[], books: Listed<BookMeta>[], invalid: number }
 *   | { ok: false, fault: "newer" | "damaged" }} `device` is the name its reader gave it, or empty
 */
export function fromDocuments(text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, fault: "damaged" };
  }
  if (typeof parsed !== "object" || parsed === null) return { ok: false, fault: "damaged" };
  const { format, version, device, articles, books } = /** @type {Record<string, unknown>} */ (parsed);
  if (format !== FORMAT || typeof version !== "number") return { ok: false, fault: "damaged" };
  if (version > VERSION) return { ok: false, fault: "newer" };
  if (!Array.isArray(articles) || !Array.isArray(books)) return { ok: false, fault: "damaged" };
  let invalid = 0;
  /**
   * @template Row
   * @param {unknown[]} entries
   * @param {(entry: Record<string, unknown>) => Listed<Row> | null} read
   * @returns {Listed<Row>[]}
   */
  const each = (entries, read) =>
    entries.flatMap((entry) => {
      const one = typeof entry === "object" && entry !== null ? read(/** @type {Record<string, unknown>} */ (entry)) : null;
      if (one === null) invalid += 1;
      return one ?? [];
    });
  return {
    ok: true,
    device: typeof device === "string" ? device : "",
    articles: each(articles, (entry) => {
      const row = asSavedMeta(entry);
      const address = row === null ? null : savedArticle({ ...row, content: " " });
      if (row === null || address === null) return null;
      delete row.pair;
      return listed(entry, { ...row, hostname: address.hostname }, row.url);
    }),
    books: each(books, (entry) => {
      const row = asBookMeta(entry);
      if (row === null || !isBookId(row.id)) return null;
      delete row.pair;
      return listed(entry, row, row.id);
    }),
    invalid,
  };
}

/**
 * The contents a state refers to, or null when that cannot be told: not
 * this file, or a later version of it. Whoever clears the folder then
 * clears nothing - a name missed here is somebody's book deleted.
 *
 * @param {string} text `documents.json` of any device's state
 * @returns {Set<string> | null}
 */
export function contentsNamed(text) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { format, version, articles, books } = /** @type {Record<string, unknown>} */ (parsed);
  if (format !== FORMAT || version !== VERSION || !Array.isArray(articles) || !Array.isArray(books)) return null;
  /** @type {Set<string>} */
  const names = new Set();
  for (const row of [...articles, ...books]) {
    if (typeof row !== "object" || row === null) return null;
    const { text: own, pictures } = /** @type {{ text?: unknown, pictures?: { content?: unknown } | null }} */ (row);
    for (const name of [own, pictures?.content]) {
      if (name === undefined) continue;
      if (typeof name !== "string" || !CONTENT_NAME.test(name)) return null;
      names.add(name);
    }
  }
  return names;
}
