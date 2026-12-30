import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  BUBBLE_SCALE,
  DEFAULTS,
  DEFAULT_LAYOUT,
  DEFAULT_PICTURES,
  DEVICE_NAME_LIMIT,
  LIBRARY_SORTS,
  MEASURE,
  READER_DEFAULTS,
  READING_PACE,
  SIZE,
  TOUCH_TURN_WIDE,
  TTS_RATE,
  chosenPair,
  cleanDeviceName,
  effectiveLayout,
  effectiveLibraryCopy,
  effectivePictures,
  effectiveReaderOnly,
  effectiveTouchTurn,
  isLibrarySort,
  isPictures,
  isTouchTurn,
  isTurnEffect,
  osFrom,
  pageMode,
  platformOs,
  publishPlatform,
  readConfig,
  withDefaults,
  writeConfig,
} from "../src/lib/config.js";
import { WORDS_PER_MINUTE } from "../src/lib/reader/length.js";

/**
 * Enough of the extension API for the settings module: `storage.local` over a
 * plain object, and the `runtime.id` that `webext()` checks for. The platform
 * answer is optional the way it is in real life - content scripts have no
 * `getPlatformInfo`, and `platformOs` has to survive its absence.
 *
 * @param {Record<string, unknown>} [initial]
 * @param {{ os?: string }} [platform]
 */
function installFakeBrowser(initial = {}, platform = {}) {
  const store = { ...initial };
  const fake = {
    runtime: {
      id: "reread@test",
      ...(platform.os === undefined
        ? {}
        : { getPlatformInfo: async () => ({ os: platform.os }) }),
    },
    storage: {
      local: {
        /** @param {string} key */
        async get(key) {
          return key in store ? { [key]: store[key] } : {};
        },
        /** @param {Record<string, unknown>} items */
        async set(items) {
          Object.assign(store, items);
        },
      },
    },
  };
  // The fake is deliberately partial - it holds what config.js touches and
  // nothing else, so a module reaching further fails here instead of in Firefox.
  globalThis.browser = /** @type {any} */ (fake);
  return store;
}

afterEach(() => {
  globalThis.browser = undefined;
});

describe("chosenPair", () => {
  it("answers the chosen pair, and null while nobody has chosen", () => {
    assert.deepEqual(chosenPair({ sourceLang: "de", targetLang: "pl" }), {
      from: "de",
      to: "pl",
    });
    assert.equal(chosenPair({ sourceLang: null, targetLang: null }), null);
    assert.equal(chosenPair(DEFAULTS), null);
  });
});

