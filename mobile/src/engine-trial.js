/**
 * The translation engine asked the same things again and again, for a phone
 * where the first answer is right and the next ones are empty. Three ways in
 * turn: as the reader asks (through the background), one worker asked without
 * the background, and a worker started anew for every question. Which of them
 * go empty says whose fault it is: the app's, or that of the code the WebView
 * makes of the engine once it has run for a while.
 */

import { getModelFiles, listModels } from "../../src/lib/models/store.js";
import { readEngineBinary } from "../../src/lib/translator/providers/bergamot/binary.js";

/** A phrase and the sentence it stands in, as the bubble sends them. */
const ASKED = [
  ["stories such as these", "Jan told stories such as these, and the woman listened."],
  ["meeting", "The chance meeting with her was part of a history."],
  ["especially", "The force of example has an especially concrete aspect."],
  ["barely survived", "He told me that he barely survived the winter."],
];

/** No answer in this long is an answer too. */
const WAIT_MS = 20_000;

/** @param {number} turn @returns {[string, string]} */
const question = (turn) => /** @type {[string, string]} */ (ASKED[turn % ASKED.length]);

/**
 * @param {string} phrase what came back for the phrase
 * @param {string | null | undefined} sentence and for its sentence
 * @param {number} ms
 */
export function told(phrase, sentence, ms) {
  const said = phrase.length > 0 ? `"${phrase.slice(0, 18)}"` : "EMPTY";
  return `${said}${sentence ? "" : ", no sentence"} ${Math.round(ms)} ms`;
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
    for (let turn = 0; turn < turns; turn += 1) {
      try {
        lines.push(`${turn + 1}. ${await ask(turn)}`);
      } catch (error) {
        lines.push(`${turn + 1}. FAILED: ${error instanceof Error ? error.message : String(error)}`);
      }
      say(lines.join("; "));
    }
  };

  await series("Engine, as the reader asks", 8, async (turn) => {
    const [text, context] = question(turn);
    const began = performance.now();
    const answer = await browser.runtime.sendMessage({ kind: "translate", text, context, lang: "en" });
    if (answer?.ok !== true) throw new Error(JSON.stringify(answer));
    return told(answer.value.gloss, answer.value.sentence, performance.now() - began);
  });

  const started = async () => {
    const made = engine(browser.runtime.getURL("background/engine.worker.js"));
    await made.ask("start", [await readEngineBinary()]);
    const { model: bytes, shortlist, vocabs, config } = /** @type {any} */ (await getModelFiles(model.pair));
    await made.ask("load", [pair, { model: bytes, shortlist, vocabs, config: config ?? {} }]);
    return made;
  };
  /** @param {ReturnType<typeof engine>} made @param {number} turn */
  const translated = async (made, turn) => {
    const began = performance.now();
    const [phrase, sentence] = await made.ask("translate", [pair, question(turn)]);
    return told(phrase, sentence, performance.now() - began);
  };

  /** @type {ReturnType<typeof engine> | null} */
  let one = null;
  await series("Engine, one worker", 8, async (turn) => translated((one ??= await started()), turn));
  /** @type {ReturnType<typeof engine> | null} */ (one)?.stop();

  await series("Engine, a new worker each time", 4, async (turn) => {
    const made = await started();
    try {
      return await translated(made, turn);
    } finally {
      made.stop();
    }
  });
}
