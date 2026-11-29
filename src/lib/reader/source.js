/**
 * Where a document came from, as the reader page says it: the one rule for
 * whether a stored address may be a link at all, shared by the menu's "Open
 * the original" row, the orphan quotes' door (D150) and the site under the
 * title (D232) - and the name that line shows. Pure, so the rule is under
 * `node --test` and the three places can never disagree.
 */

/**
 * Whether a stored address is one a browser may open in a tab: only the
 * web's two schemes belong in an `href` this page hands out (D171). A
 * book's id is no address, a `file:` page cannot be opened from here
 * anyway, and anything stranger has no business being a link.
 *
 * @param {string} address
 * @returns {boolean}
 */
export function webAddress(address) {
  try {
    const protocol = new URL(address).protocol;
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * A host as the reader page shows it: without the `www.` in front, which
 * names no site and only makes every other row begin with the same four
 * characters (D313). One rule for every place a host is shown - the list
 * row, a search result's row, the line under a document's title - so the
 * three never name one site two ways. What is stored keeps its `www.`:
 * the row's `hostname` is the address's own, and the search still finds
 * a row by it. A host that is nothing but `www.` and a last label stays
 * as it is - there would be no site left to name.
 *
 * @param {string} hostname
 * @returns {string}
 */
export function shownHost(hostname) {
  const bare = hostname.replace(/^www\./iu, "");
  return bare.includes(".") ? bare : hostname;
}

/**
 * The site a document came from, for the line under its title: the host
 * of a web address the way the list row shows it (`shownHost`, over the
 * same `hostname` `savedArticle` keeps), and the address itself for the
 * link - unchanged, the way the menu's row carries it. Nothing where there
 * is no site to name: a book, a `file:` page, an address that is not one.
 *
 * @param {string | null} address
 * @returns {{ host: string, href: string } | null}
 */
export function sourceOf(address) {
  if (address === null || !webAddress(address)) return null;
  const host = new URL(address).hostname;
  return host.length > 0 ? { host: shownHost(host), href: address } : null;
}