describe("withDefaults", () => {
  it("answers the defaults for a profile that has never stored anything", () => {
    assert.deepEqual(withDefaults(undefined), DEFAULTS);
    assert.deepEqual(withDefaults(null), DEFAULTS);
    assert.deepEqual(withDefaults({}), DEFAULTS);
  });

  it("keeps stored values", () => {
    assert.deepEqual(withDefaults({ sourceLang: "de", targetLang: "pl" }), {
      ...DEFAULTS,
      sourceLang: "de",
      targetLang: "pl",
    });
  });

  it("fills in only what is missing", () => {
    assert.deepEqual(withDefaults({ ttsRate: 150 }), { ...DEFAULTS, ttsRate: 150 });
  });

  it("only ever keeps the pair whole - half a pair is no choice", () => {
    assert.deepEqual(withDefaults({ sourceLang: "de" }), DEFAULTS);
    assert.deepEqual(withDefaults({ targetLang: "pl" }), DEFAULTS);
    assert.deepEqual(withDefaults({ sourceLang: "de", targetLang: 7 }), DEFAULTS);
  });

  it("falls back for a hand-edited value of the wrong type or empty", () => {
    assert.deepEqual(withDefaults({ sourceLang: 7, targetLang: "" }), DEFAULTS);
  });

  it("drops keys it does not know, so a downgrade cannot resurrect them", () => {
    const result = withDefaults({ sourceLang: "de", experimentalMode: true });
    assert.deepEqual(Object.keys(result).sort(), Object.keys(DEFAULTS).sort());
  });

  it("keeps the device's name as typed, clean and no longer than a file name can take (D310)", () => {
    assert.equal(DEFAULTS.deviceName, "", "a device is named before anybody named it");
    assert.equal(withDefaults({ deviceName: "  My Mac  " }).deviceName, "My Mac");
    // Control characters cannot be typed into a field, but a hand-edited
    // settings file can hold them.
    assert.equal(withDefaults({ deviceName: "ma" + String.fromCodePoint(0x0000) + "c" + String.fromCodePoint(0x000a) }).deviceName, "mac");
    assert.equal(withDefaults({ deviceName: 7 }).deviceName, "");
    assert.equal(cleanDeviceName("x".repeat(DEVICE_NAME_LIMIT + 5)), "x".repeat(DEVICE_NAME_LIMIT));
    // Counted as a reader counts: a letter outside the basic plane is one
    // character, and the cap never cuts through it.
    const wide = String.fromCodePoint(0x1f4d6);
    assert.equal(cleanDeviceName(wide.repeat(DEVICE_NAME_LIMIT + 1)), wide.repeat(DEVICE_NAME_LIMIT));
    // The cut may land on a space, and the name never ends in one.
    assert.equal(cleanDeviceName("a".repeat(DEVICE_NAME_LIMIT - 1) + " b"), "a".repeat(DEVICE_NAME_LIMIT - 1));
  });

  it("does not hand out the frozen defaults object", () => {
    const result = withDefaults({});
    assert.notEqual(result, DEFAULTS);
    result.sourceLang = "de";
    assert.equal(DEFAULTS.sourceLang, null);
  });

  it("keeps a known marker colour and heals anything else to yellow", () => {
    assert.equal(withDefaults({ reader: { markerColor: "pink" } }).reader.markerColor, "pink");
    // A colour the stylesheet does not dress would paint invisibly - a
    // hand-edited value falls back rather than reaching the registry.
    assert.equal(withDefaults({ reader: { markerColor: "mauve" } }).reader.markerColor, "yellow");
    assert.equal(withDefaults({ reader: {} }).reader.markerColor, "yellow");
  });

  it("stores the typed font name clean enough to quote", () => {
    // The stylesheet side wraps the stored name in double quotes without
    // looking inside, so quotes, backslashes and control characters must
    // never survive the read - and neither may an essay-length "name".
    /** @param {unknown} value */
    const clean = (value) => withDefaults({ reader: { fontFamily: value } }).reader.fontFamily;
    assert.equal(clean("Iowan Old Style"), "Iowan Old Style");
    assert.equal(clean('  "Iowan\\ Old Style" '), "Iowan Old Style");
    assert.equal(clean("New" + String.fromCodePoint(7) + " Roman"), "New Roman");
    assert.equal(clean(42), "");
    assert.equal(clean(undefined), "");
    assert.equal(clean("x".repeat(300)).length, 100);
  });

  it("lets nothing typed into the field escape the quoted CSS string", () => {
    // The reader asked for this in so many words (Michał, 2026-09-01): the
    // font field must shrug off injection attempts. The name's one sink is a
    // double-quoted CSS string, and inside one only `"`, `\` and newlines
    // mean anything - exactly the characters the cleaning removes, however
    // they arrive. What remains may be a nonsense name; a nonsense name
    // matches no font and the presets stand in.
    /** @param {unknown} value */
    const clean = (value) => withDefaults({ reader: { fontFamily: value } }).reader.fontFamily;
    const attempt = 'serif"; background: url(https://evil.example/x)';
    assert.equal(clean(attempt), "serif; background: url(https://evil.example/x)");
    assert.doesNotMatch(clean(attempt), /["\\]/u);
    assert.equal(
      clean('a\\"b' + String.fromCodePoint(0x0a) + "}body{display:none" + String.fromCodePoint(0x00)),
      "ab}body{display:none",
    );
    assert.doesNotMatch(clean("x".repeat(50) + '"\\' + String.fromCodePoint(0x1f)), /["\\\u0000-\u001f\u007f]/u);
  });

  it("keeps the custom type only while there is a name to lead with", () => {
    const reader = (/** @type {object} */ value) => withDefaults({ reader: value }).reader;
    assert.equal(reader({ font: "custom", fontFamily: "OpenDyslexic" }).font, "custom");
    // A custom face with no name would be a dead state: the Type row's pill
    // is hidden without a name, so nothing could ever switch back.
    assert.equal(reader({ font: "custom", fontFamily: "" }).font, "serif");
    assert.equal(reader({ font: "custom" }).font, "serif");
    // The name itself survives a preset choice - it is the way back.
    const kept = reader({ font: "sans", fontFamily: "OpenDyslexic" });
    assert.equal(kept.font, "sans");
    assert.equal(kept.fontFamily, "OpenDyslexic");
  });

  it("folds the bar only on a stored true", () => {
    assert.equal(withDefaults({ reader: { chromeHidden: true } }).reader.chromeHidden, true);
    assert.equal(withDefaults({ reader: { chromeHidden: "yes" } }).reader.chromeHidden, false);
    assert.equal(withDefaults({ reader: {} }).reader.chromeHidden, false);
  });
});

describe("readConfig", () => {
  it("answers a complete config when storage is empty", async () => {
    installFakeBrowser();
    assert.deepEqual(await readConfig(), DEFAULTS);
  });

  it("answers what was stored", async () => {
    installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    assert.deepEqual(await readConfig(), { ...DEFAULTS, sourceLang: "de", targetLang: "en" });
  });
});

describe("writeConfig", () => {
  it("merges a patch into what is there and answers the result", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ targetLang: "pl" });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "pl" });
    assert.deepEqual(store["config"], { ...DEFAULTS, sourceLang: "de", targetLang: "pl" });
  });

  it("stores a complete object even when the patch is partial", async () => {
    const store = installFakeBrowser();
    await writeConfig({ ttsRate: 150 });

    assert.deepEqual(store["config"], { ...DEFAULTS, ttsRate: 150 });
  });

  it("half a pair patched over no pair stays no pair", async () => {
    // Every real writer sends the pair whole; a half that slips through must
    // not become a choice - and must not resurrect a default nobody picked.
    const store = installFakeBrowser();
    await writeConfig({ sourceLang: "fr" });

    assert.deepEqual(store["config"], DEFAULTS);
  });

  it("half a pair patched over a chosen pair moves that half", async () => {
    const store = installFakeBrowser();
    await writeConfig({ sourceLang: "de", targetLang: "pl" });
    await writeConfig({ sourceLang: "fr" });

    assert.deepEqual(store["config"], { ...DEFAULTS, sourceLang: "fr", targetLang: "pl" });
  });

  it("changes one part of the reader's appearance without resetting the others", async () => {
    const store = installFakeBrowser();
    await writeConfig({ reader: { fontSize: 22 } });
    const written = await writeConfig({ reader: { theme: "sepia" } });

    // The buttons in the reader change one thing at a time, and the second
    // press must not undo the first.
    assert.deepEqual(written.reader, { ...READER_DEFAULTS, fontSize: 22, theme: "sepia" });
    assert.deepEqual(
      /** @type {any} */ (store["config"]).reader,
      { ...READER_DEFAULTS, fontSize: 22, theme: "sepia" },
    );
  });
});

describe("switched-off sites", () => {
  it("answers an empty list for a profile that predates the switch", () => {
    assert.deepEqual(withDefaults({ sourceLang: "en" }).disabledHosts, []);
  });

  it("keeps stored hostnames in their order", () => {
    assert.deepEqual(withDefaults({ disabledHosts: ["docs.google.com", "example.test"] }).disabledHosts, [
      "docs.google.com",
      "example.test",
    ]);
  });

  it("keeps the hostnames and drops whatever hand-editing left between them", () => {
    // Losing the whole list over one broken entry would switch re/read back on
    // everywhere somebody had switched it off.
    assert.deepEqual(
      withDefaults({ disabledHosts: ["a.test", 7, "", null, "b.test", ["c.test"]] }).disabledHosts,
      ["a.test", "b.test"],
    );
  });

  it("folds a duplicate entry, so no writer has to check first", () => {
    assert.deepEqual(withDefaults({ disabledHosts: ["a.test", "b.test", "a.test"] }).disabledHosts, [
      "a.test",
      "b.test",
    ]);
  });

  it("treats a list that is not one as empty", () => {
    for (const disabledHosts of ["a.test", 7, null, {}]) {
      assert.deepEqual(withDefaults({ disabledHosts }).disabledHosts, []);
    }
  });

  it("does not hand out an array shared with the defaults", () => {
    const result = withDefaults({});
    result.disabledHosts.push("a.test");
    assert.deepEqual(DEFAULTS.disabledHosts, []);
    assert.deepEqual(withDefaults({}).disabledHosts, []);
  });

  it("writes the list through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ disabledHosts: ["a.test"] });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", disabledHosts: ["a.test"] });
    assert.deepEqual(/** @type {any} */ (store["config"]).disabledHosts, ["a.test"]);

    // The next patch replaces the list and only the list.
    const emptied = await writeConfig({ disabledHosts: [] });
    assert.deepEqual(emptied, { ...DEFAULTS, sourceLang: "de", targetLang: "en" });
  });
});

