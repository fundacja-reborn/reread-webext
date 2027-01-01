import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";

import { DROPBOX_APP } from "../src/lib/cloud/dropbox-app.js";
import { codeOfKey, keysOf, looksLikeCode } from "../src/lib/cloud/key.js";
import { newDevice, putState } from "../src/lib/cloud/layout.js";
import { stateEntries } from "../src/lib/cloud/state.js";
import { StorageFault } from "../src/lib/cloud/storage.js";
import { faultSentence } from "../src/lib/cloud/words.js";
import { packed } from "../src/reader/cloud-contents.js";
import { EMPTY, at, click, empty, faults, focused, freshPage, globals, heard, line, page, reading, reload, rows, settings, settle, stored, submit, type } from "./cloud-fake-page.js";
import { NOW } from "./cloud-folder.js";
import { ACCOUNT, dropboxServer, refusal, tagged, withAppKey } from "./dropbox-server.js";

/**
 * The form that connects a device to the reader's Dropbox (D373): what it
 * asks and in what order, the two codes that must not be mixed up, the page
 * of Dropbox's the reader goes to and comes back from, and what is left
 * there when the connection ends. In a package with a key of a Dropbox app;
 * one without it is in `cloud-press.test.js`.
 */

const KEY = new Uint8Array(32).fill(9);
const SERVER = { "cloud-address": "https://dav.example.com/home", "cloud-user": "anna", "cloud-password": "secret", "cloud-device": "mac" };
const PENDING = "reread:dropbox-sign-in";
const DISCONNECTED = "Disconnected. The copy in your cloud was not touched.";
const PARTS = ["cloud-kind", "cloud-webdav", "cloud-dropbox", "cloud-device-row", "cloud-code-row", "cloud-connect", "cloud-browser-asks"];
/** All there is in the form while it asks for the code of the copy (D376). */
const QUESTION = ["cloud-code-row", "cloud-connect"];
const standing = () => PARTS.filter((id) => !at(id).hidden);

withAppKey();
beforeEach(async () => {
  await freshPage();
  // Every test begins with no connection and no form.
  click("cloud-cancel");
  sessionStorage.clear();
  rows.clear();
  delete stored["cloudCopy"];
  delete stored["config"];
  await reload();
});

/**
 * A Dropbox the page's requests reach.
 *
 * @param {Parameters<typeof dropboxServer>[0]} [more]
 */
function dropbox(more = {}) {
  const server = dropboxServer({ how: { made: false, now: NOW }, page: 100, ...more });
  heard.given = true;
  heard.server = (_method, url, init) => server.fetcher(url, init);
  return Object.assign(server, {
    routes: () => server.asked.map(({ route }) => route),
    /** The kinds of tokens asked for, and what was sent for them. */
    grants: () => server.asked.filter(({ route }) => route === "oauth2/token").map(({ init }) => Object.fromEntries(new URLSearchParams(String(init.body)))),
    /** What the reader does on Dropbox's page: allows the connection, and is shown a code. */
    allow(/** @type {string} */ code = "Code-from-Dropbox_1") {
      const link = new URL(at("cloud-dropbox-link").attributes.get("href") ?? "");
      server.tokens.codes.set(code, link.searchParams.get("code_challenge") ?? "");
      return code;
    },
  });
}

/** @param {"dropbox" | "webdav"} kind */
const choose = async (kind) => {
  at(`cloud-kind-${kind}`).dispatchEvent(new Event("change"));
  await settle();
};
/** The form on Dropbox, with the device's name in it. */
const openForm = async () => {
  click(at("cloud-connected").hidden ? "cloud-setup" : "cloud-change");
  await settle();
  await choose("dropbox");
  type({ "cloud-device": "mac" });
};
/** @param {ReturnType<typeof dropbox>} server @param {string} [code] */
const connect = async (server, code = server.allow()) => {
  type({ "cloud-dropbox-code": code });
  submit("press");
  await settle();
  await settle();
};
/** A device of the reader's that is there already, with the copy sealed by `KEY`. @param {ReturnType<typeof dropbox>} server */
const withCopy = async (server) => {
  const { storageOf } = await import("../src/lib/cloud/account.js");
  const storage = storageOf({ kind: "dropbox", ...ACCOUNT });
  await storage.prepare();
  await putState(storage, await keysOf(KEY), newDevice(), await packed(stateEntries({ ...EMPTY, device: "boox" }, [])));
  server.asked.length = 0;
};
const kept = () => rows.get("copy");
/** Connected, with nothing asked yet. */
const connected = async () => {
  const server = dropbox();
  await openForm();
  await connect(server);
  server.asked.length = 0;
  heard.asked = 0;
  return server;
};
const disconnect = async () => {
  click("cloud-disconnect");
  assert.equal(line(), 'The details of this connection and the code of the copy will be deleted from this device. The copy stays in your cloud, but to connect again you will need its code. If you have not saved it, press "Show code" first. To keep the connection, press anywhere else.');
  click("cloud-disconnect");
  await settle();
};

