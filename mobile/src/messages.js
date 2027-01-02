/**
 * `i18n.getMessage`, over the same catalogues the extension carries. The
 * build writes them out with each placeholder already put in its place
 * (`build.mjs`), so what is left here is `$1` to `$9`.
 *
 * @typedef {Record<string, Record<string, string>>} Catalogues
 */

/** The manifest's `default_locale`: what a language without a catalogue gets. */
export const DEFAULT_LOCALE = "en";

/**
 * @param {readonly string[]} wanted the reader's languages, the first one first
 * @param {readonly string[]} offered
 * @returns {string}
 */
export function localeFor(wanted, offered) {
  for (const tag of wanted) {
    const language = tag.toLowerCase().split(/[-_]/, 1)[0] ?? "";
    if (offered.includes(language)) return language;
  }
  return DEFAULT_LOCALE;
}

/**
 * @param {Catalogues} catalogues
 * @param {string} locale
 * @returns {(key: string, substitutions?: string | string[]) => string} empty for a key nobody has, as a browser answers
 */
export function messagesOf(catalogues, locale) {
  const own = catalogues[locale] ?? {};
  const fallback = catalogues[DEFAULT_LOCALE] ?? {};
  return (key, substitutions = []) => {
    const given = typeof substitutions === "string" ? [substitutions] : substitutions;
    const message = own[key] ?? fallback[key] ?? "";
    return message.replace(/\$(\$|[1-9])/g, (_whole, mark) => (mark === "$" ? "$" : String(given[Number(mark) - 1] ?? "")));
  };
}

/**
 * A catalogue as the browser format writes it, turned into plain messages:
 * `$NAME$` becomes what its placeholder says, usually `$1`.
 *
 * @param {Record<string, { message: string, placeholders?: Record<string, { content: string }> }>} catalogue
 * @returns {Record<string, string>}
 */
export function plainCatalogue(catalogue) {
  /** @type {Record<string, string>} */
  const plain = {};
  for (const [key, { message, placeholders = {} }] of Object.entries(catalogue)) {
    const named = new Map(Object.entries(placeholders).map(([name, { content }]) => [name.toLowerCase(), content]));
    plain[key] = message.replace(/\$([a-z0-9_@]+)\$/gi, (whole, name) => named.get(name.toLowerCase()) ?? whole);
  }
  return plain;
}
