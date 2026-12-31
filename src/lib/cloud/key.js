/**
 * The key of a copy kept in the reader's own cloud (plan stage B, D362),
 * and the code it is written down as.
 *
 * The key is 256 bits drawn at random on the reader's first device, never
 * a password: a password somebody can remember is one a stolen copy can be
 * tried against for years, and the strong ways of slowing that down are not
 * in Web Crypto. It is typed once on each other device, as a code:
 *
 *   7K3Q-9M2X-... fourteen groups of four
 *
 * The letters are Crockford's base 32: no I, L, O or U, so nothing on a
 * paper reads as something else, and what a hand types for them anyway is
 * understood. The last four are a checksum: a slip is told as a slip, on
 * the device, before anything is asked of a server or tried as a key.
 *
 * Everything else is derived from the key (HKDF), each use with a key of
 * its own, so that no two uses can be played against each other.
 */

/** Crockford's base 32: the digits, then the letters without I, L, O and U. */
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const KEY_BYTES = 32;
/** 256 bits in fives leave four spare in front: the code's version, zero today. */
const KEY_LETTERS = 52;
const CODE_VERSION = 0;
const CHECK_LETTERS = 4;
const GROUP = 4;

/** What the checksum is taken over besides the key, so it is no digest of the key used anywhere else. */
const CHECK_LABEL = "reread/code/1";

/**
 * @typedef {Uint8Array<ArrayBuffer>} Bytes
 * @typedef {"empty" | "letters" | "length" | "check" | "newer"} CodeFault
 *   why a typed code is not one: nothing typed, a character that is in no code, too few or too
 *   many, a slip somewhere in it, or a code of a later version
 */

