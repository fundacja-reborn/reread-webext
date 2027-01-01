/**
 * What re/read is to Dropbox (D372): the app registered there, by the key
 * every sign-in goes through, and the name of the folder that app gets in
 * the reader's Dropbox, `Apps/<folder>`, outside of which it sees nothing.
 *
 * The key is no secret: it stands in the address of the page where the
 * reader allows the connection. There is a secret beside it at Dropbox, for
 * apps that run on a server of their own; this one has no server, never asks
 * for it, and proves that a sign-in is its own another way (`newVerifier`).
 *
 * An empty key is a package without Dropbox: the settings do not offer it,
 * a connection to it is none, and no request to it can be made.
 *
 * Not frozen: a test puts a key of its own here.
 */
export const DROPBOX_APP = { key: "b666uegg0ldaa6g", folder: "reread" };

/** @returns {boolean} whether this package can connect to Dropbox at all */
export const dropboxOffered = () => DROPBOX_APP.key !== "";
