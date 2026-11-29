/**
 * The title the extractor found, checked against the page it came from
 * (D309). Pure, so the rule stands under `node --test`.
 *
 * Readability names an article by the page's metadata first - JSON-LD,
 * `og:title` and their kin - and by the `<title>` only when there is none.
 * On a site that moves between its pages without loading them (Swup, Barba
 * and the like swap the content and the `<title>`, and leave the rest of the
 * `<head>` as it was), the metadata is the page the reader came FROM. Michał's
 * report (2026-11-29, tovejansson.com): opened from the site's front page, an
 * article on Signe Hammarsten Jansson was saved as "Tove Jansson •
 * Tovejansson.com" - the front page's `og:title` - while its tab already said
 * "Signe Hammarsten Jansson • Tove Jansson's mother". Opened at its address,
 * the same article had the right metadata, and the right title.
 *
 * The metadata is taken for stale only on two witnesses that agree with each
 * other and not with it: the page's one `h1`, and the tab's title that holds
 * it. Anything less leaves Readability's answer alone:
 *
 *   - the metadata title stands inside the tab's title - the two agree, and
 *     the metadata is the cleaner of them ("Story" against "Story | Site");
 *   - the page has no `h1`, or more than one - no single heading to trust;
 *   - the tab's title does not hold the heading - the heading may be a logo,
 *     a section name, or the tab may be stale too;
 *   - the metadata title holds the heading already - it names this page.
 *
 * Where it does decide, the heading is the title: the words the page shows
 * over its text, confirmed by the tab, and free of the site's name the tab
 * title carries.
 */

/**
 * The page's top-level headings' words, read off the parsed page before the
 * extractor rewrites it - every `h1`, its whitespace folded to single spaces,
 * the empty ones left out.
 *
 * @param {ParentNode} doc
 * @returns {string[]}
 */
export function pageHeadings(doc) {
  return Array.from(doc.querySelectorAll("h1"), (heading) =>
    (heading.textContent ?? "").replace(/\s+/gu, " ").trim(),
  ).filter((text) => text.length > 0);
}

/**
 * Two spellings of one title compared as one: case, whitespace, and the
 * typographic quotes and dashes a site writes one way in its `<title>` and
 * another in its metadata.
 *
 * @param {string} text
 * @returns {string}
 */
function folded(text) {
  return text
    .normalize("NFC")
    .replace(/[‘’‚‛′]/gu, "'")
    .replace(/[“”„‟″]/gu, '"')
    .replace(/[‐-―−]/gu, "-")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}

/**
 * The title to show: the extractor's, unless the page says plainly that it
 * belongs to another page (the rule above), and then the page's heading.
 *
 * @param {{ found: string, tabTitle: string, headings: string[] }} page
 *   `found` is the extractor's title, `tabTitle` the tab's at the moment the
 *   page was read, `headings` what `pageHeadings` read
 * @returns {string}
 */
export function freshTitle({ found, tabTitle, headings }) {
  if (headings.length !== 1) return found;
  const heading = headings[0] ?? "";
  const meta = folded(found);
  const tab = folded(tabTitle);
  const named = folded(heading);
  if (meta.length === 0 || tab.length === 0 || named.length === 0) return found;
  if (tab.includes(meta)) return found;
  if (!tab.includes(named)) return found;
  if (meta.includes(named)) return found;
  return heading;
}
