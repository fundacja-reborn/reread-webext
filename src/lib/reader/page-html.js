/**
 * The page as the reader gets it: a serialization of the live document that
 * parses back into the tree the page had, with one thing said that markup
 * cannot say - which of it the page was not displaying.
 *
 * `documentElement.outerHTML` is not quite that tree, because of one element.
 * A page with scripting on reads `<noscript>` as raw text: everything up to
 * the first `</noscript>` is a single text node, and a `</noscript>` with
 * nothing left to close is dropped. Serialized, that text comes out verbatim.
 * The reader parses it with `DOMParser`, which has no scripting and so reads
 * `<noscript>` as an element with children - and a fallback nested inside a
 * fallback (LiteSpeed's lazy-load copy of a Tag Manager iframe, on every
 * goodereader.com article, 2026-09-05) then opens two `<noscript>` and closes
 * one: the rest of the page, article included, lands inside the survivor, and
 * Readability drops `noscript` whole - "there was no article on that page".
 * Firefox's reader view never meets this: `XMLSerializer` writes that text
 * escaped, and a failed parse there is retried from the network anyway,
 * which this extension has promised never to do.
 *
 * So the page goes out as a copy in a document without scripting, where the
 * text each `<noscript>` holds has been parsed into the elements it spells:
 * balanced by construction, and still elements, which is what Readability's
 * `<noscript><img>` unwrapping reads. The copy is inert (no browsing context,
 * so nothing loads and nothing runs), and the live page is not touched.
 *
 * The copy is also where the hidden parts are marked. A stylesheet decides
 * what of a page is displayed, and the reader gets the markup without the
 * stylesheet: a text the page holds twice and shows once - one copy for a
 * narrow window, one for a wide one - reaches it as two texts
 * (`hidden-twins.js`). The live page is the only place that knows which copy
 * was on screen, so it is asked here, by reading styles and writing nothing,
 * and the answer is an attribute on the copy's elements. It is a fact handed
 * over, not a decision: the reader goes on reading what a page hides, as it
 * always has, and uses the mark only to tell which of two copies to keep.
 */

/**
 * The mark of an element the page was not displaying when it was copied: its
 * own computed `display` was `none`. On the outermost such element only -
 * what stands inside it is as hidden as it is - and only on one that holds
 * text worth the telling (`HIDDEN_TEXT_MIN`).
 *
 * The reader does not have to trust it. The worst a page can do by writing
 * the attribute itself is lose one of two copies of its own text.
 */
export const HIDDEN_ATTRIBUTE = "data-reread-hidden";

/**
 * How much text, whitespace not counted, makes a hidden element worth a
 * mark, and one text long enough to tell a copy by: the length Readability
 * asks of a paragraph before it counts it at all. Below it a match is a
 * coincidence - "Menu", a date, a number in a cell.
 */
export const HIDDEN_TEXT_MIN = 25;

/**
 * Elements that are never displayed or hold no text of the page: not asked,
 * not entered, never marked.
 */
const NEVER_TEXT = new Set(["MATH", "NOSCRIPT", "SCRIPT", "STYLE", "SVG", "TEMPLATE"]);

/**
 * @typedef {object} Spelled
 *   the two halves of a parsed document, in as much of one as the copy reads
 * @property {{ childNodes: Iterable<Node | string> }} head
 * @property {{ childNodes: Iterable<Node | string> }} body
 */

/**
 * @typedef {object} PageHtmlDeps
 * @property {(html: string) => Spelled} [parse]
 *   the HTML parser without scripting; `DOMParser` unless a test says otherwise
 */

/**
 * Whether the page is not displaying this element by a rule on the element
 * itself. `checkVisibility` answers for nearly every element without a style
 * object being made; it also says no where an ancestor keeps its contents
 * from rendering (a closed `<details>`), which is not this element's doing,
 * so its no is checked against the element's own `display`.
 *
 * @param {Element} element
 * @param {Window} view
 */
function undisplayed(element, view) {
  if (typeof element.checkVisibility === "function" && element.checkVisibility()) return false;
  return view.getComputedStyle(element).display === "none";
}

