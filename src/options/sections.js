/**
 * The settings page's own navigation (D254): the table of contents beside the
 * page, the same list in the bar's select where there is no room for a column,
 * the marker that says which section is being read, and the landing every
 * `#address` makes.
 *
 * One list, two shapes. The links in the markup are the source: the select is
 * built from them, so a section can never be in one and missing from the
 * other, and a link the page has hidden - the first-steps card before it has
 * looked at the stores, everything about models with translation switched off
 * - leaves both at once. What decides that is the section, not the link: the
 * column itself is off the page below the breakpoint, and a list built from
 * what is drawn there would be empty exactly where it is needed (`onPage`).
 *
 * No smooth scrolling anywhere in here on purpose: an e-ink panel draws an
 * animated scroll as a smear, and every landing on this page is a jump.
 */

/** Where the marker moves: the heading whose section is being read. */
const CURRENT = "location";

/** A part of a section, one level under it in the list (D378). */
const PART = "sub";

/**
 * What a part's line starts with in the bar's list, where a native select
 * draws no step of its own. An em space, by its number: nobody sees one in a
 * diff.
 */
const STEP = String.fromCodePoint(0x2003);

/**
 * The section the reader is at by their own doing - pressed in the list,
 * reached by an address, worked in on the page - and where in the window its
 * heading stood then. Until the heading moves, that is what is being read,
 * whatever the headings say: near the foot of the page a heading cannot reach
 * the top of the window, and under a short section the next heading is past
 * the line already. The heading's place and not the page's: what is loaded
 * above it moves the page and leaves the reading where it was.
 *
 * @type {{ id: string, at: number } | null}
 */
let chosen = null;

/**
 * The links of the table of contents, in the page's order, with the heading
 * each of them names. A link whose heading is gone is dropped rather than
 * offered: it would be a line that lies.
 *
 * @returns {{ link: HTMLAnchorElement, id: string, heading: HTMLElement }[]}
 */
function entries() {
  /** @type {{ link: HTMLAnchorElement, id: string, heading: HTMLElement }[]} */
  const found = [];
  for (const link of document.querySelectorAll("#sections a[href^='#']")) {
    if (!(link instanceof HTMLAnchorElement)) continue;
    const id = link.hash.slice(1);
    const heading = document.getElementById(id);
    if (heading === null) continue;
    found.push({ link, id, heading });
  }
  return found;
}

/**
 * Whether an element is on the page at all - drawn, not merely present. The
 * mode switch hides whole sections with `display`, the first-steps card hides
 * itself with `hidden`, and neither should be offered anywhere.
 *
 * @param {HTMLElement} element
 */
function shown(element) {
  return element.offsetParent !== null || element.getClientRects().length > 0;
}

/**
 * Whether a section is on the page, asked of the section itself and never of
 * the link that names it (Michał's Boox and his emulator, 2026-09-19): below
 * the breakpoint the whole column is `display: none`, so a link measured
 * there is never drawn and the bar's list came out empty - a chevron with no
 * words, on exactly the screens the select is the only list there is. The
 * link is still asked whether the page put it away by hand, which is how the
 * first-steps entry leaves both shapes of the list at once.
 *
 * @param {{ link: HTMLAnchorElement, heading: HTMLElement }} entry
 */
function onPage({ link, heading }) {
  return !link.hidden && shown(heading);
}

/**
 * The bar's select, rebuilt from the links that are on the page. Called again
 * whenever the page changes shape - the mode switch, the first-steps card -
 * because a select is a snapshot and the column is not.
 */
export function fillSectionSelect() {
  const select = document.getElementById("section-jump");
  if (!(select instanceof HTMLSelectElement)) return;
  const wanted = entries().filter(onPage);
  const current = select.value;
  select.replaceChildren();
  for (const { link, id } of wanted) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = link.textContent ?? id;
    if (link.classList.contains(PART)) option.className = PART;
    select.append(option);
  }
  // The reading has not moved because the list was rebuilt: the section that
  // was showing keeps the select, unless it is the one that just left.
  if (wanted.some(({ id }) => id === current)) select.value = current;
  stepIn(select);
}

/**
 * The parts a step in under their sections, in the bar's list - all but the
 * one that is chosen. What the closed select shows is the chosen line, as the
 * bar's own title, and a title that starts with a gap is a title out of line.
 *
 * @param {HTMLSelectElement} select
 */
