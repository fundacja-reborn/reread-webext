/**
 * The tags dialog (D331): one field, and under it the tags of the reading
 * list as rows with boxes - the document's own first, ticked, then the
 * others, the ones most documents wear first. The rules are
 * `lib/store/tags.js`, the rows `tag-list.js`; this is the dialog's hands.
 *
 * It is the list a desktop and a phone have for labels, and re/notes has
 * for tags: the rows scroll in a box of their own, so the dialog is the
 * same height over ten tags and over three hundred, and every one of them
 * is in reach of a finger without the keyboard. (It was buttons in wrapped
 * lines first: every tag as a button was a wall dozens of lines high, and
 * a few offered ones left the rest to typing alone - Michał, 2026-12-30.)
 *
 * The field is two things by turns, and the dialog keeps them apart: a
 * search while a tag is being looked for - the rows narrow to the ones the
 * letters find, and a press on one ends the search - and a name while one
 * is being made - Enter, a comma, the row that offers to create it, or
 * Save take it.
 *
 * Nothing is written while the dialog is up. What the document wears is
 * held here and handed to the opener on Save - one write and one repaint
 * for a whole session of pressing, and Cancel takes a slip back. Every
 * other way down (Cancel, the cross, Escape, the backdrop) hands nothing.
 */

import { t } from "../lib/i18n.js";
import { hasTag, listOrder, pressedNext, tagCloud, withTag, withTyped, withoutTag } from "../lib/store/tags.js";
import { newTagRow, setBox, tagRow, walkTagList } from "./tag-list.js";

const dialog = /** @type {HTMLDialogElement | null} */ (document.getElementById("tags-dialog"));
const about = document.getElementById("tags-about");
const field = /** @type {HTMLInputElement | null} */ (document.getElementById("tags-field"));
const list = document.getElementById("tags-list");
const empty = document.getElementById("tags-empty");
const mixedHint = document.getElementById("tags-mixed-hint");
const saveButton = document.getElementById("tags-save");
const cancelButton = document.getElementById("tags-cancel");
const closeButton = document.getElementById("tags-close");

/**
 * Every tag the dialog lists, in its order: the document's own, then the
 * rest of the reading list's. A tag put on through the field is brought to
 * the head; a box pressed in the list as it stands turns in place - a row
 * does not leave from under the finger that pressed it, and a slip is one
 * more press.
 */
let order = /** @type {readonly string[]} */ ([]);

/** The ones that are on: what Save hands over. */
let worn = /** @type {readonly string[]} */ ([]);

/**
 * Over several documents (D332): the tags only some of them wear that
 * stand as they are - a dash in the box - and which tags began so. A tag
 * that began so has three places under a press: on for all, off for all,
 * as it was.
 */
let mixed = /** @type {readonly string[]} */ ([]);
let beganMixed = /** @type {readonly string[]} */ ([]);

/** How many whole rows the list's box shows (reader.css cuts the next in half). */
const LIST_ROWS = 5;

/**
 * Where Save sends what the document wears - and, over several documents,
 * the tags left as each has them; null while the dialog is down.
 *
 * @type {((tags: readonly string[], mixed: readonly string[]) => void) | null}
 */
let onSave = null;

/**
 * Whether a finger is this device's hand. On such a device the field is
 * not given the focus as the dialog opens: the keyboard would come up over
 * the list, and the tags that exist are put on by pressing them. Asked of
 * the touch points and not of the pointer's kind, which an e-ink reader
 * reports as a mouse's (`content/launcher.js` has the same rule).
 */
const touch = () => navigator.maxTouchPoints > 0;

/**
 * The dialog over a document.
 *
 * @param {object} over
 * @param {string} over.title what the tags are on, said in the line under the heading
 * @param {readonly string[]} over.tags the document's tags as they stand -
 *   over several documents, the tags all of them wear
 * @param {readonly string[]} [over.mixed] over several documents, the tags
 *   only some of them wear, the ones more of them wear first
 * @param {readonly string[]} over.all every tag of the reading list, the most worn first
 * @param {(tags: readonly string[], mixed: readonly string[]) => void} over.save
 */
export function openTagsDialog({ title, tags, mixed: some = [], all, save }) {
  if (dialog === null || field === null) return;
  // What the documents have comes first: all of them, then some of them.
  order = listOrder([...tags, ...some], all);
  worn = tags;
  mixed = some;
  beganMixed = some;
  onSave = save;
  if (about !== null) about.textContent = title;
  if (mixedHint !== null) mixedHint.hidden = some.length === 0;
  field.value = "";
  draw();
  dialog.showModal();
  if (list !== null) list.scrollTop = 0;
  if (!touch()) field.focus();
}

/** Whether the dialog is up - for the page's own Escape. */
export function tagsDialogOpen() {
  return dialog?.open === true;
}

