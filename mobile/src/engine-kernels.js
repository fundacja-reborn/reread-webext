/**
 * One small multiplication done by the engine's own kernels again and again,
 * with nothing of the engine around them. The numbers going in never change,
 * so the numbers coming out must not either; the first call that gives other
 * ones is the one the browser did wrong. `through` is how the call is made:
 * the way the worker ties them, or straight.
 */

const PAGE = 65536;
const ROWS = 4;
const WIDTH = 256;
const COLUMNS = 64;

/** @type {Record<string, (kernel: (...args: number[]) => void) => (...args: number[]) => void>} */
export const WAYS = {
  "handed on by a function": (kernel) => (...args) => kernel?.(...args),
  "called straight": (kernel) => kernel,
};

/**
 * @param {ArrayBuffer} binary the engine as it comes, not the one made by `direct`
 * @param {(kernel: (...args: number[]) => void) => (...args: number[]) => void} way
 * @param {number} turns
 * @returns {Promise<number | null>} the first turn with another answer; null when there is none
 */
export async function firstWrong(binary, way, turns) {
  const module = await WebAssembly.compile(binary);
  const memory = new WebAssembly.Memory({ initial: 512, maximum: 32768 });
  /** @type {Record<string, Record<string, any>>} */
  const imports = {};
  for (const { module: from, name, kind } of WebAssembly.Module.imports(module)) {
    (imports[from] ??= {})[name] = kind === "memory" ? memory : () => 0;
  }
  const engine = /** @type {any} */ ((await WebAssembly.instantiate(module, imports)).exports);
  engine.__wasm_call_ctors();

  const numbers = new Float32Array(memory.buffer);
  const [a, readyA, b, readyB, bias, readyBias, out] = Array.from({ length: 7 }, (_, at) => memory.buffer.byteLength - (16 - 2 * at) * PAGE);
  if (!a || !readyA || !b || !readyB || !bias || !readyBias || !out) throw new Error("no room");
  for (let at = 0; at < ROWS * WIDTH; at += 1) numbers[a / 4 + at] = Math.sin(at);
  for (let at = 0; at < COLUMNS * WIDTH; at += 1) numbers[b / 4 + at] = Math.cos(at * 1.7);
  for (let at = 0; at < COLUMNS; at += 1) numbers[bias / 4 + at] = at / 10;
  engine.int8PrepareBFromTransposedFallback(b, 127, 0, WIDTH, COLUMNS, readyB);
  engine.int8PrepareBiasFallback(readyB, 127, 0, 127, 0, WIDTH, COLUMNS, bias, readyBias);

  const prepare = way(engine.int8PrepareAFallback);
  const multiply = way(engine.int8MultiplyAndAddBiasFallback);
  const answer = () => {
    numbers.fill(0, out / 4, out / 4 + ROWS * COLUMNS);
    prepare(a, 127, 0, ROWS, WIDTH, readyA);
    multiply(readyA, 127, 0, readyB, 127, 0, readyBias, 1, ROWS, WIDTH, COLUMNS, out);
    return numbers.slice(out / 4, out / 4 + ROWS * COLUMNS);
  };
  const right = answer();
  if (right.every((one) => one === 0)) throw new Error("the kernels gave nothing at all");
  for (let turn = 2; turn <= turns; turn += 1) {
    const now = answer();
    if (right.some((one, at) => one !== now[at])) return turn;
  }
  return null;
}