/** @returns {Bytes} a new key */
export function newKey() {
  return crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

/**
 * @param {string} text
 * @returns {Bytes}
 */
function utf8(text) {
  return new Uint8Array(new TextEncoder().encode(text));
}

/**
 * Bytes as base 32, five bits a letter, the first letter padded in front.
 *
 * @param {Bytes} bytes
 * @param {number} letters how many letters to write
 * @returns {string}
 */
function lettersOf(bytes, letters) {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let text = "";
  for (let at = 0; at < letters; at += 1) {
    text = LETTERS.charAt(Number(value & 31n)) + text;
    value >>= 5n;
  }
  return text;
}

/**
 * The checksum's four letters: the first twenty bits of a digest over a
 * label, the code's version and the key. The version is inside, so a slip
 * in the first letter reads as a slip and not as a code from the future.
 *
 * @param {number} version
 * @param {Bytes} key
 * @returns {Promise<string>}
 */
async function checkOf(version, key) {
  const label = utf8(CHECK_LABEL);
  const input = new Uint8Array(label.length + 1 + key.length);
  input.set(label);
  input[label.length] = version;
  input.set(key, label.length + 1);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  const [a = 0, b = 0, c = 0] = digest;
  const bits = (a << 12) | (b << 4) | (c >> 4);
  let text = "";
  for (let shift = 15; shift >= 0; shift -= 5) text += LETTERS.charAt((bits >> shift) & 31);
  return text;
}

/**
 * The code a key is written down as.
 *
 * @param {Bytes} key
 * @returns {Promise<string>} fourteen groups of four, with hyphens between
 */
export async function codeOfKey(key) {
  if (key.length !== KEY_BYTES) throw new Error("A key is 32 bytes");
  const text = lettersOf(key, KEY_LETTERS) + (await checkOf(CODE_VERSION, key));
  /** @type {string[]} */
  const groups = [];
  for (let at = 0; at < text.length; at += GROUP) groups.push(text.slice(at, at + GROUP));
  return groups.join("-");
}

/**
 * The key a typed code is, or why it is not one. Small letters, spaces and
 * hyphens anywhere are how people type; O for zero and I or L for one are
 * how they read. A U is in no code, and nothing it could have been.
 *
 * @param {string} typed
 * @returns {Promise<{ ok: true, key: Bytes } | { ok: false, fault: CodeFault }>}
 */
export async function keyOfCode(typed) {
  const text = typed
    .toUpperCase()
    .replace(/[\s\p{Pd}]+/gu, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (text.length === 0) return { ok: false, fault: "empty" };
  if ([...text].some((letter) => !LETTERS.includes(letter))) return { ok: false, fault: "letters" };
  if (text.length !== KEY_LETTERS + CHECK_LETTERS) return { ok: false, fault: "length" };
  let value = 0n;
  for (const letter of text.slice(0, KEY_LETTERS)) value = (value << 5n) | BigInt(LETTERS.indexOf(letter));
  const version = Number(value >> 256n);
  const key = new Uint8Array(KEY_BYTES);
  for (let at = KEY_BYTES - 1; at >= 0; at -= 1) {
    key[at] = Number(value & 255n);
    value >>= 8n;
  }
  if (text.slice(KEY_LETTERS) !== (await checkOf(version, key))) return { ok: false, fault: "check" };
  if (version !== CODE_VERSION) return { ok: false, fault: "newer" };
  return { ok: true, key };
}

/** Six groups of four in a row, whatever is between them: no accident in a text of another kind. */
const GROUPED = /(?:[0-9a-z]{4}[\s\p{Pd}]+){6}/iu;

/**
 * Whether a text is the code of a copy, or one with a slip or a piece
 * missing. For a field where another code belongs, whose content goes out
 * (D373): the code is the key itself, and a wrong letter in it hides little.
 *
 * @param {string} typed
 * @returns {Promise<boolean>}
 */
export async function looksLikeCode(typed) {
  if (GROUPED.test(typed)) return true;
  const code = await keyOfCode(typed);
  if (code.ok || code.fault === "newer") return true;
  // Typed in one go and wrong somewhere. Nobody types the letters of a code
  // now large and now small, and a code drawn at random mixes them.
  return code.fault === "check" && (typed === typed.toUpperCase() || typed === typed.toLowerCase());
}

/**
 * The keys derived from the reader's one, each for one use:
 *
 * - `sealing`: what every sealed file's own key is derived from
 *   (`sealed.js`);
 * - `naming`: what the names of the files in the cloud are made with - a
 *   name says nothing of what is in the file to anybody without the key,
 *   and the same content gets the same name on every device.
 *
 * Neither can be read back out of the browser's hands.
 *
 * @typedef {{ sealing: CryptoKey, naming: CryptoKey }} CloudKeys
 */

/**
 * @param {Bytes} key
 * @returns {Promise<CloudKeys>}
 */
export async function keysOf(key) {
  const root = await crypto.subtle.importKey("raw", key, "HKDF", false, ["deriveBits"]);
  /** @param {string} use */
  const derived = (use) =>
    crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: utf8(use) }, root, 256);
  const [sealing, naming] = await Promise.all([derived("reread/sealing/1"), derived("reread/naming/1")]);
  return {
    sealing: await crypto.subtle.importKey("raw", sealing, "HKDF", false, ["deriveKey"]),
    naming: await crypto.subtle.importKey("raw", naming, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
  };
}

/**
 * The name a content goes by in the cloud: 64 hex digits that are the same
 * for the same content under the same key, and tell nobody else anything -
 * not even that a well-known file is among them, which a plain digest
 * would.
 *
 * @param {CloudKeys} keys
 * @param {string} kind what the content is, so two kinds never share a name
 * @param {Bytes} content
 * @returns {Promise<string>}
 */
export async function nameOf(keys, kind, content) {
  const label = utf8(`${kind}\n`);
  const input = new Uint8Array(label.length + content.length);
  input.set(label);
  input.set(content, label.length);
  const signed = new Uint8Array(await crypto.subtle.sign("HMAC", keys.naming, input));
  return Array.from(signed, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
