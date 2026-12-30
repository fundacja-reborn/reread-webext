import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  TAG_NAME_LIMIT,
  TAGS_LIMIT,
  allTags,
  asTags,
  hasTag,
  sameTags,
  spelledAs,
  tagCloud,
  tagKey,
  tagLabel,
  tagName,
  typedTags,
  withTag,
  withTyped,
  withoutTag,
} from "../src/lib/store/tags.js";
import { addedTags, commonTags, listOrder, renamedTags, tagUse } from "../src/lib/store/tags.js";

describe("a tag's name (D331)", () => {
  it("keeps a plain name, spaces inside it included", () => {
    assert.equal(tagName("ai"), "ai");
    assert.equal(tagName("to read later"), "to read later");
    assert.equal(tagName("Książki"), "Książki");
  });

  it("drops the sign it was typed with, and only at the start", () => {
    assert.equal(tagName("#ai"), "ai");
    assert.equal(tagName("## ai"), "ai");
    assert.equal(tagName("# # ai"), "ai");
    assert.equal(tagName("c#"), "c#");
    assert.equal(tagName("#c#"), "c#");
  });

  it("makes one space of every run, and none at the ends", () => {
    assert.equal(tagName("  to   read  "), "to read");
    assert.equal(tagName("to\tread\nlater"), "to read later");
    assert.equal(tagName(`a${String.fromCodePoint(0x00a0)}b`), "a b");
  });

  it("takes commas and control characters out: they part tags, they are not in them", () => {
    assert.equal(tagName("a,b"), "a b");
    assert.equal(tagName(`a${String.fromCodePoint(0x0007)}b`), "a b");
    assert.equal(tagName(`a${String.fromCodePoint(0x0085)}b`), "a b");
  });

  it("composes the letters, so one word typed two ways is one name", () => {
    const composed = `ksi${String.fromCodePoint(0x0105)}${String.fromCodePoint(0x017c)}ki`;
    const decomposed = `ksia${String.fromCodePoint(0x0328)}z${String.fromCodePoint(0x0307)}ki`;
    assert.notEqual(composed, decomposed);
    assert.equal(tagName(decomposed), composed);
  });

  it("cuts at the limit by characters, not through one, and leaves no space at the cut", () => {
    assert.equal(tagName("x".repeat(80))?.length, TAG_NAME_LIMIT);
    const faces = String.fromCodePoint(0x1f600).repeat(60);
    assert.equal(Array.from(tagName(faces) ?? "").length, TAG_NAME_LIMIT);
    assert.equal(tagName(`${"x".repeat(TAG_NAME_LIMIT - 1)} tail`), "x".repeat(TAG_NAME_LIMIT - 1));
  });

  it("is nothing when nothing is left, or when it is not text", () => {
    for (const raw of ["", "   ", "#", "# ,", ",,", 7, null, undefined, ["ai"], { name: "ai" }]) {
      assert.equal(tagName(raw), null, JSON.stringify(raw));
    }
  });
});

describe("what makes two names one tag", () => {
  it("is the name in lower case", () => {
    assert.equal(tagKey("AI"), tagKey("ai"));
    assert.equal(tagKey("Do Pracy"), tagKey("do pracy"));
  });

  it("tells a letter with a mark from the letter without it", () => {
    assert.notEqual(tagKey("książki"), tagKey("ksiazki"));
  });
});

describe("a document's tags out of what was stored or read from a file", () => {
  it("takes a list of names as it is", () => {
    assert.deepEqual(asTags(["ai", "work"]), ["ai", "work"]);
  });

  it("keeps one of each tag, the first spelling met", () => {
    assert.deepEqual(asTags(["AI", "work", "ai", "Work "]), ["AI", "work"]);
  });

  it("names every entry by the rule and drops what is not a name", () => {
    assert.deepEqual(asTags(["#ai", "  ", 3, null, "to   read"]), ["ai", "to read"]);
  });

  it("reads anything that is not a list as no tags", () => {
    for (const value of [undefined, null, "ai", { 0: "ai" }, 3]) assert.deepEqual(asTags(value), []);
  });

  it("holds no more than a document may", () => {
    const many = Array.from({ length: TAGS_LIMIT + 20 }, (_, n) => `tag ${n}`);
    const tags = asTags(many);
    assert.equal(tags.length, TAGS_LIMIT);
    assert.equal(tags[0], "tag 0");
    assert.equal(tags[TAGS_LIMIT - 1], `tag ${TAGS_LIMIT - 1}`);
  });
});

describe("typed and pasted names", () => {
  it("parts them at commas and at line breaks, never at a space", () => {
    assert.deepEqual(typedTags("ai, to read later,work"), ["ai", "to read later", "work"]);
    assert.deepEqual(typedTags("ai\nwork\r\nrust"), ["ai", "work", "rust"]);
  });

  it("gives one name for one, and none for nothing", () => {
    assert.deepEqual(typedTags("#ai"), ["ai"]);
    assert.deepEqual(typedTags(" , ,"), []);
    assert.deepEqual(typedTags(""), []);
  });
});

