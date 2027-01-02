import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  asCloudState,
  asDocState,
  asMarksState,
  asPictureState,
  asRoomState,
  cloudState,
  docState,
  marksState,
  pictureState,
  pressSeen,
  roomState,
  underPicture,
  withPress,
} from "../src/lib/reader/history-state.js";

describe("history state", () => {
  it("reads back exactly what it wrote", () => {
    assert.deepEqual(asDocState(docState("article", "https://example.com/a")), {
      kind: "article",
      url: "https://example.com/a",
    });
    assert.deepEqual(asDocState(docState("book", "book:1f2e")), {
      kind: "book",
      url: "book:1f2e",
    });
  });

  it("answers null for every entry that is not a document's", () => {
    // The base entry the page loaded on, and the shapes history can hand over.
    assert.equal(asDocState(null), null);
    assert.equal(asDocState(undefined), null);
    assert.equal(asDocState("doc"), null);
    assert.equal(asDocState(42), null);
    assert.equal(asDocState({}), null);
    assert.equal(asDocState([]), null);
  });

  it("refuses an entry without our mark, whatever else it carries", () => {
    // `history.state` is shared ground: anything that ever ran on this page
    // may have written to it, and a lookalike is not an invitation.
    assert.equal(asDocState({ kind: "article", url: "https://example.com/a" }), null);
    assert.equal(asDocState({ reread: "list", kind: "article", url: "https://a" }), null);
  });

  it("refuses a marked entry whose fields do not hold", () => {
    // An entry can outlive the build that wrote it - a restored session
    // carries state from before an update - so every field is checked.
    assert.equal(asDocState({ reread: "doc", kind: "page", url: "https://a" }), null);
    assert.equal(asDocState({ reread: "doc", kind: "article" }), null);
    assert.equal(asDocState({ reread: "doc", kind: "article", url: "" }), null);
    assert.equal(asDocState({ reread: "doc", kind: "article", url: 7 }), null);
  });

  it("hands back only the two fields, whatever extra a state carried", () => {
    const state = { reread: "doc", kind: "book", url: "book:9", extra: "noise" };
    assert.deepEqual(asDocState(state), { kind: "book", url: "book:9" });
  });
});

describe("highlights history state (D108)", () => {
  it("reads back exactly what it wrote, scoped and global alike", () => {
    assert.deepEqual(asMarksState(marksState(null)), { scope: null });
    assert.deepEqual(asMarksState(marksState("https://example.com/a")), {
      scope: "https://example.com/a",
    });
    assert.deepEqual(asMarksState(marksState("book:1f2e")), { scope: "book:1f2e" });
  });

  it("answers null for every entry that is not a highlights visit", () => {
    assert.equal(asMarksState(null), null);
    assert.equal(asMarksState(undefined), null);
    assert.equal(asMarksState("marks"), null);
    assert.equal(asMarksState({}), null);
    assert.equal(asMarksState({ scope: null }), null);
    assert.equal(asMarksState({ reread: "list", scope: null }), null);
  });

  it("refuses a marked entry whose scope does not hold", () => {
    // A missing scope is not a global visit: an entry can outlive the build
    // that wrote it, and only the shape this build writes is trusted back.
    assert.equal(asMarksState({ reread: "marks" }), null);
    assert.equal(asMarksState({ reread: "marks", scope: "" }), null);
    assert.equal(asMarksState({ reread: "marks", scope: 7 }), null);
  });

  it("keeps the two kinds of entry from answering for each other", () => {
    assert.equal(asDocState(marksState("https://example.com/a")), null);
    assert.equal(asMarksState(docState("article", "https://example.com/a")), null);
  });
});

