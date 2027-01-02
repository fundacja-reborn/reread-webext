/**
 * What a download brings, counted before it is asked for and said after it
 * (D365): the rules between another device's copy (`cloud-contents.js`),
 * the import's frame that offers it, and the section that reports it
 * (`cloud-copy.js`). Values in and values out, so that `node --test` can
 * hold them down; the databases are the page's.
 */

import { isWhole, sizeOf } from "../lib/cloud/receive.js";
import { faultSentence } from "../lib/cloud/words.js";
import { plural, t } from "../lib/i18n.js";
import { REMOVED_KEPT_MS } from "../lib/store/removed.js";

/**
 * @typedef {import("../lib/cloud/layout.js").Standing} Standing
 * @typedef {import("../lib/cloud/receive.js").Named} Named
 * @typedef {import("../lib/store/articles-file.js").FileArticle} FileArticle
 * @typedef {import("../lib/store/books-file.js").FileBook} FileBook
 * @typedef {import("./cloud-contents.js").CloudState} CloudState
 */

/**
 * A document this device does not have, on its way here.
 *
 * @typedef {Named & {
 *   id: string,
 *   title: string,
 *   bytes: number,
 *   filed: { kind: "article", article: FileArticle } | { kind: "book", book: FileBook },
 * }} Coming `id` is an article's address or a book's id, `bytes` what its files come to on the server
 */

/**
 * One device's turn in a download, as the page is handed it: where it
 * stands among the others, the folder it is fetched from, and the section's
 * bar, which moves only while something is being fetched or written.
 *
 * @typedef {{
 *   at: number,
 *   count: number,
 *   kind: import("../lib/cloud/account.js").AccountKind,
 *   storage: import("../lib/cloud/storage.js").Storage,
 *   key: import("../lib/cloud/key.js").Bytes,
 *   standing: Standing,
 *   stopped: () => boolean,
 *   waiting: () => void,
 *   working: () => void,
 *   show: (fraction: number, label: string) => void,
 *   own: boolean,
 * }} Turn `kind` is what the folder is in, for the sentences; `waiting` says the frame stands and the reader is asked, `working` that they said yes;
 *   `own` is a turn nobody pressed a button for (D407): no frame, and what it would delete waits
 */

/**
 * How a turn ended: everything was here already, bar the documents the
 * server does not have whole; the reader pressed Cancel; the frame gave way
 * to a file; or it was written, with what there is to say about it. `whole`
 * is a copy taken to its end, `last` one that ended the download.
 *
 * The rest is for a download with nobody watching (D407): `waiting` are the
 * keys of what the copy would delete here and did not, `brought` counts what
 * is new here now, `complete` says that nothing of the copy is left to come,
 * and `fault` why some of it did not.
 *
 * @typedef {{ documents: number, phrases: number, highlights: number }} Brought
 * @typedef {{ end: "nothing", missing: string[], waiting?: string[] }
 *   | { end: "cancelled" }
 *   | { end: "gone" }
 *   | { end: "written", text: string, tone?: "error", whole: boolean, last: boolean, waiting?: string[], brought?: Brought, complete?: boolean, fault?: string | null }} Ending
 */

/** How many documents a report names before it stops: a sentence, not a list. */
const NAMED = 5;

/** What a kilobyte or so of a document weighs on the bar beside the row that makes it exist. */
const BYTES_PER_UNIT = 64 * 1024;

/**
 * What came without a press, in one sentence over the reading list, or null
 * when none of it is a new thing: a place moved on is seen in its row.
 *
 * @param {Brought} brought
 * @returns {string | null}
 */
export function broughtSaid({ documents, phrases, highlights }) {
  const parts = [
    ...(documents > 0 ? [plural(documents, "reader_cloud_came_documents")] : []),
    ...(phrases > 0 ? [plural(phrases, "reader_cloud_came_phrases")] : []),
    ...(highlights > 0 ? [plural(highlights, "reader_cloud_part_highlights")] : []),
  ];
  return parts.length === 0 ? null : t("reader_cloud_came", [parts.join(", ")]);
}

/**
 * Some documents by their titles, each once, a few of them.
 *
 * @param {string[]} titles
 * @returns {string}
 */
export function titlesSaid(titles) {
  const each = [...new Set(titles)];
  return each.length > NAMED ? `${each.slice(0, NAMED).join(", ")}...` : each.join(", ");
}

/**
 * The documents to fetch, told apart by whether the server has everything
 * they are made of: one the other device has named and not sent yet is
 * named to the reader and not asked for.
 *
 * @param {CloudState["named"]} named
 * @param {Standing} standing
 * @param {FileArticle[]} articles the copy's that are not here
 * @param {FileBook[]} books
 * @returns {{ whole: Coming[], missing: Coming[] }}
 */
