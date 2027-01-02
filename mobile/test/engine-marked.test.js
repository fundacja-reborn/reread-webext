import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { marked } from "../src/engine-marked.js";

const NOTHING = [0xfd, 0x0c, ...new Array(16).fill(0), 0x1a];

test("every function gets a vector instruction that does nothing, after its locals", () => {
  // (module (func (export "f") (result i32) (local i64) i32.const 7) (func))
  const small = new Uint8Array([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 8, 2, 0x60, 0, 1, 0x7f, 0x60, 0, 0, 3, 3, 2, 0, 1, 7, 5, 1, 1, 0x66, 0, 0,
    10, 11, 2, 6, 1, 1, 0x7e, 0x41, 7, 0x0b, 2, 0, 0x0b,
  ]);
  const made = new Uint8Array(marked(small.buffer));
  assert.deepEqual([...made.slice(0, 30)], [...small.slice(0, 30)]);
  assert.deepEqual([...made.slice(30)], [10, 49, 2, 25, 1, 1, 0x7e, ...NOTHING, 0x41, 7, 0x0b, 21, 0, ...NOTHING, 0x0b]);
  const { f } = /** @type {any} */ (new WebAssembly.Instance(new WebAssembly.Module(made)).exports);
  assert.equal(f(), 7);
});

test("the engine itself stays a module the browser takes", async () => {
  const bytes = await readFile(new URL("../../vendor/bergamot/bergamot-translator-worker.wasm", import.meta.url));
  const made = marked(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.ok(made.byteLength > bytes.byteLength);
  assert.ok(WebAssembly.validate(made));
});