function stepIn(select) {
  for (const option of select.options) {
    const name = (option.textContent ?? "").replace(STEP, "");
    const wanted = option.className === PART && !option.selected ? STEP + name : name;
    if (option.textContent !== wanted) option.textContent = wanted;
  }
}

/**
 * Which section the reading is in: the last heading to have passed the upper
 * third of the window, measured under the stuck bar. At the very foot of the
 * page it is the last section, whatever the headings say - a short last
 * section never reaches the line, and the marker would stay one section
 * behind for the whole of it.
 *
 * @param {{ link: HTMLAnchorElement, id: string, heading: HTMLElement }[]} list
 * @returns {string | null}
 */
function readingNow(list) {
  const visible = list.filter(onPage);
  if (visible.length === 0) return null;
  const held = visible.find(({ id }) => id === chosen?.id);
  if (held !== undefined && Math.abs(held.heading.getBoundingClientRect().top - (chosen?.at ?? 0)) < 1) return held.id;
  const foot = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  if (foot) return String(visible[visible.length - 1]?.id);

  const bar = document.querySelector(".page-chrome");
  const under = bar instanceof HTMLElement ? bar.getBoundingClientRect().height : 0;
  const line = under + (window.innerHeight - under) / 3;
  let current = visible[0]?.id ?? null;
  for (const { id, heading } of visible) {
    if (heading.getBoundingClientRect().top > line) break;
    current = id;
  }
  return current === null ? null : String(current);
}

/**
 * The marker on the section being read: `aria-current` for a screen reader
 * and, through it, the edge marker the stylesheet draws. The select follows
 * the same verdict, so the two shapes of the list never disagree.
 *
 * @param {{ link: HTMLAnchorElement, id: string, heading: HTMLElement }[]} list
 */
function markCurrent(list) {
  const now = readingNow(list);
  /** The section over the line at hand. @type {HTMLAnchorElement | null} */
  let around = null;
  for (const { link, id } of list) {
    const part = link.classList.contains(PART);
    if (!part) around = link;
    link.classList.remove("is-around");
    if (id !== now) {
      link.removeAttribute("aria-current");
      continue;
    }
    if (part) around?.classList.add("is-around");
    if (link.hasAttribute("aria-current")) continue;
    link.setAttribute("aria-current", CURRENT);
    keepInColumn(link);
  }
  const select = document.getElementById("section-jump");
  if (!(select instanceof HTMLSelectElement)) return;
  // Only when the list already holds it: a rebuild is on its way otherwise.
  if (now !== null && select.value !== now && [...select.options].some((option) => option.value === now)) select.value = now;
  stepIn(select);
}

/**
 * The marked line, in sight where the window is too short for the whole
 * column. The column's own scrolling and nothing else's: `scrollIntoView`
 * would be free to move the page the reader is reading.
 *
 * @param {HTMLElement} link
 */
function keepInColumn(link) {
  const column = document.getElementById("sections");
  if (column === null || column.scrollHeight <= column.clientHeight) return;
  const line = link.getBoundingClientRect();
  const box = column.getBoundingClientRect();
  if (line.top < box.top) column.scrollTop -= box.top - line.top;
  else if (line.bottom > box.bottom) column.scrollTop += line.bottom - box.bottom;
}

/**
 * The marker on the section an element stands in: the last heading of the
 * list before it on the page. For a press, and for a page that has moved
 * itself to what the press was about.
 *
 * @param {Element} element
 */