describe("the first question of the form (D373)", () => {
  it("is where to keep the copy, with nothing chosen for the reader", async () => {
    const server = dropbox();
    heard.given = false;
    heard.brought = [];
    click("cloud-setup");
    await settle();
    assert.deepEqual(heard.brought, ["cloud-copy||start"], "the form does not come up under the section's name at the top of the window");
    assert.deepEqual(standing(), ["cloud-kind"]);
    assert.deepEqual([at("cloud-kind-dropbox").checked, at("cloud-kind-webdav").checked, focused()], [false, false, "cloud-kind-dropbox"]);
    submit("press");
    await settle();
    assert.deepEqual([heard.asked, line()], [0, ""]);
    await choose("webdav");
    assert.deepEqual(standing(), ["cloud-kind", "cloud-webdav", "cloud-device-row", "cloud-connect", "cloud-browser-asks"]);
    await choose("dropbox");
    assert.deepEqual(standing(), ["cloud-kind", "cloud-dropbox", "cloud-device-row", "cloud-connect", "cloud-browser-asks"]);
    assert.deepEqual([at("cloud-kind-dropbox").checked, at("cloud-kind-webdav").checked], [true, false]);
    assert.deepEqual([heard.asked, server.asked.length, sessionStorage.length], [0, 0, 0], "a choice alone asks somebody, or is written down");
  });

  it("stands on what is connected now when the connection is changed", async () => {
    heard.given = true;
    heard.server = empty();
    click("cloud-setup");
    await choose("webdav");
    type(SERVER);
    submit("press");
    await settle();
    await settle();
    click("cloud-change");
    await settle();
    assert.deepEqual([at("cloud-kind-webdav").checked, focused(), at("cloud-address").value], [true, "cloud-kind-webdav", "https://dav.example.com/home/"]);
    // What was typed for one waits while the reader looks at the other.
    type({ "cloud-password": "typed" });
    await choose("dropbox");
    await choose("webdav");
    assert.equal(at("cloud-password").value, "typed");
    const server = dropbox();
    await choose("dropbox");
    await connect(server);
    click("cloud-change");
    await settle();
    assert.deepEqual([at("cloud-kind-dropbox").checked, at("cloud-address").value, standing().includes("cloud-dropbox")], [true, "", true]);
    assert.ok(at("cloud-dropbox-link").attributes.has("href"));
  });
});

