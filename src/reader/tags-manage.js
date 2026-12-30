/**
 * The window that renames and deletes tags (D333): every tag of the reading
 * list as a row - its name, the number of documents that have it, and two
 * acts. It is opened from the foot of the list the filter drops (the place
 * a desktop and a phone keep "edit labels"), because that list is where the
 * tags are seen together.
 *
 * A tag is a name on documents and nothing more (D331), so both acts are
 * writes to every document that has it. Both happen at the press, not at a
 * Save for the whole window: each is one deliberate change with its own
 * second step, and a window that held five renames and two deletions until
 * a button at its foot would lose them all to one Escape.
 *
 * - Rename: the row turns into a field with the name in it. A name that
 *   another tag has makes the two one tag - the row says so before the
 *   press, and the button reads Join instead of Save. A name that differs
 *   only in its letters' case is a new spelling of the same tag.
 * - Delete: asked twice on one spot, like every deletion here: the bin
 *   turns into "Sure?" where it stood, and the row says how many documents
 *   lose the tag and that the documents stay.
 *
 * What a typed name would do is `lib/store/tags.js`'s rule (`renameVerdict`),
 * under test; the writes are the opener's. The names are the reader's own
 * words, or came out of a file, and enter as textContent and as a field's
 * value only.
 */

import { plural, t } from "../lib/i18n.js";
import { renameVerdict, tagCloud, tagKey } from "../lib/store/tags.js";

/** @typedef {{ name: string, count: number }} TagUse */

/**
 * The opener's hands: each writes the change to every document that has
 * the tag, says how far it is after each document, and answers with the
 * reading list's tags as they then stand and whether the whole change was
 * written - a write cut short leaves the tag on the documents it did not
 * reach, and the rows show that.
 *
 * @typedef {{ tags: TagUse[], landed: boolean }} ManageOutcome
 * @typedef {object} ManageActs
 * @property {(from: string, to: string, onStep: (done: number, all: number) => void) => Promise<ManageOutcome>} rename
 * @property {(name: string, onStep: (done: number, all: number) => void) => Promise<ManageOutcome>} remove
 */

const dialog = /** @type {HTMLDialogElement | null} */ (document.getElementById("tags-manage-dialog"));
const find = /** @type {HTMLInputElement | null} */ (document.getElementById("tags-manage-find"));
const list = document.getElementById("tags-manage-list");
const none = document.getElementById("tags-manage-none");
const status = document.getElementById("tags-manage-status");
const closeButton = document.getElementById("tags-manage-close");
const doneButton = document.getElementById("tags-manage-done");
const renameIcon = /** @type {HTMLTemplateElement | null} */ (document.getElementById("tag-rename-icon"));
const deleteIcon = /** @type {HTMLTemplateElement | null} */ (document.getElementById("marks-delete-icon"));
const cancelIcon = /** @type {HTMLTemplateElement | null} */ (document.getElementById("tag-cancel-icon"));

/** How many whole rows the list's box shows (reader.css cuts the next in half). */
const LIST_ROWS = 5;

/** Every tag of the reading list, the ones on the most documents first. */
let tags = /** @type {TagUse[]} */ ([]);

/** @type {ManageActs | null} */
let acts = null;

/**
 * The one row that is being changed, and how: a name being typed over it,
 * or a deletion asked once. One row at a time - starting on another row
 * lets the first go.
 *
 * @type {{ kind: "rename" | "delete", name: string } | null}
 */
let changing = null;

/** Whether a change is being written: nothing else is pressed until it lands. */
let writing = false;

/** The rows as they are drawn now, by the tag each is about. */
let drawn = /** @type {Map<string, HTMLElement>} */ (new Map());

/** Whether a finger is this device's hand (the Tags window's rule). */
const touch = () => navigator.maxTouchPoints > 0;

/**
 * Opens the window over the reading list's tags.
 *
 * @param {{ tags: readonly TagUse[], acts: ManageActs }} how
 */
export function openTagsManage(how) {
  if (dialog === null || dialog.open) return;
  tags = [...how.tags];
  acts = how.acts;
  changing = null;
  writing = false;
  if (find !== null) find.value = "";
  if (status !== null) status.textContent = "";
  draw();
  dialog.showModal();
  if (list !== null) list.scrollTop = 0;
  // On a keyboard the field that finds a tag is where typing starts; a
  // finger gets the list, without the keys over it.
  if (!touch() && find !== null && !find.hidden) find.focus();
}