export function comingDocuments(named, standing, articles, books) {
  /** @param {string} id @param {string} title @param {Coming["filed"]} filed @returns {Coming} */
  const coming = (id, title, filed) => {
    const contents = named.get(id) ?? { text: null, pictures: null, pictured: false };
    return { ...contents, id, title, filed, bytes: sizeOf(standing, contents) };
  };
  const all = [
    ...articles.map((article) => coming(article.url, article.title, { kind: "article", article })),
    ...books.map((book) => coming(book.meta.id, book.meta.title, { kind: "book", book })),
  ];
  return {
    whole: all.filter((document) => isWhole(standing, document)),
    missing: all.filter((document) => !isWhole(standing, document)),
  };
}

/**
 * A document in the bar's units (`lib/reader/import-progress.js`): by its
 * size, because a book with its pictures is a hundred articles.
 *
 * @param {Coming} document
 * @returns {number}
 */
export function comingUnits({ bytes }) {
  return 1 + Math.ceil(bytes / BYTES_PER_UNIT);
}

/**
 * Whether a copy is older than the deletions this extension remembers: what
 * was deleted on either device before that may come back with it.
 *
 * @param {number} sentAt
 * @param {number} now
 * @returns {boolean}
 */
export function isOldCopy(sentAt, now) {
  return now - sentAt > REMOVED_KEPT_MS;
}

/**
 * What of a copy is new to this device, beyond the changes the import's
 * frame counts for a backup as well.
 *
 * @typedef {{
 *   coming: Coming[],
 *   missing: Coming[],
 *   phrases: { langFrom: string, langTo: string }[],
 *   counted: number,
 *   highlights: number,
 *   docNotes: number,
 *   updated: number,
 *   renoted: number,
 *   bytes: { ticked: number, all: number },
 * }} CloudNews `coming` are the documents to fetch and `missing` the ones the server does not have
 *   whole; `phrases` the ones not here, `counted` those here that would take a higher count or a
 *   sentence; `updated` and `renoted` the highlights and the document notes changed later there.
 *   `bytes` is what the documents come to, with the box ticked and with the ones deleted here too
 */

/**
 * Whether there is anything to offer. What the copy holds and this device
 * has, what was deleted here and what the server does not have whole are no
 * news: a frame that would change nothing is a question about nothing.
 *
 * @param {CloudNews} news
 * @param {{ documents: number, tagged: number, titled: number, learned: number, relearned: number, meanings: number, marks: number, docNotes: number, removing: unknown[], removingMarks: unknown[], removingPhrases: unknown[] } | null} progress
 * @returns {boolean}
 */
export function bringsAnything(news, progress) {
  if (news.coming.length + news.phrases.length + news.counted + news.highlights + news.docNotes > 0) return true;
  if (progress === null) return false;
  const { documents, tagged, titled, learned, relearned, meanings, marks, docNotes, removing, removingMarks, removingPhrases } = progress;
  return (
    documents + tagged + titled + learned + relearned + meanings + marks + docNotes > 0 ||
    removing.length + removingMarks.length + removingPhrases.length > 0
  );
}

/**
 * What a written copy came to: how it ended, what it brought - the import's
 * own sentences - and the documents it could not bring, by name and reason.
 *
 * @param {Pick<import("../lib/cloud/receive.js").ReceiveReport<Coming>, "written" | "missing" | "damaged" | "newer" | "removed" | "stopped" | "fault" | "failed">} report
 * @param {string[]} sentences
 * @param {Turn["kind"]} kind
 * @returns {Extract<Ending, { end: "written" }>}
 */
export function receivingSaid({ written, missing, damaged, newer, removed, stopped, fault, failed }, sentences, kind) {
  const some = written.length > 0 || sentences.length > 0;
  const cut = fault !== null || failed;
  /** @type {string[]} */
  const said = [];
  if (stopped) said.push(t("reader_cloud_receive_stopped"));
  else if (!some) said.push(t("reader_cloud_receive_failed"));
  else if (cut) said.push(t("reader_cloud_receive_cut_short"));
  if (fault !== null) said.push(faultSentence(fault, kind));
  if (failed) said.push(t("reader_list_write_failed"));
  said.push(...sentences);
  /** @param {Coming[]} documents */
  const titles = (documents) => [titlesSaid(documents.map(({ title }) => title))];
  if (missing.length > 0) said.push(t("reader_cloud_receive_missing", titles(missing)));
  // A sending puts right only what it finds missing (D367): one whose
  // damaged files are still there it passes by, and is not promised.
  const left = damaged.filter((document) => !removed.includes(document));
  if (left.length > 0) said.push(t("reader_cloud_receive_damaged", titles(left)));
  if (removed.length > 0) said.push(t("reader_cloud_receive_damaged", titles(removed)), t("reader_cloud_receive_send_again"));
  if (newer.length > 0) said.push(t("reader_cloud_receive_newer", titles(newer)));
  return {
    end: "written",
    text: said.join(" "),
    ...(cut || damaged.length + newer.length > 0 ? { tone: /** @type {const} */ ("error") } : {}),
    whole: some && !cut && !stopped,
    last: cut || stopped,
  };
}
