/**
 * What the app asks of a page that is open in its page view: the same answer
 * the extension's content script gives (`src/content/index.js`), built by the
 * same code. Written into the page by the native side when Save is pressed;
 * nothing of it is there before.
 */

import { MAX_PAGE_HTML } from "../../src/lib/protocol.js";
import { pageHtml } from "../../src/lib/reader/page-html.js";

/** @returns {{ url: string, title: string, html: string } | { tooLong: true }} */
export function grab() {
  const html = pageHtml(document);
  return html.length > MAX_PAGE_HTML ? { tooLong: true } : { url: location.href, title: document.title, html };
}
