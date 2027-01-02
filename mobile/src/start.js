/**
 * The trial's first screen: the way into the reading list, a page added by
 * its address, and a table of what this phone can do. Nothing here is for a
 * reader; stage 1 opens the reading list instead.
 */

import { tryEngine } from "./engine-trial.js";
import { readKept, writeKept } from "./stores.js";
import { touchLines } from "./touch-log.js";

const app = /** @type {any} */ (window).rereadTop;
const browser = /** @type {any} */ (globalThis).browser;
const table = /** @type {HTMLTableElement} */ (document.getElementById("results"));

/** @param {number} bytes */
const megabytes = (bytes) => `${Math.round(bytes / 1048576)} MB`;

/** How many times the app has been started with its data still there. */
async function launches() {
  if (sessionStorage.getItem("counted") === null) {
    sessionStorage.setItem("counted", "yes");
    const before = (await readKept("launches")) ?? { first: new Date().toISOString(), count: 0 };
    await writeKept("launches", { ...before, count: before.count + 1 });
  }
  const { first, count } = await readKept("launches");
  return `start no. ${count}, data since ${first}`;
}

async function storage() {
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  const kept = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  return `${kept ? "persistent" : "NOT persistent"}, ${megabytes(usage)} of ${megabytes(quota)}`;
}

/** Fifty megabytes in and out of the database: a book with pictures, and then some. */
async function largeWrite() {
  const size = 50 * 1048576;
  const began = performance.now();
  await writeKept("large", new Blob([new Uint8Array(size).fill(7)]));
  const back = await (await readKept("large")).arrayBuffer();
  await writeKept("large", null);
  if (back.byteLength !== size) throw new Error(`${back.byteLength} bytes came back`);
  return `${Math.round(performance.now() - began)} ms`;
}

async function background() {
  const answer = await browser.runtime.sendMessage({ kind: "list-phrases" });
  if (answer?.ok !== true) throw new Error(JSON.stringify(answer));
  return `answers, ${answer.value.length} phrases`;
}

/** The engine's own file, compiled: whether the WebView takes it at all. */
async function engine() {
  const began = performance.now();
  const file = await fetch(browser.runtime.getURL("vendor/bergamot/bergamot-translator-worker.wasm"));
  await WebAssembly.compile(await file.arrayBuffer());
  return `compiles in ${Math.round(performance.now() - began)} ms`;
}

/** A request WebDAV needs, to a server that does not know it: any answer is the proof. */
async function propfind() {
  const answer = await fetch("https://example.com/", { method: "PROPFIND", headers: { Depth: "1" } });
  return `status ${answer.status}`;
}

/** A page of a site that does not let other sites' pages ask it. */
async function otherHost() {
  const answer = await fetch("https://example.com/");
  return `status ${answer.status}, ${(await answer.text()).length} characters`;
}

async function voices() {
  const found = await new Promise((resolve) => {
    const now = speechSynthesis.getVoices();
    if (now.length > 0) return resolve(now);
    speechSynthesis.addEventListener("voiceschanged", () => resolve(speechSynthesis.getVoices()), { once: true });
    setTimeout(() => resolve(speechSynthesis.getVoices()), 5000);
  });
  const offline = found.filter((/** @type {any} */ voice) => voice.localService);
  const languages = [...new Set(offline.map((/** @type {any} */ voice) => voice.lang.split("-")[0]))];
  if (offline.length === 0) throw new Error(`none offline, ${found.length} in all`);
  return `${offline.length} offline of ${found.length}: ${languages.join(", ")}`;
}

/** @type {[string, () => Promise<string> | string][]} */
const CHECKS = [
  ["System", () => String(/** @type {any} */ (globalThis).rereadSystem ?? "not told")],
  ["WebView", () => navigator.userAgent],
  ["Native side", () => app.native?.os ?? "none, this is a browser"],
  ["Data between starts", launches],
  ["Storage", storage],
  ["50 MB in the database", largeWrite],
  ["Background", background],
  ["Highlights", () => (CSS.highlights === undefined ? "MISSING" : "yes")],
  ["Word under a finger", () => ("caretPositionFromPoint" in document ? "caretPositionFromPoint" : "caretRangeFromPoint" in document ? "caretRangeFromPoint only" : "MISSING")],
  ["Encryption", async () => `${(await crypto.subtle.digest("SHA-256", new Uint8Array(1))).byteLength} bytes`],
  ["Language detection", () => (typeof browser.i18n.detectLanguage === "function" ? "yes" : "no")],
  ["Translation engine", engine],
  ["Another host", otherHost],
  ["PROPFIND", propfind],
  ["Voices", voices],
  ["Touches", () => touchLines().join("\n") || "none yet"],
];

/** @param {string} name */
function row(name) {
  const line = table.insertRow();
  line.insertCell().textContent = name;
  const said = line.insertCell();
  said.textContent = "...";
  return (/** @type {string} */ text) => (said.textContent = text);
}

async function check() {
  table.replaceChildren();
  // One after another: a phone asked for everything at once says nothing about any of it.
  for (const [name, ask] of CHECKS) {
    const say = row(name);
    try {
      say(await ask());
    } catch (error) {
      say(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  document.documentElement.dataset["checked"] = "yes";
}

document.getElementById("check")?.addEventListener("click", () => void check());

document.getElementById("engine")?.addEventListener("click", () => {
  void tryEngine(browser, row).catch((error) => row("Engine")(`FAILED: ${error.message}`));
});

document.getElementById("speak")?.addEventListener("click", () => {
  const say = row("Speech");
  const words = new SpeechSynthesisUtterance("One two three. This sentence is read by the voice of the phone.");
  words.lang = "en-US";
  let heard = 0;
  words.addEventListener("boundary", () => say(`speaking, word ${++heard}`));
  words.addEventListener("end", () => say(`ended, ${heard} words announced`));
  words.addEventListener("error", (event) => say(`FAILED: ${event.error}`));
  speechSynthesis.speak(words);
});

document.getElementById("copy")?.addEventListener("click", () => {
  const lines = Array.from(table.rows, (line) => Array.from(line.cells, (cell) => cell.textContent).join(": "));
  void navigator.clipboard.writeText(lines.join("\n"));
});

document.getElementById("add")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const address = /** @type {HTMLInputElement} */ (document.getElementById("address")).value;
  const said = /** @type {HTMLElement} */ (document.getElementById("added"));
  said.textContent = "";
  app.addPage(address, { save: "Save", close: "Close" }).then(
    (/** @type {string} */ outcome) => (said.textContent = outcome),
    (/** @type {Error} */ error) => (said.textContent = `FAILED: ${error.message}`),
  );
});

void check();