describe("reader-only mode", () => {
  it("answers null for a profile that has never chosen", () => {
    // Null is a state, not a missing boolean: it is what lets the platform
    // keep deciding, on this version and on every future one.
    assert.equal(withDefaults(undefined).readerOnly, null);
    assert.equal(withDefaults({ sourceLang: "en" }).readerOnly, null);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ readerOnly: true }).readerOnly, true);
    assert.equal(withDefaults({ readerOnly: false }).readerOnly, false);
  });

  it("treats a hand-edited value of the wrong type as no choice", () => {
    for (const readerOnly of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ readerOnly }).readerOnly, null);
    }
  });

  it("lets the platform decide only while nobody has chosen", () => {
    assert.equal(effectiveReaderOnly({ readerOnly: null }, "android"), true);
    // Michal's ask (2026-08-25): iOS reads like Android - the system
    // selection bar and the bubble fight over the same spot. Both Apple
    // names, because getPlatformInfo's answer on an iPad is undocumented.
    assert.equal(effectiveReaderOnly({ readerOnly: null }, "ios"), true);
    assert.equal(effectiveReaderOnly({ readerOnly: null }, "ipados"), true);
    assert.equal(effectiveReaderOnly({ readerOnly: null }, "mac"), false);
    assert.equal(effectiveReaderOnly({ readerOnly: null }, ""), false);
    // A choice outlives the default - a future version flipping the platform
    // rule must not overrule a switch somebody has set.
    assert.equal(effectiveReaderOnly({ readerOnly: false }, "android"), false);
    assert.equal(effectiveReaderOnly({ readerOnly: false }, "ios"), false);
    assert.equal(effectiveReaderOnly({ readerOnly: true }, "linux"), true);
  });

  it("writes a choice through writeConfig and reads it back as one", async () => {
    const store = installFakeBrowser();
    await writeConfig({ readerOnly: true });
    assert.equal(/** @type {any} */ (store["config"]).readerOnly, true);
    assert.equal((await readConfig()).readerOnly, true);

    // Writing something else must not manufacture a choice along the way.
    const untouched = installFakeBrowser();
    await writeConfig({ sourceLang: "de" });
    assert.equal(/** @type {any} */ (untouched["config"]).readerOnly, null);
    assert.equal((await readConfig()).readerOnly, null);
  });
});

describe("translation switched off", () => {
  it("is off-off by default, on profiles old and new", () => {
    // The switch shipped after 0.4.22, so a stored config without the key is
    // every existing profile - and translation has to keep working for them.
    assert.equal(withDefaults(undefined).translationOff, false);
    assert.equal(withDefaults({ sourceLang: "en" }).translationOff, false);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ translationOff: true }).translationOff, true);
    assert.equal(withDefaults({ translationOff: false }).translationOff, false);
  });

  it("treats a hand-edited value of the wrong type as translation on", () => {
    for (const translationOff of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ translationOff }).translationOff, false);
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ translationOff: true });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", translationOff: true });
    assert.equal(/** @type {any} */ (store["config"]).translationOff, true);
  });
});

describe("reading aloud switched off", () => {
  it("is on by default, on profiles old and new", () => {
    // The switch shipped after 0.5.25 (D148): a stored config without the key
    // is every existing profile, and its voice has to stay.
    assert.equal(withDefaults(undefined).ttsOff, false);
    assert.equal(withDefaults({ sourceLang: "en" }).ttsOff, false);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ ttsOff: true }).ttsOff, true);
    assert.equal(withDefaults({ ttsOff: false }).ttsOff, false);
  });

  it("treats a hand-edited value of the wrong type as reading aloud on", () => {
    for (const ttsOff of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ ttsOff }).ttsOff, false);
    }
  });

  it("writes the choice through writeConfig, the voice and the speed untouched", async () => {
    const store = installFakeBrowser({
      config: { sourceLang: "de", targetLang: "en", ttsVoices: { de: "Anna" }, ttsRate: 80 },
    });
    const written = await writeConfig({ ttsOff: true });

    // Presentation only: switching the voice off keeps the voice chosen for
    // the day it comes back.
    assert.deepEqual(written, {
      ...DEFAULTS,
      sourceLang: "de",
      targetLang: "en",
      ttsVoices: { de: "Anna" },
      ttsRate: 80,
      ttsOff: true,
    });
    assert.equal(/** @type {any} */ (store["config"]).ttsOff, true);
  });
});

describe("bubble switched off under the trim", () => {
  it("is off by default, on profiles old and new", () => {
    assert.equal(withDefaults(undefined).bubbleOff, false);
    assert.equal(withDefaults({ translationOff: true }).bubbleOff, false);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ bubbleOff: true }).bubbleOff, true);
    assert.equal(withDefaults({ bubbleOff: false }).bubbleOff, false);
  });

  it("treats a hand-edited value of the wrong type as the bubble on", () => {
    for (const bubbleOff of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ bubbleOff }).bubbleOff, false);
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { translationOff: true } });
    const written = await writeConfig({ bubbleOff: true });

    assert.deepEqual(written, { ...DEFAULTS, translationOff: true, bubbleOff: true });
    assert.equal(/** @type {any} */ (store["config"]).bubbleOff, true);
  });
});