/** @returns {boolean} */
export function tagsManageOpen() {
  return dialog !== null && dialog.open;
}

function close() {
  dialog?.close();
}

/**
 * One of the page's drawn glyphs, out of its template.
 *
 * @param {HTMLTemplateElement | null} template
 * @returns {Node[]}
 */
function glyph(template) {
  return template === null ? [] : [template.content.cloneNode(true)];
}

/**
 * @param {string} act what a press on it does, for the listener
 * @param {string} says its name: the tooltip, and what a screen reader reads
 * @param {Node[] | string} face a glyph, or its word
 * @param {string} [dress]
 * @returns {HTMLButtonElement}
 */
function button(act, says, face, dress = "tag-manage-act") {
  const made = document.createElement("button");
  made.type = "button";
  made.className = dress;
  made.setAttribute("data-act", act);
  if (typeof face === "string") {
    made.textContent = face;
    if (says !== face) made.setAttribute("aria-label", says);
  } else {
    made.title = says;
    made.setAttribute("aria-label", says);
    made.append(...face);
  }
  return made;
}

/**
 * @param {string} words
 * @returns {HTMLParagraphElement}
 */
function hint(words) {
  const line = document.createElement("p");
  line.className = "tag-manage-hint";
  line.textContent = words;
  return line;
}

/**
 * A tag's row as it stands: its name, its number and the two acts.
 *
 * @param {TagUse} tag
 * @returns {HTMLElement}
 */
function plainRow(tag) {
  const row = document.createElement("div");
  row.className = "tag-manage-row";
  const name = document.createElement("span");
  name.className = "tag-row-name";
  name.textContent = tag.name;
  const count = document.createElement("span");
  count.className = "tag-row-count";
  count.textContent = tag.count.toLocaleString();
  const rename = button("rename", t("reader_tags_manage_rename", tag.name), glyph(renameIcon));
  rename.addEventListener("click", () => change({ kind: "rename", name: tag.name }));
  const remove = button("delete", t("reader_tags_manage_delete", tag.name), glyph(deleteIcon));
  remove.addEventListener("click", () => change({ kind: "delete", name: tag.name }));
  row.append(name, count, rename, remove);
  return row;
}

/**
 * The row of a tag whose deletion was asked once: the question stands where
 * the bin stood, so the second press is on the first one's spot, and the
 * line under the name says what it takes.
 *
 * @param {TagUse} tag
 * @returns {HTMLElement}
 */
function askingRow(tag) {
  const row = plainRow(tag);
  row.setAttribute("data-state", "delete");
  for (const act of row.querySelectorAll("button")) act.remove();
  const back = button("cancel", t("action_cancel"), glyph(cancelIcon));
  back.addEventListener("click", () => change(null, tag.name));
  const sure = button(
    "confirm",
    t("reader_tags_manage_delete_confirm", tag.name),
    t("reader_delete_confirm"),
    "tag-manage-sure",
  );
  sure.addEventListener("click", () => void remove(tag));
  row.append(back, sure, hint(plural(tag.count, "reader_tags_manage_delete_ask")));
  return row;
}

/**
 * The row of a tag that is being renamed: a field with the name in it, the
 * line that says what the typed name would do when it is another tag's,
 * and the two acts. Save stands only over a name that would change
 * something.
 *
 * @param {TagUse} tag
 * @returns {HTMLElement}
 */
