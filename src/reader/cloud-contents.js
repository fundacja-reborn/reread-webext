/**
 * The bytes of a copy in the reader's cloud (D364): a state's archive and
 * each document's text or pictures as a small archive of its own, before
 * they are sealed (`lib/cloud/sealed.js`). Ordinary ZIP files, so that what
 * `tools/decrypt.mjs` opens can be opened by anything.
 *
 * What is inside is described in `docs/SEALED-FORMAT.md`:
 *
 *   article            article.json - the text as the reader shows it
 *   article-pictures   pictures.json, and the pictures it names
 *   book               book.json - the book's parts
 *   book-pictures      pictures.json, and the pictures it names
 *
 * None of them says which document it is - no address, no title and no id:
 * the state that names the file does (`lib/cloud/state.js`). A book's id
 * least of all: it is another one on each device, and the file is shared.
 *
 * And the way back (D365): another device's state as the parts an import's
 * frame is made of, and a document put together from its row there and the
 * bytes of its text and its pictures.
 */

import { stateEntries, contentsNamed, fromDocuments, DOCUMENTS_ENTRY } from "../lib/cloud/state.js";
import { MAX_DOWNLOAD_BYTES } from "../lib/reader/pictures.js";
import { archivePictures, asPictureRef, bookPictureEntryName, pictureEntries } from "../lib/store/articles-archive.js";
import { asFileArticle } from "../lib/store/articles-file.js";
import { getArticle, getPictures } from "../lib/store/articles.js";
import { BACKUP_ENTRIES, fromManifest, isNewerBackup } from "../lib/store/backup-file.js";
import { MAX_BOOK_TEXT_BYTES, bookPictureRows, fromBookText, isLaterVersion, toBookText } from "../lib/store/books-file.js";
import { allBookPictures, allBookSegments } from "../lib/store/books.js";
import { fromMarksCopy } from "../lib/store/marks-copy.js";
import { fromProgressFile } from "../lib/store/progress-file.js";
import { fromRemovedFile } from "../lib/store/removed.js";
import { fromVocabularyFile } from "../lib/store/vocabulary-file.js";
import { entryReader, packArchive } from "./zip.js";

/**
 * @typedef {import("../lib/cloud/key.js").Bytes} Bytes
 * @typedef {import("../lib/cloud/state.js").Content} Content
 * @typedef {import("../lib/store/articles-archive.js").ArchiveEntry} ArchiveEntry
 * @typedef {import("../lib/store/articles-archive.js").PictureRef} PictureRef
 * @typedef {import("../lib/reader/pictures.js").PictureRow} PictureRow
 * @typedef {import("../lib/store/articles-file.js").FileArticle} FileArticle
 * @typedef {import("../lib/store/books-file.js").FileBook} FileBook
 * @typedef {import("../lib/cloud/receive.js").Named} Named
 */

/** The entry with an article's text, a book's, and the account of the pictures beside it. */
export const ARTICLE_ENTRY = "article.json";
export const BOOK_ENTRY = "book.json";
export const PICTURES_ENTRY = "pictures.json";

/**
 * The way these files are laid out, each of them with the number in it. To
 * be raised by the change that an older re/read would misread: it then says
 * of the document that it is waiting for an update, and leaves it alone.
 */
const CONTENT_VERSION = 1;

/** What stands for a book's id in its text's file, whichever device wrote it. */
export const ANY_BOOK = "book";

/** The most a state's list of documents may be before it is inflated: a hundred thousand rows. */
const MAX_DOCUMENTS_BYTES = 64 * 1024 * 1024;
/** And the most an article's text may be: far over the largest page the reading view takes. */
const MAX_ARTICLE_BYTES = 64 * 1024 * 1024;

/**
 * @param {string} name
 * @param {object} value
 * @returns {ArchiveEntry}
 */
