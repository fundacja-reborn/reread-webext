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

/**
 * What stands between a page's title and the name a site signs it with:
 * a bar, a bullet or a dash, with air on both sides. The two long dashes
 * are written by their code points - a dash nobody can tell from a hyphen
 * in a diff is no way to write a rule.
 */
const NAME_SEPARATOR = /\s+[|•–—-]\s+/gu;

/**
 * A name as it is compared: `folded`, with no air inside and no `www.` in
 * front - "The Verge", "theverge" and "www.theverge.com"'s first label are
 * one name.
 *
 * @param {string} text
 * @returns {string}
 */
function nameKey(text) {
  return folded(text).replace(/\s+/gu, "").replace(/^www\./u, "");
}

/**
 * The names a site may sign a title with: the one its metadata declares,
 * its host, and each label of the host but the last - "wired" of
 * `www.wired.com`, "wikipedia" of `en.wikipedia.org`. The last label is a
 * country or a kind of site, never a name.
 *
 * @param {string} siteName
 * @param {string} hostname
 * @returns {Set<string>}
 */
function siteNames(siteName, hostname) {
  const names = new Set();
  const declared = nameKey(siteName);
  if (declared.length > 0) names.add(declared);
  const host = nameKey(hostname);
  if (host.length > 0) {
    names.add(host);
    for (const label of host.split(".").slice(0, -1)) {
      if (label.length > 1) names.add(label);
    }
  }
  return names;
}

/**
 * The title without the site's name at its end. A site signs its titles -
 * "Story | WIRED", "Story • Tovejansson.com" - and the list says the site
 * on the line under the title already, so the signature is the same word
 * twice in every row. Taken off where the title is first read from the
 * page, so the list, the heading over the text, the search and the
 * exported files all say one title; a title already saved keeps the words
 * it was saved with, and the reader's own (D307) is never touched.
 *
 * Only the last part, only after a separator with air around it, and only
 * when it is the site's name (`siteNames`) - never by its look. A section
 * in front ("Opinion | Story") stays, a part that merely resembles a name
 * stays, and a title that is nothing but the name stays whole.
 *
 * @param {{ title: string, siteName?: string | null, hostname?: string | null }} page
 *   `title` as the extractor (or `freshTitle`) left it, `siteName` what the
 *   page's metadata calls the site, `hostname` the host of its address
 * @returns {string}
 */
export function withoutSiteName({ title, siteName, hostname }) {
  /** @type {RegExpMatchArray | null} */
  let last = null;
  for (const match of title.matchAll(NAME_SEPARATOR)) last = match;
  if (last === null || last.index === undefined) return title;
  const head = title.slice(0, last.index).trim();
  const tail = title.slice(last.index + last[0].length).trim();
  if (head.length === 0 || tail.length === 0) return title;
  return siteNames(siteName ?? "", hostname ?? "").has(nameKey(tail)) ? head : title;
}
