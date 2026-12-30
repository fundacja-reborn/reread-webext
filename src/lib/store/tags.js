/**
 * Tags on the documents of the reading list (D331).
 *
 * A tag is a name and nothing else: a document holds a list of names, and
 * the tags of the reading list are whatever its documents hold. There is no
 * store of tags, no identifier and no color - so nothing has to be matched
 * up between two devices when a backup travels, and a tag is gone when the
 * last document lets go of it.
 *
 * Pure: the rules for a name, for a document's list and for the list of all
 * tags, with nothing of the database or the page in them.
 */

/** The most characters a tag's name holds. */
export const TAG_NAME_LIMIT = 50;

/**
 * The most tags one document holds. A fuse for a file written by hand, not
 * a limit of the product: nobody reaches it by pressing.
 */
export const TAGS_LIMIT = 50;

/** Control characters, a tab and a line break among them. */
const CONTROLS = /\p{Cc}/gu;

/**
 * A tag's name as it is stored, or null when nothing is left of it.
 *
 * Composed (NFC), so the same word typed on two keyboards is one tag.
 * Without the `#` it may have been typed with - the sign is how a tag is
 * written out, not part of its name - and without commas, which part one
 * tag from the next wherever several are typed. Spaces inside stay ("to
 * read later"); runs of them are one, and none stand at the ends.
 *
 * @param {unknown} raw
 * @returns {string | null}
 */
export function tagName(raw) {
  if (typeof raw !== "string") return null;
  const said = raw
    .normalize("NFC")
    .replace(CONTROLS, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:#\s*)+/, "");
  // By code points: a cut through a surrogate pair leaves half a character.
  const name = Array.from(said).slice(0, TAG_NAME_LIMIT).join("").trim();
  return name.length === 0 ? null : name;
}

/**
 * What makes two names one tag: the name in lower case. "AI" and "ai" are
 * one tag; "książki" and "ksiazki" are two - a letter with a mark is
 * another letter to whoever writes in that language, and the search of the
 * reading list tells them apart the same way (`lib/reader/search.js`).
 *
 * @param {string} name
 * @returns {string}
 */
export function tagKey(name) {
  return name.toLowerCase().normalize("NFC");
}

/**
 * A document's tags out of whatever was stored or read from a file: every
 * name by the rule above, one of each tag, the first spelling met kept, and
 * no more than a document holds. Anything that is not a list reads as no
 * tags.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
export function asTags(value) {
  if (!Array.isArray(value)) return [];
  /** @type {string[]} */
  const tags = [];
  const met = new Set();
  for (const raw of value) {
    const name = tagName(raw);
    if (name === null) continue;
    const key = tagKey(name);
    if (met.has(key)) continue;
    met.add(key);
    tags.push(name);
    if (tags.length === TAGS_LIMIT) break;
  }
  return tags;
}

/**
 * The names in a piece of typed or pasted text: "a, b, c" is three tags,
 * and so are three lines. A name is never split at a space.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function typedTags(text) {
  return asTags(text.split(/[,\n\r]/));
}

/**
 * Whether a list holds a tag, whatever the case it is spelled in.
 *
 * @param {readonly string[]} tags
 * @param {string} name
 * @returns {boolean}
 */
export function hasTag(tags, name) {
  const key = tagKey(name);
  return tags.some((tag) => tagKey(tag) === key);
}

/**
 * A list with a tag added at its end; the list itself when it already
 * holds the tag or holds as many as a document may.
 *
 * @param {readonly string[]} tags
 * @param {string} name
 * @returns {readonly string[]}
 */
export function withTag(tags, name) {
  if (hasTag(tags, name) || tags.length >= TAGS_LIMIT) return tags;
  return [...tags, name];
}

/**
 * A list without a tag; the list itself when it does not hold the tag.
 *
 * @param {readonly string[]} tags
 * @param {string} name
 * @returns {readonly string[]}
 */
export function withoutTag(tags, name) {
  if (!hasTag(tags, name)) return tags;
  const key = tagKey(name);
  return tags.filter((tag) => tagKey(tag) !== key);
}

/**
 * Whether two lists say the same thing: the same tags in the same spelling.
 * The order is not part of it - a document's tags are a set that is shown
 * in the order it was pressed together.
 *
 * @param {readonly string[]} one
 * @param {readonly string[]} other
 * @returns {boolean}
 */
export function sameTags(one, other) {
  if (one.length !== other.length) return false;
  const names = new Set(one);
  return other.every((tag) => names.has(tag));
}