describe("a connection to Dropbox (D373)", () => {
  it("shows the address it leads to, and asks nothing before Connect", async () => {
    const server = dropbox();
    await openForm();
    const link = at("cloud-dropbox-link");
    const href = link.attributes.get("href") ?? "";
    assert.ok(href.startsWith("https://www.dropbox.com/oauth2/authorize?client_id=testappkey00001&"));
    assert.equal(at("cloud-dropbox-address").textContent, "www.dropbox.com/oauth2/authorize");
    // The name first, then the code.
    type({ "cloud-device": " " });
    submit("press");
    await settle();
    assert.deepEqual([focused(), faults()], ["cloud-device", { "cloud-device": "Enter the name of this device.", "cloud-dropbox-code": "Fill in this field." }]);
    type({ "cloud-device": "mac" });
    submit("press");
    await settle();
    assert.deepEqual([focused(), faults(), line()], ["cloud-dropbox-code", { "cloud-dropbox-code": "Fill in this field." }, ""]);
    assert.deepEqual([heard.asked, server.asked.length], [0, 0]);
  });

  it("is made with the pasted code, and says what it is and where the copy lies", async () => {
    const server = dropbox();
    await openForm();
    click("cloud-dropbox-link");
    await connect(server, ` ${server.allow()} `);
    assert.equal(line(), "Connected. This is a new copy: write down its code.");
    const { key, ...row } = kept();
    assert.deepEqual([row, key.length], [{ id: "copy", kind: "dropbox", refreshToken: "refresh-2", accountId: ACCOUNT.accountId }, 32]);
    assert.equal(at("cloud-where").textContent, 'Connected to Dropbox. The copy is in the folder reread/reread-copy, inside Dropbox\'s folder for apps ("Apps").');
    assert.deepEqual([at("cloud-form").hidden, at("cloud-dropbox-code").value, at("cloud-dropbox-link").attributes.has("href")], [true, "", false]);
    assert.equal(sessionStorage.length, 0, "what proves the sign-in outlives it");
    assert.equal(/** @type {any} */ (stored["config"]).deviceName, "mac");
    assert.deepEqual(server.grants().map(({ grant_type }) => grant_type), ["authorization_code", "refresh_token"]);
    heard.requests = [];
    click("cloud-check");
    await settle();
    assert.equal(line(), "The connection works. Nothing has been sent to the folder yet.");
    assert.ok(!heard.requests.some((method) => method !== "POST"));
  });

  it("uses a code up once, though the folder has a question of its own", async () => {
    const server = dropbox();
    await withCopy(server);
    await openForm();
    click("cloud-dropbox-link");
    const code = server.allow();
    heard.brought = [];
    await connect(server, code);
    assert.equal(at("cloud-code-why").textContent, 'There is already a copy in this folder. Enter its code: the device that made it shows it in its settings, under "Show code". Then press "Connect".');
    // One question at a time: what has been answered, the used up code with it, is out of sight.
    assert.deepEqual([standing(), focused(), kept(), line(), faults()], [QUESTION, "cloud-code", undefined, "", {}]);
    assert.deepEqual(heard.brought.slice(-2), ["cloud-copy||start", "cloud-code||nearest"]);
    assert.equal(sessionStorage.length, 0);
    server.asked.length = 0;
    submit("press");
    await settle();
    assert.deepEqual([faults(), focused(), server.asked.length], [{ "cloud-code": "Fill in this field." }, "cloud-code", 0], "an empty field is taken to Dropbox");
    // What is on the clipboard still.
    type({ "cloud-code": ` ${code}` });
    submit("press");
    await settle();
    assert.deepEqual(faults(), { "cloud-code": "This is the access code from Dropbox. Here you need the code of the copy: 14 groups of four letters and digits." });
    type({ "cloud-code": "ABCD" });
    submit("press");
    await settle();
    assert.deepEqual([faults(), line()], [{ "cloud-code": "There is a mistake in the code. It has 14 groups of four letters and digits." }, ""]);
    assert.equal(server.asked.length, 0);
    type({ "cloud-code": await codeOfKey(KEY) });
    submit("press");
    await settle();
    await settle();
    assert.deepEqual([line(), kept().refreshToken, server.grants().filter(({ grant_type }) => grant_type === "authorization_code").length], ["Connected.", "refresh-2", 0]);
    assert.ok(server.tokens.refresh.has("refresh-2"), "the connection just made is given back");
  });

  it("asks the second device for the code before anything is sent, and begins anew for a reader who has none (D375)", async () => {
    await connected();
    const first = await codeOfKey(kept().key);
    // Another device of the same reader's: the folder is the only thing they share.
    const forget = async () => {
      rows.clear();
      delete stored["cloudCopy"];
      await reload();
    };
    const server = dropbox();
    const { files } = server;
    await forget();
    await openForm();
    await connect(server);
    assert.equal(line(), "Connected. This is a new copy: write down its code.");
    const code = await codeOfKey(kept().key);
    assert.notEqual(code, first);
    await forget();
    await openForm();
    await connect(server, server.allow("Second"));
    assert.equal(at("cloud-code-why").textContent, 'Another device is already connected to this folder. Enter the code of the copy, which that device shows in its settings, under "Show code". Then press "Connect".');
    assert.deepEqual([standing(), at("cloud-new-row").hidden, focused(), kept()], [QUESTION, false, "cloud-code", undefined]);
    assert.equal(at("cloud-code-replaces").hidden, true, "there is no other code on this device");
    type({ "cloud-code": first });
    submit("press");
    await settle();
    assert.deepEqual([faults(), line(), at("cloud-new-row").hidden], [{ "cloud-code": "This code is not the one for this folder. It belongs to another copy." }, "", false]);
    type({ "cloud-code": code });
    submit("press");
    await settle();
    await settle();
    assert.deepEqual([line(), await codeOfKey(kept().key), files.size], ["Connected.", code, 1]);
    await forget();
    await openForm();
    await connect(server, server.allow("Third"));
    // Nothing in the field is no fault, and neither is another copy's code: the new one is not sealed with it.
    for (const text of ["", first]) {
      type({ "cloud-code": text });
      click("cloud-new");
      await settle();
      await settle();
      if (text !== "") break;
      assert.ok(kept() !== undefined, "a new copy wants a code");
      await forget();
      await openForm();
      await connect(server, server.allow("Fourth"));
    }
    const anew = await codeOfKey(kept().key);
    assert.equal(line(), "Connected. This is a new copy: write down its code.");
    assert.deepEqual([at("cloud-code-text").textContent, [first, code].includes(anew), at("cloud-new-row").hidden, files.size], [anew, false, true, 1]);
  });

  it("writes nothing at Check the connection, though the folder was emptied meanwhile (D375)", async () => {
    const server = await connected();
    server.files.clear();
    click("cloud-check");
    await settle();
    assert.deepEqual([line(), server.files.size], ["The connection works. Nothing has been sent to the folder yet.", 0]);
  });

  it("says what becomes of a connection that is being changed, and keeps it at Cancel (D375)", async () => {
    dropbox();
    await openForm();
    assert.equal(at("cloud-changing").hidden, true, "there is no connection to speak of yet");
    click("cloud-cancel");
    await connected();
    const before = structuredClone(kept());
    await openForm();
    assert.equal(at("cloud-changing").hidden, false);
    click("cloud-cancel");
    await settle();
    assert.deepEqual([kept(), at("cloud-connected").hidden], [before, false]);
    // Its code is at stake only where it does not open the folder, and that is said there (D376).
    const server = dropbox();
    await withCopy(server);
    await openForm();
    await connect(server);
    assert.deepEqual([standing(), at("cloud-changing").hidden, at("cloud-code-replaces").hidden], [QUESTION, true, false]);
    click("cloud-cancel");
    await settle();
    assert.deepEqual(kept(), before);
    // The way to the code it speaks of: a press elsewhere is no second press on Disconnect.
    click("cloud-disconnect");
    page.dispatchEvent(new Event("pointerdown"));
    click("cloud-code-toggle");
    await settle();
    assert.deepEqual([kept(), at("cloud-code-text").textContent], [before, await codeOfKey(before.key)]);
  });

  it("asks for no code where no code would help: the file of the other device is damaged (D376)", async () => {
    const server = await connected();
    await withCopy(server);
    for (const file of server.files.values()) file.content = file.content.slice(0, 20);
    await openForm();
    await connect(server, server.allow("Second"));
    assert.deepEqual([standing().includes("cloud-code-row"), at("cloud-form").hidden, at("cloud-status").dataset["tone"]], [false, false, "error"]);
    assert.match(line(), /damaged/);
  });

  it("offers no new copy where something has been sent (D375)", async () => {
    const server = dropbox();
    await withCopy(server);
    await openForm();
    await connect(server);
    assert.deepEqual([standing().includes("cloud-code-row"), at("cloud-new-row").hidden], [true, true]);
  });

  it("gives back a permission the form was cancelled with", async () => {
    const server = dropbox();
    await withCopy(server);
    await openForm();
    await connect(server);
    assert.equal(server.tokens.refresh.has("refresh-2"), true);
    click("cloud-cancel");
    await settle();
    assert.deepEqual([server.routes().at(-1), line(), kept()], ["auth/token/revoke", "", undefined]);
    // The next form begins anew, with a sign-in of its own.
    click("cloud-setup");
    await settle();
    assert.deepEqual([standing(), at("cloud-dropbox-code").value], [["cloud-kind"], ""]);
  });

  it("does not keep a permission that came after Cancel", async () => {
    /** @type {() => void} */
    let come = () => {};
    const server = dropbox();
    const answer = heard.server;
    heard.server = async (method, url, init) => {
      const there = await answer(method, url, init);
      if (server.asked.length === 1) await new Promise((resolve) => (come = () => resolve(undefined)));
      return there;
    };
    await openForm();
    await connect(server);
    click("cloud-cancel");
    assert.equal(heard.signals.at(-1)?.aborted, true, "Cancel waits for the exchange");
    come();
    await settle();
    assert.deepEqual([server.routes().at(-1), line(), at("cloud-form").hidden, kept()], ["auth/token/revoke", "", true, undefined]);
    await openForm();
    assert.equal(standing().includes("cloud-dropbox"), true, "the next form is taken for signed in");
  });

  it("keeps nothing when Cancel is pressed as the last answer comes in (D391)", async () => {
    const server = dropbox();
    const answer = heard.server;
    heard.server = async (method, url, init) => {
      const there = await answer(method, url, init);
      // The folder is claimed, and the page has not read that answer yet.
      if (server.routes().at(-1) === "upload") click("cloud-cancel");
      return there;
    };
    await openForm();
    await connect(server);
    assert.deepEqual([server.routes().includes("upload"), server.routes().at(-1)], [true, "auth/token/revoke"]);
    assert.deepEqual([line(), at("cloud-form").hidden, kept(), stored["config"], stored["cloudCopy"]], ["", true, undefined, undefined, undefined], "a connection is kept whose permission was given back");
  });

  it("says that a code was turned down, and the same page gives another", async () => {
    const server = dropbox();
    await openForm();
    const link = at("cloud-dropbox-link").attributes.get("href");
    await connect(server, "Too-old");
    assert.deepEqual(faults(), { "cloud-dropbox-code": "Dropbox did not accept this code. Each code works only once, and only for a short time: open Dropbox's page again and paste the new code." });
    assert.deepEqual([at("cloud-dropbox-code").value, focused(), line(), at("cloud-form").hidden], ["", "cloud-dropbox-code", "", false]);
    assert.equal(at("cloud-dropbox-link").attributes.get("href"), link, "a code on its way from the page that stands open is worth nothing");
    await connect(server);
    assert.equal(kept().kind, "dropbox");
  });

  it("goes back to Dropbox's page when the permission is taken back before the folder is open", async () => {
    const server = dropbox();
    await withCopy(server);
    await openForm();
    const link = at("cloud-dropbox-link").attributes.get("href");
    await connect(server);
    server.tokens.refresh.clear();
    type({ "cloud-code": await codeOfKey(KEY) });
    submit("press");
    await settle();
    assert.match(faults()["cloud-dropbox-code"] ?? "", /^Dropbox did not accept this code\./);
    assert.deepEqual([standing(), at("cloud-dropbox-link").attributes.get("href") === link], [["cloud-kind", "cloud-dropbox", "cloud-device-row", "cloud-connect"], false]);
    await connect(server);
    assert.equal(line(), "Connected.");
  });

  it("speaks of Dropbox and not of a server when something is wrong, and keeps the code that was not used", async () => {
    const server = dropbox();
    await openForm();
    const answer = heard.server;
    heard.server = () => {
      throw new TypeError("no network");
    };
    const code = server.allow();
    await connect(server, code);
    assert.deepEqual([line(), at("cloud-dropbox-code").value], ["Dropbox does not answer. Check the internet connection, and whether the browser lets re/read access websites.", code]);
    heard.server = answer;
    submit("press");
    await settle();
    await settle();
    assert.equal(kept().kind, "dropbox");
    server.tokens.refresh.clear();
    click("cloud-check");
    await settle();
    assert.equal(line(), 'Dropbox no longer accepts this connection. Connect again in the settings, under Data and copies: "Change the connection".');
  });
});

