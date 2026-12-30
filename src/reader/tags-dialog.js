/**
 * The tags dialog (D331): the tags of the reading list as buttons, the
 * document's own pressed, and one field that narrows them and makes new
 * ones. The rules are `lib/store/tags.js`; this is the dialog's hands.
 *
 * The field is two things by turns, and the dialog keeps them apart: a
 * search while a tag is being looked for - a press on a tag ends the
 * search and empties the field - and a name while one is being made -
 * Enter, a comma, the offer to create it, or Save take it.
 *
 * Nothing is written while the dialog is up. What the document wears is
 * held here and handed to the opener on Save - one write and one repaint
 * for a whole session of pressing, and Cancel takes a slip back. Every
 * other way down (Cancel, the cross, Escape, the backdrop) hands nothing.
 *
 * Over several documents at once (D332) a tag has a third state: worn by
 * some of them. Such a tag is drawn half filled and left as each document
 * has it until it is pressed - then it is on for all of them, then off for
 * all, then back to as it was.
 *
 * The names are the reader's own words, or came out of a file, and enter
 * as textContent only.
 */

import { t } from "../lib/i18n.js";
import { hasTag, pressedNext, tagCloud, withTag, withTyped, withoutTag } from "../lib/store/tags.js";

const dialog = /** @type {HTMLDialogElement | null} */ (document.getElementById("tags-dialog"));
const about = document.getElementById("tags-about");
const field = /** @type {HTMLInputElement | null} */ (document.getElementById("tags-field"));
const cloud = document.getElementById("tags-cloud");
const empty = document.getElementById("tags-empty");
const mixedHint = document.getElementById("tags-mixed-hint");
const saveButton = document.getElementById("tags-save");
const cancelButton = document.getElementById("tags-cancel");
const closeButton = document.getElementById("tags-close");

/** The document's tags as the dialog holds them, until Save. */
let worn = /** @type {readonly string[]} */ ([]);

/** The tags shown, in the order they stand: the document's first. */
let known = /** @type {readonly string[]} */ ([]);

/**
 * Over several documents: the tags only some of them wear and nobody has
 * pressed - left as they are - and the ones that stood so when the dialog
 * opened, which is what gives a button its third state.
 */
let mixed = /** @type {readonly string[]} */ ([]);
let beganMixed = /** @type {readonly string[]} */ ([]);

/**
 * Where Save sends what the document wears - and, over several documents,
 * what is left as it was; null while the dialog is down.
 *
 * @type {((tags: readonly string[], mixed: readonly string[]) => void) | null}
 */
let onSave = null;

/**
 * Whether a finger is this device's hand. On such a device the field is
 * not given the focus as the dialog opens: the keyboard would come up over
 * the tags, and the tags that exist are put on by pressing them. Asked of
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
 *   only some of them wear
 * @param {readonly string[]} over.all every tag of the reading list, in the alphabet's order
 * @param {(tags: readonly string[], mixed: readonly string[]) => void} over.save
 */
export function openTagsDialog({ title, tags, mixed: some = [], all, save }) {
  if (dialog === null || field === null) return;
  worn = tags;
  mixed = some;
  beganMixed = some;
  // The document's own first, in the order they were put on, then the
  // ones some of several documents wear, then the rest. The order holds
  // while the dialog is up - a tag does not jump to the front under the
  // finger that pressed it.
  const own = [...tags, ...some];
  known = [...own, ...all.filter((tag) => !hasTag(own, tag))];
  onSave = save;
  if (about !== null) about.textContent = title;
  if (mixedHint !== null) mixedHint.hidden = some.length === 0;
  field.value = "";
  draw();
  dialog.showModal();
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
 * Names out of the field onto the document, and the field emptied for the
 * next one.
 *
 * @param {string} text
 */
function takeTyped(text) {
  ({ worn, known } = withTyped({ worn, known }, text));
  // A typed name is on for every document: it is no longer "as it was".
  mixed = mixed.filter((tag) => !hasTag(worn, tag));
  if (field !== null) field.value = "";
}

/**
 * How a tag's button stands.
 *
 * @param {string} tag
 * @returns {"true" | "false" | "mixed"}
 */
function stateOf(tag) {
  if (hasTag(worn, tag)) return "true";
  return hasTag(mixed, tag) ? "mixed" : "false";
}

/**
 * A press on a tag's button: on and off by turns, with "as it was" between
 * them for a tag that stood so when the dialog opened.
 *
 * @param {string} tag
 */
function press(tag) {
  const next = pressedNext(stateOf(tag), hasTag(beganMixed, tag));
  worn = next === "true" ? withTag(worn, tag) : withoutTag(worn, tag);
  mixed = next === "mixed" ? withTag(mixed, tag) : withoutTag(mixed, tag);
}

/** The tags as buttons, for what the field holds now. */
function draw() {
  if (cloud === null) return;
  const { tags, create } = tagCloud(known, field?.value ?? "");
  /** @type {HTMLElement[]} */
  const chips = [];
  if (create !== null) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "tag-chip tag-chip-new";
    chip.textContent = t("reader_tags_create", create);
    chip.addEventListener("click", () => {
      takeTyped(field?.value ?? "");
      draw();
      if (!touch()) field?.focus();
    });
    chips.push(chip);
  }
  for (const tag of tags) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "tag-chip";
    chip.textContent = tag;
    chip.setAttribute("aria-pressed", stateOf(tag));
    chip.addEventListener("click", () => {
      press(tag);
      // Letters in the field were a search for this tag, and it is found.
      // Left there they would be taken for a name of their own on Save
      // (found in the Chrome smoke: "tha", a press on "Thailand", Save -
      // and the document wore both). The field is emptied and every tag
      // is back.
      if (field !== null && field.value !== "") {
        field.value = "";
        draw();
        if (!touch()) field.focus();
        return;
      }
      chip.setAttribute("aria-pressed", stateOf(tag));
    });
    chips.push(chip);
  }
  cloud.replaceChildren(...chips);
  // The sentence about having no tags stands only over a reading list
  // with none, and gives way to the offer the first typed letter brings.
  if (empty !== null) empty.hidden = known.length > 0 || create !== null;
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
  draw();
});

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