function renamingRow(tag) {
  const row = document.createElement("div");
  row.className = "tag-manage-row";
  row.setAttribute("data-state", "rename");
  const field = document.createElement("input");
  field.type = "text";
  field.className = "tag-manage-field";
  field.maxLength = 200;
  field.autocomplete = "off";
  field.autocapitalize = "off";
  field.enterKeyHint = "done";
  field.value = tag.name;
  field.setAttribute("aria-label", t("reader_tags_manage_name", tag.name));
  const joins = hint("");
  joins.hidden = true;
  const back = button("cancel", t("action_cancel"), t("action_cancel"), "");
  back.addEventListener("click", () => change(null, tag.name));
  const save = button("save", t("action_save"), t("action_save"), "note-save");
  const names = tags.map((one) => one.name);
  const judge = () => {
    const verdict = renameVerdict(tag.name, field.value, names);
    save.disabled = verdict.kind === "none";
    save.textContent = verdict.kind === "join" ? t("reader_tags_manage_join") : t("action_save");
    joins.hidden = verdict.kind !== "join";
    joins.textContent = verdict.kind === "join" ? t("reader_tags_manage_join_hint", verdict.to) : "";
    // The line about joining makes the row taller under the typing hand.
    keepInView(row);
    return verdict;
  };
  const take = () => {
    const verdict = judge();
    if (verdict.kind !== "none") void rename(tag, verdict.to, row);
  };
  field.addEventListener("input", judge);
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    take();
  });
  save.addEventListener("click", take);
  const pair = document.createElement("span");
  pair.className = "tag-manage-acts";
  pair.append(back, save);
  row.append(field, joins, pair);
  judge();
  return row;
}

/**
 * The rows the window shows: every tag, or the ones the typed letters find,
 * each as it stands or as it is being changed.
 */
function draw() {
  if (list === null) return;
  const typed = find?.value ?? "";
  const use = new Map(tags.map((tag) => [tagKey(tag.name), tag]));
  drawn = new Map();
  for (const name of tagCloud(
    tags.map((tag) => tag.name),
    typed,
  ).tags) {
    const tag = use.get(tagKey(name));
    if (tag === undefined) continue;
    const mine = changing !== null && tagKey(changing.name) === tagKey(tag.name) ? changing.kind : null;
    drawn.set(tagKey(tag.name), mine === "rename" ? renamingRow(tag) : mine === "delete" ? askingRow(tag) : plainRow(tag));
  }
  const rows = [...drawn.values()];
  // The rows are drawn anew at every press; the box stays where it was
  // scrolled to, under the finger that pressed.
  const at = list.scrollTop;
  list.replaceChildren(...rows);
  list.scrollTop = at;
  list.hidden = rows.length === 0;
  // The box keeps its height over more tags than it shows, as in the Tags
  // window: the foot does not climb while letters narrow the rows.
  list.toggleAttribute("data-long", tags.length > LIST_ROWS);
  if (none !== null) none.hidden = rows.length > 0;
  // The field that finds a tag is for a list longer than the box.
  if (find !== null) find.hidden = tags.length <= LIST_ROWS;
}

/**
 * The row of a tag as it is drawn now.
 *
 * @param {string} name
 * @returns {HTMLElement | null}
 */
function rowOf(name) {
  return drawn.get(tagKey(name)) ?? null;
}

/**
 * A row that is being changed is taller than it was - a field over its two
 * acts, or the line that says what a deletion takes - and may end under
 * the box's edge. The box is scrolled just far enough to show the row
 * whole (in Chrome the acts of a rename and the sentence of a deletion
 * were cut at the box's foot). Only the box moves: nothing outside it is
 * asked to scroll.
 *
 * @param {Element | null} row
 */
function keepInView(row) {
  if (list === null || row === null || !row.isConnected) return;
  const top = list.getBoundingClientRect().top + list.clientTop;
  const bottom = top + list.clientHeight;
  const own = row.getBoundingClientRect();
  if (own.bottom > bottom) list.scrollTop += Math.min(own.bottom - bottom, own.top - top);
  else if (own.top < top) list.scrollTop -= top - own.top;
}

/**
 * A row starts being changed, or stops. The focus follows the hand: into
 * the field of a rename with the name selected, onto the question of a
 * deletion - the second press of a keyboard is then on the first one's
 * key - and back onto the row's own act when the change is let go.
 *
 * @param {{ kind: "rename" | "delete", name: string } | null} next
 * @param {string} [from] the row that was let go, for the focus
 */
function change(next, from) {
  if (writing) return;
  const was = changing;
  changing = next;
  draw();
  if (next !== null) {
    const row = rowOf(next.name);
    keepInView(row);
    if (next.kind === "rename") {
      const field = row?.querySelector("input");
      if (field instanceof HTMLInputElement) {
        field.focus({ preventScroll: true });
        field.select();
      }
    } else {
      const sure = row?.querySelector('[data-act="confirm"]');
      if (sure instanceof HTMLElement) sure.focus({ preventScroll: true });
    }
    return;
  }
  const back = from ?? was?.name;
  if (back === undefined) return;
  const act = rowOf(back)?.querySelector(`[data-act="${was?.kind === "delete" ? "delete" : "rename"}"]`);
  if (act instanceof HTMLElement) act.focus();
}