describe("putting a tag on a list and taking it off", () => {
  it("finds a tag whatever the case", () => {
    assert.equal(hasTag(["AI", "work"], "ai"), true);
    assert.equal(hasTag(["AI", "work"], "rust"), false);
  });

  it("adds at the end, and not twice", () => {
    assert.deepEqual(withTag(["ai"], "work"), ["ai", "work"]);
    const tags = ["AI"];
    assert.equal(withTag(tags, "ai"), tags, "the same list comes back");
  });

  it("does not add past what a document holds", () => {
    const full = Array.from({ length: TAGS_LIMIT }, (_, n) => `tag ${n}`);
    assert.equal(withTag(full, "one more"), full);
  });

  it("takes a tag off whatever the case, and leaves the list alone otherwise", () => {
    assert.deepEqual(withoutTag(["AI", "work"], "ai"), ["work"]);
    const tags = ["ai"];
    assert.equal(withoutTag(tags, "rust"), tags);
  });

  it("calls two lists the same by their tags, not by their order", () => {
    assert.equal(sameTags(["ai", "work"], ["work", "ai"]), true);
    assert.equal(sameTags(["ai"], ["ai", "work"]), false);
    assert.equal(sameTags(["AI"], ["ai"]), false, "a changed spelling is a change");
    assert.equal(sameTags([], []), true);
  });
});

describe("every tag of the reading list", () => {
  it("is each tag once, in the alphabet's order, numbers by value", () => {
    assert.deepEqual(allTags([["work", "ai"], ["rust"], undefined, ["ai", "2024", "100"]], "en"), [
      "100",
      "2024",
      "ai",
      "rust",
      "work",
    ]);
    assert.deepEqual(allTags([["tag 10"], ["tag 2"]], "en"), ["tag 2", "tag 10"]);
  });

  it("orders by the alphabet of the language, not by code", () => {
    assert.deepEqual(allTags([["żaba", "zebra", "łódź", "lato"]], "pl"), ["lato", "łódź", "zebra", "żaba"]);
  });

  it("takes the spelling more documents wear, the first by code when they are even", () => {
    assert.deepEqual(allTags([["AI"], ["ai"], ["ai"]], "en"), ["ai"]);
    assert.deepEqual(allTags([["ai"], ["AI"]], "en"), ["AI"]);
    assert.deepEqual(allTags([["AI"], ["ai"]], "en"), ["AI"], "whatever order the documents came in");
  });

  it("is empty for a reading list with no tags", () => {
    assert.deepEqual(allTags([undefined, [], undefined], "en"), []);
  });
});

describe("the spelling a typed name takes", () => {
  it("is the one the reading list already has", () => {
    assert.equal(spelledAs("ai", ["AI", "work"]), "AI");
  });

  it("is the typed one for a tag nobody wears yet", () => {
    assert.equal(spelledAs("Rust", ["AI", "work"]), "Rust");
  });
});

describe("the order a dialog lists the tags in", () => {
  it("is the document's own first, as it has them, then the rest as handed", () => {
    assert.deepEqual(listOrder(["work", "AI"], ["ai", "travel", "work", "art"]), ["work", "AI", "travel", "art"]);
    assert.deepEqual(listOrder([], ["ai", "travel"]), ["ai", "travel"]);
    assert.deepEqual(listOrder(["solo"], []), ["solo"]);
  });
});

describe("names typed into a dialog", () => {
  const held = { order: ["work", "AI", "travel"], worn: ["work"] };

  it("put a known tag on the document in the spelling the reading list has, and bring it to the head", () => {
    assert.deepEqual(withTyped(held, "ai"), { order: ["AI", "work", "travel"], worn: ["work", "AI"] });
  });

  it("put a new name on the document, at the head of the list", () => {
    assert.deepEqual(withTyped(held, "Rust"), { order: ["Rust", "work", "AI", "travel"], worn: ["work", "Rust"] });
  });

  it("take several names parted by commas, each once, in the order typed", () => {
    assert.deepEqual(withTyped(held, "ai, to read, #rust, To Read, WORK"), {
      order: ["AI", "to read", "rust", "work", "travel"],
      worn: ["work", "AI", "to read", "rust"],
    });
  });

  it("put a tag taken off since the dialog opened back on", () => {
    assert.deepEqual(withTyped({ order: ["work", "AI"], worn: ["AI"] }, "Work"), {
      order: ["work", "AI"],
      worn: ["AI", "work"],
    });
  });

  it("change nothing for a text that names nothing", () => {
    assert.equal(withTyped(held, " , # "), held);
    assert.equal(withTyped(held, ""), held);
  });
});

describe("the tags of the reading list, the most worn first", () => {
  it("counts documents, not spellings, and keeps the alphabet among equals", () => {
    const lists = [["zebra", "ai"], ["AI", "work"], ["ai", "work", "art"], undefined, []];
    assert.deepEqual(commonTags(lists, "en"), ["ai", "work", "art", "zebra"]);
    assert.deepEqual(commonTags([], "en"), []);
  });
});

