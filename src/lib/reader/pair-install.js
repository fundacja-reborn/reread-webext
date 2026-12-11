/**
 * Which language pair the reader offers to fetch when a text is selected
 * and no model answers (D326).
 *
 * Until this rule the bubble's only word there was a walk to the settings:
 * a page of lists, on which somebody who installed the extension a minute
 * ago has to find out what a model is, which of a hundred pairs their text
 * needs, and that a dictionary is a second download in another section. The
 * text on screen and the browser already say most of that - the language
 * read from and the languages read into - so the bubble names one pair and
 * what it costs, and one press fetches it where the text is being read.
 *
 * The rule, in the order it is asked:
 *
 * 1. A pair is chosen: that pair's model, when the list has one. The
 *    background translates under the chosen pair and no other, so nothing
 *    else would make the bubble answer.
 * 2. No pair is chosen: from the text's language - declared, or heard by the
 *    browser's detector (D324) - into the first of the browser's languages
 *    the list has a model for. The browser's languages are the reader's own
 *    ranking of what they read (`navigator.languages`), which is why the
 *    second one may stand in: the list holds pairs with English on one side
 *    only, and a German text under a Polish browser that also reads English
 *    is offered German into English rather than nothing.
 * 3. Never for a text in the browser's first language. Somebody reading
 *    their own language selected a word to hear it, copy it or mark it, and
 *    an offer to translate it out of their language would be the nag D325
 *    took off the pages.
 *
 * A dictionary rides along when the catalogue has one for the same pair and
 * the device has none: it is what answers a single word better than the
 * engine does (D192). No model to offer means no offer at all - a dictionary
 * alone does not make the translating bubble answer.
 *
 * Pure: the lists and the languages are handed in, so the rule runs under
 * `node --test`.
 */

/**
 * @typedef {object} PairToInstall
 * @property {string} from
 * @property {string} to
 * @property {import("../models/registry.js").RegistryModel} model
 * @property {import("../dict/catalog.js").CatalogDictionary | null} dictionary
 */

/**
 * @param {string} tag a language tag as a browser writes it, e.g. `pl-PL`
 * @returns {string} its primary subtag in lower case, or ""
 */
function primary(tag) {
  return (tag.split("-")[0] ?? "").trim().toLowerCase();
}

/**
 * @param {object} facts
 * @param {{ from: string, to: string } | null} facts.pair the chosen pair, or null when none is
 * @param {string} facts.language the text's language as a primary subtag, "" when not known
 * @param {readonly string[]} facts.wanted the browser's languages, most wanted first
 * @param {import("../models/registry.js").RegistryModel[]} facts.models the models that can be downloaded
 * @param {import("../dict/catalog.js").CatalogDictionary[]} facts.dictionaries the dictionaries that can be
 * @param {{ langFrom: string, langTo: string }[]} [facts.shelved] the dictionaries already on the device
 * @returns {PairToInstall | null}
 */
export function pairToInstall({ pair, language, wanted, models, dictionaries, shelved = [] }) {
  /**
   * @param {string} from
   * @param {string} to
   * @returns {PairToInstall | null}
   */
  const offer = (from, to) => {
    const model = models.find((one) => one.from === from && one.to === to);
    if (model === undefined) return null;
    const here = shelved.some((one) => one.langFrom === from && one.langTo === to);
    const dictionary = here ? null : (dictionaries.find((one) => one.from === from && one.to === to) ?? null);
    return { from, to, model, dictionary };
  };

  if (pair !== null) return offer(pair.from, pair.to);

  if (language === "") return null;
  const targets = [...new Set(wanted.map(primary).filter((tag) => tag !== ""))];
  if (targets.length === 0 || targets[0] === language) return null;
  for (const target of targets) {
    if (target === language) continue;
    const found = offer(language, target);
    if (found !== null) return found;
  }
  return null;
}
