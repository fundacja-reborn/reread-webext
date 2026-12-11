/**
 * A model's road onto the device for a page that is not the settings page:
 * downloaded, checked, tried in the engine, and only then stored.
 *
 * The reader takes it when a text is selected with no model to answer
 * (D326) - the pair a text calls for is fetched where the text is read,
 * on a press, the same explicit press the settings page's Download is. The
 * settings page keeps its own walk through the same three steps, because
 * its row is redrawn between them; the order is the rule both keep, and it
 * is written here once more on purpose:
 *
 * 1. `downloadModel` - sizes, unpacking and checksums against the list;
 * 2. `testLoadModel` - a fresh copy of the engine loads the files and is
 *    thrown away; a model the engine refuses is a model nobody keeps;
 * 3. `putModel` - the first write, and the only one.
 *
 * A cancel is heard at every step that can hear one, and answered after the
 * trial load - seconds of engine work with no way in - before anything is
 * kept. What went wrong comes back as the sentence the settings page says
 * for it, so the two pages cannot describe one failure two ways.
 *
 * Extension pages only: the worker is spawned from the page (see
 * `validate.js` on why not from the background).
 */

import { aside, t } from "../i18n.js";
import { describeDownloadProblem, downloadModel } from "./download.js";
import { putModel } from "./store.js";
import { modelSourceUrl } from "./upstream.js";
import { testLoadModel } from "./validate.js";

/**
 * @typedef {object} InstallSteps the three steps, for tests to stand in for
 * @property {typeof downloadModel} download
 * @property {(pair: { from: string, to: string }, files: import("./store.js").ModelFiles) => Promise<import("./validate.js").LoadVerdict>} check
 * @property {typeof putModel} store
 */

/**
 * @typedef {{ ok: true, meta: import("./store.js").ModelMeta } | { ok: false, text: string, tone: "idle" | "error" }} InstallResult
 *   `text` is the sentence for the reader, `tone` says whether it is a
 *   failure or their own cancel
 */

/**
 * @param {import("./registry.js").RegistryModel} model
 * @param {object} [how]
 * @param {AbortSignal} [how.signal]
 * @param {(progress: import("./download.js").DownloadProgress) => void} [how.onProgress]
 * @param {() => void} [how.onChecking] the bytes are in and the engine is trying them
 * @param {Partial<InstallSteps>} [how.steps]
 * @returns {Promise<InstallResult>}
 */
export async function installModel(model, { signal, onProgress, onChecking, steps = {} } = {}) {
  const download = steps.download ?? downloadModel;
  const check = steps.check ?? testLoadModel;
  const store = steps.store ?? putModel;

  const fetched = await download(model, { ...(signal === undefined ? {} : { signal }), ...(onProgress === undefined ? {} : { onProgress }) });
  if (!fetched.ok) {
    return {
      ok: false,
      text: describeDownloadProblem(fetched.problem, fetched.detail),
      tone: fetched.problem === "cancelled" ? "idle" : "error",
    };
  }

  onChecking?.();
  const verdict = await check({ from: model.from, to: model.to }, fetched.value);

  // A press during the trial load is answered here, before anything is kept.
  if (signal?.aborted) return { ok: false, text: t("download_cancelled"), tone: "idle" };
  if (!verdict.ok) return { ok: false, text: t("options_model_rejected", aside(verdict.detail)), tone: "error" };

  try {
    const source = modelSourceUrl(model);
    const meta = await store(fetched.value, {
      from: model.from,
      to: model.to,
      ...(source === null ? {} : { sourceUrl: source }),
    });
    return { ok: true, meta };
  } catch (error) {
    // The download was fine; the browser would not keep it.
    return {
      ok: false,
      text: t("options_store_failed", error instanceof Error ? error.message : String(error)),
      tone: "error",
    };
  }
}
