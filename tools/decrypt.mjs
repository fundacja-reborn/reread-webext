#!/usr/bin/env node
// Opens a file sealed by re/read, without re/read.
//
//   node tools/decrypt.mjs <sealed file> [output file]
//
// Asks for the code of your copy, or reads it from standard input when
// that is not a terminal; never from the command line, where every other
// program on the computer could read it. Without an output file it writes
// next to the sealed one, under the same name with `.opened`. It never
// writes over a file that is there.
//
// Written from docs/SEALED-FORMAT.md and sharing no code with the
// extension: it uses Node's own crypto and nothing else, so it keeps
// working when the extension does not, and the quality gate, which opens
// with it what the extension sealed, checks the description too.

import { createDecipheriv, createHash, hkdfSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stderr, stdin, stdout } from "node:process";

const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** @param {string} message @returns {never} */
function stop(message) {
  stderr.write(`${message}\n`);
  process.exit(1);
}

/** @returns {Promise<string>} */
async function askCode() {
  if (!stdin.isTTY) return readFileSync(0, "utf8");
  const lines = createInterface({ input: stdin, output: stderr });
  const code = await lines.question("The code of your copy: ");
  lines.close();
  return code;
}

/** @param {string} typed @returns {Buffer} */
function keyOf(typed) {
  const text = typed.toUpperCase().replace(/[\s\p{Pd}]+/gu, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (!/^[0-9A-HJKMNP-TV-Z]{56}$/.test(text)) stop("This is not a code: it has 56 letters and digits, in groups of four.");
  let bits = "";
  for (const letter of text.slice(0, 52)) bits += LETTERS.indexOf(letter).toString(2).padStart(5, "0");
  const version = Number.parseInt(bits.slice(0, 4), 2);
  const key = Buffer.from((bits.slice(4).match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const digest = createHash("sha256").update("reread/code/1").update(Buffer.from([version])).update(key).digest();
  let check = "";
  for (let at = 0; at < 4; at += 1) check += LETTERS.charAt((digest.readUIntBE(0, 3) >> (19 - at * 5)) & 31);
  if (check !== text.slice(52)) stop("There is a slip in the code: its last four letters do not match the rest.");
  if (version !== 0) stop("This code is of a newer version than this tool knows.");
  return key;
}

const [source, target = `${source}.opened`] = process.argv.slice(2);
if (source === undefined) stop("Usage: node tools/decrypt.mjs <sealed file> [output file]");

const sealed = readFileSync(source);
if (sealed.length < 60 || sealed.toString("latin1", 0, 8) !== "RRSEALED") stop("This file was not sealed by re/read.");
if (sealed[8] !== 1) stop("This file is of a newer version than this tool knows.");

const key = keyOf(await askCode());
const from = 44 + sealed.readUInt16BE(10);
const header = sealed.subarray(0, from);
const sealing = Buffer.from(hkdfSync("sha256", key, Buffer.alloc(32), "reread/sealing/1", 32));
const own = Buffer.from(hkdfSync("sha256", sealing, sealed.subarray(12, 44), "reread/file/1", 32));

const step = 2 ** (sealed[9] ?? 0) + 16;
const pieces = Math.ceil((sealed.length - from) / step);
/** @type {Buffer[]} */
const opened = [];
try {
  for (let at = 0; at < pieces; at += 1) {
    const piece = sealed.subarray(from + at * step, from + (at + 1) * step);
    const nonce = Buffer.alloc(12);
    nonce.writeUInt32BE(at, 7);
    nonce[11] = at === pieces - 1 ? 1 : 0;
    const decipher = createDecipheriv("aes-256-gcm", own, nonce);
    decipher.setAAD(header);
    decipher.setAuthTag(piece.subarray(piece.length - 16));
    opened.push(decipher.update(piece.subarray(0, piece.length - 16)), decipher.final());
  }
} catch {
  stop("The file does not open: the code belongs to another copy, or the file is damaged.");
}
try {
  writeFileSync(target, Buffer.concat(opened), { flag: "wx" });
} catch (error) {
  stop(`Nothing was written: ${error instanceof Error ? error.message : String(error)}`);
}
stdout.write(`${target}\n`);