describe("pageMode", () => {
  const base = {
    disabledHosts: [],
    readerOnly: null,
    translationOff: false,
    bubbleOff: false,
    sourceLang: /** @type {string | null} */ (null),
    targetLang: /** @type {string | null} */ (null),
  };
  /** The trim with a pair chosen - the quiet vocabulary's state (D162). */
  const paired = { ...base, translationOff: true, sourceLang: "en", targetLang: "pl" };

  /** Translation on, a pair chosen: the extension somebody set up to translate. */
  const set = { ...base, sourceLang: "en", targetLang: "pl" };

  it("reads by default on the desk, launches by default on Android - once a pair is chosen", () => {
    assert.equal(pageMode(set, "mac", "example.org"), "reading");
    assert.equal(pageMode(set, "android", "example.org"), "launcher");
  });

  it("only ever launches while no pair is chosen, on every platform (D325)", () => {
    // The fresh install: no model, no dictionary, nothing to translate with.
    // The one thing a selection can be offered is the reader.
    assert.equal(pageMode(base, "mac", "example.org"), "launcher");
    assert.equal(pageMode(base, "win", "example.org"), "launcher");
    assert.equal(pageMode(base, "", "example.org"), "launcher");
    assert.equal(pageMode(base, "android", "example.org"), "launcher");
    // Reader-only switched off by hand chooses the reading side - of which
    // there is none without a pair.
    assert.equal(pageMode({ ...base, readerOnly: false }, "mac", "example.org"), "launcher");
    // Half a pair is no pair.
    assert.equal(pageMode({ ...base, sourceLang: "en" }, "mac", "example.org"), "launcher");
    // The pair arriving is the whole switch: nothing else has to change.
    assert.equal(pageMode({ ...base, sourceLang: "en", targetLang: "pl" }, "mac", "example.org"), "reading");
  });

  it("silences a switched-off site whatever else is set", () => {
    const off = { ...base, disabledHosts: ["example.org"] };
    assert.equal(pageMode(off, "mac", "example.org"), "off");
    assert.equal(pageMode({ ...off, translationOff: true }, "mac", "example.org"), "off");
    assert.equal(pageMode({ ...off, readerOnly: true }, "android", "example.org"), "off");
    // With or without www. is one site (D189); a subdomain is another, and
    // no other host inherits the switch.
    assert.equal(pageMode(off, "mac", "www.example.org"), "off");
    assert.equal(pageMode({ ...base, disabledHosts: ["www.example.org"] }, "mac", "example.org"), "off");
    assert.equal(pageMode(off, "mac", "news.example.org"), "launcher");
    assert.equal(pageMode({ ...set, disabledHosts: ["example.org"] }, "mac", "news.example.org"), "reading");
    assert.equal(pageMode({ ...set, disabledHosts: ["example.org"] }, "mac", "example.org"), "off");
  });

  it("only ever launches under the trim without a pair - nothing else is on offer", () => {
    const off = { ...base, translationOff: true };
    assert.equal(pageMode(off, "mac", "example.org"), "launcher");
    // Reader-only explicitly off would mean reading - but with no pair there
    // is nothing to look up and nothing to save (D120), so the launcher is
    // the whole page whatever the choice says.
    assert.equal(pageMode({ ...off, readerOnly: false }, "mac", "example.org"), "launcher");
    assert.equal(pageMode({ ...off, readerOnly: true }, "android", "example.org"), "launcher");
  });

  it("reads under the trim with a pair, and the reader-only choice keeps its say (D162)", () => {
    // The switch turns off the model, not the bubble: with a pair chosen the
    // dictionaries answer through the background, so an ordinary page reads
    // exactly as it would with the engine - platform default and all.
    assert.equal(pageMode(paired, "mac", "example.org"), "reading");
    assert.equal(pageMode(paired, "android", "example.org"), "launcher");
    assert.equal(pageMode({ ...paired, readerOnly: true }, "mac", "example.org"), "launcher");
    assert.equal(pageMode({ ...paired, readerOnly: false }, "android", "example.org"), "reading");
  });

  it("honours the reader-only choice while translation is on", () => {
    assert.equal(pageMode({ ...set, readerOnly: true }, "mac", "example.org"), "launcher");
    assert.equal(pageMode({ ...set, readerOnly: false }, "android", "example.org"), "reading");
  });

  it("falls silent with the bubble switched off under the trim - and only there (D149)", () => {
    const silent = { ...base, translationOff: true, bubbleOff: true };
    assert.equal(pageMode(silent, "mac", "example.org"), "off");
    assert.equal(pageMode(silent, "android", "example.org"), "off");
    assert.equal(pageMode({ ...silent, readerOnly: false }, "mac", "example.org"), "off");
    // The sub-option outranks the pair: no bubble means no bubble (D149).
    assert.equal(pageMode({ ...paired, bubbleOff: true }, "mac", "example.org"), "off");
    // The settings page shows the sub-option only under the switch, and a
    // stored value under a hidden row never acts: with translation on the
    // page reads or launches exactly as if the sub-option were not there.
    assert.equal(pageMode({ ...set, bubbleOff: true }, "mac", "example.org"), "reading");
    assert.equal(pageMode({ ...set, bubbleOff: true, readerOnly: true }, "mac", "example.org"), "launcher");
    assert.equal(pageMode({ ...set, bubbleOff: true }, "android", "example.org"), "launcher");
    assert.equal(pageMode({ ...base, bubbleOff: true }, "mac", "example.org"), "launcher");
  });
});

describe("the quiet bubble", () => {
  it("shows the actions by default, on profiles old and new", () => {
    // Default `false` since D125: the buttons are what the bubble is for, and
    // somebody meeting it for the first time has to see them. A config without
    // the key is every profile that never touched the switch, this one
    // included - the changed default reaches all of them.
    assert.equal(withDefaults(undefined).hideBubbleActions, false);
    assert.equal(withDefaults({ sourceLang: "en" }).hideBubbleActions, false);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ hideBubbleActions: true }).hideBubbleActions, true);
    assert.equal(withDefaults({ hideBubbleActions: false }).hideBubbleActions, false);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const hideBubbleActions of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ hideBubbleActions }).hideBubbleActions, false);
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ hideBubbleActions: false });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", hideBubbleActions: false });
    assert.equal(/** @type {any} */ (store["config"]).hideBubbleActions, false);
  });
});

describe("the open layer", () => {
  it("opens the layer by default, on profiles old and new", () => {
    // Default `true` since D186, and meant for every profile that never
    // touched the switch - existing installations included (Michał's call):
    // a model is at its weakest on a single word, and the dictionary's answer
    // stood one press away from a reader who never went looking.
    assert.equal(withDefaults(undefined).showBubbleMore, true);
    assert.equal(withDefaults({ sourceLang: "en" }).showBubbleMore, true);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ showBubbleMore: false }).showBubbleMore, false);
    assert.equal(withDefaults({ showBubbleMore: true }).showBubbleMore, true);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const showBubbleMore of ["false", 0, null, {}]) {
      assert.equal(withDefaults({ showBubbleMore }).showBubbleMore, true);
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ showBubbleMore: false });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", showBubbleMore: false });
    assert.equal(/** @type {any} */ (store["config"]).showBubbleMore, false);
  });
});

describe("the default keep", () => {
  it("keeps what the reader opens, on profiles old and new", () => {
    // The switch arrives with D124, so every profile that predates it has a
    // stored config without the key - and the default has to reach them too:
    // this is the setting that decides whether opening a page files it.
    assert.equal(withDefaults(undefined).keepArticles, true);
    assert.equal(withDefaults({ sourceLang: "en" }).keepArticles, true);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ keepArticles: true }).keepArticles, true);
    // The one that matters: only a stored `false` turns the keeping off, so a
    // switch somebody set must survive every read.
    assert.equal(withDefaults({ keepArticles: false }).keepArticles, false);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const keepArticles of ["false", 0, null, {}]) {
      assert.equal(withDefaults({ keepArticles }).keepArticles, true);
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ keepArticles: false });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", keepArticles: false });
    assert.equal(/** @type {any} */ (store["config"]).keepArticles, false);
  });
});

describe("the reading list's order (D330)", () => {
  it("is 'opened' on profiles old and new - whatever was opened or added last stands first", () => {
    assert.equal(DEFAULTS.librarySort, "opened");
    assert.equal(withDefaults(undefined).librarySort, "opened");
    assert.equal(withDefaults({ sourceLang: "en" }).librarySort, "opened");
  });

  it("keeps every order the list knows, and no other", () => {
    assert.deepEqual(LIBRARY_SORTS, ["opened", "started", "added", "added-oldest", "title", "shortest", "longest"]);
    for (const librarySort of LIBRARY_SORTS) {
      assert.equal(withDefaults({ librarySort }).librarySort, librarySort);
      assert.ok(isLibrarySort(librarySort));
    }
    // A name from a newer version, a hand-edited file: the default.
    for (const librarySort of ["by-colour", "", "OPENED", 3, null, ["title"]]) {
      assert.equal(withDefaults({ librarySort }).librarySort, "opened");
      assert.ok(!isLibrarySort(librarySort));
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ librarySort: "title" });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", librarySort: "title" });
    assert.equal(/** @type {any} */ (store["config"]).librarySort, "title");
  });
});