describe("the answer to a press at the lower edge of a phone's window (D373)", () => {
  it("is the field it is about, brought into the window with what is wrong with it (D376)", async () => {
    const server = dropbox();
    await openForm();
    heard.brought = [];
    await connect(server, "Too-old");
    assert.deepEqual(heard.brought, ["cloud-status|Connecting...|nearest", "cloud-dropbox-code||nearest"]);
    assert.equal(focused(), "cloud-dropbox-code");
  });

  it("is brought when it is about no field", async () => {
    const server = dropbox();
    await openForm();
    heard.server = () => { throw new TypeError("no network"); };
    heard.brought = [];
    await connect(server);
    assert.deepEqual([heard.brought, faults()], [["cloud-status|Connecting...|nearest", `cloud-status|${line()}|nearest`], {}]);
  });

  it("is brought while the browser's own question waits for an answer", async () => {
    const server = dropbox();
    await openForm();
    heard.given = false;
    heard.brought = [];
    await connect(server);
    assert.deepEqual(heard.brought, [`cloud-status|${line()}|nearest`]);
    heard.answer(false);
    await settle();
    assert.deepEqual([heard.brought.length, heard.brought.at(-1)], [2, `cloud-status|${line()}|nearest`]);
  });

  it("is brought when nothing was asked of anybody, but not to a key pressed in a field", async () => {
    await openForm();
    heard.brought = [];
    submit("enter");
    await settle();
    assert.deepEqual([heard.brought, focused()], [[], "cloud-dropbox-code"]);
    submit("press");
    await settle();
    assert.deepEqual([heard.brought, focused()], [["cloud-dropbox-code||nearest"], "cloud-dropbox-code"]);
    await choose("webdav");
    type({ ...SERVER, "cloud-address": "http://dav.example.com" });
    submit("press");
    await settle();
    assert.deepEqual([heard.brought.at(-1), focused()], ["cloud-address||nearest", "cloud-address"]);
  });

  it("does not move the page for what is added to it later, or for nothing", async () => {
    await connected();
    heard.server = () => { throw new TypeError("no network"); };
    heard.brought = [];
    await disconnect();
    // The name of the section alone, for a card that is shorter now.
    assert.deepEqual([heard.brought, line().includes("connected_apps")], [["cloud-copy||nearest"], true]);
    await openForm();
    heard.server = (_method, _url, { signal }) => new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
    heard.brought = [];
    type({ "cloud-dropbox-code": "Code-from-Dropbox_1" });
    submit("press");
    await settle();
    click("cloud-cancel");
    await settle();
    assert.deepEqual([heard.brought, line()], [["cloud-status|Connecting...|nearest", "cloud-copy||nearest"], ""]);
  });

  it("keeps the section's name over the card in sight (Michał, 2027-01-01)", async () => {
    const server = dropbox();
    await withCopy(server);
    await openForm();
    heard.brought = [];
    // A field over the window's upper edge: on the way up to it the name comes too.
    heard.above.add("cloud-dropbox-code");
    await connect(server, "Too-old");
    assert.deepEqual(heard.brought.slice(1), ["cloud-dropbox-code||nearest", "cloud-copy||nearest", "cloud-dropbox-code||nearest"]);
    await connect(server);
    type({ "cloud-code": await codeOfKey(KEY) });
    heard.brought = [];
    submit("press");
    await settle();
    // Connected: another card, shorter than the form, and then what is said under it.
    assert.deepEqual([line(), heard.brought.slice(1)], ["Connected.", ["cloud-copy||nearest", "cloud-status|Connected.|nearest"]]);
  });

  it("tells the list of sections last, whatever has moved the page", async () => {
    const server = dropbox();
    await withCopy(server);
    /** @type {[string, () => unknown][]} */
    const steps = [
      ["the form", () => click("cloud-setup")],
      ["the choice", () => choose("dropbox")],
      ["an empty field", () => submit("press")],
      ["Enter", () => (type({ "cloud-device": "Mac" }), submit("enter"))],
      ["the question", () => connect(server)],
      ["another code", () => (type({ "cloud-code": "ABCD" }), submit("press"))],
      ["connected", async () => (type({ "cloud-code": await codeOfKey(KEY) }), submit("press"))],
      ["a check", () => click("cloud-check")],
      ["a change", () => click("cloud-change")],
      ["Cancel", () => click("cloud-cancel")],
      ["Disconnect", disconnect],
    ];
    for (const [step, take] of steps) {
      heard.untold = false;
      await take();
      await settle();
      assert.equal(heard.untold, false, step);
    }
  });

  it("finds the way to Dropbox's page as tall as a button", () => {
    const sheet = readFileSync(new URL("../src/options/options.css", import.meta.url), "utf8");
    assert.match(/^a\.cloud-way \{([^}]*)\}/m.exec(sheet)?.[1] ?? "", /min-height: var\(--ui-control\);/);
  });

  it("finds three steps with numbers while the code is waited for, and none beside other fields (D374)", async () => {
    const numbered = () => {
      const has = at("cloud-form").attributes.has("data-steps");
      assert.equal(at("cloud-device-name").textContent, has ? "Enter the name of this device" : "Name of this device");
      return has;
    };
    const server = dropbox();
    await withCopy(server);
    await openForm();
    assert.equal(numbered(), true);
    await choose("webdav");
    assert.equal(numbered(), false, "the fields of a server are no steps");
    await choose("dropbox");
    await connect(server);
    assert.deepEqual([numbered(), at("cloud-code-row").hidden], [false, false], "the code of the copy is asked for among steps that are done");
    const sheet = readFileSync(new URL("../src/options/options.css", import.meta.url), "utf8");
    const counted = /([^{}]*)\{\s*counter-increment: cloud-step;\s*content: counter\(cloud-step\) "\. ";/.exec(sheet)?.[1] ?? "";
    for (const step of ["#cloud-device-row > .row-name::before", "#cloud-dropbox > .cloud-field > .row-name::before"]) assert.ok(counted.includes(`.cloud-form[data-steps] > ${step}`), step);
  });
});

