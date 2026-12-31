import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, createHmac, hkdfSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { codeOfKey, keyOfCode, keysOf, looksLikeCode, nameOf, newKey } from "../src/lib/cloud/key.js";
import { seal, unseal } from "../src/lib/cloud/sealed.js";

/**
 * The code, the keys and the sealed file (D362): what goes to the reader's
 * own cloud. The other half of every check here is `tools/decrypt.mjs`,
 * which shares no code with the modules.
 */

const KEY = new Uint8Array(32).map((_, at) => at);
/** The code and a file for that key, made once and pinned: a file sealed today must open for ever. */
const CODE = "0001-081G-8186-0W40-J2GB-1G6G-W3RG-2491-650N-2RBH-G68T-3CE1-T7GZ-8E8D";
const PINNED = "UlJTRUFMRUQBFAAJeHngxdfp+7LOUjvWCfC6ci53Gnc3Uc/DexvxYeXDuGRzdGF0ZS9vbmXYqRYc0suGuqX9x7PaXvKVxaSHuqRxDoT+aQTV45jcMt/SGDaYgLNvDY8=";

/** @param {string} text */
const bytes = (text) => new Uint8Array(new TextEncoder().encode(text));
/** @param {Uint8Array} data */
const text = (data) => new TextDecoder().decode(data);
/** @param {Uint8Array} data @param {number} at */
const flipped = (data, at) => {
  const copy = new Uint8Array(data);
  copy[at] = (copy[at] ?? 0) ^ 1;
  return copy;
};

const folder = mkdtempSync(join(tmpdir(), "reread-sealed-"));
after(() => rmSync(folder, { recursive: true }));
const tool = fileURLToPath(new URL("../tools/decrypt.mjs", import.meta.url));

let files = 0;
/**
 * @param {Uint8Array} sealed
 * @param {string} code
 */
function decrypt(sealed, code) {
  files += 1;
  const file = join(folder, `file-${files}`);
  writeFileSync(file, sealed);
  const run = spawnSync(process.execPath, [tool, file], { input: code, encoding: "utf8" });
  const opened = `${file}.opened`;
  return { status: run.status, said: run.stderr, content: existsSync(opened) ? new Uint8Array(readFileSync(opened)) : null, file };
}

describe("the code of a copy (D362)", () => {
  it("is fourteen groups of four, the same for the same key, and gives the key back", async () => {
    assert.equal(await codeOfKey(KEY), CODE);
    for (let turn = 0; turn < 20; turn += 1) {
      const key = newKey();
      const code = await codeOfKey(key);
      assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){13}$/);
      assert.deepEqual(await keyOfCode(code), { ok: true, key });
    }
    assert.deepEqual(await keyOfCode(await codeOfKey(new Uint8Array(32).fill(255))), { ok: true, key: new Uint8Array(32).fill(255) });
    assert.notDeepEqual(newKey(), newKey());
  });

  it("is read the way people type: small letters, spaces, no hyphens, O for zero, I and L for one", async () => {
    const typed = [CODE.toLowerCase(), CODE.replaceAll("-", ""), CODE.replaceAll("-", " \n"), CODE.replaceAll("-", String.fromCodePoint(0x2013)), CODE.replaceAll("0", "O"), CODE.replaceAll("1", "I"), CODE.replaceAll("1", "l")];
    for (const code of typed) assert.deepEqual(await keyOfCode(code), { ok: true, key: KEY }, code);
  });

  it("says what is wrong with one that is not a code", async () => {
    /** @type {[string, string][]} */
    const wrong = [["", "empty"], [" - ", "empty"], [`U${CODE.slice(1)}`, "letters"], [`${CODE}!`, "letters"], [CODE.slice(0, -1), "length"], [`${CODE}0`, "length"]];
    for (const [code, fault] of wrong) assert.deepEqual(await keyOfCode(code), { ok: false, fault }, code);
  });

  it("catches a slip in any one letter, the first and the checksum's own among them, and two letters swapped", async () => {
    const plain = CODE.replaceAll("-", "");
    for (let at = 0; at < plain.length; at += 1) {
      const slip = plain.slice(0, at) + (plain[at] === "7" ? "8" : "7") + plain.slice(at + 1);
      assert.deepEqual(await keyOfCode(slip), { ok: false, fault: "check" }, `letter ${at}`);
    }
    for (let at = 0; at + 1 < plain.length; at += 1) {
      if (plain[at] === plain[at + 1]) continue;
      const swapped = plain.slice(0, at) + plain[at + 1] + plain[at] + plain.slice(at + 2);
      assert.equal((await keyOfCode(swapped)).ok, false, `letters ${at} and ${at + 1}`);
    }
  });
});

