/**
 * The engine's binary with every function marked as one that computes with
 * vectors, for a fault of WebKit's compiler (webkit.org/b/332325): a function
 * without a vector instruction of its own, into which one that has them was
 * put, keeps half of a vector over a call. A function that has one itself is
 * compiled right, so each gets one that does nothing: a constant, dropped.
 * Whether this is the fault behind the engine that goes silent on an iPad is
 * what the trial is to tell.
 */

/** `v128.const 0`, `drop`. */
const NOTHING = [0xfd, 0x0c, ...new Array(16).fill(0), 0x1a];
const CODE_SECTION = 10;

/** @param {number} value @returns {number[]} */
function leb(value) {
  /** @type {number[]} */
  const bytes = [];
  do {
    const low = value & 0x7f;
    value >>>= 7;
    bytes.push(value === 0 ? low : low | 0x80);
  } while (value !== 0);
  return bytes;
}

/**
 * @param {ArrayBuffer} binary
 * @returns {ArrayBuffer}
 */
export function marked(binary) {
  const from = new Uint8Array(binary);
  let at = 8;
  const read = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = /** @type {number} */ (from[at++]);
      value |= (byte & 0x7f) << shift;
      if (byte < 0x80) return value >>> 0;
    }
  };

  while (at < from.length) {
    const head = at;
    const id = from[at++];
    const size = read();
    if (id !== CODE_SECTION) {
      at += size;
      continue;
    }

    const after = at + size;
    // Every function grows by the same bytes, and its length by at most one more.
    const made = new Uint8Array(size + 64 + 5000 * (NOTHING.length + 1));
    let end = 0;
    const put = (/** @type {ArrayLike<number>} */ bytes) => {
      made.set(bytes, end);
      end += bytes.length;
    };

    const functions = read();
    put(leb(functions));
    for (let index = 0; index < functions; index += 1) {
      const length = read();
      const body = at;
      for (let groups = read(); groups > 0; groups -= 1) {
        read();
        at += 1;
      }
      put(leb(length + NOTHING.length));
      put(from.subarray(body, at));
      put(NOTHING);
      put(from.subarray(at, body + length));
      at = body + length;
    }

    const header = [CODE_SECTION, ...leb(end)];
    const whole = new Uint8Array(head + header.length + end + (from.length - after));
    whole.set(from.subarray(0, head));
    whole.set(header, head);
    whole.set(made.subarray(0, end), head + header.length);
    whole.set(from.subarray(after), head + header.length + end);
    return whole.buffer;
  }
  throw new Error("The engine's binary has no code in it");
}