describe("the code of the copy in the field of the other (D373)", () => {
  it("does not leave the device, whole or with a slip", async () => {
    const server = dropbox();
    await openForm();
    const code = await codeOfKey(KEY);
    const letters = code.replaceAll("-", "");
    const slip = letters.slice(0, 20) + (letters[20] === "A" ? "B" : "A") + letters.slice(21);
    const newer = `${code.slice(0, -4)}AAAA`;
    for (const text of [code, ` ${code}\n`, code.toLowerCase(), code.replaceAll("-", " "), letters, letters.toLowerCase(), slip, slip.toLowerCase(), code.slice(0, -5), code.slice(5), newer]) {
      await connect(server, text);
      assert.deepEqual(faults(), { "cloud-dropbox-code": "This is the code of the copy. Here you need the access code, which Dropbox shows when you allow the connection." }, text);
      assert.deepEqual([focused(), line(), server.asked.length], ["cloud-dropbox-code", "", 0], "the key of the copy is sent to Dropbox");
    }
    await connect(server);
    assert.equal(kept().kind, "dropbox");
  });

  it("is not what a code of Dropbox's is taken for", async () => {
    // Letters as Dropbox draws them, of every length a code of the copy has or is near to.
    const letters = "HgdJKg2bXoAAAAAAAAAACqqVlHx9-0Zs_wB4tNfYpR3eTqMiWk7DvLc5Q1";
    for (let length = 12; length <= letters.length; length += 1) assert.equal(await looksLikeCode(letters.slice(0, length)), false, String(length));
    // As long as a code, and of no letter a code cannot have, but large and small.
    assert.equal(await looksLikeCode("hgdJKg2bXoAAAAAAAAAACqqVHx90ZswB4tNfYpR3eTqMWk7DvLc5Q1xy"), false);
    for (const text of ["", "secret", "abcd efgh ijkl mnop qrst", "550e8400-e29b-41d4-a716-446655440000"]) assert.equal(await looksLikeCode(text), false, text);
  });
});

