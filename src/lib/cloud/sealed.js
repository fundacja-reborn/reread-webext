/**
 * A sealed file (plan stage B, D362): what goes to the reader's cloud,
 * encrypted and signed on the device, so that the server holding it can
 * neither read it nor change it without being caught. The format is
 * described in `docs/SEALED-FORMAT.md`, and `tools/decrypt.mjs` opens it
 * without re/read - a copy only this extension could read would be the
 * reader's in name only.
 *
 * A header in the clear, then the content in pieces of one megabyte, each
 * encrypted with AES-256-GCM:
 *
 *   RRSEALED | version | piece size | length of the name | salt | name
 *
 * Every file has a key of its own, derived from the reader's key and the
 * file's 32 random bytes of salt. So a piece's nonce can simply be its
 * number: a nonce must never meet the same key twice, and no two files
 * share a key. (A random nonce under one shared key was the plan's first
 * shape; its few bytes would have been the one thing standing between
 * thousands of files and a repeat.)
 *
 * What a server could try, and what stops it:
 * - change a byte, of a piece or of the header: the piece's tag, which
 *   covers the header too;
 * - drop, repeat or reorder pieces: the number in the nonce;
 * - cut the file at the end of a piece: the last piece's nonce says it is
 *   the last;
 * - hand over another of the reader's own files under this one's name: the
 *   name inside the header, which whoever opens it compares with the one
 *   they asked for.
 * What it can still do is hand over an older version of a file, or none;
 * no encryption can stop that, and the code that reads the cloud answers
 * for it.
 */

/** @typedef {import("./key.js").Bytes} Bytes */

const MAGIC = "RRSEALED";
const VERSION = 1;
/** One megabyte, written into the header as a power of two. */
const PIECE_POWER = 20;
const SALT_BYTES = 32;
const TAG_BYTES = 16;
/** Magic, version, piece size, name length, salt - and then the name. */
const FIXED_BYTES = 8 + 1 + 1 + 2 + SALT_BYTES;
/** The smallest and the largest piece a header may ask for: 4 KB to 16 MB. */
const POWERS = Object.freeze({ least: 12, most: 24 });
const INFO = "reread/file/1";

/**
 * @typedef {"format" | "newer" | "name" | "sealed"} SealFault
 *   why a file does not open: it is not one of these; a later version wrote it; it is another
 *   file than the one asked for; the key is another one or the file is damaged - which of the
 *   two, the encryption cannot say
 */

/**
 * A file's own key.
 *
 * @param {CryptoKey} sealing
 * @param {Bytes} salt
 * @param {"encrypt" | "decrypt"} use
 * @returns {Promise<CryptoKey>}
 */
function fileKey(sealing, salt, use) {
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: new Uint8Array(new TextEncoder().encode(INFO)) },
    sealing,
    { name: "AES-GCM", length: 256 },
    false,
    [use],
  );
}

/**
 * A piece's nonce: its number, and whether it is the last.
 *
 * @param {number} at
 * @param {boolean} last
 * @returns {Bytes} twelve bytes
 */
function nonceOf(at, last) {
  const nonce = new Uint8Array(12);
  new DataView(nonce.buffer).setUint32(7, at);
  nonce[11] = last ? 1 : 0;
  return nonce;
}

/**
 * @param {import("./key.js").CloudKeys} keys
 * @param {string} name what the file is asked for by; written in the clear, so never a title or
 *   an address
 * @param {Bytes} content
 * @returns {Promise<Bytes>}
 */
export async function seal(keys, name, content) {
  const label = new TextEncoder().encode(name);
  if (label.length > 0xffff) throw new Error("A sealed file's name is at most 65535 bytes");
  const header = new Uint8Array(FIXED_BYTES + label.length);
  header.set(new TextEncoder().encode(MAGIC));
  header[8] = VERSION;
  header[9] = PIECE_POWER;
  new DataView(header.buffer).setUint16(10, label.length);
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  header.set(salt, 12);
  header.set(label, FIXED_BYTES);

  const key = await fileKey(keys.sealing, salt, "encrypt");
  const size = 2 ** PIECE_POWER;
  // An empty content is one empty piece: there is always a last one to say so.
  const pieces = Math.max(1, Math.ceil(content.length / size));
  const sealed = new Uint8Array(header.length + content.length + pieces * TAG_BYTES);
  sealed.set(header);
  let to = header.length;
  for (let at = 0; at < pieces; at += 1) {
    const piece = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonceOf(at, at === pieces - 1), additionalData: header },
      key,
      content.subarray(at * size, (at + 1) * size),
    );
    sealed.set(new Uint8Array(piece), to);
    to += piece.byteLength;
  }
  return sealed;
}

/**
 * @param {import("./key.js").CloudKeys} keys
 * @param {string} name the one the file was asked for by
 * @param {Bytes} sealed
 * @returns {Promise<{ ok: true, content: Bytes } | { ok: false, fault: SealFault }>}
 */
export async function unseal(keys, name, sealed) {
  if (sealed.length < FIXED_BYTES + TAG_BYTES) return { ok: false, fault: "format" };
  if (new TextDecoder().decode(sealed.subarray(0, MAGIC.length)) !== MAGIC) return { ok: false, fault: "format" };
  if (sealed[8] !== VERSION) return { ok: false, fault: "newer" };
  const power = sealed[9] ?? 0;
  if (power < POWERS.least || power > POWERS.most) return { ok: false, fault: "format" };
  const labelled = new DataView(sealed.buffer, sealed.byteOffset, sealed.byteLength).getUint16(10);
  const from = FIXED_BYTES + labelled;
  if (sealed.length < from + TAG_BYTES) return { ok: false, fault: "format" };

  const header = sealed.slice(0, from);
  const step = 2 ** power + TAG_BYTES;
  const pieces = Math.ceil((sealed.length - from) / step);
  const content = new Uint8Array(sealed.length - from - pieces * TAG_BYTES);
  const key = await fileKey(keys.sealing, header.slice(12, FIXED_BYTES), "decrypt");
  let to = 0;
  try {
    for (let at = 0; at < pieces; at += 1) {
      const piece = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: nonceOf(at, at === pieces - 1), additionalData: header },
        key,
        sealed.subarray(from + at * step, from + (at + 1) * step),
      );
      content.set(new Uint8Array(piece), to);
      to += piece.byteLength;
    }
  } catch {
    return { ok: false, fault: "sealed" };
  }
  // After the pieces: the name is only worth comparing once the tags have
  // said that the header is the one the file was sealed with.
  if (new TextDecoder().decode(header.subarray(FIXED_BYTES)) !== name) return { ok: false, fault: "name" };
  return { ok: true, content };
}
