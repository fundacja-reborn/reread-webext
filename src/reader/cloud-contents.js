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
 */

import { stateEntries, contentsNamed, DOCUMENTS_ENTRY } from "../lib/cloud/state.js";
import { bookPictureEntryName, pictureEntries } from "../lib/store/articles-archive.js";
import { getArticle, getPictures } from "../lib/store/articles.js";
import { toBookText } from "../lib/store/books-file.js";
import { allBookPictures, allBookSegments } from "../lib/store/books.js";
import { entryReader, packArchive } from "./zip.js";

/**
 * @typedef {import("../lib/cloud/key.js").Bytes} Bytes
 * @typedef {import("../lib/cloud/state.js").Content} Content
 * @typedef {import("../lib/store/articles-archive.js").ArchiveEntry} ArchiveEntry
 * @typedef {import("../lib/store/articles-archive.js").PictureRef} PictureRef
 * @typedef {import("../lib/reader/pictures.js").PictureRow} PictureRow
 */

/** The entry with an article's text, a book's, and the account of the pictures beside it. */
export const ARTICLE_ENTRY = "article.json";
export const BOOK_ENTRY = "book.json";
export const PICTURES_ENTRY = "pictures.json";

/** What stands for a book's id in its text's file, whichever device wrote it. */
export const ANY_BOOK = "book";

/** The most a state's list of documents may be before it is inflated: a hundred thousand rows. */
const MAX_DOCUMENTS_BYTES = 64 * 1024 * 1024;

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
const picturesJson = (pictures) => jsonEntry(PICTURES_ENTRY, { format: "reread-pictures", version: 1, pictures });

/**
 * @param {{ content: string, dir: string | null, lang: string | null }} article
 * @returns {ArchiveEntry[]}
 */
export function articleEntries({ content, dir, lang }) {
  return [jsonEntry(ARTICLE_ENTRY, { format: "reread-article", version: 1, dir, lang, content })];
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
