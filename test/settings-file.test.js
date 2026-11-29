import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULTS, withDefaults } from "../src/lib/config.js";
import { SETTINGS_ENTRY, fromSettingsFile, restoresSettingsUnasked, toSettingsFile } from "../src/lib/store/settings-file.js";

/**
 * The settings inside the backup of everything (D213): written as they
 * stand, read back as a patch that moves only what the file holds, every
 * value through the gate every stored value passes.
 */

describe("toSettingsFile and fromSettingsFile", () => {
  it("survive a roundtrip: every key comes back as the patch that restores it", () => {
    const config = withDefaults({
      ...DEFAULTS,
      sourceLang: "en",
      targetLang: "pl",
      reader: { ...DEFAULTS.reader, theme: "sepia", fontSize: 21 },
      disabledHosts: ["example.com"],
      ttsVoices: { en: "com.apple.voice.Daniel" },
      ttsRate: 120,
      customCss: ".bubble { color: red }",
      saveSentence: true,
    });
    const text = toSettingsFile(config);
    assert.match(text, /"format": "reread-settings"/);
    // Every key but the device's name, which is the next test's.
    const { deviceName: _stays, ...travels } = config;
    assert.deepEqual(fromSettingsFile(text), travels);
    assert.equal(SETTINGS_ENTRY, "settings.json");
  });

  it("leaves the device's name with the device, in both directions (D310)", () => {
    // Written: the file of a device named "mac" does not say so - restored
    // on an e-reader it would name the e-reader after the desktop, and the
    // next backup written there would carry the wrong name.
    const text = toSettingsFile(withDefaults({ ...DEFAULTS, deviceName: "mac", ttsRate: 120 }));
    assert.doesNotMatch(text, /deviceName|"mac"/);
    assert.deepEqual(fromSettingsFile(text)?.ttsRate, 120);
    // Read: a file that names a device anyway - written by hand - does not
    // rename this one.
    const patch = fromSettingsFile(JSON.stringify({ format: "reread-settings", version: 1, settings: { deviceName: "mac", ttsRate: 150 } }));
    assert.deepEqual(patch, { ttsRate: 150 });
  });

  it("is promised in the user guide and in the privacy note (D310)", async () => {
    const { readFile } = await import("node:fs/promises");
    const guide = await readFile(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    assert.match(guide, /It is the one setting a backup does not carry: importing a backup with \*\*Restore the settings too\*\* ticked does not change this device's name\./);
    assert.match(guide, /That box starts ticked only when this device holds no articles, books, phrases or highlights yet/);
    const privacy = await readFile(new URL("../PRIVACY.md", import.meta.url), "utf8");
    assert.match(privacy, /is the one setting a backup does not carry/);
  });

  it("moves only the keys the file holds - an older file restores what it knew", () => {
    const patch = fromSettingsFile(JSON.stringify({ format: "reread-settings", version: 1, settings: { ttsRate: 150, reader: { theme: "dark" } } }));
    assert.deepEqual(patch, { ttsRate: 150, reader: { theme: "dark" } });
  });

  it("heals every value the way the settings page would, and drops what it does not know", () => {
    const patch = fromSettingsFile(
      JSON.stringify({
        format: "reread-settings",
        settings: {
          ttsRate: 9000,
          reader: { theme: "neon", fontSize: 21, width: 3 },
          customCss: 7,
          translationOff: "yes",
          platform: "android",
          nonsense: true,
        },
      }),
    );
    assert.deepEqual(patch, {
      ttsRate: 200,
      reader: { theme: "auto", fontSize: 21 },
      customCss: "",
      translationOff: false,
    });
  });

  it("carries the pair only whole", () => {
    assert.deepEqual(fromSettingsFile(JSON.stringify({ format: "reread-settings", settings: { sourceLang: "en" } })), {});
    assert.deepEqual(fromSettingsFile(JSON.stringify({ format: "reread-settings", settings: { sourceLang: "en", targetLang: "pl" } })), {
      sourceLang: "en",
      targetLang: "pl",
    });
  });

  it("is null for a text that is not this file", () => {
    for (const text of ["not json", "[]", JSON.stringify({ format: "reread-articles", settings: {} }), JSON.stringify({ format: "reread-settings" })]) {
      assert.equal(fromSettingsFile(text), null, text);
    }
  });
});

describe("where the box that restores the settings starts (D310)", () => {
  const empty = { phrases: 0, articles: 0, books: 0, highlights: 0 };

  it("is ticked over a device that holds nothing - a fresh install takes the file's settings", () => {
    assert.equal(restoresSettingsUnasked(empty), true);
  });

  it("is left unticked as soon as the device holds anything of its own", () => {
    // Each part alone is enough: a device with one book has been set up to
    // read on, and a backup from another device must not redress it unasked.
    for (const part of /** @type {(keyof typeof empty)[]} */ (["phrases", "articles", "books", "highlights"])) {
      assert.equal(restoresSettingsUnasked({ ...empty, [part]: 1 }), false, `a device with ${part} had its settings replaced unasked`);
    }
  });
});