/**
 * Every tag of the reading list, out of its documents' lists, in the order
 * of the alphabet of `locale` (numbers by value, case and marks aside).
 *
 * One entry a tag. Two documents may spell one tag in two cases - a file
 * from another device is where that comes from - and then the spelling
 * more documents wear is the tag's, the one that sorts first when they are
 * even: a rule that gives the same answer on every device.
 *
 * @param {Iterable<readonly string[] | undefined>} lists one list a document
 * @param {string} [locale]
 * @returns {string[]}
 */
export function allTags(lists, locale) {
  /** @type {Map<string, Map<string, number>>} */
  const spellings = new Map();
  for (const list of lists) {
    if (list === undefined) continue;
    for (const name of list) {
      const key = tagKey(name);
      const worn = spellings.get(key) ?? new Map();
      worn.set(name, (worn.get(name) ?? 0) + 1);
      spellings.set(key, worn);
    }
  }
  /** @type {string[]} */
  const tags = [];
  for (const worn of spellings.values()) {
    let best = "";
    let most = 0;
    for (const [name, count] of worn) {
      if (count > most || (count === most && name < best)) {
        best = name;
        most = count;
      }
    }
    tags.push(best);
  }
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  // The plain comparison settles what the alphabet calls even ("resume" and
  // "résumé"), so the order never depends on the order the documents came in.
  return tags.sort((a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The spelling a typed name takes: the one the reading list already has
 * for that tag, so a second document does not start a second spelling;
 * the typed one for a tag nobody wears yet.
 *
 * @param {string} name a name by `tagName`
 * @param {readonly string[]} known every tag of the reading list
 * @returns {string}
 */
export function spelledAs(name, known) {
  const key = tagKey(name);
  return known.find((tag) => tagKey(tag) === key) ?? name;
}

/**
 * How the tags of several documents stand together (D332): the ones every
 * document wears, and the ones only some do - each once, in the spelling
 * it is first met in. The first in the order met; the second by how many
 * of the documents wear them, the most first, which is the order the
 * dialog cuts short (`SOME_SHOWN`).
 *
 * @param {readonly (readonly string[] | undefined)[]} lists one list a document
 * @returns {{ all: string[], some: string[] }}
 */
export function sharedTags(lists) {
  /** @type {Map<string, { name: string, count: number }>} */
  const met = new Map();
  for (const list of lists) {
    for (const name of asTags(list)) {
      const key = tagKey(name);
      const seen = met.get(key);
      if (seen === undefined) met.set(key, { name, count: 1 });
      else seen.count += 1;
    }
  }
  /** @type {string[]} */
  const all = [];
  /** @type {{ name: string, count: number }[]} */
  const some = [];
  for (const one of met.values()) {
    if (one.count === lists.length) all.push(one.name);
    else some.push(one);
  }
  // The sort is stable: among equals, the order met.
  some.sort((a, b) => b.count - a.count);
  return { all, some: some.map((one) => one.name) };
}

/**
 * How many of the tags only some of several documents wear the dialog
 * shows (D332). Twenty documents can wear a hundred tags between them, and
 * a reader who came to put one tag on all of them would find the field
 * under a wall of half-filled buttons - the wall the dialog over one
 * document was rid of (Michał, 2026-12-30). The others are counted in a
 * sentence, stay on each document as they are, and are found by typing.
 */
export const SOME_SHOWN = 8;

/**
 * One document's tags after a dialog over several documents (D332): a tag
 * the dialog left on is on, one it left half on - worn by some of the
 * documents, and not pressed - stays as this document has it, and every
 * other tag is off. What the document keeps stays in its own order and
 * spelling; what it gains is added at the end.
 *
 * @param {readonly string[]} tags the document's own
 * @param {readonly string[]} worn the tags the dialog left on
 * @param {readonly string[]} mixed the tags the dialog left as they were
 * @returns {readonly string[]}
 */
export function withShared(tags, worn, mixed) {
  /** @type {readonly string[]} */
  let next = tags.filter((tag) => hasTag(worn, tag) || hasTag(mixed, tag));
  for (const tag of worn) next = withTag(next, tag);
  return next;
}

/**
 * The state of a tag's button after a press, in a dialog over several
 * documents (D332). On and off take turns; a tag that only some of the
 * documents wore when the dialog opened has a third place between them,
 * so a press made by mistake can be taken back to "leave it as it is".
 *
 * @param {"true" | "false" | "mixed"} state
 * @param {boolean} began whether the tag was half on when the dialog opened
 * @returns {"true" | "false" | "mixed"}
 */
export function pressedNext(state, began) {
  if (state === "mixed") return "true";
  if (state === "true") return "false";
  return began ? "mixed" : "true";
}

/**
 * How many tags a dialog offers under its field at most (D331). A reading
 * list may hold hundreds of tags; the dialog shows the document's own and
 * this many of the others - the ones worn most, or the ones the typed
 * letters find - so its height does not grow with the reading list.
 */
export const TAG_OFFERS = 8;

/**
 * Every tag of the reading list with the ones more documents wear first,
 * and the alphabet's order among the ones worn equally: what a dialog
 * offers before anything is typed.
 *
 * @param {readonly (readonly string[] | undefined)[]} lists one list a document
 * @param {string} [locale]
 * @returns {string[]}
 */
export function commonTags(lists, locale) {
  /** @type {Map<string, number>} */
  const worn = new Map();
  for (const list of lists) {
    for (const name of asTags(list)) worn.set(tagKey(name), (worn.get(tagKey(name)) ?? 0) + 1);
  }
  const count = (/** @type {string} */ name) => worn.get(tagKey(name)) ?? 0;
  return allTags(lists, locale)
    .map((name, place) => ({ name, place }))
    .sort((one, other) => count(other.name) - count(one.name) || one.place - other.place)
    .map(({ name }) => name);
}

/**
 * What a name does to the tags a dialog holds, typed or picked from the
 * offers: it is put on the document - in the spelling the reading list has
 * for it, where it has one - and stands among the document's own from then
 * on, after the ones already there; it is no longer one of the rest, which
 * the dialog offers from.
 *
 * @param {{ own: readonly string[], worn: readonly string[], rest: readonly string[] }} held
 *   `own`: the tags the dialog shows as the document's, in their order -
 *   on or taken off since it opened; `worn`: the ones that are on; `rest`:
 *   every other tag of the reading list
 * @param {string} text what was typed, pasted or picked: one name, or
 *   several parted by commas
 * @returns {{ own: readonly string[], worn: readonly string[], rest: readonly string[] }}
 */
export function withTyped(held, text) {
  let { own, worn, rest } = held;
  for (const typed of typedTags(text)) {
    const name = spelledAs(typed, [...own, ...rest]);
    if (!hasTag(own, name)) own = [...own, name];
    if (hasTag(rest, name)) rest = withoutTag(rest, name);
    worn = withTag(worn, name);
  }
  return { own, worn, rest };
}

/**
 * What a dialog offers under its field: at most `limit` of the tags the
 * document does not show as its own - as they stand (the most worn first)
 * while nothing is typed, and the ones the typed letters find otherwise
 * (`tagCloud`) - and the typed name as a new tag, where no tag has it.
 * `more` says that there are tags the limit left out.
 *
 * @param {readonly string[]} rest the tags to offer from, in their order
 * @param {readonly string[]} own the tags the dialog shows as the document's
 * @param {string} typed what the field holds
 * @param {number} [limit]
 * @returns {{ tags: string[], create: string | null, more: boolean }}
 */
export function tagOffers(rest, own, typed, limit = TAG_OFFERS) {
  const { tags, create } = tagCloud(rest, typed);
  return {
    tags: tags.slice(0, limit),
    // A name the document already shows is that tag, not a new one.
    create: create !== null && hasTag(own, create) ? null : create,
    more: tags.length > limit,
  };
}

/**
 * The tags a dialog shows while a name is being typed over them, and the
 * name it offers to create.
 *
 * With nothing typed: every tag, in the order given. With something typed:
 * the tag of that very name first, then the ones that begin with it, then
 * the ones that hold it - each group in the order given, so nothing jumps
 * about between two letters. A typed name no tag has is offered as a new
 * one; a name some tag already has is that tag, and is not offered twice.
 *
 * @param {readonly string[]} order the tags, as the dialog stands them
 * @param {string} typed what the field holds
 * @returns {{ tags: string[], create: string | null }}
 */
export function tagCloud(order, typed) {
  const name = tagName(typed);
  if (name === null) return { tags: [...order], create: null };
  const key = tagKey(name);
  /** @type {string[]} */
  const same = [];
  /** @type {string[]} */
  const begins = [];
  /** @type {string[]} */
  const holds = [];
  for (const tag of order) {
    const own = tagKey(tag);
    if (own === key) same.push(tag);
    else if (own.startsWith(key)) begins.push(tag);
    else if (own.includes(key)) holds.push(tag);
  }
  return { tags: [...same, ...begins, ...holds], create: same.length === 0 ? name : null };
}

/**
 * How a tag is written out among a row's facts and under a title: the sign
 * and the name, `#ai`.
 *
 * @param {string} name
 * @returns {string}
 */
export function tagLabel(name) {
  return `#${name}`;
}
