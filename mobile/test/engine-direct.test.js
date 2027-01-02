import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { direct, leb } from "../src/engine-direct.js";
import { WAYS, firstWrong } from "../src/engine-kernels.js";

const file = await readFile(new URL("../../vendor/bergamot/bergamot-translator-worker.wasm", import.meta.url));
const engine = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);

const ASKED = [
  ["int8_prepare_a", "int8PrepareAFallback"],
  ["int8_prepare_b", "int8PrepareBFallback"],
  ["int8_prepare_b_from_transposed", "int8PrepareBFromTransposedFallback"],
  ["int8_prepare_b_from_quantized_transposed", "int8PrepareBFromQuantizedTransposedFallback"],
  ["int8_prepare_bias", "int8PrepareBiasFallback"],
  ["int8_multiply_and_add_bias", "int8MultiplyAndAddBiasFallback"],
  ["int8_select_columns_of_b", "int8SelectColumnsOfBFallback"],
];

const text = (/** @type {string} */ name) => [...leb(name.length), ...new TextEncoder().encode(name)];
const section = (/** @type {number} */ id, /** @type {number[]} */ bytes) => [id, ...leb(bytes.length), ...bytes];
const list = (/** @type {number[][]} */ items) => [...leb(items.length), ...items.flat()];
const body = (/** @type {number[]} */ code) => [...leb(code.length + 2), 0, ...code, 0x0b];

/** Seven kernels asked for, seven of its own that answer 20 to 26, and one more import that must stay. */
function small() {
  const kernels = ASKED.map(([name]) => [...text("wasm_gemm"), ...text(String(name)), 0, 0]);
  const other = [...text("env"), ...text("other"), 0, 0];
  // Every import called in turn, with a constant that looks like a call in between.
  const all = ASKED.flatMap((_, at) => [0x10, at + 1, 0x41, 10, 0x6c]).concat([0x41, 0x10, 0x1a, 0x10, 0]);
  const sum = [...all, ...new Array(7).fill(0x6a)];
  return Uint8Array.from([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, [1, 0x60, 0, 1, 0x7f]),
    ...section(2, list([other, ...kernels])),
    ...section(3, list(new Array(8).fill([0]))),
    ...section(7, list([...ASKED.map(([, name], at) => [...text(String(name)), 0, 8 + at]), [...text("sum"), 0, 15]])),
    ...section(10, list([...ASKED.map((_, at) => body([0x41, 20 + at])), body(sum)])),
  ]);
}

test("a call to a kernel asked for from outside goes to the engine's own, and no other call changes", () => {
  const never = () => assert.fail("an import was called");
  const made = new WebAssembly.Module(direct(/** @type {ArrayBuffer} */ (small().buffer)));
  const imports = { env: { other: () => 5 }, wasm_gemm: Object.fromEntries(ASKED.map(([name]) => [name, never])) };
  const { sum } = /** @type {any} */ (new WebAssembly.Instance(made, imports).exports);
  assert.equal(sum(), (20 + 21 + 22 + 23 + 24 + 25 + 26) * 10 + 5);
});

test("the engine stays a module the browser takes, and no call out to a kernel is left in it", () => {
  const made = direct(engine);
  assert.ok(WebAssembly.validate(made));
  assert.notDeepEqual(new Uint8Array(made), new Uint8Array(engine));
  // Made again it comes out the same: there is nothing left to turn.
  assert.deepEqual(new Uint8Array(direct(made)), new Uint8Array(made));
});

test("an engine without one of the kernels is refused, not half changed", () => {
  const bytes = small();
  const at = Buffer.from(bytes).indexOf("int8PrepareBiasFallback");
  bytes[at] = "x".charCodeAt(0);
  assert.throws(() => direct(/** @type {ArrayBuffer} */ (bytes.buffer)), /int8_prepare_bias/);
});

test("the kernels give the same numbers every time, and a wrong one is told by its turn", async () => {
  for (const way of Object.values(WAYS)) assert.equal(await firstWrong(engine, way, 40), null);
  let calls = 0;
  const failing = (/** @type {any} */ kernel) => (/** @type {number[]} */ ...args) => (++calls > 20 ? undefined : kernel(...args));
  assert.equal(await firstWrong(engine, failing, 40), 11);
});