describe("the bubble scale", () => {
  it("answers 100% for profiles old and new", () => {
    assert.equal(withDefaults(undefined).bubbleScale, 100);
    assert.equal(withDefaults({ sourceLang: "en" }).bubbleScale, 100);
  });

  it("keeps a stored percent and clamps one from outside the scale", () => {
    assert.equal(withDefaults({ bubbleScale: 150 }).bubbleScale, 150);
    assert.equal(withDefaults({ bubbleScale: BUBBLE_SCALE.min }).bubbleScale, BUBBLE_SCALE.min);
    assert.equal(withDefaults({ bubbleScale: BUBBLE_SCALE.max }).bubbleScale, BUBBLE_SCALE.max);
    // Clamped rather than dropped: an out-of-range number still says what
    // somebody wanted - as much of it as this scale has. A factor stored by
    // hand lands on the floor the same way: the scale is percent by contract.
    assert.equal(withDefaults({ bubbleScale: 10 }).bubbleScale, BUBBLE_SCALE.min);
    assert.equal(withDefaults({ bubbleScale: 999 }).bubbleScale, BUBBLE_SCALE.max);
    assert.equal(withDefaults({ bubbleScale: 1.25 }).bubbleScale, BUBBLE_SCALE.min);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const bubbleScale of ["150", null, {}, Number.NaN]) {
      assert.equal(withDefaults({ bubbleScale }).bubbleScale, 100);
    }
  });

  it("writes the percent through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ bubbleScale: 130 });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", bubbleScale: 130 });
    assert.equal(/** @type {any} */ (store["config"]).bubbleScale, 130);
  });
});

describe("the reading pace", () => {
  it("answers the pace every estimate was made at before the field, for profiles old and new", () => {
    assert.equal(withDefaults(undefined).readingPace, 200);
    assert.equal(withDefaults({ sourceLang: "en" }).readingPace, 200);
    assert.equal(DEFAULTS.readingPace, WORDS_PER_MINUTE);
  });

  it("keeps a typed pace and clamps one from outside the scale", () => {
    assert.equal(withDefaults({ readingPace: 135 }).readingPace, 135);
    assert.equal(withDefaults({ readingPace: READING_PACE.min }).readingPace, READING_PACE.min);
    assert.equal(withDefaults({ readingPace: READING_PACE.max }).readingPace, READING_PACE.max);
    // Clamped rather than dropped, as every scale here: a typed 1000 is
    // "as fast as the scale goes", not a reason to forget the number.
    assert.equal(withDefaults({ readingPace: 10 }).readingPace, READING_PACE.min);
    assert.equal(withDefaults({ readingPace: 1000 }).readingPace, READING_PACE.max);
    // A typed fraction is a whole number's worth of it.
    assert.equal(withDefaults({ readingPace: 149.6 }).readingPace, 150);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const readingPace of ["150", null, {}, Number.NaN]) {
      assert.equal(withDefaults({ readingPace }).readingPace, 200);
    }
  });

  it("writes the pace through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ readingPace: 140 });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", readingPace: 140 });
    assert.equal(/** @type {any} */ (store["config"]).readingPace, 140);
  });
});

describe("the voice's speed", () => {
  it("answers the voice's own speed for profiles old and new", () => {
    assert.equal(withDefaults(undefined).ttsRate, 100);
    assert.equal(withDefaults({ sourceLang: "en" }).ttsRate, 100);
  });

  it("keeps a stored percent and clamps one from outside the scale", () => {
    assert.equal(withDefaults({ ttsRate: 70 }).ttsRate, 70);
    assert.equal(withDefaults({ ttsRate: TTS_RATE.min }).ttsRate, TTS_RATE.min);
    assert.equal(withDefaults({ ttsRate: TTS_RATE.max }).ttsRate, TTS_RATE.max);
    assert.equal(withDefaults({ ttsRate: 5 }).ttsRate, TTS_RATE.min);
    assert.equal(withDefaults({ ttsRate: 900 }).ttsRate, TTS_RATE.max);
    // The percent is the contract, so an engine factor stored by hand reads
    // as far too slow rather than as itself - and lands on the floor.
    assert.equal(withDefaults({ ttsRate: 1.5 }).ttsRate, TTS_RATE.min);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const ttsRate of ["150", null, {}, Number.NaN]) {
      assert.equal(withDefaults({ ttsRate }).ttsRate, 100);
    }
  });

  it("writes the percent through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ ttsRate: 80 });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "de", targetLang: "en", ttsRate: 80 });
    assert.equal(/** @type {any} */ (store["config"]).ttsRate, 80);
  });
});

describe("the reading voices", () => {
  it("answers an empty map for a profile that predates it", () => {
    assert.deepEqual(withDefaults(undefined).ttsVoices, {});
    assert.deepEqual(withDefaults({ sourceLang: "en" }).ttsVoices, {});
  });

  it("keeps a choice per language", () => {
    assert.deepEqual(withDefaults({ ttsVoices: { en: "urn:alice", pl: "urn:zosia" } }).ttsVoices, {
      en: "urn:alice",
      pl: "urn:zosia",
    });
  });

  it("keeps the entries that map a language to a voice and drops the rest", () => {
    // Losing the whole map over one broken entry would silence a choice made
    // for every other language.
    assert.deepEqual(
      withDefaults({ ttsVoices: { en: "urn:alice", de: 7, fr: "", "": "urn:nobody" } }).ttsVoices,
      { en: "urn:alice" },
    );
  });

  it("treats a map that is not one as empty", () => {
    for (const ttsVoices of ["urn:alice", 7, null, ["urn:alice"]]) {
      assert.deepEqual(withDefaults({ ttsVoices }).ttsVoices, {});
    }
  });

  it("does not hand out a map shared with the defaults", () => {
    const result = withDefaults({});
    result.ttsVoices["en"] = "urn:alice";
    assert.deepEqual(DEFAULTS.ttsVoices, {});
    assert.deepEqual(withDefaults({}).ttsVoices, {});
  });

  it("replaces the whole map on write, so choosing the default removes an entry", async () => {
    const store = installFakeBrowser();
    await writeConfig({ ttsVoices: { en: "urn:alice", de: "urn:karl" } });
    const written = await writeConfig({ ttsVoices: { de: "urn:karl" } });

    // A per-key merge could only ever add - the settings page holds the full
    // map, and what it writes is the whole of what is chosen.
    assert.deepEqual(written.ttsVoices, { de: "urn:karl" });
    assert.deepEqual(/** @type {any} */ (store["config"]).ttsVoices, { de: "urn:karl" });
  });
});

