/**
 * A sign-in at Dropbox that is under way (D373), kept while the reader is on
 * Dropbox's page.
 *
 * The code they bring back is worth something only together with the letters
 * the page's address was made from (`newVerifier`). Android puts away a tab
 * that is out of sight and loads it anew on the way back, and with it would
 * go the letters, and every code the reader could paste. So from the press
 * on the link until the code is used or the form is cancelled they are in
 * the tab's own storage: no other tab sees it, and it goes with the tab.
 *
 * After an hour the reader is taken to have given up: a tab can stand open
 * for weeks, and the settings would open on a form nobody is filling in.
 */

const KEY = "reread:dropbox-sign-in";
const KEPT_MS = 60 * 60 * 1000;

/**
 * @typedef {{ verifier: string, device: string }} SignIn
 *   `device` is the name typed in the form by then, which is kept nowhere else yet
 */

/** @param {SignIn} signIn */
export function rememberSignIn({ verifier, device }) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ verifier, device, at: Date.now() }));
  } catch {
    // The page works without it for as long as the browser keeps it.
  }
}

/** @returns {SignIn | null} */
export function rememberedSignIn() {
  try {
    const { verifier, device, at } = Object(JSON.parse(sessionStorage.getItem(KEY) ?? "null"));
    if (typeof verifier !== "string" || typeof device !== "string") return null;
    const age = Date.now() - at;
    return age >= 0 && age < KEPT_MS ? { verifier, device } : null;
  } catch {
    return null;
  }
}

export function forgetSignIn() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing could be kept there either.
  }
}