describe("a tab put away while the reader is on Dropbox's page (D373)", () => {
  it("comes back to the form as it was left, and the code fits", async () => {
    for (const way of ["click", "auxclick", "contextmenu"]) {
      const server = dropbox();
      await openForm();
      type({ "cloud-device": "my boox" });
      const link = at("cloud-dropbox-link");
      const href = link.attributes.get("href");
      assert.equal(sessionStorage.length, 0);
      link.dispatchEvent(new Event(way));
      assert.equal(sessionStorage.length, 1, way);
      const code = server.allow();
      await reload();
      assert.deepEqual([at("cloud-form").hidden, at("cloud-kind-dropbox").checked, at("cloud-device").value, focused()], [false, true, "my boox", "cloud-dropbox-code"], way);
      assert.equal(at("cloud-dropbox-link").attributes.get("href"), href);
      assert.equal(server.asked.length, 0, "a page that opens asks somebody");
      await connect(server, code);
      assert.deepEqual([kept().kind, sessionStorage.length], ["dropbox", 0]);
      await reload();
      assert.equal(at("cloud-form").hidden, true);
      rows.clear();
      delete stored["cloudCopy"];
      await reload();
    }
  });

  it("has the menu's row to the page of the sync while there is a connection, also when it is being changed (D393)", async () => {
    await settle();
    if (kept() !== undefined) {
      click("cloud-disconnect");
      click("cloud-disconnect");
      await settle();
    }
    const row = () => !at("nav-cloud").hidden;
    const server = dropbox();
    await openForm();
    assert.equal(row(), false, "the row leads to a page that has nothing to send to");
    await connect(server);
    assert.equal(row(), true, "a connection made here waits for a reload");
    await openForm();
    assert.equal(row(), true);
    click("cloud-cancel");
    click("cloud-disconnect");
    click("cloud-disconnect");
    await settle();
    assert.equal(row(), false, "the row outlives the connection");
  });

  it("comes back over a connection that was being changed, too", async () => {
    const server = dropbox();
    await openForm();
    await connect(server);
    await openForm();
    click("cloud-dropbox-link");
    await reload();
    assert.deepEqual([at("cloud-form").hidden, at("cloud-connected").hidden], [false, true]);
    click("cloud-cancel");
    assert.deepEqual([at("cloud-form").hidden, at("cloud-connected").hidden, sessionStorage.length], [true, false, 0]);
  });

  it("does not, an hour later, after Cancel, or on what is not a sign-in", async () => {
    dropbox();
    await openForm();
    click("cloud-dropbox-link");
    const begun = JSON.parse(sessionStorage.getItem(PENDING) ?? "");
    assert.deepEqual(Object.keys(begun).sort(), ["at", "device", "verifier"], "more is written down than the sign-in needs");
    click("cloud-cancel");
    assert.equal(sessionStorage.length, 0);
    const now = Date.now();
    /** @type {[unknown, boolean][]} */
    const cases = [
      [{ ...begun, at: now - 59 * 60 * 1000 }, true],
      [{ ...begun, at: now - 61 * 60 * 1000 }, false],
      [{ ...begun, at: now + 60 * 1000 }, false],
      [{ ...begun, at: undefined }, false],
      [{ ...begun, verifier: undefined }, false],
      [{ ...begun, device: 5 }, false],
      [null, false],
      ["{", false],
    ];
    for (const [value, comes] of cases) {
      sessionStorage.setItem(PENDING, typeof value === "string" ? value : JSON.stringify(value));
      await reload();
      assert.equal(!at("cloud-form").hidden, comes, JSON.stringify(value));
    }
    sessionStorage.setItem(PENDING, JSON.stringify({ ...begun, at: Date.now() }));
    globals.browser.extension = { inIncognitoContext: true };
    await reload();
    const secret = at("cloud-form").hidden;
    delete globals.browser.extension;
    assert.equal(secret, true, "a private window, where nothing can be connected");
  });
});

