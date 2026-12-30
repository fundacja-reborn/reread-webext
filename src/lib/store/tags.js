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
 * of the documents wear them, the most first: the order the dialog lists
 * them in, after the ones all of them wear.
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
 * Every tag of the reading list with the number of documents that wear it,
 * the ones more documents wear first, and the alphabet's order among the
 * ones worn equally (D333): what the window that renames and deletes tags
 * lists, and the order every other list of tags is in.
 *
 * @param {readonly (readonly string[] | undefined)[]} lists one list a document
 * @param {string} [locale]
 * @returns {{ name: string, count: number }[]}
 */
export function tagUse(lists, locale) {
  /** @type {Map<string, number>} */
  const worn = new Map();
  for (const list of lists) {
    for (const name of asTags(list)) worn.set(tagKey(name), (worn.get(tagKey(name)) ?? 0) + 1);
  }
  return allTags(lists, locale)
    .map((name, place) => ({ name, place, count: worn.get(tagKey(name)) ?? 0 }))
    .sort((one, other) => other.count - one.count || one.place - other.place)
    .map(({ name, count }) => ({ name, count }));
}

/**
 * Every tag of the reading list with the ones more documents wear first,
 * and the alphabet's order among the ones worn equally: the order a dialog
 * lists them in, under the document's own.
 *
 * @param {readonly (readonly string[] | undefined)[]} lists one list a document
 * @param {string} [locale]
 * @returns {string[]}
 */
export function commonTags(lists, locale) {
  return tagUse(lists, locale).map(({ name }) => name);
}

/**
 * A document's tags after a tag was given another name (D333): the new name
 * stands where the old one stood. A document that has the new name already
 * loses the old one - renaming a tag to the name of another makes the two
 * one tag, on every document. A name that differs only in its letters' case
 * is a new spelling of the same tag. The same list when the document does
 * not have the tag.
 *
 * @param {readonly string[]} tags the document's
 * @param {string} from the tag's name
 * @param {string} to its new name, already taken by `tagName`
 * @returns {readonly string[]}
 */
export function renamedTags(tags, from, to) {
  if (!hasTag(tags, from)) return tags;
  const fromKey = tagKey(from);
  const toKey = tagKey(to);
  if (fromKey !== toKey && tags.some((tag) => tagKey(tag) === toKey)) {
    return tags.filter((tag) => tagKey(tag) !== fromKey);
  }
  return tags.map((tag) => (tagKey(tag) === fromKey ? to : tag));
}

/**
 * What a name typed over a tag would do (D333): nothing, when it is no name
 * at all or the tag's own as it stands; give the tag another name - a name
 * that differs only in its letters' case included, which is a new spelling
 * of the same tag; or make it one with another tag of the reading list,
 * named here in that tag's own spelling. The window that renames tags asks
 * this at every letter, to say before the press what the press will do.
 *
 * @param {string} from the tag's name
 * @param {string} typed what stands in the field
 * @param {readonly string[]} all every tag of the reading list
 * @returns {{ kind: "none" } | { kind: "rename", to: string } | { kind: "join", to: string }}
 */
export function renameVerdict(from, typed, all) {
  const to = tagName(typed);
  if (to === null || to === from) return { kind: "none" };
  const key = tagKey(to);
  if (key === tagKey(from)) return { kind: "rename", to };
  const other = all.find((tag) => tagKey(tag) === key);
  return other === undefined ? { kind: "rename", to } : { kind: "join", to: other };
}

/**
 * A document's tags with a file's added to them (D333): the file's names
 * after the document's own, each in the spelling the reading list has for
 * it. Nothing is taken off - a file adds, as every import here does - and
 * the limit of tags on one document holds. The same list when the file adds
 * nothing, which is how the caller knows there is nothing to write.
 *
 * @param {readonly string[]} own the document's tags here
 * @param {unknown} theirs the file's tags for the same document
 * @param {readonly string[]} known every tag of the reading list here
 * @returns {readonly string[]}
 */
export function addedTags(own, theirs, known) {
  let tags = own;
  for (const name of asTags(theirs)) tags = withTag(tags, spelledAs(name, known));
  return tags;
}

/**
 * The tags a dialog lists, in its order (D331): the document's own first,
 * as it has them, then every other tag of the reading list as handed - the
 * ones most documents wear first. The order holds while the dialog is up,
 * so a row is where it was a moment ago.
 *
 * @param {readonly string[]} own the document's tags
 * @param {readonly string[]} all every tag of the reading list
 * @returns {string[]}
 */
export function listOrder(own, all) {
  return [...own, ...all.filter((tag) => !hasTag(own, tag))];
}

/**
 * What a name does to the tags a dialog holds, typed or found by typing:
 * it is put on the document - in the spelling the reading list has for it,
 * where it has one - and brought to the head of the list. The search that
 * led to it is over and the list goes back to its start, which is where
 * the tag just put on is then seen. Names typed together stand in the
 * order typed.
 *
 * @param {{ order: readonly string[], worn: readonly string[] }} held
 *   `order`: every tag the dialog lists; `worn`: the ones that are on
 * @param {string} text what was typed, pasted or picked: one name, or
 *   several parted by commas
 * @returns {{ order: readonly string[], worn: readonly string[] }}
 */
export function withTyped(held, text) {
  let { worn } = held;
  /** @type {string[]} */
  const put = [];
  for (const typed of typedTags(text)) {
    const name = spelledAs(typed, held.order);
    if (!hasTag(put, name)) put.push(name);
    worn = withTag(worn, name);
  }
  if (put.length === 0) return held;
  return { order: [...put, ...held.order.filter((tag) => !hasTag(put, tag))], worn };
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
