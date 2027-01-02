/**
 * What the reader writes into the browser's session history, and how it reads
 * it back (D102).
 *
 * Opening a document from the reading list pushes one history entry, so that
 * leaving it is a real step back - the same step the browser's Back button,
 * Alt+Left, a mouse's back button and Android's back gesture already take.
 * The page never invents a gesture or a shortcut of its own for this: it
 * makes the browser's own navigation mean the right thing instead.
 *
 * The state is validated on the way back in, not trusted: an entry can
 * outlive the code that wrote it (a restored session carries entries from
 * before an update), and `history.state` after a reload is whatever was
 * stored, not whatever this build expects. Kept without a DOM so the rule
 * can be read and tested at once.
 */

/**
 * A history entry standing for one opened document. `kind` says which store
 * answers for it; `url` is the row's key - a book's id plays the part an
 * article's address plays, the same convention the list rows use.
 *
 * @typedef {object} DocState
 * @property {"article" | "book"} kind
 * @property {string} url
 */

/**
 * The property that marks an entry as ours. Named after the extension rather
 * than something generic, because `history.state` is a shared namespace with
 * anything else that ever ran on this page.
 */
const MARK = "reread";

/**
 * The state a document's history entry carries.
 *
 * @param {"article" | "book"} kind
 * @param {string} url
 * @returns {DocState & { [MARK]: "doc" }}
 */
export function docState(kind, url) {
  return { [MARK]: "doc", kind, url };
}

/**
 * The document an entry stands for, or null for every entry that is not one
 * of ours - the base entry the page loaded on, a fragment jump's copy of it,
 * or a shape some other version of this page once wrote.
 *
 * @param {unknown} state
 * @returns {DocState | null}
 */
export function asDocState(state) {
  if (typeof state !== "object" || state === null) return null;
  const { [MARK]: mark, kind, url } = /** @type {Record<string, unknown>} */ (state);
  if (mark !== "doc") return null;
  if (kind !== "article" && kind !== "book") return null;
  if (typeof url !== "string" || url.length === 0) return null;
  return { kind, url };
}

/**
 * The property that says which press made in another tab an entry has seen
 * (D401): the press's own stamp (`ReaderPress.at`), on any entry of this
 * page, the one it loaded on included. Named apart from the mark above,
 * because that entry has no mark and must not get one.
 */
const PRESS = "rereadPress";

/**
 * An entry's state with the press it has seen written on it. No press, no
 * stamp: the state is then left as it is.
 *
 * @param {unknown} state
 * @param {number} at
 * @returns {unknown}
 */
export function withPress(state, at) {
  return at === 0 ? state : { .../** @type {object | null} */ (state), [PRESS]: at };
}

/**
 * The stamp of the press an entry has seen, or 0 when it has seen none.
 *
 * @param {unknown} state
 * @returns {number}
 */
export function pressSeen(state) {
  if (typeof state !== "object" || state === null) return 0;
  const { [PRESS]: at } = /** @type {Record<string, unknown>} */ (state);
  return typeof at === "number" ? at : 0;
}

/**
 * A history entry standing for one visit to the highlights page (D108):
 * every document's quotes with `scope` null, one document's when the page
 * was opened from that document's own menu. An entry per visit for the
 * same reason a document gets one - Back from a quote's article must land
 * on the quotes it was opened from.
 *
 * @typedef {object} MarksState
 * @property {string | null} scope a document's key, or null for all of them
 */

/**
 * The state a highlights-page entry carries.
 *
 * @param {string | null} scope
 * @returns {MarksState & { [MARK]: "marks" }}
 */
export function marksState(scope) {
  return { [MARK]: "marks", scope };
}

/**
 * The highlights visit an entry stands for, or null for every other entry -
 * validated field by field like a document's, and for the same reason: an
 * entry can outlive the build that wrote it.
 *
 * @param {unknown} state
 * @returns {MarksState | null}
 */
export function asMarksState(state) {
  if (typeof state !== "object" || state === null) return null;
  const { [MARK]: mark, scope } = /** @type {Record<string, unknown>} */ (state);
  if (mark !== "marks") return null;
  if (scope !== null && (typeof scope !== "string" || scope.length === 0)) return null;
  return { scope };
}

/**
 * A history entry standing for one visit to the page of the copy in the
 * reader's cloud (D370). It keeps what the page was opened over, so that
 * the way back in the bar says where it leads after a reload too.
 *
 * @typedef {object} CloudState
 * @property {"list" | "marks" | "doc"} over
 */