describe("what is left at Dropbox when a connection ends (D373)", () => {
  it("is nothing of this device's, after Disconnect", async () => {
    const server = await connected();
    await disconnect();
    assert.deepEqual([line(), at("cloud-status").children.length, rows.size, heard.asked], [DISCONNECTED, 0, 0, 0]);
    assert.deepEqual([server.routes(), [...server.tokens.refresh]], [["oauth2/token", "auth/token/revoke"], [ACCOUNT.refreshToken]], "another device loses its own");
  });

  it("is nothing in a browser that asks for no consent, either", async () => {
    const server = await connected();
    const { runtime, permissions } = globals.browser;
    globals.browser.runtime = { ...runtime, getManifest: () => ({ version: "1" }) };
    globals.browser.permissions = { ...permissions, contains: () => assert.fail("Chromium knows no such question") };
    await disconnect();
    Object.assign(globals.browser, { runtime, permissions });
    assert.deepEqual([line(), [...server.tokens.refresh]], [DISCONNECTED, [ACCOUNT.refreshToken]]);
  });

  it("is said where to take back when Dropbox could not be told, and the device is disconnected all the same", async () => {
    /** @type {[string, () => void][]} */
    const ways = [
      ["no network", () => void (heard.server = () => { throw new TypeError("no network"); })],
      ["a refusal", () => void (heard.server = () => refusal(500, ""))],
      ["no consent", () => void (heard.given = false)],
    ];
    for (const [way, fail] of ways) {
      const server = await connected();
      const answer = heard.server;
      /** Whether the device had forgotten by the time Dropbox was asked. @type {number[]} */
      const left = [];
      fail();
      const failing = heard.server;
      heard.server = (...asked) => {
        left.push(rows.size);
        return failing(...asked);
      };
      heard.requests = [];
      await disconnect();
      // The one after a failure is asked again a second later.
      if (way === "a refusal") await new Promise((resolve) => setTimeout(resolve, 1100));
      await settle();
      assert.ok(line().startsWith(`${DISCONNECTED} However, re/read's access to Dropbox could not be withdrawn. You can withdraw it on Dropbox's page, in the list of connected apps (the app's name is reread): www.dropbox.com/account/connected_apps`), `${way}: ${line()}`);
      const [link] = at("cloud-status").children.slice(-1);
      assert.deepEqual([link.attributes.get("href"), link.target, link.rel], ["https://www.dropbox.com/account/connected_apps", "_blank", "noopener noreferrer"]);
      assert.deepEqual([rows.size, heard.asked, left.every((size) => size === 0)], [0, 0, true], way);
      assert.equal(heard.requests.length > 0, way !== "no consent", "Dropbox is asked without the reader's consent, or not at all");
      heard.server = answer;
      server.asked.length = 0;
    }
  });

  it("has its address on the card, for all the devices at once, and not beside a server's (D376)", async () => {
    await connected();
    assert.equal(at("cloud-apps").hidden, false);
    assert.equal(at("cloud-apps-said").textContent, "On Dropbox's page you can disconnect all your devices at once (the app's name is reread):");
    assert.deepEqual([at("cloud-apps-link").textContent, at("cloud-apps-link").attributes.get("href")], ["www.dropbox.com/account/connected_apps", "https://www.dropbox.com/account/connected_apps"]);
    await openForm();
    await choose("webdav");
    type(SERVER);
    heard.server = empty();
    submit("press");
    await settle();
    await settle();
    assert.deepEqual([kept().kind, at("cloud-apps").hidden], ["webdav", true]);
  });

  it("is not said over what the reader has gone on to", async () => {
    await connected();
    /** @type {() => void} */
    let fail = () => {};
    heard.server = () => new Promise((_resolve, reject) => (fail = () => reject(new TypeError("no network"))));
    await disconnect();
    assert.equal(line(), DISCONNECTED);
    click("cloud-setup");
    fail();
    await settle();
    assert.equal(line(), "");
  });

  it("is given back when the device connects anew, at the same Dropbox or to another place", async () => {
    const server = await connected();
    await openForm();
    await connect(server);
    // Each sign-in is a permission of its own (D376): the old one goes, the new one stays.
    assert.deepEqual([kept().refreshToken, server.routes().includes("auth/token/revoke"), [...server.tokens.refresh]], ["refresh-3", true, [ACCOUNT.refreshToken, "refresh-3"]]);
    // Signed in once more, and then a server after all.
    const other = kept();
    await withCopy(server);
    await openForm();
    await connect(server);
    assert.deepEqual(standing(), QUESTION);
    click("cloud-cancel");
    await settle();
    click("cloud-change");
    await settle();
    await choose("webdav");
    assert.equal(at("cloud-code-row").hidden, true);
    type(SERVER);
    const dav = empty();
    heard.server = (method, url, init) => (url.startsWith("https://dav.example.com/") ? dav(method) : server.fetcher(url, init));
    server.asked.length = 0;
    submit("press");
    await settle();
    await settle();
    assert.equal(kept().kind, "webdav");
    const given = server.grants().map(({ refresh_token }) => refresh_token);
    assert.deepEqual(given, [other.refreshToken], "a permission nobody will use stays at Dropbox");
    assert.deepEqual([...server.tokens.refresh], [ACCOUNT.refreshToken]);
    server.asked.length = 0;
    await disconnect();
    assert.deepEqual([line(), server.asked.length], [DISCONNECTED, 0]);
  });
});