describe("the published platform", () => {
  it("reads the os back and answers unknown for anything else", () => {
    assert.equal(osFrom({ os: "android" }), "android");
    assert.equal(osFrom({ os: "mac" }), "mac");
    // A fresh install's first page can be faster than `onInstalled` - the key
    // simply is not there yet, and unknown has to read as the desktop default.
    for (const stored of [undefined, null, {}, { os: 7 }, "android", 7]) {
      assert.equal(osFrom(stored), "");
    }
  });

  it("publishes what the platform says, where content scripts can read it", async () => {
    const store = installFakeBrowser({}, { os: "android" });
    await publishPlatform();
    assert.deepEqual(store["platform"], { os: "android" });
    assert.equal(osFrom(store["platform"]), "android");
  });

  it("answers unknown where the platform cannot be asked", async () => {
    // A context without `getPlatformInfo` - the call throws, the answer is the
    // desktop default rather than the exception.
    installFakeBrowser();
    assert.equal(await platformOs(), "");
  });
});

describe("the reader's appearance", () => {
  it("answers the defaults for a profile that predates it", () => {
    // The one real migration: a config stored before this existed has no
    // `reader` key at all, and the day it is read has to be uneventful.
    assert.deepEqual(withDefaults({ sourceLang: "en", targetLang: "pl" }).reader, READER_DEFAULTS);
  });

  it("keeps a theme and a font it knows", () => {
    for (const theme of ["auto", "light", "sepia", "dark", "eink"]) {
      assert.equal(withDefaults({ reader: { theme } }).reader.theme, theme);
    }
    assert.equal(withDefaults({ reader: { font: "sans" } }).reader.font, "sans");
  });

  it("falls back for a theme or font it does not know", () => {
    assert.equal(withDefaults({ reader: { theme: "solarized" } }).reader.theme, "auto");
    assert.equal(withDefaults({ reader: { font: 7 } }).reader.font, "serif");
    assert.deepEqual(withDefaults({ reader: "large" }).reader, READER_DEFAULTS);
  });

  it("keeps a layout it knows, and reads everything else as nobody having chosen (D279)", () => {
    // The paged layout (D233) is a name with a rule under it. A profile from
    // before the field, or with a name from a future version, has chosen
    // nothing - a state of its own, the way the touch gesture's is.
    assert.equal(withDefaults({ reader: { layout: "paged" } }).reader.layout, "paged");
    assert.equal(withDefaults({ reader: { layout: "scroll" } }).reader.layout, "scroll");
    assert.equal(withDefaults({ reader: { layout: "columns" } }).reader.layout, null);
    assert.equal(withDefaults({ reader: {} }).reader.layout, null);
    assert.equal(READER_DEFAULTS.layout, null);
  });

  it("reads by pages while nobody has chosen, and keeps a choice either way (D279)", () => {
    assert.equal(DEFAULT_LAYOUT, "paged");
    assert.equal(effectiveLayout({ layout: null }), "paged");
    assert.equal(effectiveLayout({ layout: "scroll" }), "scroll");
    assert.equal(effectiveLayout({ layout: "paged" }), "paged");
  });

  it("writes nobody's choice back as nobody's choice, so a later default still reaches the profile (D279)", () => {
    // Every write stores the whole config. A default written out as a name
    // would be frozen into the profile at its first write - which is what
    // made the flip to pages a decision that could only be taken once.
    const stored = withDefaults(withDefaults({ reader: { theme: "dark" } }));
    assert.equal(stored.reader.layout, null);
    assert.equal(JSON.parse(JSON.stringify(stored)).reader.layout, null);
    assert.equal(withDefaults(JSON.parse(JSON.stringify(stored))).reader.layout, null);
  });

  it("hides the page count at the foot only on a stored false (D238, D249)", () => {
    // On by default since D249: a text read by pages says which page it is
    // on. A profile from before the field - and one that never touched the
    // switch - gets the count, which is what a default flip means.
    assert.equal(READER_DEFAULTS.pageNumber, true);
    assert.equal(withDefaults({ reader: { pageNumber: false } }).reader.pageNumber, false);
    assert.equal(withDefaults({ reader: { pageNumber: "no" } }).reader.pageNumber, true);
    assert.equal(withDefaults({ reader: { pageNumber: 0 } }).reader.pageNumber, true);
    assert.equal(withDefaults({ reader: {} }).reader.pageNumber, true);
  });

  it("keeps a touch gesture it knows and leaves the width deciding for the rest (D250)", () => {
    assert.equal(READER_DEFAULTS.touchTurn, null);
    for (const touchTurn of ["zones", "swipe", "off"]) {
      assert.equal(withDefaults({ reader: { touchTurn } }).reader.touchTurn, touchTurn);
      assert.ok(isTouchTurn(touchTurn));
    }
    // Not a name is nobody having chosen, which is a state of its own: it is
    // what lets the window's width keep deciding.
    assert.equal(withDefaults({ reader: { touchTurn: "tilt" } }).reader.touchTurn, null);
    assert.equal(withDefaults({ reader: { touchTurn: true } }).reader.touchTurn, null);
    assert.equal(withDefaults({ reader: {} }).reader.touchTurn, null);
    assert.equal(isTouchTurn(null), false);
  });

  it("slides on a phone and taps thirds on everything wider (D250)", () => {
    assert.equal(effectiveTouchTurn({ touchTurn: null }, TOUCH_TURN_WIDE - 1), "swipe");
    assert.equal(effectiveTouchTurn({ touchTurn: null }, TOUCH_TURN_WIDE), "zones");
    // The devices, and the sentence the line stands for: a phone slides -
    // slim bezels, a thumb on the glass - and an e-ink reader, a tablet and
    // a desktop window tap, because the hand there holds a frame, not the
    // page (Michał's call, 2026-09-18).
    assert.equal(effectiveTouchTurn({ touchTurn: null }, 360), "swipe");
    assert.equal(effectiveTouchTurn({ touchTurn: null }, 722), "zones");
    assert.equal(effectiveTouchTurn({ touchTurn: null }, 834), "zones");
    assert.equal(effectiveTouchTurn({ touchTurn: null }, 1200), "zones");
    // A stored choice wins at every width, off included.
    for (const width of [360, 1200]) {
      assert.equal(effectiveTouchTurn({ touchTurn: "zones" }, width), "zones");
      assert.equal(effectiveTouchTurn({ touchTurn: "swipe" }, width), "swipe");
      assert.equal(effectiveTouchTurn({ touchTurn: "off" }, width), "off");
    }
  });

  it("signals a turn unless a stored name says otherwise (D251)", () => {
    // Three values since Michał's call (2026-09-19), with the smooth scroll
    // the default: the flash is for an e-ink panel, and no theme is allowed
    // to guess that somebody is holding one.
    assert.equal(READER_DEFAULTS.turnEffect, "smooth");
    assert.equal(withDefaults({ reader: { turnEffect: "off" } }).reader.turnEffect, "off");
    assert.equal(withDefaults({ reader: { turnEffect: "flash" } }).reader.turnEffect, "flash");
    // "auto" is what profiles written before that round carry, and it means
    // nothing now: the guard drops it and the default answers instead - the
    // flip reaches existing profiles on purpose, with a sentence in the
    // release note rather than a migration.
    assert.equal(withDefaults({ reader: { turnEffect: "auto" } }).reader.turnEffect, "smooth");
    assert.equal(withDefaults({ reader: { turnEffect: "curl" } }).reader.turnEffect, "smooth");
    assert.equal(withDefaults({ reader: { turnEffect: false } }).reader.turnEffect, "smooth");
    assert.equal(withDefaults({ reader: {} }).reader.turnEffect, "smooth");
    assert.ok(isTurnEffect("smooth") && isTurnEffect("flash") && isTurnEffect("off"));
    assert.equal(isTurnEffect("auto"), false);
  });

  it("clamps a size or a width out of range instead of forgetting it", () => {
    // A value from a future version with a wider scale said what somebody
    // wanted; the default would not.
    assert.equal(withDefaults({ reader: { fontSize: 200 } }).reader.fontSize, SIZE.max);
    assert.equal(withDefaults({ reader: { fontSize: 2 } }).reader.fontSize, SIZE.min);
    assert.equal(withDefaults({ reader: { measure: 900 } }).reader.measure, MEASURE.max);
    assert.equal(withDefaults({ reader: { measure: 1 } }).reader.measure, MEASURE.min);
  });

  it("takes the default for a size that is not a number", () => {
    for (const fontSize of ["18", null, NaN, Infinity, {}]) {
      assert.equal(withDefaults({ reader: { fontSize } }).reader.fontSize, READER_DEFAULTS.fontSize);
    }
  });

  it("rounds a fractional size, because the buttons only ever produce whole ones", () => {
    assert.equal(withDefaults({ reader: { fontSize: 18.6 } }).reader.fontSize, 19);
  });

  it("drops reader keys it does not know", () => {
    const result = withDefaults({ reader: { theme: "dark", letterSpacing: 3 } });
    assert.deepEqual(Object.keys(result.reader).sort(), Object.keys(READER_DEFAULTS).sort());
  });

  it("reads a profile from before the typography rows as the article it always had (D225)", () => {
    // Each default is the article as it was drawn before the row existed,
    // so a stored config without the keys - every profile that predates
    // them - changes nothing on the day it is read.
    const reader = withDefaults({ reader: { theme: "dark", fontSize: 22 } }).reader;
    assert.equal(reader.lineHeight, "normal");
    assert.equal(reader.align, "left");
    assert.equal(reader.hyphens, "none");
    assert.equal(reader.paragraphs, "spaced");
  });

  it("keeps a typography name it knows, in every value of every row", () => {
    const reader = (/** @type {object} */ value) => withDefaults({ reader: value }).reader;
    for (const lineHeight of ["tight", "normal", "loose"]) {
      assert.equal(reader({ lineHeight }).lineHeight, lineHeight);
    }
    for (const align of ["left", "justify"]) assert.equal(reader({ align }).align, align);
    for (const hyphens of ["none", "auto"]) assert.equal(reader({ hyphens }).hyphens, hyphens);
    for (const paragraphs of ["spaced", "indented", "both"]) {
      assert.equal(reader({ paragraphs }).paragraphs, paragraphs);
    }
  });

  it("heals a typography name it does not know to the default", () => {
    // A name the stylesheet has no rule under would dress nothing, and a
    // measurement stored by hand is not a name at all: the rows are names.
    const reader = (/** @type {object} */ value) => withDefaults({ reader: value }).reader;
    for (const lineHeight of ["double", 1.9, true, null, {}]) {
      assert.equal(reader({ lineHeight }).lineHeight, "normal");
    }
    for (const align of ["center", "start", "right", 7, null]) assert.equal(reader({ align }).align, "left");
    for (const hyphens of ["manual", true, "on", 1, null]) assert.equal(reader({ hyphens }).hyphens, "none");
    for (const paragraphs of ["book", "indent", false, null]) {
      assert.equal(reader({ paragraphs }).paragraphs, "spaced");
    }
  });

  it("changes one typography row without resetting another", async () => {
    const store = installFakeBrowser();
    await writeConfig({ reader: { hyphens: "auto" } });
    const written = await writeConfig({ reader: { align: "justify" } });

    assert.deepEqual(written.reader, { ...READER_DEFAULTS, hyphens: "auto", align: "justify" });
    assert.deepEqual(
      /** @type {any} */ (store["config"]).reader,
      { ...READER_DEFAULTS, hyphens: "auto", align: "justify" },
    );
  });

  it("shows a profile from before the Pictures row its pictures as it always did (D318), as nobody's choice (D321)", () => {
    // No key is nobody having chosen - a state of its own, like the
    // layout's - and what stands in the text then is the picture as it has
    // always been drawn.
    assert.equal(READER_DEFAULTS.pictures, null);
    assert.equal(DEFAULT_PICTURES, "large");
    for (const stored of [undefined, { reader: { theme: "dark", fontSize: 22 } }]) {
      const { reader } = withDefaults(stored);
      assert.equal(reader.pictures, null);
      assert.equal(effectivePictures(reader), "large");
    }
  });

  it("keeps a choice about pictures, and reads a name it does not know as nobody having chosen", () => {
    const reader = (/** @type {object} */ value) => withDefaults({ reader: value }).reader;
    for (const pictures of /** @type {const} */ (["large", "small", "hidden"])) {
      assert.ok(isPictures(pictures));
      assert.equal(reader({ pictures }).pictures, pictures);
      // A chosen "large" is a choice: it stays what was chosen.
      assert.equal(effectivePictures({ pictures }), pictures);
    }
    // A name the stylesheet has no rule under would dress nothing.
    for (const pictures of ["whole", "none", "thumbnails", 0.25, true, null, {}]) {
      assert.ok(!isPictures(pictures));
      assert.equal(reader({ pictures }).pictures, null);
      assert.equal(effectivePictures(reader({ pictures })), "large");
    }
  });

  it("writes nobody's choice about pictures back as nobody's choice, so the word about them stays owed (D321)", async () => {
    // Every write stores the whole config: a default written out as a name
    // would answer, at the first write of anything, a question nobody was
    // asked.
    const stored = withDefaults(withDefaults({ reader: { theme: "dark" } }));
    assert.equal(stored.reader.pictures, null);
    assert.equal(withDefaults(JSON.parse(JSON.stringify(stored))).reader.pictures, null);

    const store = installFakeBrowser();
    const written = await writeConfig({ reader: { fontSize: 20 } });
    assert.equal(written.reader.pictures, null);
    assert.equal(/** @type {any} */ (store["config"]).reader.pictures, null);
    // The answer a close gives is a name, and it stays.
    await writeConfig({ reader: { pictures: effectivePictures(written.reader) } });
    const after = await writeConfig({ reader: { fontSize: 21 } });
    assert.equal(after.reader.pictures, "large");
  });

  it("changes how pictures stand without resetting another row", async () => {
    const store = installFakeBrowser();
    await writeConfig({ reader: { layout: "paged" } });
    const written = await writeConfig({ reader: { pictures: "small" } });

    assert.deepEqual(written.reader, { ...READER_DEFAULTS, layout: "paged", pictures: "small" });
    assert.deepEqual(/** @type {any} */ (store["config"]).reader, { ...READER_DEFAULTS, layout: "paged", pictures: "small" });
  });

  it("keeps links plain on profiles old and new", () => {
    // The switch shipped after 0.2.22, so a stored config without the key is
    // every existing profile - and the reading-first default has to reach them.
    assert.equal(withDefaults(undefined).reader.links, "plain");
    assert.equal(withDefaults({ reader: { theme: "dark" } }).reader.links, "plain");
  });

  it("keeps a choice about links, in both directions", () => {
    assert.equal(withDefaults({ reader: { links: "active" } }).reader.links, "active");
    assert.equal(withDefaults({ reader: { links: "plain" } }).reader.links, "plain");
  });

  it("treats a hand-edited links value it does not know as the default", () => {
    for (const links of ["on", "off", true, false, 7, null, {}]) {
      assert.equal(withDefaults({ reader: { links } }).reader.links, "plain");
    }
  });

  it("switches links without resetting the rest of the appearance", async () => {
    const store = installFakeBrowser();
    await writeConfig({ reader: { fontSize: 22 } });
    const written = await writeConfig({ reader: { links: "active" } });

    assert.deepEqual(written.reader, { ...READER_DEFAULTS, fontSize: 22, links: "active" });
    assert.deepEqual(
      /** @type {any} */ (store["config"]).reader,
      { ...READER_DEFAULTS, fontSize: 22, links: "active" },
    );
  });
});