export function readingAt(element) {
  const list = entries();
  /** @type {(typeof list)[number] | null} */
  let over = null;
  for (const entry of list.filter(onPage)) {
    const { heading } = entry;
    if (heading !== element && (heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) break;
    over = entry;
  }
  if (over === null) return;
  chosen = { id: over.id, at: over.heading.getBoundingClientRect().top };
  markCurrent(list);
}

/**
 * A press in either shape of the list: the page goes there, and the marker
 * with it.
 *
 * @param {string} id
 */
function choose(id) {
  history.replaceState(null, "", `#${id}`);
  land(id);
}

/**
 * Whatever the last landing marked, so the next press can clear it.
 *
 * @type {HTMLElement | null}
 */
let marked = null;

/** The mark goes at the next thing anybody does, and never on a clock. */
function clearMark() {
  if (marked === null) return;
  delete marked.dataset["landed"];
  marked = null;
}

document.addEventListener("pointerdown", clearMark);
document.addEventListener("keydown", clearMark);

/**
 * Where an address lands. A row whose switch is off is not on the page, and
 * an address that named it would scroll nowhere at all - so the landing walks
 * out to the nearest thing that is drawn: the row's own section, or the page's
 * top.
 *
 * A landing is also a focus, so a screen reader arrives where the eye does.
 * It is only *marked* when it lands on one row out of thirty (F5): a section
 * heading is the whole screen after the jump and needs no pointing at, and the
 * ring it used to wear read as a form field somebody had selected. The row's
 * mark is a bar at its leading edge, drawn inside the row so nothing shifts,
 * and it goes at the next press or key - not when the focus moves, because the
 * focus is where the reader is about to work.
 *
 * @param {string} id
 */
export function land(id) {
  /** @type {HTMLElement | null} */
  let target = document.getElementById(id);
  while (target !== null && !shown(target)) {
    target = target.parentElement === null ? null : target.parentElement.closest("section, [id]");
  }
  if (target === null) return;
  const landed = target;
  if (!landed.hasAttribute("tabindex")) landed.setAttribute("tabindex", "-1");
  landed.scrollIntoView();
  landed.focus({ preventScroll: true });
  readingAt(landed);
  clearMark();
  if (landed.classList.contains("row")) {
    landed.dataset["landed"] = "";
    marked = landed;
  }
  focusFilterOf(landed);
}

/**
 * The one landing that hands the focus on (D263, K5): a jump to a catalogue
 * block - from the first steps, from the pair row, from an empty list - is a
 * jump made to look something up among a hundred rows, and the field that
 * looks things up is the first thing under the heading. The heading keeps the
 * scroll and the screen reader's announcement; only the caret moves on.
 *
 * @param {HTMLElement} landed
 */
function focusFilterOf(landed) {
  const section = landed.tagName === "H4" ? landed.closest("section") : null;
  if (section === null) return;
  const filter = section.querySelector("input[type='search']");
  if (filter instanceof HTMLInputElement) filter.focus({ preventScroll: true });
}

/**
 * Wire the whole of it up. Called once, after the page is in its language:
 * the select's lines are the links' text, and the links only say the right
 * thing once `localizePage` has been through them.
 */
export function armSections() {
  fillSectionSelect();

  const list = entries();
  markCurrent(list);

  // The headings are watched rather than the scroll: a scroll listener on a
  // page this long is a measurement per frame, and what actually matters is
  // the moment a heading crosses the line. The verdict itself is taken by
  // measuring every heading in the list, which is cheaper than it sounds and
  // is the only way to be right about "the last one past the line".
  if (typeof IntersectionObserver === "function") {
    const watch = new IntersectionObserver(() => markCurrent(entries()), {
      threshold: [0, 1],
    });
    for (const { heading } of list) watch.observe(heading);
  }
  // A window resized past the breakpoint changes which shape of the list is
  // on screen, and the line the verdict is measured against moves with it.
  window.addEventListener("resize", () => markCurrent(entries()));

  // A section somebody works in is the one being read, though it be too short
  // to keep the next heading under the line. Before the press is answered: a
  // row may be gone from the page after it.
  document.querySelector("main")?.addEventListener(
    "click",
    (event) => {
      if (event.target instanceof Element) readingAt(event.target);
    },
    { capture: true },
  );

  // A press in the column is a landing, not a navigation: the address still
  // goes into the bar, so the page can be shared and walked back to, but the
  // focus lands with the scroll.
  document.getElementById("sections")?.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    event.preventDefault();
    choose(link.hash.slice(1));
  });

  document.getElementById("section-jump")?.addEventListener("change", (event) => {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement) || select.value === "") return;
    choose(select.value);
  });

  // Every other address on the page: the pair's way to the models, the
  // switched-off sites' way to the two switches it names, the first steps'
  // way to the sections they ask for.
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null;
    if (!(link instanceof HTMLAnchorElement)) return;
    if (link.closest("#sections") !== null) return;
    event.preventDefault();
    history.replaceState(null, "", link.hash);
    land(link.hash.slice(1));
  });

  // Walked in with an address - from the popup, from the bubble's "no
  // dictionary" line, from a bookmark - and every change of it afterwards.
  if (location.hash.length > 1) land(location.hash.slice(1));
  window.addEventListener("hashchange", () => {
    if (location.hash.length > 1) land(location.hash.slice(1));
  });
}
