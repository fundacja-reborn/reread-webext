/**
 * The file the highlights travel in and back - `reread-highlights.json`
 * (D168): every document's marks with their notes, the reader's note on the
 * document itself where there is one (D282), and the one thing each
 * document is found by again. Beside it stands the `.md` (`marks-file.js`),
 * the same quotes for reading; the shared stem says the two are one list in
 * two dresses, and the page that writes them says which dress does what.
 *
 * Why a file of its own beside the reading list's `.json`: that file carries
 * no book (D99 - size), so a book's highlights had one way out and none
 * back, and deleting a book - which importing it again asks for, as the
 * footnotes of D159 do - took its highlights with it for good (Michał's
 * report, 2026-09-01). The highlights page is where the quotes stand, and
 * where somebody who reads books alone looks for them.
 *
 * A book has no identity that outlives its own import - its id is minted
 * then (`import-book.js`) - so the file names it the way its package does:
 * title and author, both read from the same `.epub` every time it is
 * imported, so the same file makes the same names. Exact equality, no
 * folding: the same file gives the same strings, and folding would invite
 * another book of the same name. The title is the one the book came with,
 * whatever the reader has renamed it to here (D307, `identityTitle`): the
 * file is written with it and matched against it. An article is its
 * address, the database's own key.
 *
 * Import adds and never overwrites or removes - the reading list's promise,
 * carried down to the single mark (`marksImportPlan`): a mark already
 * standing stays as it is, a mark meeting one is left out (merging them
 * would need the union's quote read off a document this import never
 * opens), and every other mark is added. A document's note lands only on a
 * document that has none; one standing here is the reader's latest word
 * and stays. Running the same file again adds nothing.
 *
 * One thing more, and only when the reader asks for what is newer in a
 * backup of their own other device (D358, the import's box): a mark that
 * stands on both takes the colour the file changed later and the note the
 * file changed later, each on its own, and the document's note follows
 * the file where it was changed - or taken off - later there. The moments
 * ride in the file with what they date: a mark's `changed`, a document's
 * `noteAt`.
 *
 * A book's marks reach the plan laid against the book's own text (D223,
 * the reader page): the file's anchors count on the cut the book had
 * where the file was written, and a book imported again from its .epub
 * may be cut otherwise - so the page reads the book back from the
 * database, part by part, and sets every mark where its words stand,
 * then addresses the document to that one copy (`docId`). The plan then
 * lays the marks as it always has: what stands here stays, what meets a
 * standing mark is left out.
 *
 * Everything here is a value in and a value out; the database lives in
 * `marks.js`, and the reader page dresses the map it returns in titles.
 */

import { asMark, asNote, compareMarks, mergePlan, sameNote } from "../reader/marks.js";
import { MarkPart, changedAt, heldToNow, withChange } from "./changed.js";
import { identityTitle } from "./title.js";

/** @typedef {import("../reader/marks.js").Mark} Mark */

/**
 * One document as the file carries it: its kind, what it is found by again,
 * its marks in reading order and, where the reader wrote one, the note on
 * the whole document (D282) - a document with a note and no mark is an
 * entry with an empty list. A book's `docId` is never in the file:
 * the reader page sets it (D223) once it has laid the document's marks
 * against one copy of the book in the library - the document then names
 * that copy and no other, so two copies cut differently each get the marks
 * laid against their own text. `noteAt` is the moment the document's note
 * was last changed or taken off (D358); a document left with that moment
 * alone - its note taken off, no mark on it - is an entry too, because the
 * moment is what the other device needs to take the note off as well.
 *
 * @typedef {{ kind: "article", url: string, title: string, marks: Mark[], note?: string, noteAt?: number }
 *   | { kind: "book", title: string, author: string | null, marks: Mark[], note?: string, noteAt?: number, docId?: string }} CopyDoc
 */

/**
 * @param {unknown} value
 * @returns {value is number} a finite moment after the epoch
 */