/**
 * The state that page's entry carries.
 *
 * @param {CloudState["over"]} over
 * @returns {CloudState & { [MARK]: "cloud" }}
 */
export function cloudState(over) {
  return { [MARK]: "cloud", over };
}

/**
 * The visit to that page an entry stands for, or null for every other entry -
 * validated like the two above, and for the same reason.
 *
 * @param {unknown} state
 * @returns {CloudState | null}
 */
export function asCloudState(state) {
  if (typeof state !== "object" || state === null) return null;
  const { [MARK]: mark, over } = /** @type {Record<string, unknown>} */ (state);
  if (mark !== "cloud") return null;
  return over === "list" || over === "marks" || over === "doc" ? { over } : null;
}

/**
 * A history entry standing for a room shown over the reading (D243): the
 * settings or the saved phrases, in a frame inside this very document rather
 * than a page this tab walked to. An entry per opening, for the reason a
 * document gets one - the way out is the step back every platform already
 * offers, and the reader takes the frame away when that step lands.
 *
 * @typedef {object} RoomState
 * @property {"settings" | "vocab"} kind which room stands over the reading
 * @property {string} [section] where in it to land (D192): the settings at
 *   their dictionaries, the top when nothing is named
 */

/**
 * The state a room's history entry carries.
 *
 * @param {"settings" | "vocab"} kind
 * @param {string} [section]
 * @returns {RoomState & { [MARK]: "room" }}
 */
export function roomState(kind, section) {
  return section === undefined ? { [MARK]: "room", kind } : { [MARK]: "room", kind, section };
}

/**
 * The room an entry stands for, or null for every other entry - validated
 * field by field like the two above, because an entry outlives the build
 * that wrote it.
 *
 * @param {unknown} state
 * @returns {RoomState | null}
 */
export function asRoomState(state) {
  if (typeof state !== "object" || state === null) return null;
  const { [MARK]: mark, kind, section } = /** @type {Record<string, unknown>} */ (state);
  if (mark !== "room") return null;
  if (kind !== "settings" && kind !== "vocab") return null;
  if (section === undefined) return { kind };
  return typeof section === "string" && section.length > 0 ? { kind, section } : { kind };
}

/**
 * A history entry standing for a picture shown over the whole window
 * (D318). An entry per opening for the reason a room gets one: a picture
 * that fills the window is left by the step back every platform already
 * offers, and without an entry of its own that step would leave the
 * document instead. It carries the document's entry it was written over,
 * so the entry can be turned back into that one wherever it is found with
 * no picture to show - after a reload, or a step forward onto it.
 *
 * @typedef {object} PictureState
 * @property {DocState | null} doc the document's own entry beneath, or null
 *   when the document stood on an entry that was not one of ours
 * @property {number} press the press that entry has seen (`pressSeen`)
 */

/**
 * The state a shown picture's history entry carries.
 *
 * The document's entry rides inside as that entry's own state, mark and
 * all, so the way back in reads it by the one rule a document's entry is
 * read by (`asDocState`) - a second shape for the same thing would be a
 * second rule to keep true.
 *
 * @param {unknown} under the state of the entry the picture is opened over
 * @returns {unknown}
 */
export function pictureState(under) {
  const doc = asDocState(under);
  return withPress({ [MARK]: "picture", doc: doc === null ? null : docState(doc.kind, doc.url) }, pressSeen(under));
}

/**
 * The shown picture an entry stands for, or null for every other entry.
 * A document beneath that does not read as one is no document: the entry
 * is still a picture's, over nothing of ours.
 *
 * @param {unknown} state
 * @returns {PictureState | null}
 */
export function asPictureState(state) {
  if (typeof state !== "object" || state === null) return null;
  const { [MARK]: mark, doc } = /** @type {Record<string, unknown>} */ (state);
  if (mark !== "picture") return null;
  return { doc: asDocState(doc), press: pressSeen(state) };
}

/**
 * What a picture's entry is turned back into: the document's entry it was
 * written over, as that entry's own state, or null where there was none.
 *
 * @param {PictureState} picture
 * @returns {unknown}
 */
export function underPicture(picture) {
  return withPress(picture.doc === null ? null : docState(picture.doc.kind, picture.doc.url), picture.press);
}
