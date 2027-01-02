/**
 * The translation engine asked again and again, for an iPad where it stops in
 * the middle of a sentence and is silent after that. Four ways in turn: as
 * the reader asks (through the background, which replaces an engine that
 * stopped), one engine left alone, one engine with its functions marked
 * against a fault of WebKit's compiler (`engine-marked.js`), and a new engine
 * given a whole paragraph. The second says how soon it happens, the third
 * whether the mark helps, the fourth how much one engine can be asked for.
 */

import { getModelFiles, listModels } from "../../src/lib/models/store.js";
import { readEngineBinary } from "../../src/lib/translator/providers/bergamot/binary.js";
import { marked } from "./engine-marked.js";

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

  /** @param {(binary: ArrayBuffer) => ArrayBuffer} [prepared] */
  const started = async (prepared = (binary) => binary) => {
    const made = engine(browser.runtime.getURL("background/engine.worker.js"));
    await made.ask("start", [prepared(await readEngineBinary())]);
    const { model: bytes, shortlist, vocabs, config } = /** @type {any} */ (await getModelFiles(model.pair));
    await made.ask("load", [pair, { model: bytes, shortlist, vocabs, config: config ?? {} }]);
    return made;
  };
  /** @param {ReturnType<typeof engine>} made @param {string[]} texts */
  const translated = async (made, texts) => {
    const began = performance.now();
    return told(await made.ask("translate", [pair, texts]), performance.now() - began);
  };

  for (const [name, prepared] of /** @type {const} */ ([["Engine, left alone", undefined], ["Engine, marked", marked]])) {
    /** @type {ReturnType<typeof engine> | null} */
    let one = null;
    await series(name, 16, async (turn) => translated((one ??= await started(prepared)), question(turn)));
    /** @type {ReturnType<typeof engine> | null} */ (one)?.stop();
  }

  await series("Engine, a new one for a paragraph", 3, async () => {
    const made = await started();
    try {
      return await translated(made, [PARAGRAPH]);
    } finally {
      made.stop();
    }
  });
}