describe("the reading list's copy", () => {
  it("answers null for a profile that has never chosen", () => {
    assert.equal(withDefaults(undefined).libraryCopy, null);
    assert.equal(withDefaults({ keepArticles: false }).libraryCopy, null);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ libraryCopy: true }).libraryCopy, true);
    assert.equal(withDefaults({ libraryCopy: false }).libraryCopy, false);
  });

  it("treats a hand-edited value of the wrong type as no choice", () => {
    for (const libraryCopy of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ libraryCopy }).libraryCopy, null);
    }
  });

  it("is on unasked, everywhere", () => {
    // D146: the copy began as a choice outside iOS and iPadOS (Safari's
    // tracking prevention deletes the extension's IndexedDB after thirty
    // days without a visit to its pages; no other browser deletes it on its
    // own). But one database is one set of files, and a damaged profile, a
    // cleaning tool or a hand in the developer tools takes it on any
    // platform - Michał's own test emptied it and found nothing to come
    // back from. The default no longer asks the platform at all.
    assert.equal(effectiveLibraryCopy({ libraryCopy: null }), true);
    // A choice outlives the default in both directions.
    assert.equal(effectiveLibraryCopy({ libraryCopy: false }), false);
    assert.equal(effectiveLibraryCopy({ libraryCopy: true }), true);
  });
});

