import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { DEFAULTS, withDefaults } from "../src/lib/config.js";
import { bodyOf } from "./openings.js";

/**
 * The word about syncing through the reader's own cloud (D381): said once,
 * over the reading list, to a profile that had re/read before its devices
 * could be synced. `cloudWordSaid` says whether it is owed. The rule of when
 * it is said is run here, cut out of the page by name and handed a page of
 * its own; the wiring around it is read off the source, in the manner of
 * `reader-list-word.test.js`.
 */

const ROOT = new URL("../", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

const LOCALES = ["en", "pl", "de", "fr", "es", "uk"];
const reader = await source("src/reader/reader.js");

/**
 * A page with a notice and nothing else, and the functions of the word.
 *
 * @param {{ adopted?: boolean, said?: boolean, here?: boolean | null, view?: string, documents?: number, standing?: string | null, spoken?: boolean }} [how]
 */
function page(how = undefined) {
  const { adopted = true, said = false, here = false, view = "list", documents = 1, standing = null, spoken = false } = how ?? {};
  const names = ["offerCloudWord", "cloudKnown", "answerCloudWord"];
  const code = names.map((name) => `${name === "answerCloudWord" ? "async " : ""}function ${name}(${name === "cloudKnown" ? "connected" : ""}) ${bodyOf(reader, name)}`).join("\n");
  const attributes = new Map([["data-label", "old"], ["data-title", "old"]]);
  const notice = { hidden: standing === null };
  const noticeText = { textContent: standing === null ? "" : "something went wrong" };
  const noticeAct = {
    hidden: true,
    textContent: "",
    style: { removeProperty: () => undefined },
    /** @param {string} name */
    removeAttribute: (name) => attributes.delete(name),
    /** @param {string} name @param {string} value */
    setAttribute: (name, value) => attributes.set(name, value),
  };
  /** @type {unknown[]} */
  const written = [];
  const made = new Function(
    "notice", "noticeText", "noticeAct", "document", "t", "writeConfig", "from",
    `let { settings, settingsAdopted, cloudHere, listDocuments, listWordSaid, noticeOffer } = from;
     const offerMarkRemoval = () => { noticeAct.hidden = true; };
     const hideNotice = () => { notice.hidden = true; noticeOffer = null; };
     const adoptConfig = (config) => { settings = config; offerCloudWord(); };
     ${code}
     return { offerCloudWord, cloudKnown, answerCloudWord, hideNotice, now: () => ({ noticeOffer, listWordSaid, settings }) };`,
  )(
    notice, noticeText, noticeAct,
    { body: { dataset: { view } } },
    /** @param {string} key */ (key) => key,
    /** @param {unknown} patch */ async (patch) => {
      written.push(patch);
      return { cloudWordSaid: true };
    },
    { settings: { cloudWordSaid: said }, settingsAdopted: adopted, cloudHere: here, listDocuments: documents, listWordSaid: spoken, noticeOffer: standing },
  );
  return { ...made, notice, noticeText, noticeAct, attributes, written };
}

describe("the word about syncing (D381) - the setting", () => {
  it("is owed by default, by a profile from before the field, and by anything but `true`", () => {
    assert.equal(DEFAULTS.cloudWordSaid, false);
    assert.equal(withDefaults({ sourceLang: "en", libraryWordSaid: true }).cloudWordSaid, false);
    for (const cloudWordSaid of ["true", 1, null, {}, []]) assert.equal(withDefaults({ cloudWordSaid }).cloudWordSaid, false);
    assert.equal(withDefaults({ cloudWordSaid: true }).cloudWordSaid, true);
  });

  it("is answered for at install, and by connecting a cloud", async () => {
    const background = await source("src/background/index.js");
    assert.match(background, /if \(details\?\.reason === "install"\) \{\s*void writeConfig\(\{ libraryWordSaid: true, cloudWordSaid: true \}\)/);
    assert.equal(background.split("cloudWordSaid").length - 1, 1, "an update answers for it too");
    assert.match(await source("src/options/cloud-copy.js"), /await writeConfig\(\{ deviceName, cloudWordSaid: true \}\);\s*if \(stop\.aborted\) return;\s*await keepConnection\(/);
  });
});

describe("the word about syncing (D381) - when it is said", () => {
  it("is said over a list with a document, on a device with no connection, with its button", () => {
    const told = page();
    told.offerCloudWord();
    assert.equal(told.notice.hidden, false);
    assert.equal(told.noticeText.textContent, "reader_cloud_notice");
    assert.equal(told.noticeAct.hidden, false);
    assert.equal(told.noticeAct.textContent, "options_cloud_setup");
    assert.deepEqual([...told.attributes], [["aria-label", "options_cloud_setup"]], "the button still wears another act's marks");
    assert.equal(told.now().noticeOffer, "cloud");
  });

  it("is not said before the settings are in, after its answer, elsewhere, over nothing, or twice a visit", () => {
    for (const how of [{ adopted: false }, { said: true }, { view: "doc" }, { view: "marks" }, { view: "cloud" }, { documents: 0 }, { spoken: true }]) {
      const quiet = page(how);
      quiet.offerCloudWord();
      assert.equal(quiet.notice.hidden, true, JSON.stringify(how));
    }
  });

  it("waits until the device is known to have no connection, and a private window never says so", async () => {
    for (const here of [null, true]) {
      const quiet = page({ here });
      quiet.offerCloudWord();
      assert.equal(quiet.notice.hidden, true, String(here));
    }
    const late = page({ here: null });
    late.cloudKnown(false);
    assert.equal(late.notice.hidden, false);
    const refresh = (await source("src/reader/cloud-copy.js")).match(/const refresh = async \(\) => \{[\s\S]*?\n {2}\};/)?.[0] ?? "";
    assert.match(refresh, /const asked = !inPrivateContext\(\);/);
    assert.match(refresh, /paint\(\);\s*if \(asked\) known\(connected\);/);
    assert.match(reader, /armCloudCopy\(\{[^}]*\},\s*offer: offerCloudCopy,\s*known: cloudKnown,\s*came: cloudCame,\s*\}\);/);
  });

  it("never takes the place of another sentence", () => {
    const other = page({ standing: "list" });
    other.offerCloudWord();
    other.cloudKnown(true);
    assert.equal(other.noticeText.textContent, "something went wrong");
    assert.equal(other.notice.hidden, false);
  });

  it("does not come back in the same visit after another sentence took its place", () => {
    const told = page();
    told.offerCloudWord();
    told.hideNotice();
    told.offerCloudWord();
    assert.equal(told.notice.hidden, true);
    assert.deepEqual(told.written, [], "giving way is no answer: the next visit has it again");
  });

  it("is asked for after the word about the list, which goes first, and one of them a visit", () => {
    assert.match(bodyOf(reader, "refreshLibrary"), /offerListWord\(\);\s*(?:\/\/[^\n]*\s*)*offerCloudWord\(\);/);
    assert.match(bodyOf(reader, "adoptConfig"), /else offerListWord\(\);\s*(?:\/\/[^\n]*\s*)*if \(noticeOffer === "cloud" && config\.cloudWordSaid\) hideNotice\(\);\s*else offerCloudWord\(\);/);
    assert.match(bodyOf(reader, "offerListWord"), /listWordSaid = true;/);
    assert.match(bodyOf(reader, "enterView"), /if \(room !== "list"\) listWordSaid = false;/);
  });
});

describe("the word about syncing (D381) - its answers", () => {
  it("leaves when the device is connected in another tab, and with the list", () => {
    const told = page();
    told.offerCloudWord();
    told.cloudKnown(true);
    assert.equal(told.notice.hidden, true);
    assert.match(bodyOf(reader, "enterView"), /if \(\(noticeOffer === "list" \|\| noticeOffer === "cloud"\) && room !== "list"\) hideNotice\(\);/);
  });

  it("is stored by the close, and not said again", async () => {
    assert.match(reader, /else if \(answered === "cloud"\) void answerCloudWord\(\);/);
    const told = page();
    told.offerCloudWord();
    told.hideNotice();
    await told.answerCloudWord();
    assert.deepEqual(told.written, [{ cloudWordSaid: true }]);
    assert.equal(told.notice.hidden, true);
  });

  it("is stored by the button too, which opens the settings where the sync is", async () => {
    assert.match(reader, /if \(noticeOffer === "cloud"\) \{\s*setUpCloud\(\);\s*return;/);
    assert.match(await source("src/options/options.html"), /<h3 id="cloud-copy" data-i18n="cloud_title">/);
  });
});

describe("the word about syncing (D381) - a door that says the same (D383)", () => {
  /** @param {{ said: boolean, offer: string | null }} how */
  const pressed = ({ said, offer }) => {
    /** @type {string[]} */
    const done = [];
    new Function("noticeOffer", "settings", "hideNotice", "answerCloudWord", "openRoom", bodyOf(reader, "setUpCloud").slice(1, -1))(
      offer, { cloudWordSaid: said }, () => done.push("hide"), () => done.push("answer"), (/** @type {string[]} */ ...to) => done.push(to.join("#")),
    );
    return done;
  };

  it("answers for the word as its own button does, and only while it is owed", () => {
    assert.deepEqual(pressed({ said: false, offer: "cloud" }), ["hide", "answer", "settings#cloud-copy"]);
    assert.deepEqual(pressed({ said: false, offer: null }), ["answer", "settings#cloud-copy"]);
    assert.deepEqual(pressed({ said: true, offer: null }), ["settings#cloud-copy"]);
  });

  it("leaves another sentence over the list alone", () => {
    assert.deepEqual(pressed({ said: true, offer: "list" }), ["settings#cloud-copy"]);
  });
});

describe("the word about syncing (D381) - its words", () => {
  /** That what goes there is encrypted: true of a press and of a sending that begins by itself (D406). */
  const SEALED = { en: "encrypted", pl: "Zaszyfrowane", de: "verschlüsselt", fr: "chiffrées", es: "cifrados", uk: "Зашифровані" };
  /** That nothing goes to re/read's authors, as each language says it. */
  const NOT_US = { en: "never goes to us", pl: "My ich nie otrzymujemy", de: "nie an uns", fr: "jamais à nous", es: "nunca nos llegan", uk: "нам вони не надсилаються" };
  const STAYS = { en: "never sent to us", pl: "nigdy nie są wysyłane do nas", de: "nie an uns gesendet", fr: "ne nous sont jamais envoyées", es: "nunca se nos envían", uk: "ніколи не надсилаються нам" };

  for (const locale of /** @type {(keyof typeof SEALED)[]} */ (LOCALES)) {
    it(`fits over the list, and says whose cloud it is, that what goes there is encrypted, and that nothing goes to us (${locale})`, async () => {
      const catalogue = JSON.parse(await source(`src/_locales/${locale}/messages.json`));
      const word = String(catalogue.reader_cloud_notice?.message ?? "");
      assert.ok(word.length > 60 && word.length <= 120, `${word.length} characters`);
      assert.ok(word.includes(SEALED[locale]), word);
      assert.ok(word.includes(NOT_US[locale]), word);
      assert.equal(catalogue.reader_cloud_notice.placeholders, undefined);
      // The settings say the same at more length, in both of their sentences.
      for (const key of ["options_cloud_intro", "options_cloud_intro_dropbox"]) {
        assert.equal(catalogue[key].message.split(STAYS[locale]).length, 2, `${locale}/${key}`);
      }
    });
  }

  it("is promised in the user guide, and so is that nothing goes to us", async () => {
    const guide = await source("docs/GUIDE.md");
    assert.match(guide, /If you used re\/read before it had this sync, a note over the reading list says once that it is there, with a \*\*Set up\*\* button that opens its settings; closing the note, pressing the button or connecting a cloud means it is not shown again\./);
    assert.match(guide, /Your data stays on your device and is never sent to us, the authors of re\/read\./);
    assert.match(await source("README.md"), /only to your own cloud and never to us/);
  });
});