describe("a room's history state (D243)", () => {
  it("reads back exactly what it wrote, with a section and without", () => {
    assert.deepEqual(asRoomState(roomState("settings")), { kind: "settings" });
    assert.deepEqual(asRoomState(roomState("vocab")), { kind: "vocab" });
    assert.deepEqual(asRoomState(roomState("settings", "dictionaries")), {
      kind: "settings",
      section: "dictionaries",
    });
  });

  it("answers null for every entry that is not a room's", () => {
    assert.equal(asRoomState(null), null);
    assert.equal(asRoomState({ reread: "doc", kind: "article", url: "https://a" }), null);
    assert.equal(asRoomState({ kind: "settings" }), null);
    assert.equal(asRoomState({ reread: "room", kind: "reader" }), null);
  });

  it("keeps a room's entry from answering for a document's or the highlights'", () => {
    // Three kinds of entry on one stack: a step lands on exactly one.
    assert.equal(asDocState(roomState("settings")), null);
    assert.equal(asMarksState(roomState("vocab")), null);
    assert.equal(asRoomState(docState("article", "https://example.com/a")), null);
    assert.equal(asRoomState(marksState(null)), null);
  });

  it("drops a section that is not a name, rather than carrying it", () => {
    // The section becomes a fragment in the frame's address.
    assert.deepEqual(asRoomState({ reread: "room", kind: "settings", section: "" }), { kind: "settings" });
    assert.deepEqual(asRoomState({ reread: "room", kind: "settings", section: 7 }), { kind: "settings" });
  });
});

describe("a shown picture's history state (D318)", () => {
  it("carries the document's entry it was written over, and gives it back as that entry's own state", () => {
    const under = docState("book", "book-7");
    const picture = asPictureState(pictureState(under));
    assert.deepEqual(picture, { doc: { kind: "book", url: "book-7" }, press: 0 });
    assert.ok(picture !== null);
    assert.deepEqual(underPicture(picture), under);
  });

  it("gives the document's entry back with the press it had seen (D401)", () => {
    for (const under of [withPress(docState("article", "https://example.com/a"), 5), withPress(null, 5)]) {
      const picture = asPictureState(pictureState(under));
      assert.ok(picture !== null);
      assert.deepEqual(underPicture(picture), under);
    }
  });

  it("stands over nothing of ours where the document had no entry", () => {
    // A document the reader was pointed straight at stands on the base
    // entry, whose state is null - or anything some other code wrote.
    for (const under of [null, undefined, { some: "other" }, marksState(null), roomState("settings")]) {
      const picture = asPictureState(pictureState(under));
      assert.deepEqual(picture, { doc: null, press: 0 });
      assert.ok(picture !== null);
      assert.equal(underPicture(picture), null);
    }
  });

  it("answers null for every entry that is not a picture's, and reads a torn one as over nothing", () => {
    assert.equal(asPictureState(null), null);
    assert.equal(asPictureState("picture"), null);
    assert.equal(asPictureState({ doc: null }), null);
    assert.equal(asPictureState(docState("article", "https://example.com/a")), null);
    assert.deepEqual(asPictureState({ reread: "picture" }), { doc: null, press: 0 });
    assert.deepEqual(asPictureState({ reread: "picture", doc: { reread: "doc", kind: "shelf", url: "x" } }), { doc: null, press: 0 });
  });

  it("keeps a picture's entry from answering for a document's, the highlights' or a room's", () => {
    // Four kinds of entry on one stack: a step lands on exactly one. A
    // picture's entry read as its document's would reopen the document
    // under a picture that is still standing.
    const state = pictureState(docState("article", "https://example.com/a"));
    assert.equal(asDocState(state), null);
    assert.equal(asMarksState(state), null);
    assert.equal(asRoomState(state), null);
  });
});

describe("the press an entry has seen (D401)", () => {
  it("is written on any entry, and changes nothing of what the entry stands for", () => {
    const entries = [docState("book", "book-7"), marksState(null), marksState("book-7"), cloudState("doc"), roomState("settings", "dictionaries"), null];
    for (const entry of entries) {
      const seen = withPress(entry, 5);
      assert.equal(pressSeen(seen), 5);
      for (const read of [asDocState, asMarksState, asCloudState, asRoomState, asPictureState]) assert.deepEqual(read(seen), read(entry));
      // A later one takes its place.
      assert.equal(pressSeen(withPress(seen, 6)), 6);
    }
  });

  it("is nothing where there was no press, and where the stamp is not one", () => {
    assert.equal(withPress(null, 0), null);
    assert.deepEqual(withPress(marksState(null), 0), marksState(null));
    for (const state of [null, undefined, "5", 5, {}, marksState(null), { rereadPress: "5" }, { rereadPress: null }]) assert.equal(pressSeen(state), 0);
  });
});