describe("custom CSS", () => {
  it("is empty for profiles old and new", () => {
    assert.equal(withDefaults(undefined).customCss, "");
    assert.equal(withDefaults({ sourceLang: "en" }).customCss, "");
  });

  it("keeps the text as typed, line breaks and all - the screen runs where it is applied", () => {
    const typed = ".entry-label { color: darkorange; }\n\n.entry + .entry {\n\tmargin-top: 1.5em;\n}";
    assert.equal(withDefaults({ customCss: typed }).customCss, typed);
  });

  it("treats a hand-edited value of the wrong type as none", () => {
    for (const customCss of [null, 12, {}, ["a"], true]) {
      assert.equal(withDefaults({ customCss }).customCss, "");
    }
  });

  it("writes the text through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "de", targetLang: "en" } });
    const written = await writeConfig({ customCss: ".bubble { border-width: 2px; }" });

    assert.deepEqual(written, {
      ...DEFAULTS,
      sourceLang: "de",
      targetLang: "en",
      customCss: ".bubble { border-width: 2px; }",
    });
    assert.equal(/** @type {any} */ (store["config"]).customCss, ".bubble { border-width: 2px; }");
  });
});

describe("the other forms of saved words", () => {
  it("is off by default, on profiles old and new (D208)", () => {
    // An underline over a word nobody saved is the wrong direction to fall
    // in: the README's "matching is literal" holds until somebody turns
    // this on.
    assert.equal(withDefaults(undefined).underlineForms, false);
    assert.equal(withDefaults({ sourceLang: "en" }).underlineForms, false);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ underlineForms: true }).underlineForms, true);
    assert.equal(withDefaults({ underlineForms: false }).underlineForms, false);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const underlineForms of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ underlineForms }).underlineForms, false);
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "en", targetLang: "pl" } });
    const written = await writeConfig({ underlineForms: true });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "en", targetLang: "pl", underlineForms: true });
    assert.equal(/** @type {any} */ (store["config"]).underlineForms, true);
  });
});

describe("the sentence kept with a phrase", () => {
  it("is off by default, on profiles old and new (D210)", () => {
    // A sentence is a piece of the page kept for good: the reader asks for
    // that, a default does not - and a profile from before the field has
    // not asked.
    assert.equal(withDefaults(undefined).saveSentence, false);
    assert.equal(withDefaults({ sourceLang: "en", targetLang: "pl" }).saveSentence, false);
  });

  it("keeps a choice somebody made, in both directions", () => {
    assert.equal(withDefaults({ saveSentence: true }).saveSentence, true);
    assert.equal(withDefaults({ saveSentence: false }).saveSentence, false);
  });

  it("treats a hand-edited value of the wrong type as the default", () => {
    for (const saveSentence of ["true", 1, null, {}]) {
      assert.equal(withDefaults({ saveSentence }).saveSentence, false);
    }
  });

  it("writes the choice through writeConfig without touching the rest", async () => {
    const store = installFakeBrowser({ config: { sourceLang: "en", targetLang: "pl" } });
    const written = await writeConfig({ saveSentence: true });

    assert.deepEqual(written, { ...DEFAULTS, sourceLang: "en", targetLang: "pl", saveSentence: true });
    assert.equal(/** @type {any} */ (store["config"]).saveSentence, true);
  });
});

describe("a page before a pair is chosen (D325)", () => {
  it("is promised in the user guide", async () => {
    const { readFile } = await import("node:fs/promises");
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(
      guide,
      /Until a language pair is chosen, selecting text on a web page shows a bubble with two buttons: one opens the page in the reader, the other opens the offline reading list\. The bubble says nothing about models or dictionaries/,
    );
    assert.match(guide, /The first model or the first dictionary you install chooses the pair, and from then on web pages show the translation bubble and the underlines/);
  });
});
