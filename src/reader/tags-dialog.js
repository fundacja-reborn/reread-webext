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
 * Over several documents at once (D332) a tag has a third state: worn by
 * some of them. Such a tag stands among the own, drawn half filled, and
 * is left as each document has it until it is pressed - then it is on for
 * all of them, then off for all, then back to as it was.
 *
 * The names are the reader's own words, or came out of a file, and enter
 * as textContent only.
 */

import { t } from "../lib/i18n.js";
import {
  SOME_SHOWN,
  hasTag,
  pressedNext,
  tagOffers,
  withTag,
  withTyped,
  withoutTag,
} from "../lib/store/tags.js";

const dialog = /** @type {HTMLDialogElement | null} */ (document.getElementById("tags-dialog"));
const about = document.getElementById("tags-about");
const field = /** @type {HTMLInputElement | null} */ (document.getElementById("tags-field"));
const ownGroup = document.getElementById("tags-own");
const offersGroup = document.getElementById("tags-cloud");
const more = document.getElementById("tags-more");
const empty = document.getElementById("tags-empty");
const mixedHint = document.getElementById("tags-mixed-hint");
const mixedMore = document.getElementById("tags-mixed-more");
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
 * @param {readonly string[]} over.all every tag of the reading list, the most worn first
 * @param {(tags: readonly string[], mixed: readonly string[]) => void} over.save
 */
export function openTagsDialog({ title, tags, mixed: some = [], all, save }) {
  if (dialog === null || field === null) return;
  // A few of the tags only some of the documents wear, the most worn of
  // them; the others are held all the same - left as each document has
  // them - and counted under the buttons (`draw`).
  own = [...tags, ...some.slice(0, SOME_SHOWN)];
  worn = tags;
  mixed = some;
  beganMixed = some;
  rest = all.filter((tag) => !hasTag(own, tag));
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
 * Names onto the document - out of the field, or an offered tag pressed -
 * and the field emptied for the next one.
 *
 * @param {string} text
 */
function takeTyped(text) {
  ({ own, worn, rest } = withTyped({ own, worn, rest }, text));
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
 * A press on one of the own: on and off by turns, with "as it was"
 * between them for a tag that stood so when the dialog opened.
 *
 * @param {string} tag
 */
function press(tag) {
  const next = pressedNext(stateOf(tag), hasTag(beganMixed, tag));
  worn = next === "true" ? withTag(worn, tag) : withoutTag(worn, tag);
  mixed = next === "mixed" ? withTag(mixed, tag) : withoutTag(mixed, tag);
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
          // In place: nothing else on the dialog moves.
          press(tag);
          button.setAttribute("aria-pressed", stateOf(tag));
        });
        button.setAttribute("aria-pressed", stateOf(tag));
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
  // Over several documents: how many tags only some of them wear are not
  // among the buttons. They are left as they are, and typing finds them.
  const unseen = mixed.filter((tag) => !hasTag(own, tag)).length;
  if (mixedMore !== null) {
    mixedMore.hidden = unseen === 0;
    mixedMore.textContent = unseen === 0 ? "" : t("reader_tags_mixed_more", unseen.toLocaleString());
  }
  // That there are more tags than the dialog offers is said while nothing
  // is typed: typing is the way to them. Not twice: the sentence above
  // says the same of the tags it counts.
  if (more !== null) more.hidden = !(offers.more && typed.trim().length === 0) || unseen > 0;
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