describe("the words of a connection to Dropbox (D373)", () => {
  it("are Dropbox's on the reader's page as well, for a sending and for a download", async () => {
    const server = dropbox();
    await openForm();
    await connect(server);
    const page = reading();
    page.follow({ here: true, busy: false });
    await page.refresh();
    server.tokens.refresh.clear();
    for (const [id, began] of [["cloud-send", "Nothing was sent."], ["cloud-receive", "Nothing was downloaded."]]) {
      click(String(id));
      for (let n = 0; n < 20 && !at("cloud-progress").hidden; n += 1) await settle();
      await settle();
      assert.equal(line(), `${began} ${faultSentence("denied", "dropbox")}`);
    }
  });

  it("are in the settings only where the package can connect to it, and name no part of a server", async () => {
    settings.nameDropbox();
    assert.match(at("cloud-intro").textContent, /through your Dropbox or a server of your own/);
    assert.equal(at("cloud-intro").dataset["keywords"], "options_keywords_cloud_dropbox");
    for (const fault of Object.values(StorageFault)) {
      assert.doesNotMatch(faultSentence(fault, "dropbox"), /server|user|password|address/i, fault);
      assert.match(faultSentence(fault, "dropbox"), fault === "full" ? /your cloud/ : /Dropbox/, fault);
    }
  });

  it("say what is true of both kinds in one sentence, in every language", async () => {
    /** Of a server alone: the fields it takes, and what goes wrong with them. */
    const servers = /^(?:cloud_fault_(?!full|dropbox)\w+|options_(?:keywords_cloud|cloud_(?:intro|address|user|password|kind_webdav)))/;
    const server = /server|serwer|serveur|servidor|сервер/i;
    for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
      const catalog = JSON.parse(readFileSync(new URL(`../src/_locales/${locale}/messages.json`, import.meta.url), "utf8"));
      for (const [key, { message }] of Object.entries(catalog)) {
        if (/cloud/.test(key) && !servers.test(key)) assert.doesNotMatch(message, server, `${locale} ${key}`);
        assert.equal(/dropbox|dropboks/i.test(message), /dropbox/.test(key) || (key === "options_cloud_code_other"), `${locale} ${key}: a package without Dropbox may show its name`);
      }
    }
  });

  it("stand in the page out of sight until the script brings them", () => {
    const markup = readFileSync(new URL("../src/options/options.html", import.meta.url), "utf8");
    assert.match(markup, /<div class="row-choice cloud-kind" id="cloud-kind" role="radiogroup" aria-labelledby="cloud-kind-name" hidden>/);
    assert.match(markup, /<div class="cloud-fields" id="cloud-dropbox" hidden>/);
    const way = /<a id="cloud-dropbox-link"[^>]* target="_blank" rel="noopener noreferrer"[^>]*>([^]*?)<\/a>/.exec(markup)?.[1] ?? "";
    assert.match(way, /data-i18n="options_cloud_dropbox_open"[^]*<span class="cloud-way-address" id="cloud-dropbox-address">-<\/span>/, "the address is not among the words of the link");
    // The name, then Dropbox's page and its code, then the code of the copy.
    const order = ['id="cloud-webdav"', 'id="cloud-device"', 'id="cloud-dropbox"', 'id="cloud-dropbox-link"', 'id="cloud-dropbox-code"', 'id="cloud-code"'].map((one) => markup.indexOf(one));
    assert.deepEqual([...order].sort((one, two) => one - two), order);
    assert.ok(order[0] !== undefined && order[0] > 0);
  });

  it("does not show a refusal of the folder's as one of the code's", async () => {
    const server = dropbox({ answer: (route) => (route === "create_folder_v2" || route === "list_folder" ? tagged("path/no_write_permission") : null) });
    await openForm();
    await connect(server);
    assert.equal(line(), "Dropbox does not let re/read write in this folder.");
    assert.equal(DROPBOX_APP.key, "testappkey00001");
  });
});