function jsonEntry(name, value) {
  return { name, data: new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`), deflate: true };
}

/**
 * @param {PictureRef[]} pictures
 * @returns {ArchiveEntry}
 */
const picturesJson = (pictures) => jsonEntry(PICTURES_ENTRY, { format: "reread-pictures", version: CONTENT_VERSION, pictures });

/**
 * @param {{ content: string, dir: string | null, lang: string | null }} article
 * @returns {ArchiveEntry[]}
 */
export function articleEntries({ content, dir, lang }) {
  return [jsonEntry(ARTICLE_ENTRY, { format: "reread-article", version: CONTENT_VERSION, dir, lang, content })];
}

/**
 * @param {import("../lib/store/book.js").StoredSegment[]} segments
 * @returns {ArchiveEntry[]}
 */
export function bookEntries(segments) {
  return [{ name: BOOK_ENTRY, data: new TextEncoder().encode(toBookText(ANY_BOOK, segments)), deflate: true }];
}

/**
 * @param {PictureRow[]} rows
 * @returns {ArchiveEntry[]}
 */
export function articlePictureEntries(rows) {
  const { entries, refs } = pictureEntries(0, rows);
  return [picturesJson(refs), ...entries];
}

/**
 * A book's pictures keep the index the book's text names them by.
 *
 * @param {PictureRow[]} rows
 * @returns {ArchiveEntry[]}
 */
export function bookPictureEntries(rows) {
  /** @type {ArchiveEntry[]} */
  const entries = [];
  const refs = rows.map((picture) => {
    const file = bookPictureEntryName(0, picture);
    entries.push({ name: file, data: new Uint8Array(picture.data), deflate: false });
    const { index, src, mime, width, height } = picture;
    return { index, file, src, mime, width, height };
  });
  return [picturesJson(refs), ...entries];
}

/**
 * A content's entries out of the database, or null when this device does
 * not have it whole: a row whose text is gone, or fewer pictures than the
 * row says. Sent anyway it would stand under the name of the whole one, on
 * every device, for good.
 *
 * @param {Content} content
 * @returns {Promise<ArchiveEntry[] | null>}
 */
async function entriesOf(content) {
  if (content.kind === "article") {
    const article = await getArticle(content.row.url);
    // Saved again since the press: another text, whose name the next
    // sending makes.
    return article === null || article.savedAt !== content.row.savedAt ? null : articleEntries(article);
  }
  if (content.kind === "book") {
    const segments = await allBookSegments(content.row);
    return segments === null ? null : bookEntries(segments);
  }
  const promised = content.row.pictures?.count ?? 0;
  if (content.kind === "article-pictures") {
    const rows = await getPictures(content.row.url);
    return rows.length !== promised ? null : articlePictureEntries(rows);
  }
  const rows = await allBookPictures(content.row);
  return rows.length !== promised ? null : bookPictureEntries(rows);
}

/**
 * @param {ArchiveEntry[]} entries
 * @param {Parameters<typeof packArchive>[1]} [lib]
 * @returns {Promise<Bytes>}
 */
export async function packed(entries, lib) {
  return new Uint8Array(await (await packArchive(entries, lib)).arrayBuffer());
}

/**
 * @param {Content} content
 * @returns {Promise<Bytes | null>}
 */
export async function readContent(content) {
  const entries = await entriesOf(content);
  return entries === null ? null : packed(entries);
}

/**
 * @param {import("../lib/cloud/state.js").Library} library
 * @param {Content[]} contents
 * @returns {Promise<Bytes>}
 */
export function packState(library, contents) {
  return packed(stateEntries(library, contents));
}

/**
 * A one-way code of everything a state says, without the moment it is said
 * at: two states with one code say the same, and the second need not be
 * sent (D406).
 *
 * @param {import("../lib/cloud/state.js").Library} library
 * @param {Content[]} contents
 * @returns {Promise<string>}
 */
export async function printOfState(library, contents) {
  const entries = stateEntries({ ...library, now: 0 }, contents);
  const digests = await Promise.all(
    entries.map(async ({ name, data }) => {
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(data)));
      return `${name} ${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    }),
  );
  const whole = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digests.join("\n")));
  return Array.from(new Uint8Array(whole), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The contents another device's state refers to, or null when that cannot
 * be told - which is why a state that is no archive, or has no list of
 * documents, is not one that refers to nothing.
 *
 * @param {Bytes} state
 * @param {Parameters<typeof entryReader>[1]} [lib]
 * @returns {Promise<Set<string> | null>}
 */
export async function namedInState(state, lib) {
  try {
    const documents = (await entryReader(state, lib))(DOCUMENTS_ENTRY, MAX_DOCUMENTS_BYTES);
    return documents === null ? null : contentsNamed(new TextDecoder().decode(documents));
  } catch {
    return null;
  }
}

/**
 * The name of the device a state is from, and nothing else of it: for a
 * device that has just joined the copy, whose reader may have given it a
 * name that is taken.
 *
 * @param {Bytes} state
 * @param {Parameters<typeof entryReader>[1]} [lib]
 * @returns {Promise<{ ok: true, copy: string } | { ok: false, fault: "newer" | "damaged" }>}
 */
export async function deviceNameIn(state, lib) {
  try {
    const documents = (await entryReader(state, lib))(DOCUMENTS_ENTRY, MAX_DOCUMENTS_BYTES);
    const read = fromDocuments(documents === null ? "" : new TextDecoder().decode(documents));
    return read.ok ? { ok: true, copy: read.device } : read;
  } catch {
    return { ok: false, fault: "damaged" };
  }
}

/**
 * What another device sent, as the import's frame takes it: the parts of a
 * backup of everything, with the documents out of the state's own list. An
 * article stands there without its text, which is a file of its own - an
 * empty one, that no article in a backup can have - and `named` says of each
 * document, by its address or its id, where its contents are.
 *
 * @typedef {{
 *   device: string,
 *   sentAt: number,
 *   manifest: import("../lib/store/backup-file.js").BackupManifest,
 *   articles: { articles: FileArticle[], invalid: number },
 *   books: { books: FileBook[], invalid: number },
 *   vocabulary: ReturnType<typeof fromVocabularyFile> | null,
 *   highlights: ReturnType<typeof fromMarksCopy> | null,
 *   progress: ReturnType<typeof fromProgressFile> | null,
 *   removed: ReturnType<typeof fromRemovedFile> | null,
 *   named: Map<string, Named>,
 * }} CloudState `device` is the name its reader gave it, or empty; `sentAt` when it was sent, by
 *   that device's clock
 */

/**
 * @param {Bytes} state
 * @param {Parameters<typeof entryReader>[1]} [lib]
 * @returns {Promise<{ ok: true, copy: CloudState } | { ok: false, fault: "newer" | "damaged" }>}
 */
export async function openState(state, lib) {
  try {
    const read = await entryReader(state, lib);
    /** @param {string} name */
    const textOf = (name) => {
      const data = read(name, MAX_DOCUMENTS_BYTES);
      return data === null ? null : new TextDecoder().decode(data);
    };
    /**
     * @template T
     * @param {string} name
     * @param {(text: string) => T} from
     * @returns {T | null}
     */
    const part = (name, from) => {
      const text = textOf(name);
      return text === null ? null : from(text);
    };
    const manifest = fromManifest(textOf(BACKUP_ENTRIES.manifest) ?? "");
    const documents = fromDocuments(textOf(DOCUMENTS_ENTRY) ?? "");
    if (manifest === null) return { ok: false, fault: "damaged" };
    // A later version of any part of it may mean what this one would misread.
    if (isNewerBackup(manifest)) return { ok: false, fault: "newer" };
    if (!documents.ok) return documents;

    /** @type {Map<string, Named>} */
    const named = new Map();
    const articles = documents.articles.map(({ row, position, text, pictures }) => {
      named.set(row.url, { text, pictures, pictured: row.pictures !== undefined });
      return { ...row, content: "", dir: null, lang: null, ...(position === null ? {} : { position }) };
    });
    const books = documents.books.map(({ row, position, text, pictures }) => {
      named.set(row.id, { text, pictures, pictured: row.pictures !== undefined });
      return { meta: row, text: text ?? "", ...(position === null ? {} : { position }) };
    });
    return {
      ok: true,
      copy: {
        device: documents.device,
        sentAt: manifest.createdAt,
        manifest,
        articles: { articles, invalid: documents.invalid },
        books: { books, invalid: 0 },
        vocabulary: part(BACKUP_ENTRIES.vocabulary, fromVocabularyFile),
        highlights: part(BACKUP_ENTRIES.highlights, fromMarksCopy),
        progress: part(BACKUP_ENTRIES.progress, fromProgressFile),
        removed: part(BACKUP_ENTRIES.removed, fromRemovedFile),
        named,
      },
    };
  } catch {
    // Not an archive at all, though its seal was whole.
    return { ok: false, fault: "damaged" };
  }
}

/**
 * The pictures a content holds, by the references beside them, or null
 * when they are not as many as the document's row says: half of them would
 * stand on this device as all there are. `newer` for an account of them that
 * a later version wrote.
 *
 * @param {Bytes} pictures
 * @param {number} promised
 * @param {(refs: PictureRef[], read: (name: string) => Uint8Array | null) => PictureRow[]} rowsOf
 * @param {Parameters<typeof entryReader>[1]} [lib]
 * @returns {Promise<PictureRow[] | "newer" | null>}
 */
async function picturesOf(pictures, promised, rowsOf, lib) {
  const read = await entryReader(pictures, lib);
  const account = /** @type {{ version?: unknown, pictures?: unknown }} */ (jsonOf(read(PICTURES_ENTRY, MAX_DOCUMENTS_BYTES)));
  if (isLater(account)) return "newer";
  const refs = Array.isArray(account.pictures) ? account.pictures.map(asPictureRef).filter((ref) => ref !== null) : [];
  const rows = rowsOf(refs, (name) => read(name, MAX_DOWNLOAD_BYTES));
  return rows.length === promised ? rows : null;
}

/**
 * @param {Uint8Array | null} data
 * @returns {object}
 */
function jsonOf(data) {
  const value = /** @type {unknown} */ (JSON.parse(new TextDecoder().decode(data ?? new Uint8Array())));
  if (typeof value !== "object" || value === null) throw new Error("Not an object");
  return value;
}

/**
 * Whether a later version of re/read laid a content's file out (D392). Read
 * as this version's own, it could come out as another text than the one
 * that was sent, and nobody would be told.
 *
 * @param {{ version?: unknown }} file
 * @returns {boolean}
 */
const isLater = ({ version }) => typeof version === "number" && version > CONTENT_VERSION;

/**
 * An article put together again: the row another device has of it, and the
 * text and the pictures out of their files - through the gate every article
 * out of a file goes through (`asFileArticle`). `newer` when a later version
 * laid any of it out, and null when any of it is not what it should be.
 *
 * @param {FileArticle} article as `openState` gives it, without its text
 * @param {Bytes} text
 * @param {Bytes | null} pictures
 * @param {Parameters<typeof entryReader>[1]} [lib]
 * @returns {Promise<{ article: FileArticle, pictures: PictureRow[] } | "newer" | null>}
 */
export async function articleOf(article, text, pictures, lib) {
  try {
    const stored = jsonOf((await entryReader(text, lib))(ARTICLE_ENTRY, MAX_ARTICLE_BYTES));
    if (isLater(stored)) return "newer";
    const { content, dir, lang } = /** @type {Record<string, unknown>} */ (stored);
    const whole = asFileArticle({ ...article, content, dir, lang });
    if (whole === null) return null;
    if (article.pictures === undefined || pictures === null) return { article: whole, pictures: [] };
    const rows = await picturesOf(pictures, article.pictures.count, (refs, read) => archivePictures(article.url, refs, read), lib);
    return rows === null || rows === "newer" ? rows : { article: whole, pictures: rows };
  } catch {
    return null;
  }
}

/**
 * A book the same way: its parts, all of them or none, and its pictures
 * under the indexes the parts name them by.
 *
 * @param {FileBook} book as `openState` gives it
 * @param {Bytes} text
 * @param {Bytes | null} pictures
 * @param {Parameters<typeof entryReader>[1]} [lib]
 * @returns {Promise<{ segments: import("../lib/store/book.js").StoredSegment[], pictures: PictureRow[] } | "newer" | null>}
 */
export async function bookOf(book, text, pictures, lib) {
  try {
    const stored = (await entryReader(text, lib))(BOOK_ENTRY, MAX_BOOK_TEXT_BYTES);
    const segments = stored === null ? null : fromBookText(new TextDecoder().decode(stored), ANY_BOOK);
    // Looked at only now: a book's text is large, and is read twice only when it does not open.
    if (segments === null && isLaterVersion(jsonOf(stored))) return "newer";
    if (segments === null || segments.length !== book.meta.segmentCount) return null;
    if (book.meta.pictures === undefined || pictures === null) return { segments, pictures: [] };
    const rows = await picturesOf(pictures, book.meta.pictures.count, (refs, read) => bookPictureRows(book.meta.id, refs, read), lib);
    return rows === null || rows === "newer" ? rows : { segments, pictures: rows };
  } catch {
    return null;
  }
}
