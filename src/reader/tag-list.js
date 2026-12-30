/**
 * The rows of a list of tags (D331): a box that says whether the tag is
 * on, and the name. The list every desktop and phone has for labels - a
 * field over rows with boxes, scrolling in a box of its own - which is how
 * a great many tags stay in reach without a wall of buttons (Michał,
 * 2026-12-30).
 *
 * A row is a label over a real checkbox: the keyboard, the screen reader
 * and the page's one dress for a box (page.css) come with it. The names
 * are the reader's own words, or came out of a file, and enter as
 * textContent only.
 */

/**
 * A box set to one of its three states: ticked, clear, or - over several
 * documents, for a tag only some of them wear (D332) - the dash every
 * list of boxes has for "some".
 *
 * @param {HTMLInputElement} box
 * @param {"true" | "false" | "mixed"} state
 */
export function setBox(box, state) {
  box.checked = state === "true";
  box.indeterminate = state === "mixed";
}

/**
 * A row for a tag.
 *
 * @param {string} name
 * @param {"true" | "false" | "mixed"} state what the box shows
 * @param {(box: HTMLInputElement) => void} onPress the box was pressed; it
 *   has already turned, and is handed over to be set to what holds
 * @param {{ count?: string, disabled?: boolean }} [more] a number at the
 *   row's end (the filter's: the documents a press would leave), and a row
 *   that cannot be pressed
 * @returns {HTMLLabelElement}
 */
export function tagRow(name, state, onPress, more = {}) {
  const row = document.createElement("label");
  row.className = "tag-row";
  const box = document.createElement("input");
  box.type = "checkbox";
  setBox(box, state);
  box.disabled = more.disabled === true;
  box.addEventListener("change", () => onPress(box));
  const word = document.createElement("span");
  word.className = "tag-row-name";
  word.textContent = name;
  row.append(box, word);
  if (more.count !== undefined) {
    const number = document.createElement("span");
    number.className = "tag-row-count";
    number.textContent = more.count;
    row.append(number);
  }
  return row;
}

/**
 * The row that makes a tag of the typed name: a button in a row's dress,
 * with a plus where the others have a box.
 *
 * @param {string} label
 * @param {() => void} onPress
 * @returns {HTMLButtonElement}
 */
export function newTagRow(label, onPress) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "tag-row tag-row-new";
  const word = document.createElement("span");
  word.className = "tag-row-name";
  word.textContent = label;
  row.append(word);
  row.addEventListener("click", onPress);
  return row;
}

/**
 * The arrow keys over a field and the list under it: down from the field
 * into the rows, up and down between them, up from the first back to the
 * field. Tab still walks the same stops; the arrows are what a list is
 * walked with.
 *
 * @param {KeyboardEvent} event
 * @param {HTMLElement | null} field
 * @param {HTMLElement | null} list
 */
export function walkTagList(event, field, list) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (list === null) return;
  /** @type {HTMLElement[]} */
  const stops = [];
  if (field !== null && !field.hidden) stops.push(field);
  for (const stop of list.querySelectorAll("input, button")) {
    if (stop instanceof HTMLElement && !(/** @type {HTMLInputElement | HTMLButtonElement} */ (stop).disabled)) stops.push(stop);
  }
  const at = stops.findIndex((stop) => stop === document.activeElement);
  if (at === -1) return;
  const next = stops[at + (event.key === "ArrowDown" ? 1 : -1)];
  if (next === undefined) return;
  event.preventDefault();
  next.focus();
}