/**
 * The outermost elements under the body that the page is not displaying and
 * that hold text. Reads styles and changes nothing. A hidden element is not
 * entered: nothing inside it is displayed either, and asking each element in
 * a collapsed menu would cost more than the answer is worth.
 *
 * @param {Document} doc the live page
 * @returns {Element[]}
 */
function hiddenParts(doc) {
  const view = doc.defaultView;
  const body = doc.body;
  if (view === null || body === null) return [];

  /** @type {Element[]} */
  const hidden = [];
  /** @type {Element[]} */
  const open = [body];
  for (let element = open.pop(); element !== undefined; element = open.pop()) {
    for (let child = element.firstElementChild; child !== null; child = child.nextElementSibling) {
      if (NEVER_TEXT.has(child.tagName.toUpperCase())) continue;
      if (!undisplayed(child, view)) {
        open.push(child);
        continue;
      }
      const text = (child.textContent ?? "").replace(/\s+/g, "");
      if (text.length >= HIDDEN_TEXT_MIN) hidden.push(child);
    }
  }
  return hidden;
}

/**
 * Where an element stands under a root: at each level from the root down,
 * its place among the element children. A deep copy has the same elements in
 * the same places, which is how a live element's copy is found.
 *
 * @param {Element} element
 * @param {Element} root
 * @returns {number[] | null} null for an element that is not under the root
 */
function wayDown(element, root) {
  /** @type {number[]} */
  const steps = [];
  for (let node = element; node !== root; ) {
    let place = 0;
    for (let before = node.previousElementSibling; before !== null; before = before.previousElementSibling) {
      place += 1;
    }
    steps.push(place);
    const parent = node.parentElement;
    if (parent === null) return null;
    node = parent;
  }
  return steps.reverse();
}

/**
 * @param {Element} root
 * @param {number[]} steps
 * @returns {Element | null}
 */
function follow(root, steps) {
  /** @type {Element | undefined} */
  let node = root;
  for (const place of steps) {
    node = node.children[place];
    if (node === undefined) return null;
  }
  return node;
}

/**
 * @param {Document} doc the live page
 * @param {PageHtmlDeps} [deps]
 * @returns {string} the page's markup; empty when the page has no root element
 */
export function pageHtml(doc, deps = {}) {
  const root = doc.documentElement;
  if (root === null) return "";
  const hidden = hiddenParts(doc);
  // With no `noscript` anywhere there is no raw text to re-read, and with
  // nothing hidden there is nothing to say about the page that its own
  // serialization does not: it parses back faithfully - no copy needed.
  if (hidden.length === 0 && doc.getElementsByTagName("noscript").length === 0) {
    return root.outerHTML;
  }

  const parse =
    deps.parse ?? ((html) => new DOMParser().parseFromString(html, "text/html"));
  const copy = doc.implementation.createHTMLDocument("");
  const copied = copy.importNode(root, true);
  copy.documentElement.replaceWith(copied);
  // Marked before a `noscript` is re-read, while the copy still has the live
  // tree's elements in the live tree's places.
  for (const part of hidden) {
    const steps = wayDown(part, root);
    const twin = steps === null ? null : follow(copied, steps);
    if (twin !== null) twin.setAttribute(HIDDEN_ATTRIBUTE, "");
  }
  for (const noscript of copy.querySelectorAll("noscript")) {
    // Element children mean a script built this one: already a tree, nothing
    // to re-read. The parser's own `<noscript>` holds text and nothing else.
    if (noscript.childElementCount > 0) continue;
    const text = noscript.textContent ?? "";
    if (text.trim() === "") continue;
    // A whole document rather than a fragment, so the head's share (a
    // stylesheet link, a meta) keeps its place ahead of the body's. The
    // nodes adopt into the copy as they are appended.
    const spelled = parse(text);
    noscript.replaceChildren(...spelled.head.childNodes, ...spelled.body.childNodes);
  }
  return copy.documentElement.outerHTML;
}