describe("the tags a dialog shows under a typed name", () => {
  const order = ["work", "ai", "aircraft", "email", "Thai"];

  it("is every tag in the order given while nothing is typed", () => {
    assert.deepEqual(tagCloud(order, ""), { tags: order, create: null });
    assert.deepEqual(tagCloud(order, "  # "), { tags: order, create: null });
  });

  it("puts the tag of that name first, then the ones that begin with it, then the ones that hold it", () => {
    assert.deepEqual(tagCloud(order, "ai").tags, ["ai", "aircraft", "email", "Thai"]);
    assert.deepEqual(tagCloud(order, "AI").tags, ["ai", "aircraft", "email", "Thai"], "whatever the case");
    assert.deepEqual(tagCloud(order, "#ai").tags, ["ai", "aircraft", "email", "Thai"], "with the sign or without");
  });

  it("offers a typed name no tag has as a new one, and never a name a tag has", () => {
    assert.equal(tagCloud(order, "air").create, "air");
    assert.deepEqual(tagCloud(order, "air").tags, ["aircraft"]);
    assert.equal(tagCloud(order, "ai").create, null);
    assert.equal(tagCloud(order, "Work").create, null);
    assert.deepEqual(tagCloud(order, "rust"), { tags: [], create: "rust" });
  });

  it("offers the name as it would be stored", () => {
    assert.equal(tagCloud([], "  #To   read ").create, "To read");
  });
});

describe("a tag written out", () => {
  it("is the sign and the name", () => {
    assert.equal(tagLabel("ai"), "#ai");
    assert.equal(tagLabel("to read later"), "#to read later");
  });
});

describe("the tags of the reading list with how many documents wear each (D333)", () => {
  it("counts a tag once a document, whatever its letters' case, the most worn first", () => {
    assert.deepEqual(tagUse([["ai", "work"], ["AI"], ["ai", "travel"], undefined, []], "en"), [
      { name: "ai", count: 3 },
      { name: "travel", count: 1 },
      { name: "work", count: 1 },
    ]);
  });

  it("is the order the dialogs list the tags in", () => {
    const lists = [["b", "a"], ["b"], ["c", "a"], ["c"], ["d"]];
    assert.deepEqual(
      tagUse(lists, "en").map(({ name }) => name),
      commonTags(lists, "en"),
    );
  });

  it("is empty over a reading list with no tags", () => {
    assert.deepEqual(tagUse([undefined, []], "en"), []);
  });
});

describe("a document's tags after a tag was renamed (D333)", () => {
  it("puts the new name where the old one stood", () => {
    assert.deepEqual(renamedTags(["a", "old", "z"], "old", "new"), ["a", "new", "z"]);
  });

  it("finds the tag whatever its letters' case", () => {
    assert.deepEqual(renamedTags(["a", "Old"], "old", "new"), ["a", "new"]);
  });

  it("drops the old name where the document has the new one already: two tags become one", () => {
    assert.deepEqual(renamedTags(["a", "old", "new"], "old", "new"), ["a", "new"]);
    assert.deepEqual(renamedTags(["New", "old"], "old", "new"), ["New"]);
  });

  it("takes a name that differs only in its letters' case as a new spelling", () => {
    assert.deepEqual(renamedTags(["ai", "work"], "ai", "AI"), ["AI", "work"]);
  });

  it("is the list itself when the document does not have the tag", () => {
    const tags = ["a", "b"];
    assert.equal(renamedTags(tags, "old", "new"), tags);
  });
});

describe("a document's tags with a file's added (D333)", () => {
  it("puts the file's names after the document's own", () => {
    assert.deepEqual(addedTags(["here"], ["there", "here", "more"], ["here"]), ["here", "there", "more"]);
  });

  it("takes nothing off: a tag the file does not have stays", () => {
    assert.deepEqual(addedTags(["only here"], ["there"], []), ["only here", "there"]);
  });

  it("puts a tag on in the spelling the reading list has for it", () => {
    assert.deepEqual(addedTags([], ["ai", "Travel"], ["AI", "travel"]), ["AI", "travel"]);
  });

  it("is the list itself when the file adds nothing", () => {
    const own = ["a", "B"];
    assert.equal(addedTags(own, ["b", "A"], ["a", "B"]), own);
    assert.equal(addedTags(own, undefined, []), own);
    assert.equal(addedTags(own, "a, b", []), own);
    assert.equal(addedTags(own, [], []), own);
  });

  it("reads the file's names by the rule of every name", () => {
    assert.deepEqual(addedTags([], ["  #spaced  ", "", 7, "a,b"], []), ["spaced", "a b"]);
  });

  it("holds the limit of tags on one document", () => {
    const full = Array.from({ length: TAGS_LIMIT }, (_, n) => `t${n}`);
    assert.equal(addedTags(full, ["one more"], []), full);
    const almost = full.slice(1);
    assert.deepEqual(addedTags(almost, ["x", "y"], []), [...almost, "x"]);
  });
});
