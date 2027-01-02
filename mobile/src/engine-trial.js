/**
 * The translation engine asked again and again, for an iPad where it stops in
 * the middle of a sentence and is silent after that. The app's engine calls
 * its kernels straight (`engine-direct.js`); the one before it stays here to
 * compare. In turn: as the reader asks (through the background), one engine
 * asked sixteen times, one engine given a whole paragraph three times, the
 * engine before the change, and its kernels alone (`engine-kernels.js`).
 */

import { getModelFiles, listModels } from "../../src/lib/models/store.js";
import { readEngineBinary } from "../../src/lib/translator/providers/bergamot/binary.js";
import { WAYS, firstWrong } from "./engine-kernels.js";

/** A phrase and the sentence it stands in, as the bubble sends them. @type {[string, string][]} */
const ASKED = [
  ["waking", "I remember one day waking up in a melon field and feeling quite different."],
  ["stories such as these", "Jan told stories such as these, and the woman listened."],
  ["meeting", "The chance meeting with her was part of a history."],
  ["barely survived", "He told me that he barely survived the winter."],
];

const PARAGRAPH =
  "The old house stood at the end of the road, behind a row of tall trees. Nobody had lived there since the war, and the garden had slowly grown over the path to the door. Every summer the children from the village dared each other to touch the handle and run back. One evening, when the light was already going, the door opened before anybody had touched it. An old woman stood there, holding a lamp, and she asked them whether they would like some tea.";

/** No answer in this long is an answer too. */
const WAIT_MS = 20_000;
/** An engine that stopped this many times in a row is not asked on. */
const ENOUGH = 3;
/** Many times the calls after which the engine stopped. */
const KERNEL_TURNS = 20_000;

/** @param {number} turn @returns {[string, string]} */
const question = (turn) => /** @type {[string, string]} */ (ASKED[turn % ASKED.length]);

/**
 * @param {{ texts: string[], whole: boolean }} answer
 * @param {number} ms
 */
export function told({ texts, whole }, ms) {
  if (whole) return `whole ${Math.round(ms)} ms`;
  const last = texts.at(-1) ?? "";
  return `${last === "" ? "EMPTY" : `CUT "...${last.slice(-16)}"`} ${Math.round(ms)} ms`;
}

/** @param {string} address */
function engine(address) {
  const worker = new Worker(address);
  let serial = 0;
  return {
    stop: () => worker.terminate(),
    /** @param {string} name @param {unknown[]} args @returns {Promise<any>} */
    ask: (name, args) =>
      new Promise((resolve, reject) => {
        const id = ++serial;
        const timer = setTimeout(() => reject(new Error(`no answer to ${name}`)), WAIT_MS);
        /** @param {MessageEvent} event */
        const heard = (event) => {
          if (event.data?.id !== id) return;
          clearTimeout(timer);
          worker.removeEventListener("message", heard);
          if (event.data.error) reject(new Error(event.data.error.message));
          else resolve(event.data.result);
        };
        worker.addEventListener("message", heard);
        worker.addEventListener("error", (event) => reject(new Error(event.message)), { once: true });
        worker.postMessage({ id, name, args });
      }),
  };
}

/**
 * @param {any} browser
 * @param {(name: string) => (text: string) => unknown} row a line of the table, and the way to write in it
 */
export async function tryEngine(browser, row) {
  const model = (await listModels()).find(({ from }) => from === "en");
  if (model === undefined) return void row("Engine")("no model from English here: download one in the settings first");
  const pair = { from: model.from, to: model.to };

  /** @param {string} name @param {number} turns @param {(turn: number) => Promise<string>} ask */
  const series = async (name, turns, ask) => {
    const say = row(name);
    /** @type {string[]} */
    const lines = [];
    let stopped = 0;
    for (let turn = 0; turn < turns && stopped < ENOUGH; turn += 1) {
      let line;
      try {
        line = await ask(turn);
      } catch (error) {
        line = `FAILED: ${error instanceof Error ? error.message : String(error)}`;
      }
      stopped = line.startsWith("whole") ? 0 : stopped + 1;
      lines.push(`${turn + 1}. ${line}`);
      say(lines.join("; "));
    }
  };

  await series("Engine, as the reader asks", 6, async (turn) => {
    const [text, context] = question(turn);
    const began = performance.now();
    const answer = await browser.runtime.sendMessage({ kind: "translate", text, context, lang: "en" });
    if (answer?.ok !== true) throw new Error(JSON.stringify(answer));
    const { gloss, sentence } = answer.value;
    return told({ texts: [gloss, sentence ?? ""], whole: gloss !== "" && /\p{P}$/u.test(sentence ?? "") }, performance.now() - began);
  });

  const before = async () => (await fetch(browser.runtime.getURL("app/engine-before.wasm"))).arrayBuffer();
  /** @param {() => Promise<ArrayBuffer>} binary */
  const started = async (binary) => {
    const made = engine(browser.runtime.getURL("background/engine.worker.js"));
    await made.ask("start", [await binary()]);
    const { model: bytes, shortlist, vocabs, config } = /** @type {any} */ (await getModelFiles(model.pair));
    await made.ask("load", [pair, { model: bytes, shortlist, vocabs, config: config ?? {} }]);
    return made;
  };
  /** @param {ReturnType<typeof engine>} made @param {string[]} texts */
  const translated = async (made, texts) => {
    const began = performance.now();
    return told(await made.ask("translate", [pair, texts]), performance.now() - began);
  };

  /** @param {string} name @param {number} turns @param {() => Promise<ArrayBuffer>} binary @param {(turn: number) => string[]} texts */
  const oneEngine = async (name, turns, binary, texts) => {
    /** @type {ReturnType<typeof engine> | null} */
    let one = null;
    await series(name, turns, async (turn) => translated((one ??= await started(binary)), texts(turn)));
    /** @type {ReturnType<typeof engine> | null} */ (one)?.stop();
  };
  await oneEngine("Engine, one for all", 16, readEngineBinary, question);
  await oneEngine("Engine, paragraphs", 3, readEngineBinary, () => [PARAGRAPH]);
  await oneEngine("Engine before the change", 4, before, question);

  for (const [name, way] of Object.entries(WAYS)) {
    const say = row(`Kernels, ${name}`);
    try {
      const wrong = await firstWrong(await before(), way, KERNEL_TURNS);
      say(wrong === null ? `the same ${KERNEL_TURNS} times` : `OTHER NUMBERS at turn ${wrong}`);
    } catch (error) {
      say(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
