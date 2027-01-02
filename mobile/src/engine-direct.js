/**
 * The engine's binary with its kernels called straight, with no JavaScript in
 * between.
 *
 * The engine imports seven functions that multiply its matrices and exports a
 * plain version of each, so that a browser with a faster one can offer it.
 * Nobody offers one to an extension, so the worker ties each import to the
 * export with a small function of its own (`gemmImports` in
 * `engine.worker.js`), and every multiplication goes out to JavaScript and
 * back. On an iPad the engine stops in the middle of its first sentence, each
 * time in the same place, and for two different texts that place comes after
 * about as many such calls (some 850). Here the calls name the exported
 * function itself. The imports stay declared, and nothing calls them.
 *
 * Tried on an iPad on 2027-01-02, twice: this engine gave every answer whole,
 * the one it is made from cut its first in the usual place. The kernels alone
 * give the right numbers either way, so what goes wrong is the way out of the
 * engine and back into it, not the multiplication.
 */

const IMPORTS = 2;
const EXPORTS = 7;
const CODE = 10;

/** What the engine asks for, and its own version of the same. */
const KERNELS = new Map([
  ["int8_prepare_a", "int8PrepareAFallback"],
  ["int8_prepare_b", "int8PrepareBFallback"],
  ["int8_prepare_b_from_transposed", "int8PrepareBFromTransposedFallback"],
  ["int8_prepare_b_from_quantized_transposed", "int8PrepareBFromQuantizedTransposedFallback"],
  ["int8_prepare_bias", "int8PrepareBiasFallback"],
  ["int8_multiply_and_add_bias", "int8MultiplyAndAddBiasFallback"],
  ["int8_select_columns_of_b", "int8SelectColumnsOfBFallback"],
]);

/** @param {number} value @returns {number[]} */
export function leb(value) {
  /** @type {number[]} */
  const bytes = [];
  do {
    const low = value & 0x7f;
    value >>>= 7;
    bytes.push(value === 0 ? low : low | 0x80);
  } while (value !== 0);
  return bytes;
}

/** Reads a module from its bytes, one thing after another. @param {Uint8Array} bytes @param {number} [start] */
function reader(bytes, start = 0) {
  let at = start;
  const byte = () => {
    const value = bytes[at];
    if (value === undefined) throw new Error("The engine's binary ends too early");
    at += 1;
    return value;
  };
  const number = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const part = byte();
      if (shift < 32) value |= (part & 0x7f) << shift;
      if (part < 0x80) return value >>> 0;
    }
  };
  return {
    byte,
    number,
    name() {
      const length = number();
      at += length;
      return new TextDecoder().decode(bytes.subarray(at - length, at));
    },
    skip: (/** @type {number} */ count) => void (at += count),
    at: () => at,
  };
}

/**
 * Steps over what follows an instruction's first byte.
 *
 * @param {number} code
 * @param {ReturnType<typeof reader>} read
 */
function pass(code, read) {
  const { byte, number, skip } = read;
  const twoNumbers = () => {
    number();
    number();
  };
  if (code === 0x02 || code === 0x03 || code === 0x04 || code === 0x06) number();
  else if (code === 0x0e) for (let left = number() + 1; left > 0; left -= 1) number();
  else if (code === 0x11) twoNumbers();
  else if (code === 0x1c) skip(number());
  else if (code >= 0x28 && code <= 0x3e) twoNumbers();
  else if (code === 0x43) skip(4);
  else if (code === 0x44) skip(8);
  else if (
    [0x07, 0x08, 0x09, 0x0c, 0x0d, 0x10, 0x18, 0x3f, 0x40, 0x41, 0x42, 0xd0, 0xd2].includes(code) ||
    (code >= 0x20 && code <= 0x26)
  ) {
    number();
  } else if (code === 0xfc) {
    const more = number();
    if (more === 8 || more === 10 || more === 12 || more === 14) twoNumbers();
    else if (more > 8) number();
  } else if (code === 0xfd) {
    const more = number();
    if (more <= 11 || more === 92 || more === 93) twoNumbers();
    else if (more === 12 || more === 13) skip(16);
    else if (more >= 21 && more <= 34) byte();
    else if (more >= 84 && more <= 91) {
      twoNumbers();
      byte();
    }
  } else if (code === 0xfe) {
    if (number() === 3) byte();
    else twoNumbers();
  } else if (code > 0xd2) throw new Error(`The engine's binary has an instruction this does not know: ${code}`);
}

/**
 * @param {ArrayBuffer} binary
 * @returns {ArrayBuffer}
 */
export function direct(binary) {
  const from = new Uint8Array(binary);
  /** @type {Map<number, number>} the number of an imported kernel to the number of the engine's own */
  const own = new Map();
  /** @type {Map<string, number>} */
  const imported = new Map();
  /** @type {Map<string, number>} */
  const exported = new Map();

  const read = reader(from, 8);
  while (read.at() < from.length) {
    const head = read.at();
    const id = read.byte();
    const size = read.number();
    const start = read.at();

    if (id === IMPORTS) {
      let functions = 0;
      for (let left = read.number(); left > 0; left -= 1) {
        const module = read.name();
        const name = read.name();
        const kind = read.byte();
        if (kind === 0) {
          read.number();
          if (module === "wasm_gemm") imported.set(name, functions);
          functions += 1;
        } else if (kind === 3) read.skip(2);
        else {
          if (kind === 1) read.byte();
          const flags = read.number();
          read.number();
          if ((flags & 1) === 1) read.number();
        }
      }
    } else if (id === EXPORTS) {
      for (let left = read.number(); left > 0; left -= 1) {
        const name = read.name();
        const kind = read.byte();
        const index = read.number();
        if (kind === 0) exported.set(name, index);
      }
      for (const [asked, given] of KERNELS) {
        const [out, inside] = [imported.get(asked), exported.get(given)];
        if (out === undefined || inside === undefined) throw new Error(`The engine has no ${asked} or no ${given}`);
        own.set(out, inside);
      }
    } else if (id === CODE) {
      /** @type {Uint8Array[]} */
      const pieces = [];
      const functions = read.number();
      pieces.push(Uint8Array.from(leb(functions)));
      for (let index = 0; index < functions; index += 1) {
        const length = read.number();
        const body = read.at();
        const end = body + length;
        for (let groups = read.number(); groups > 0; groups -= 1) {
          read.number();
          read.byte();
        }
        /** @type {Uint8Array[]} */
        const made = [];
        let copied = body;
        while (read.at() < end) {
          const at = read.at();
          const code = read.byte();
          pass(code, read);
          if (code !== 0x10) continue;
          const inside = own.get(reader(from, at + 1).number());
          if (inside === undefined) continue;
          made.push(from.subarray(copied, at), Uint8Array.from([0x10, ...leb(inside)]));
          copied = read.at();
        }
        if (read.at() !== end) throw new Error("The engine's binary was read wrong");
        made.push(from.subarray(copied, end));
        pieces.push(Uint8Array.from(leb(made.reduce((sum, { length: one }) => sum + one, 0))), ...made);
      }
      const code = pieces.reduce((sum, { length }) => sum + length, 0);
      return joined([from.subarray(0, head), Uint8Array.from([CODE, ...leb(code)]), ...pieces, from.subarray(start + size)]);
    }
    read.skip(start + size - read.at());
  }
  throw new Error("The engine's binary has no code in it");
}

/** @param {Uint8Array[]} pieces @returns {ArrayBuffer} */
function joined(pieces) {
  const whole = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole.buffer;
}
