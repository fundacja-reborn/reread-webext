/**
 * The browser's own question before anything leaves it (D364).
 *
 * Firefox asks an extension to declare the kinds of data it sends out of
 * the browser, and to ask for the ones that are not needed to use it at the
 * moment they are. re/read declares none as required and three as optional,
 * for this one feature: the texts and pictures of saved pages, their
 * addresses, and what the reader's own cloud is opened with, a password or a
 * token. An encrypted file counts like any other - the rule makes no
 * exception for it, and neither does this module.
 *
 * What is asked for is read from the manifest, so the question and the
 * declaration cannot drift apart; a package without the declaration - the
 * one for Chromium, the one for Safari - has nothing to ask.
 */

import { webext } from "../browser.js";

/** @returns {string[]} the kinds of data the package declares as optional */
function declared() {
  const manifest = webext().runtime.getManifest();
  // Firefox hands the first key back under its older name as well.
  for (const key of ["browser_specific_settings", "applications"]) {
    const settings = /** @type {{ gecko?: { data_collection_permissions?: { optional?: unknown } } } | undefined} */ (manifest[key]);
    const optional = settings?.gecko?.data_collection_permissions?.optional;
    if (Array.isArray(optional)) return optional.filter((kind) => typeof kind === "string");
  }
  return [];
}

/** @returns {boolean} whether the browser will put a question of its own before the first sending */
export function browserAsks() {
  return declared().length > 0 && webext().permissions !== undefined;
}

/**
 * Whether the browser has the reader's agreement by now. Asks the browser
 * and not the reader: for a request that is only worth making when it needs
 * no question, and for the sentence that announces the question, which is
 * shown only while there is one to come (D376).
 *
 * @returns {Promise<boolean>}
 */
export async function mayAlreadySend() {
  const permissions = webext().permissions;
  if (permissions === undefined || !browserAsks()) return true;
  try {
    return await permissions.contains({ data_collection: declared() });
  } catch {
    return false;
  }
}

/**
 * The reader's agreement, asked for by the browser itself the first time
 * and remembered by it; answered at once, with no question, after that. It
 * can be taken back in the browser's own settings at any time, so every
 * press that sends asks.
 *
 * To be called first thing in the handler of a press, before anything is
 * awaited: Firefox shows the question only as the answer to one.
 *
 * @param {() => void} waiting called when the browser's window stands open and the answer is the
 *   reader's to give; not for a consent it already has
 * @returns {Promise<boolean>}
 */
export async function agreedToSend(waiting) {
  const permissions = webext().permissions;
  if (permissions === undefined || !browserAsks()) return true;
  let answered = false;
  try {
    const answer = permissions.request({ data_collection: declared() });
    // Asked second, and not waited for: whether there is a question at all.
    void mayAlreadySend().then((given) => {
      if (!given && !answered) waiting();
    });
    return await answer;
  } catch {
    return false;
  } finally {
    answered = true;
  }
}
