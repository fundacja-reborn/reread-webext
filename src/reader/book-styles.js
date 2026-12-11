/**
 * A chapter of a book read with the book's own stylesheets, for the two
 * things the rebuild would otherwise lose (D323): emphasis a stylesheet
 * gives by class, and elements a stylesheet hides. The rules - what is read
 * off a sheet, how two rules are weighed, where emphasis is written - are
 * `lib/book/styles.js`'s; this is the DOM around them, and the one place
 * that asks the parser which elements a selector names.
 *
 * It runs on the parsed chapter before the rebuild, like the footnotes and
 * the framed pictures (`import-book.js`): the rebuild is what takes `class`
 * and `style` away. The chapter is inert - `DOMParser` gives it no browsing
 * context - so nothing here loads a stylesheet or computes a style: a
 * sheet is an entry of the archive read as text, and a selector is a
 * question put to `querySelectorAll`.
 */

import { opfDirectory, resolveZipPath } from "../lib/book/opf.js";
import {
  BOLD_BY_NAME,
  INLINE_WEIGHT,
  ITALIC_BY_NAME,
  cascade,
  declarationsSay,
  hiddenBy,
  sheetRules,
  shownInside,
  writeEmphasis,
} from "../lib/book/styles.js";

/** @typedef {import("../lib/book/styles.js").StyleRule} StyleRule */

/**
 * What became of a chapter: how many runs of text got their emphasis
 * written as an element, and how many elements the book hides were left
 * out.
 *
 * @typedef {{ bold: number, italic: number, hidden: number }} Styled
 */

/**
 * The stylesheets of one book, parsed once each: a book links the same one
 * or two sheets from every chapter.
 *
 * @param {(path: string) => string | null} readText an entry of the archive
 *   as text, or null for a path the archive does not hold
 * @returns {(path: string | null) => StyleRule[]}
 */
export function bookSheets(readText) {
  /** @type {Map<string, StyleRule[]>} */
  const known = new Map();
  return (path) => {
    if (path === null) return [];
    let rules = known.get(path);
    if (rules === undefined) {
      const text = readText(path);
      rules = text === null ? [] : sheetRules(text);
      known.set(path, rules);
    }
    return rules;
  };
}

/**
 * Reads the chapter's styles and leaves the chapter saying in elements what
 * they said: `<b>` and `<i>` around text the styles emphasize, and nothing
 * where the styles show nothing.
 *
 * The sheets are taken in the order the chapter names them - `<link>` and
 * `<style>` alike - and the `style` attributes after them, which is the
 * order the cascade gives them. A selector the parser refuses (a namespace
 * it cannot resolve, a pseudo-class of some reading system) names nothing.
 *
 * @param {Document} chapter parsed, inert
 * @param {string} chapterPath the chapter's own path inside the archive
 * @param {(path: string | null) => StyleRule[]} sheets as `bookSheets` answers
 * @returns {Styled}
 */
export function styleChapter(chapter, chapterPath, sheets) {
  const body = chapter.body;
  const settled = /** @type {ReturnType<typeof cascade<Element>>} */ (cascade());

  // The attribute HTML itself hides by. Lighter than any rule: a stylesheet
  // that gives the element a `display` of its own shows it.
  for (const element of body.querySelectorAll("[hidden]")) {
    settled.claim(element, { gone: { value: true, important: false } }, -1);
  }

  const directory = opfDirectory(chapterPath);
  for (const source of chapter.querySelectorAll("link[href], style")) {
    /** @type {StyleRule[]} */
    let rules;
    if (source.localName === "style") {
      rules = sheetRules(source.textContent ?? "");
    } else {
      const rel = (source.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
      // An alternate sheet is one the reader of the book may choose, not
      // one that applies.
      if (!rel.includes("stylesheet") || rel.includes("alternate")) continue;
      rules = sheets(resolveZipPath(directory, source.getAttribute("href") ?? ""));
    }
    for (const rule of rules) {
      for (const selector of rule.selectors) {
        /** @type {Iterable<Element>} */
        let named;
        try {
          named = body.querySelectorAll(selector.text);
        } catch {
          continue;
        }
        for (const element of named) settled.claim(element, rule.says, selector.weight);
      }
    }
  }
  for (const element of body.querySelectorAll("[style]")) {
    settled.claim(element, declarationsSay(element.getAttribute("style") ?? ""), INLINE_WEIGHT);
  }

  // What the book hides goes first, so that no emphasis is written into it.
  // Outermost first: an element inside one already taken out is gone too.
  let hidden = 0;
  for (const element of Array.from(body.querySelectorAll("*"))) {
    if (!body.contains(element)) continue;
    const why = hiddenBy(settled.of(element));
    if (why === null || shownInside(element, why, settled.of)) continue;
    element.remove();
    hidden += 1;
  }

  const bold = writeEmphasis(body, (element) => settled.of(element).bold, BOLD_BY_NAME, "b");
  const italic = writeEmphasis(body, (element) => settled.of(element).italic, ITALIC_BY_NAME, "i");
  return { bold, italic, hidden };
}
