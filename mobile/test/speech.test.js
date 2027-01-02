import assert from "node:assert/strict";
import { test } from "node:test";
import { speakThrough, speechOver } from "../src/speech.js";

function made(speak = async () => {}) {
  /** @type {any[]} */
  const calls = [];
  /** @type {(event: any) => void} */
  let hear = () => {};
  const api = speechOver({
    speech: {
      voices: async () => ({ voices: [{ name: "pl", lang: "pl-PL", voiceURI: "pl", localService: true, default: true }] }),
      speak: async (asked) => (calls.push(asked), speak()),
      stop: async () => void calls.push("stop"),
    },
    listen: (heard) => (hear = heard),
  });
  /** @type {string[]} */
  const said = [];
  const say = (/** @type {string} */ text) => {
    const utterance = new api.Utterance(text);
    for (const type of ["start", "boundary", "end", "error"]) {
      utterance.addEventListener(type, (event) => said.push([text, type, /** @type {any} */ (event).charIndex ?? /** @type {any} */ (event).error].filter((part) => part !== undefined).join(" ")));
    }
    api.synthesis.speak(utterance);
  };
  return { ...api, calls, said, say, hear: (/** @type {any} */ event) => hear(event) };
}

test("the voices arrive, and are told of", async () => {
  const { synthesis } = made();
  assert.deepEqual(synthesis.getVoices(), []);
  await new Promise((resolve) => synthesis.addEventListener("voiceschanged", resolve, { once: true }));
  assert.equal(synthesis.getVoices()[0]?.lang, "pl-PL");
});

test("two sentences in a queue: each hears its own events", () => {
  const { synthesis, calls, said, say, hear } = made();
  say("one");
  say("two");
  assert.equal(synthesis.pending, true);
  hear({ id: calls[0].id, type: "start" });
  hear({ id: calls[0].id, type: "boundary", charIndex: 4, charLength: 3 });
  hear({ id: calls[0].id, type: "end" });
  hear({ id: calls[1].id, type: "start" });
  hear({ id: "another document's", type: "end" });
  assert.deepEqual(said, ["one start", "one boundary 4", "one end", "two start"]);
  assert.equal(synthesis.pending, false);
  assert.equal(synthesis.speaking, true);
});

test("cancel empties the queue, and a late end of what was cancelled is nobody's", async () => {
  const { synthesis, calls, said, say, hear } = made();
  say("one");
  synthesis.cancel();
  assert.equal(synthesis.speaking, false);
  hear({ id: calls[0].id, type: "end" });
  await new Promise((resolve) => setTimeout(resolve, 1));
  assert.deepEqual(said, ["one error canceled"]);
  assert.equal(calls.at(-1), "stop");
});

test("a text the phone refuses ends in an error, not in silence", async () => {
  const { said, say } = made(async () => Promise.reject(new Error("refused")));
  say("one");
  await new Promise((resolve) => setTimeout(resolve, 1));
  assert.deepEqual(said, ["one error synthesis-failed"]);
});

test("a frame speaks through the top document, and makes no speech of its own", () => {
  let made = 0;
  const synthesis = {};
  const frame = Object.defineProperty({}, "speechSynthesis", { get: () => ((made += 1), {}), configurable: true });
  speakThrough(frame, { speechSynthesis: synthesis });
  assert.equal(/** @type {any} */ (frame).speechSynthesis, synthesis);
  assert.equal(made, 0);
});