describe("a code of a later version (D362)", () => {
  it("is told as one only when it is whole: a slip in the first letter is still a slip", async () => {
    // The first letter's four high bits are the version and nothing of the key.
    assert.deepEqual(await keyOfCode(`2${CODE.slice(1)}`), { ok: false, fault: "check" });
    const digest = createHash("sha256").update("reread/code/1").update(Buffer.from([1])).update(KEY).digest();
    const bits = digest.readUIntBE(0, 3) >> 4;
    const check = [15, 10, 5, 0].map((shift) => "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[(bits >> shift) & 31]).join("");
    const later = `2${CODE.slice(1, -4)}${check}`;
    assert.deepEqual(await keyOfCode(later), { ok: false, fault: "newer" });
    // A key all the same, however it is typed: not to be sent anywhere.
    assert.equal(await looksLikeCode(later.replaceAll("-", "").replace("G", "g")), true);
  });
});

describe("the names of files in the cloud (D362)", () => {
  it("are made with a key of their own, as the format says", async () => {
    const naming = Buffer.from(hkdfSync("sha256", KEY, Buffer.alloc(32), "reread/naming/1", 32));
    const expected = createHmac("sha256", naming).update("article\ntext").digest("hex");
    assert.equal(await nameOf(await keysOf(KEY), "article", bytes("text")), expected);
  });

  it("are the same for the same content under the same key, and for nothing else", async () => {
    const [mine, other] = [await keysOf(KEY), await keysOf(newKey())];
    const name = await nameOf(mine, "article", bytes("text"));
    assert.match(name, /^[0-9a-f]{64}$/);
    assert.equal(await nameOf(await keysOf(KEY), "article", bytes("text")), name);
    assert.notEqual(await nameOf(mine, "book", bytes("text")), name);
    assert.notEqual(await nameOf(mine, "article", bytes("texts")), name);
    assert.notEqual(await nameOf(other, "article", bytes("text")), name, "a name can be guessed without the key");
  });
});

describe("a sealed file (D362)", () => {
  const MB = 2 ** 20;

  it("opens to what was sealed, here and with the separate tool, at every size a piece can end on", async () => {
    const keys = await keysOf(KEY);
    for (const size of [0, 1, MB - 1, MB, MB + 1, 2 * MB]) {
      const content = new Uint8Array(size).map((_, at) => (at * 31 + (at >> 8)) & 255);
      const sealed = await seal(keys, "objects/x", content);
      assert.equal(sealed.length, 44 + 9 + size + 16 * Math.max(1, Math.ceil(size / MB)), String(size));
      const opened = await unseal(keys, "objects/x", sealed);
      assert.ok(opened.ok, String(size));
      assert.equal(Buffer.compare(opened.content, content), 0, String(size));
      const tooled = decrypt(sealed, CODE);
      assert.equal(tooled.status, 0, tooled.said);
      assert.ok(tooled.content !== null && Buffer.compare(tooled.content, content) === 0, `the tool, ${size}`);
    }
  });

  it("opens for ever: one sealed when the format was made still does, in both", async () => {
    const sealed = new Uint8Array(Buffer.from(PINNED, "base64"));
    const opened = await unseal(await keysOf(KEY), "state/one", sealed);
    assert.ok(opened.ok);
    assert.equal(text(opened.content), "za\u017c\u00f3\u0142\u0107 g\u0119\u015bl\u0105 ja\u017a\u0144");
    assert.equal(text(decrypt(sealed, CODE).content ?? new Uint8Array()), text(opened.content));
  });

  it("is another file every time, and says nothing of its content", async () => {
    const keys = await keysOf(KEY);
    const content = bytes("the same words ".repeat(50));
    const [one, two] = [await seal(keys, "x", content), await seal(keys, "x", content)];
    assert.notEqual(Buffer.compare(one.subarray(12, 44), two.subarray(12, 44)), 0, "a salt is used twice");
    assert.notEqual(Buffer.compare(one.subarray(45), two.subarray(45)), 0);
    assert.ok(!Buffer.from(one).includes("same words"));
  });

  it("does not open changed: any byte of the header or of a piece, here and with the tool", async () => {
    const keys = await keysOf(KEY);
    const sealed = await seal(keys, "name", bytes("content"));
    for (let at = 0; at < sealed.length; at += 1) {
      const opened = await unseal(keys, "name", flipped(sealed, at));
      assert.equal(opened.ok, false, `byte ${at}`);
    }
    assert.deepEqual(await unseal(keys, "name", flipped(sealed, sealed.length - 1)), { ok: false, fault: "sealed" });
    for (const at of [9, 20, 45, 50, sealed.length - 1]) {
      const tooled = decrypt(flipped(sealed, at), CODE);
      assert.equal(tooled.status, 1, `byte ${at}`);
      assert.equal(tooled.content, null, "something was written of a file that does not open");
    }
  });

  it("does not open with pieces cut off, swapped, repeated or put on the end", async () => {
    const keys = await keysOf(KEY);
    const content = new Uint8Array(3 * MB).fill(7);
    const sealed = await seal(keys, "n", content);
    const head = sealed.subarray(0, 45);
    const step = MB + 16;
    /** @param {number} at */
    const piece = (at) => sealed.subarray(45 + at * step, 45 + (at + 1) * step);
    /** @type {[string, number[]][]} */
    const orders = [["cut at a piece's end", [0, 1]], ["first dropped", [1, 2]], ["swapped", [1, 0, 2]], ["repeated", [0, 1, 1, 2]], ["put on the end", [0, 1, 2, 2]]];
    for (const [what, order] of orders) {
      const made = await unseal(keys, "n", new Uint8Array(Buffer.concat([head, ...order.map(piece)])));
      assert.equal(made.ok ? "opened" : made.fault, "sealed", what);
    }
    for (const length of [sealed.length - 5, 45 + step + 5]) {
      const cut = await unseal(keys, "n", sealed.slice(0, length));
      assert.equal(cut.ok ? "opened" : cut.fault, "sealed", String(length));
    }
  });

  it("does not pass for another of the reader's files", async () => {
    const keys = await keysOf(KEY);
    assert.deepEqual(await unseal(keys, "objects/b", await seal(keys, "objects/a", bytes("a"))), { ok: false, fault: "name" });
  });

  it("tells a file that is not one, a later version's, and another key apart", async () => {
    const keys = await keysOf(KEY);
    const sealed = await seal(keys, "n", bytes("x"));
    for (const not of [new Uint8Array(0), bytes("RRSEALED"), new Uint8Array(200), sealed.slice(0, 50)]) {
      assert.deepEqual(await unseal(keys, "n", not), { ok: false, fault: "format" });
    }
    const later = new Uint8Array(sealed);
    later[8] = 2;
    assert.deepEqual(await unseal(keys, "n", later), { ok: false, fault: "newer" });
    const huge = new Uint8Array(sealed);
    huge[9] = 40;
    assert.deepEqual(await unseal(keys, "n", huge), { ok: false, fault: "format" });
    assert.deepEqual(await unseal(await keysOf(newKey()), "n", sealed), { ok: false, fault: "sealed" });
  });

  it("opens from the middle of a larger buffer, as an answer from a server may be", async () => {
    const keys = await keysOf(KEY);
    const sealed = await seal(keys, "n", bytes("content"));
    const wide = new Uint8Array(sealed.length + 20);
    wide.set(sealed, 7);
    const opened = await unseal(keys, "n", wide.subarray(7, 7 + sealed.length));
    assert.ok(opened.ok && text(opened.content) === "content");
  });
});

describe("the tool that opens a sealed file without re/read (D362)", () => {
  it("shares no code with the extension and takes nothing from the network or a package", () => {
    const script = readFileSync(tool, "utf8");
    const imports = [...script.matchAll(/^import .* from "([^"]+)";$/gm)].map((found) => found[1]);
    assert.ok(imports.length > 0 && imports.every((from) => from?.startsWith("node:")), imports.join(", "));
    assert.doesNotMatch(script, /fetch\(|node:https?|import\(/);
  });

  it("says a slip in the code, never writes over a file, and never takes the code from the command line", async () => {
    const sealed = await seal(await keysOf(KEY), "n", bytes("content"));
    const slip = decrypt(sealed, CODE.replace("2", "3"));
    assert.equal(slip.status, 1);
    assert.match(slip.said, /slip in the code/);
    assert.equal(decrypt(sealed, await codeOfKey(newKey())).status, 1);
    const once = decrypt(sealed, CODE);
    assert.equal(once.status, 0);
    const again = spawnSync(process.execPath, [tool, once.file], { input: CODE, encoding: "utf8" });
    assert.equal(again.status, 1);
    assert.match(again.stderr, /Nothing was written/);
    const inArguments = spawnSync(process.execPath, [tool, once.file, join(folder, "out"), CODE], { input: "", encoding: "utf8" });
    assert.equal(inArguments.status, 1);
  });
});