function isMoment(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** What the file says it is, and the first thing reading one checks. */
const FORMAT = "reread-highlights";

/**
 * Written for whoever reads this file after the format grows. Reading
 * ignores it today: whether an entry is a document is decided entry by
 * entry, so a newer file yields what this version can read and counts the rest.
 */
const VERSION = 1;

/**
 * The most marks one document brings in - the ceiling the article file and
 * the copy in `storage.local` share: far above any honest reading, low
 * enough that a hand-made file cannot plant a megabyte row behind one name.
 */
const MAX_MARKS_PER_DOC = 1000;

/**
 * What the exported file is called: the `.md`'s own stem, so the two files
 * of one list stand together in a folder. No date, for the reason the other
 * files have none: the highlights are one list, and a browser numbers a
 * second download by itself.
 */
export const MARKS_COPY_FILENAME = "reread-highlights.json";

/**
 * @param {unknown} value
 * @returns {string | null} an author as the file and the library both spell
 *   "none": a name, or null - an empty string is no author either
 */
function authorOf(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * The file's order - articles before books, articles by address, books by
 * title and then author - so the same list writes the same file.
 *
 * @param {CopyDoc} a
 * @param {CopyDoc} b
 * @returns {number}
 */
function compareDocs(a, b) {
  if (a.kind === "article" && b.kind === "article") return a.url.localeCompare(b.url);
  if (a.kind === "book" && b.kind === "book") {
    return a.title.localeCompare(b.title) || (a.author ?? "").localeCompare(b.author ?? "");
  }
  return a.kind === "article" ? -1 : 1;
}

/**
 * The whole file, as one string. A document with neither a mark nor a note
 * is not written - the file lists the reader's words, and a title over
 * nothing would be a row about nothing - unless it carries the moment its
 * note was taken off (D358). Indented, because the point of the file is
 * that somebody can open it and see their reading.
 *
 * @param {CopyDoc[]} docs
 * @returns {string}
 */
export function toMarksCopy(docs) {
  const rows = docs
    .filter((doc) => doc.marks.length > 0 || doc.note !== undefined || doc.noteAt !== undefined)
    .sort(compareDocs)
    .map((doc) => {
      const marks = [...doc.marks].sort(compareMarks);
      const note = {
        ...(doc.note === undefined ? {} : { note: doc.note }),
        ...(doc.noteAt === undefined ? {} : { noteAt: doc.noteAt }),
      };
      return doc.kind === "article"
        ? { kind: doc.kind, url: doc.url, title: doc.title, ...note, marks }
        : { kind: doc.kind, title: doc.title, author: doc.author, ...note, marks };
    });
  return JSON.stringify({ format: FORMAT, version: VERSION, documents: rows }, null, 2) + "\n";
}

/**
 * @param {string} text
 * @returns {Record<string, unknown> | null} the file's object, or nothing for
 *   text that is not JSON or not an object
 */
function parsed(text) {
  try {
    const value = /** @type {unknown} */ (JSON.parse(text));
    return typeof value === "object" && value !== null
      ? /** @type {Record<string, unknown>} */ (value)
      : null;
  } catch {
    return null;
  }
}

/**
 * Whether a text is this file at all - the reading list's Import asks, so a
 * highlights file handed to it is named for what it is and sent to the page
 * that reads it, rather than reported as a backup with no articles.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function isMarksCopy(text) {
  return parsed(text)?.["format"] === FORMAT;
}

/**
 * One entry as a document, or null. The marks narrow one by one through
 * `asMark` - the entry is not refused over a broken mark, the lean every
 * file of this extension reads by - capped and put in reading order however
 * the file held them; the document's note through `asNote`, the door a
 * mark's note takes (D282), its moment only as a moment (D358); an entry
 * left with no mark, no note and no moment is no document of this file.
 * What a document is found by must be there: an
 * article's address, a book's title. A title an article lacks reads as its
 * address, the way the copy in `storage.local` names a row it has no title
 * for.
 *
 * @param {unknown} value
 * @returns {CopyDoc | null}
 */
function asCopyDoc(value) {
  if (typeof value !== "object" || value === null) return null;
  const { kind, url, title, author, marks, note, noteAt } = /** @type {Record<string, unknown>} */ (value);
  if (!Array.isArray(marks)) return null;
  const kept = marks
    .slice(0, MAX_MARKS_PER_DOC)
    .map(asMark)
    .filter((mark) => mark !== null)
    .sort(compareMarks);
  const words = asNote(note);
  const at = isMoment(noteAt) ? noteAt : undefined;
  if (kept.length === 0 && words === undefined && at === undefined) return null;
  const noted = {
    ...(words === undefined ? {} : { note: words }),
    ...(at === undefined ? {} : { noteAt: at }),
  };

  if (kind === "article") {
    if (typeof url !== "string" || url.length === 0) return null;
    const named = typeof title === "string" && title.length > 0 ? title : url;
    return { kind, url, title: named, marks: kept, ...noted };
  }
  if (kind === "book") {
    if (typeof title !== "string" || title.length === 0) return null;
    return { kind, title, author: authorOf(author), marks: kept, ...noted };
  }
  return null;
}

/**
 * Reads what `toMarksCopy` writes. A file that is not ours at all - not
 * JSON, no marker - holds zero documents rather than throwing: the page
 * turns that into one sentence. A broken entry between good ones is counted
 * and dropped, the rule of every file here: one bad entry must not cost the
 * file, and a count the reader can see beats a silent shrug.
 *
 * @param {string} text
 * @returns {{ documents: CopyDoc[], invalid: number }}
 */
export function fromMarksCopy(text) {
  const file = parsed(text);
  const documents = file?.["documents"];
  if (file?.["format"] !== FORMAT || !Array.isArray(documents)) return { documents: [], invalid: 0 };

  /** @type {CopyDoc[]} */
  const kept = [];
  let invalid = 0;
  for (const entry of documents) {
    const doc = asCopyDoc(entry);
    if (doc === null) invalid += 1;
    else kept.push(doc);
  }
  return { documents: kept, invalid };
}

/**
 * The library as the plan needs to see it: the two lists a document is
 * found in, and every marks row keyed as the rows are (`marks.js`).
 *
 * @typedef {object} MarksLibrary
 * @property {{ url: string, title: string }[]} articles
 * @property {{ id: string, title: string, originalTitle?: string, author: string | null }[]} books
 * @property {Map<string, Mark[]>} marks keyed by `docId`
 * @property {Map<string, string>} [notes] each document's note (D282), keyed by `docId`; none
 *   when left out
 * @property {Map<string, number>} [noteMoments] when each document's note was last changed or
 *   taken off (D358), keyed by `docId`; none when left out
 */

/**
 * One document of the library that receives marks or a note: the row as it
 * will stand once written - what stood there plus what is added, the note
 * that stood or the file's - and how many marks of it are new. `noted`
 * says the document's note is written as the row has it - the file's words
 * where none stood, the file's later words, or no words for a note the
 * file took off later (D358) - with `noteAt`, the moment that came with
 * it: a target may receive a note and no mark. `updated` counts the marks
 * that stood here and took the colour or the note the file changed later.
 *
 * @typedef {{
 *   docId: string,
 *   kind: "article" | "book",
 *   title: string,
 *   marks: Mark[],
 *   note?: string,
 *   noteAt?: number,
 *   added: number,
 *   updated: number,
 *   noted: boolean,
 *   renoted: boolean,
 * }} MarksImportTarget
 */

/**
 * @typedef {object} MarksImportPlan
 * @property {MarksImportTarget[]} targets the documents that receive at least one mark, a note or
 *   a later version of either
 * @property {number} added marks that will be written, across the targets
 * @property {number} notes document notes that will be written where none stood (D282), across the targets
 * @property {number} updated marks already here that take a colour or a note changed later in
 *   the file (D358)
 * @property {number} renoted documents whose note takes the file's later words, or is taken off
 *   because the file took it off later (D358)
 * @property {number} twins marks left out because the same mark already stands
 * @property {number} overlapping marks left out because they meet a standing mark
 * @property {CopyDoc[]} missing the file's documents the library does not hold
 */

/**
 * The same mark twice: the same anchor over the same quote. Colour and note
 * do not enter - the mark standing here is the reader's latest word on both,
 * and an import never overwrites.
 *
 * @param {Mark} a
 * @param {Mark} b
 * @returns {boolean}
 */
function sameMark(a, b) {
  return (
    a.segmentIndex === b.segmentIndex &&
    a.start.block === b.start.block &&
    a.start.offset === b.start.offset &&
    a.end.block === b.end.block &&
    a.end.offset === b.end.offset &&
    a.text === b.text
  );
}

/**
 * A mark standing here with what the file's version of it changed later
 * (D358): the colour, when the two differ and the file's was changed
 * later; the note, by its own moment, the same way - a note the file took
 * off later comes off. Each with the file's moment, held to this device's
 * present. The same object back when nothing in the file is later, so the
 * plan can tell there is nothing to write.
 *
 * @param {Mark} standing
 * @param {Mark} theirs the same mark as the file has it
 * @param {number} now this device's clock
 * @returns {Mark}
 */
function laterOf(standing, theirs, now) {
  let taken = standing;
  const colored = heldToNow(changedAt(theirs, MarkPart.COLOR), now);
  if (theirs.color !== standing.color && colored > changedAt(standing, MarkPart.COLOR)) {
    taken = withChange({ ...taken, color: theirs.color }, MarkPart.COLOR, colored);
  }
  const noted = heldToNow(changedAt(theirs, MarkPart.NOTE), now);
  if (!sameNote(theirs, standing) && noted > changedAt(standing, MarkPart.NOTE)) {
    /** @type {Mark} */
    const next = { ...taken };
    if (theirs.note === undefined) delete next.note;
    else next.note = theirs.note;
    taken = withChange(next, MarkPart.NOTE, noted);
  }
  return taken;
}

/**
 * The copies of a file's book in the library: by title and author, every
 * one of them - two copies of the same book standing side by side both
 * receive the marks (the one that has them already leaves the twins out),
 * which is what makes "import the book again first, delete the old one
 * later" work in either order - or, for a document the page addressed
 * (D223), the one copy it names. An article has none. The rows come back
 * as they were given, whatever else each carries. A copy is found by the
 * title it came with (D307): the file names a book that way.
 *
 * @template {{ id: string, title: string, originalTitle?: string, author: string | null }} B
 * @param {CopyDoc} doc
 * @param {B[]} books
 * @returns {B[]}
 */
export function booksOf(doc, books) {
  if (doc.kind !== "book") return [];
  if (doc.docId !== undefined) return books.filter((book) => book.id === doc.docId);
  return books.filter((book) => identityTitle(book) === doc.title && authorOf(book.author) === doc.author);
}

/**
 * Which documents of the library a file's document is - an article by its
 * address, a book by `booksOf`.
 *
 * @param {CopyDoc} doc
 * @param {MarksLibrary} library
 * @returns {{ docId: string, kind: "article" | "book", title: string }[]}
 */
function targetsOf(doc, library) {
  if (doc.kind === "article") {
    return library.articles
      .filter((article) => article.url === doc.url)
      .map((article) => ({ docId: article.url, kind: "article", title: article.title }));
  }
  return booksOf(doc, library.books).map((book) => ({ docId: book.id, kind: "book", title: book.title }));
}

/**
 * What importing a file would write, decided before anything is - so the
 * offer can say where every mark lands, and the press writes exactly that.
 * Pure so that `node --test` can hold the promise down: nothing standing
 * is changed or removed, a mark already here is left out without a word
 * (the same file twice adds nothing), a mark meeting a standing one is left
 * out and counted, a document's note lands only where no note stands (D282
 * - the one standing is the reader's latest word, and the same words twice
 * say nothing), and a document the library does not hold is named so the
 * reader can import it first.
 *
 * With `how.newer` - the reader asked for what is newer on their other
 * device (D358) - two things standing here may follow the file, each only
 * where the file's was changed later (a moment the file dates ahead of
 * this device's clock held to `how.now`): a mark that is the same mark
 * takes the file's colour, and its note, each by its own moment, and the
 * document's note takes the file's words or is taken off. What has no moment was never changed and
 * is older than any moment, so a file from before the moments changes
 * nothing that stands. A note the reader took off here (a moment and no
 * words) is not "no note": no file brings it back unless its own is later
 * and the reader asked.
 *
 * @param {CopyDoc[]} documents
 * @param {MarksLibrary} library
 * @param {{ newer?: boolean, now?: number }} [how]
 * @returns {MarksImportPlan}
 */
export function marksImportPlan(documents, library, how = {}) {
  const newer = how.newer === true;
  const now = how.now ?? Number.POSITIVE_INFINITY;
  /** @type {Map<string, MarksImportTarget>} */
  const rows = new Map();
  /** @type {CopyDoc[]} */
  const missing = [];
  let added = 0;
  let notes = 0;
  let updated = 0;
  let renoted = 0;
  let twins = 0;
  let overlapping = 0;

  for (const doc of documents) {
    const targets = targetsOf(doc, library);
    if (targets.length === 0) {
      missing.push(doc);
      continue;
    }
    for (const target of targets) {
      let row = rows.get(target.docId);
      if (row === undefined) {
        const standing = library.notes?.get(target.docId);
        const standingAt = library.noteMoments?.get(target.docId);
        row = {
          ...target,
          marks: [...(library.marks.get(target.docId) ?? [])],
          ...(standing === undefined ? {} : { note: standing }),
          ...(standingAt === undefined ? {} : { noteAt: standingAt }),
          added: 0,
          updated: 0,
          noted: false,
          renoted: false,
        };
        rows.set(target.docId, row);
      }
      if (doc.note !== row.note) {
        const theirs = heldToNow(doc.noteAt ?? 0, now);
        if (doc.note !== undefined && row.note === undefined && row.noteAt === undefined) {
          // No note here and none ever taken off: the file's lands, with
          // the moment it carries.
          row.note = doc.note;
          if (theirs > 0) row.noteAt = theirs;
          row.noted = true;
          notes += 1;
        } else if (newer && theirs > (row.noteAt ?? 0)) {
          if (doc.note === undefined) delete row.note;
          else row.note = doc.note;
          row.noteAt = theirs;
          row.noted = true;
          if (!row.renoted) renoted += 1;
          row.renoted = true;
        }
      }
      for (const mark of doc.marks) {
        const twin = row.marks.find((standing) => sameMark(standing, mark));
        if (twin !== undefined) {
          // The same mark, said otherwise later in the file: the colour
          // and the note are each the file's where the file changed that
          // one later, and everything else is the row's own.
          const taken = newer ? laterOf(twin, mark, now) : twin;
          if (taken !== twin) {
            row.marks = row.marks.map((one) => (one === twin ? taken : one));
            row.updated += 1;
            updated += 1;
          } else {
            twins += 1;
          }
          continue;
        }
        if (mergePlan(row.marks, mark).absorbed.length > 0) {
          overlapping += 1;
          continue;
        }
        row.marks = [...row.marks, mark].sort(compareMarks);
        row.added += 1;
        added += 1;
      }
    }
  }

  return {
    targets: [...rows.values()].filter((row) => row.added > 0 || row.updated > 0 || row.noted),
    added,
    notes,
    updated,
    renoted,
    twins,
    overlapping,
    missing,
  };
}

/**
 * Whether a plan writes anything at all.
 *
 * @param {MarksImportPlan} plan
 * @returns {boolean}
 */
export function planWrites(plan) {
  return plan.added > 0 || plan.notes > 0 || plan.updated > 0 || plan.renoted > 0;
}

/**
 * A plan's targets as the rows the store writes (`putMarksRows`): the marks
 * as they will stand, and the document's note only where the plan changes
 * it - marked `noted`, with the words (none for a note taken off) and
 * their moment. A target whose note stays is written without a word of
 * it, so the store keeps what stands.
 *
 * @param {MarksImportPlan} plan
 * @returns {{ docId: string, marks: Mark[], noted?: true, note?: string, noteAt?: number }[]}
 */
export function rowsOfPlan(plan) {
  return plan.targets.map((target) => ({
    docId: target.docId,
    marks: target.marks,
    ...(target.noted
      ? {
          noted: /** @type {const} */ (true),
          ...(target.note === undefined ? {} : { note: target.note }),
          ...(target.noteAt === undefined ? {} : { noteAt: target.noteAt }),
        }
      : {}),
  }));
}

/**
 * The documents a plan could not place, told apart by what brings each
 * back: a book returns from its .epub file, an article from the reading
 * list's backup - and the report says the two differently, because a
 * book's highlights are kept nowhere until the book is here, so the file
 * has to come round again after it.
 *
 * @param {CopyDoc[]} missing
 * @returns {{ books: CopyDoc[], articles: CopyDoc[] }} each in the file's order
 */
export function missingByKind(missing) {
  return {
    books: missing.filter((doc) => doc.kind === "book"),
    articles: missing.filter((doc) => doc.kind === "article"),
  };
}
