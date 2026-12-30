/**
 * The tags dialog (D331): the document's own tags as buttons over one
 * field, and under the field a few of the reading list's other tags,
 * offered. The rules are `lib/store/tags.js`; this is the dialog's hands.
 *
 * The dialog does not show every tag of the reading list (Michał,
 * 2026-12-30: with a great many tags that is a wall dozens of lines high).
 * It offers at most `TAG_OFFERS` of them: before anything is typed the
 * ones most documents wear - enough for a finger to tag without a keyboard
 * - and while letters are typed the ones the letters find, among all of
 * them. So its height is the document's own tags and a few lines, however
 * many tags the reading list holds.
 *
 * The field is two things by turns, and the dialog keeps them apart: a
 * search while a tag is being looked for - a press on an offered tag ends
 * the search and empties the field - and a name while one is being made -
 * Enter, a comma, the offer to create it, or Save take it.
 *
 * Nothing is written while the dialog is up. What the document wears is
 * held here and handed to the opener on Save - one write and one repaint
 * for a whole session of pressing, and Cancel takes a slip back. Every
 * other way down (Cancel, the cross, Escape, the backdrop) hands nothing.
 *
 * The names are the reader's own words, or came out of a file, and enter
 * as textContent only.
 */

import { t } from "../lib/i18n.js";
import { hasTag, tagOffers, withTag, withTyped, withoutTag } from "../lib/store/tags.js";

const dialog = /** @type {HTMLDialogElement | null} */ (document.getElementById("tags-dialog"));
const about = document.getElementById("tags-about");
const field = /** @type {HTMLInputElement | null} */ (document.getElementById("tags-field"));
const ownGroup = document.getElementById("tags-own");
const offersGroup = document.getElementById("tags-cloud");
const more = document.getElementById("tags-more");
const empty = document.getElementById("tags-empty");
const saveButton = document.getElementById("tags-save");
const cancelButton = document.getElementById("tags-cancel");
const closeButton = document.getElementById("tags-close");

/**
 * The tags shown as the document's own, in their order: the ones it wore
 * when the dialog opened, then the ones put on since. A tag taken off
 * keeps its place here, unpressed, until the dialog closes - a button
 * does not leave from under the finger that pressed it, and a slip is one
 * more press.
 */
let own = /** @type {readonly string[]} */ ([]);

/** The ones that are on: what Save hands over. */
let worn = /** @type {readonly string[]} */ ([]);

/** Every other tag of the reading list, the most worn first: what is offered from. */
let rest = /** @type {readonly string[]} */ ([]);

/**
 * Where Save sends what the document wears; null while the dialog is down.
 *
 * @type {((tags: readonly string[]) => void) | null}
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
 * @param {readonly string[]} over.tags the document's tags as they stand
 * @param {readonly string[]} over.all every tag of the reading list, the most worn first
 * @param {(tags: readonly string[]) => void} over.save
 */
export function openTagsDialog({ title, tags, all, save }) {
  if (dialog === null || field === null) return;
  own = tags;
  worn = tags;
  rest = all.filter((tag) => !hasTag(tags, tag));
  onSave = save;
  if (about !== null) about.textContent = title;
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
  close();
  send?.(tags);
}

/**
 * Names onto the document - out of the field, or an offered tag pressed -
 * and the field emptied for the next one.
 *
 * @param {string} text
 */
function takeTyped(text) {
  ({ own, worn, rest } = withTyped({ own, worn, rest }, text));
  if (field !== null) field.value = "";
}

/**
 * A button for a tag.
 *
 * @param {string} label
 * @param {() => void} onPress
 * @returns {HTMLButtonElement}
 */
function chip(label, onPress) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tag-chip";
  button.textContent = label;
  button.addEventListener("click", onPress);
  return button;
}

/** The two groups of buttons, for what the dialog holds and the field says. */
function draw() {
  if (ownGroup !== null) {
    ownGroup.replaceChildren(
      ...own.map((tag) => {
        const button = chip(tag, () => {
          // On and off in place: nothing else on the dialog moves.
          worn = hasTag(worn, tag) ? withoutTag(worn, tag) : withTag(worn, tag);
          button.setAttribute("aria-pressed", String(hasTag(worn, tag)));
        });
        button.setAttribute("aria-pressed", String(hasTag(worn, tag)));
        return button;
      }),
    );
  }
  const typed = field?.value ?? "";
  const offers = tagOffers(rest, own, typed);
  if (offersGroup !== null) {
    /** @type {HTMLButtonElement[]} */
    const buttons = [];
    if (offers.create !== null) {
      const create = chip(t("reader_tags_create", offers.create), () => pick(typed));
      create.classList.add("tag-chip-new");
      buttons.push(create);
    }
    for (const tag of offers.tags) {
      const button = chip(tag, () => pick(tag));
      button.setAttribute("aria-pressed", "false");
      buttons.push(button);
    }
    offersGroup.replaceChildren(...buttons);
  }
  // That there are more tags than the dialog offers is said while nothing
  // is typed: typing is the way to them.
  if (more !== null) more.hidden = !(offers.more && typed.trim().length === 0);
  // The sentence about having no tags stands only over a reading list
  // with none, and gives way to the offer the first typed letter brings.
  if (empty !== null) empty.hidden = own.length > 0 || rest.length > 0 || offers.create !== null;
}

/**
 * An offer pressed - a tag, or the name to create: it goes onto the
 * document and among its own, and the search that found it is over. Left
 * in the field, the letters would be taken for a name of their own on
 * Save (found in the Chrome smoke: "tha", a press on "Thailand", Save -
 * and the document wore both).
 *
 * @param {string} name
 */
function pick(name) {
  takeTyped(name);
  draw();
  if (!touch()) field?.focus();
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