/**
 * A change being written: the rows cannot be pressed, and the row that is
 * changing says how far the write is - a tag on three hundred documents is
 * three hundred writes, and on an e-reader each takes a moment.
 *
 * @param {Element | null} row
 * @returns {(done: number, all: number) => void}
 */
function busy(row) {
  writing = true;
  if (list !== null) list.inert = true;
  let line = row?.querySelector(".tag-manage-hint") ?? null;
  return (done, all) => {
    if (row === null || all < 2) return;
    if (line === null) {
      line = hint("");
      row.append(line);
    }
    if (line instanceof HTMLElement) line.hidden = false;
    line.textContent = t("reader_tags_manage_busy", [done.toLocaleString(), all.toLocaleString()]);
    keepInView(row);
  };
}

/**
 * The write is over: the rows are the reading list's tags as they now
 * stand, and the line under the list says what was done - or that it was
 * not, or not all of it.
 *
 * @param {ManageOutcome | null} outcome null when even the tags could not be read again
 * @param {string} done what to say after a change that was written whole
 */
function settle(outcome, done) {
  writing = false;
  changing = null;
  if (list !== null) list.inert = false;
  if (outcome !== null) tags = outcome.tags;
  if (status !== null) status.textContent = outcome?.landed === true ? done : t("reader_list_write_failed");
  if (tags.length === 0) {
    // Nothing left to rename or delete; the list of the filter that opened
    // this window has gone with the last tag.
    close();
    return;
  }
  draw();
}

/**
 * @param {TagUse} tag
 * @param {string} to
 * @param {Element} row
 */
async function rename(tag, to, row) {
  if (acts === null || writing) return;
  const joined = tags.some((one) => tagKey(one.name) === tagKey(to) && tagKey(one.name) !== tagKey(tag.name));
  const onStep = busy(row);
  /** @type {ManageOutcome | null} */
  let outcome = null;
  try {
    outcome = await acts.rename(tag.name, to, onStep);
  } catch {
    outcome = null;
  }
  const names = [tag.name, to];
  settle(outcome, joined ? t("reader_tags_manage_joined", names) : t("reader_tags_manage_renamed", names));
  if (!tagsManageOpen()) return;
  // The letters that found the old name may not find the new one: the
  // field is emptied, so the row that was changed is on the list.
  if (find !== null && find.value !== "" && rowOf(to) === null && rowOf(tag.name) === null) {
    find.value = "";
    draw();
  }
  const act = (rowOf(to) ?? rowOf(tag.name))?.querySelector('[data-act="rename"]');
  if (act instanceof HTMLElement) act.focus();
}

/** @param {TagUse} tag */
async function remove(tag) {
  if (acts === null || writing) return;
  const onStep = busy(rowOf(tag.name));
  /** @type {ManageOutcome | null} */
  let outcome = null;
  try {
    outcome = await acts.remove(tag.name, onStep);
  } catch {
    outcome = null;
  }
  settle(outcome, t("reader_tags_manage_deleted", tag.name));
  if (!tagsManageOpen()) return;
  // The row is gone, and the focus with it: the field that finds the next
  // tag, or the way out.
  if (find !== null && !find.hidden) find.focus();
  else doneButton?.focus();
}

find?.addEventListener("input", () => {
  // Typing looks for another tag: a change that was open is let go.
  changing = null;
  draw();
  if (list !== null) list.scrollTop = 0;
});

closeButton?.addEventListener("click", () => close());
doneButton?.addEventListener("click", () => close());

// Esc lets an open change go before it closes the window: a rename half
// typed is one press from being lost with everything around it.
dialog?.addEventListener("cancel", (event) => {
  if (changing === null || writing) return;
  event.preventDefault();
  change(null);
});

dialog?.addEventListener("close", () => {
  acts = null;
  changing = null;
});

// A click that reaches the dialog element itself hit the backdrop.
dialog?.addEventListener("click", (event) => {
  if (event.target === dialog) close();
});