/** The dialog down with nothing handed over - every way out but Save. */
function close() {
  onSave = null;
  if (dialog !== null && dialog.open) dialog.close();
}

/** Save pressed, or Enter in the empty field: what is left in the field counts too. */
function save() {
  takeTyped(field?.value ?? "");
  const send = onSave;
  const tags = worn;
  const left = mixed;
  close();
  send?.(tags, left);
}

/**
 * Names onto the document - out of the field, or a row found by typing -
 * and the field emptied for the next one.
 *
 * @param {string} text
 */
function takeTyped(text) {
  ({ order, worn } = withTyped({ order, worn }, text));
  // A name put on is on for every document: no longer "as each has it".
  mixed = mixed.filter((tag) => !hasTag(worn, tag));
  if (field !== null) field.value = "";
}

/** The list from its start again, the field ready for the next name. */
function startOver() {
  draw();
  if (list !== null) list.scrollTop = 0;
  if (!touch()) field?.focus();
}

/**
 * A row's box pressed.
 *
 * In the list as it stands the box turns in place and nothing else moves.
 * Over several documents a box that began with a dash goes round three
 * places: on for all, off for all, as it was.
 * While letters are typed the press ends the search that found the row:
 * the field is emptied and the list goes back to its start, with a tag
 * just put on at its head. Left in the field, the letters would be taken
 * for a name of their own on Save (found in the Chrome smoke: "tha", a
 * press on "Thailand", Save - and the document wore both).
 *
 * @param {string} tag
 * @param {HTMLInputElement} box
 */
function press(tag, box) {
  const next = pressedNext(stateOf(tag), hasTag(beganMixed, tag));
  const searching = (field?.value ?? "").trim().length > 0;
  if (searching && next === "true") {
    takeTyped(tag);
    startOver();
    return;
  }
  worn = next === "true" ? withTag(worn, tag) : withoutTag(worn, tag);
  mixed = next === "mixed" ? withTag(mixed, tag) : withoutTag(mixed, tag);
  if (searching) {
    if (field !== null) field.value = "";
    startOver();
    return;
  }
  // What holds, not what the box turned to: a document can wear only so many.
  setBox(box, stateOf(tag));
}

/**
 * What a tag's box shows: ticked, clear, or the dash of a tag only some
 * of the documents wear.
 *
 * @param {string} tag
 * @returns {"true" | "false" | "mixed"}
 */
function stateOf(tag) {
  if (hasTag(worn, tag)) return "true";
  return hasTag(mixed, tag) ? "mixed" : "false";
}

/** The rows, for what the dialog holds and the field says. */
function draw() {
  const typed = field?.value ?? "";
  const { tags, create } = tagCloud(order, typed);
  if (list !== null) {
    /** @type {HTMLElement[]} */
    const rows = tags.map((tag) => tagRow(tag, stateOf(tag), (box) => press(tag, box)));
    // The typed name no tag has, offered last, under the ones it is like.
    if (create !== null) {
      rows.push(
        newTagRow(t("reader_tags_create", create), () => {
          takeTyped(typed);
          startOver();
        }),
      );
    }
    list.replaceChildren(...rows);
    list.hidden = rows.length === 0;
    // More tags than the box shows: it keeps its height while they narrow.
    list.toggleAttribute("data-long", order.length > LIST_ROWS);
  }
  // The sentence about having no tags stands only over a reading list
  // with none, and gives way to the row the first typed letter brings.
  if (empty !== null) empty.hidden = order.length > 0 || create !== null;
}

field?.addEventListener("input", () => {
  // A comma ends a name, typed or pasted: everything before the last one
  // goes onto the document, what follows it stays to be finished.
  const text = field.value;
  const cut = text.lastIndexOf(",");
  if (cut !== -1) {
    takeTyped(text.slice(0, cut));
    field.value = text.slice(cut + 1).trimStart();
  }
  draw();
  if (list !== null) list.scrollTop = 0;
});

field?.addEventListener("keydown", (event) => {
  // Enter adds what was typed, and in an empty field saves - unless it
  // closes a word an input method is still composing. It never presses a
  // tag that only begins like the typed name, and never takes a tag off.
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  if (field.value.trim().length === 0) {
    save();
    return;
  }
  takeTyped(field.value);
  startOver();
});

dialog?.addEventListener("keydown", (event) => walkTagList(event, field, list));

saveButton?.addEventListener("click", () => save());
cancelButton?.addEventListener("click", () => close());
closeButton?.addEventListener("click", () => close());

// Esc closes a native dialog on its own; ours is only to drop the pending
// save with it, whichever way the dialog went down.
dialog?.addEventListener("close", () => {
  onSave = null;
});

// A click that reaches the dialog element itself hit the backdrop.
dialog?.addEventListener("click", (event) => {
  if (event.target === dialog) close();
});
