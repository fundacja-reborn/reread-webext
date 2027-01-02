import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

/**
 * The settings page's menu (the drawn ☰ of every page): its rows lead to
 * the other rooms whatever the settings say. The phrases row hid with the
 * translation switch until 2026-09-13 - a leftover from before the
 * vocabulary worked without the model (D158/D162) - and a reader in the
 * dictionaries-only mode found no way to the saved phrases from here.
 */

const ROOT = new URL("../src/", import.meta.url);

/** @param {string} path */
async function source(path) {
  return readFile(new URL(path, ROOT), "utf8");
}

describe("the settings page's menu", () => {
  it("leads to the reading list, the highlights and the saved phrases whatever the translation switch says", async () => {
    const markup = await source("options/options.html");
    const menu = markup.slice(markup.indexOf('id="menu-panel"'), markup.indexOf("</nav>", markup.indexOf('id="menu-panel"')));
    for (const id of ["nav-library", "nav-marks", "nav-vocabulary"]) {
      assert.match(menu, new RegExp(`<button id="${id}"[^>]*>`), `the menu has no ${id} row`);
    }
    assert.doesNotMatch(menu, /translation-only/, "a menu row still hides with the translation switch");
    // The row's press goes the popup's way: the background raises the
    // phrases tab or turns this one. Inside the reader's own document
    // (D243) it asks the reader for the other room instead - a frame that
    // navigated would take the reading's document with it.
    const script = await source("options/options.js");
    assert.match(script, /getElementById\("nav-vocabulary"\)\?\.addEventListener\("click", \(\) => \{\s*setMenu\(false\);\s*if \(inReader\) \{\s*askReader\(\{ act: "room", room: "vocab" \}\);\s*return;\s*\}\s*void webext\(\)\.runtime\.sendMessage\(\{ kind: Message\.OPEN_VOCABULARY \}\)/, "the phrases row does not open the phrases page through the background");
  });

  it("leads to the page of the sync, and so does the menu of the saved phrases - on a connected device (D393)", async () => {
    // Michał's report, 2027-01-01: the row was in the reader's menu alone.
    for (const { page, name } of [{ page: "options/options", name: 'for (const id of ["nav-cloud", "cloud-page"]) {\n  document.getElementById(id)' }, { page: "vocab/vocab", name: "navCloud" }]) {
      const markup = await source(`${page}.html`);
      const menu = markup.slice(markup.indexOf('id="menu-panel"'), markup.indexOf("</nav>", markup.indexOf('id="menu-panel"')));
      assert.match(menu, /<button id="nav-cloud" type="button" data-i18n="cloud_title" hidden>/, `${page}: no row, or one that is seen before the device was asked`);
      const script = await source(`${page}.js`);
      const from = script.indexOf(`${name}?.addEventListener("click"`);
      assert.ok(from > 0, `${page}: the row does nothing`);
      const press = script.slice(from, from + script.slice(from).search(/\n *\}\);/));
      assert.match(press, /if \(inReader\) \{\s*askReader\(\{ act: "view", view: "cloud" \}\);\s*return;\s*\}/, `${page}: the row navigates the frame`);
      assert.match(press, /sendMessage\(\{ kind: Message\.OPEN_CLOUD \}\)/, `${page}: the row does not go through the background`);
    }
    assert.match(await source("background/index.js"), /case Message\.OPEN_CLOUD: \{\s*await openCloud\(\{ from: sender\.tab\?\.id \}\);/);
  });

  it("shows the row of the sync on the saved phrases by the device's mark alone, and never in a private window (D393)", async () => {
    const script = await source("vocab/vocab.js");
    const from = script.indexOf("async function showCloudRow()");
    const body = script.slice(script.indexOf("{", from) + 1, script.indexOf("\n}\n", from));
    /** @param {unknown} mark @param {boolean} secret */
    const hidden = async (mark, secret = false) => {
      const navCloud = { hidden: false };
      let asked = false;
      const read = async () => {
        asked = true;
        if (mark instanceof Error) throw mark;
        return mark;
      };
      await new Function("navCloud", "inPrivateContext", "readCloudMark", `return (async () => {${body}})();`)(navCloud, () => secret, read);
      assert.equal(asked, !secret, "a private window is asked about a connection it cannot have");
      return navCloud.hidden;
    };
    assert.equal(await hidden({ connected: true }), false);
    assert.equal(await hidden({ connected: false }), true);
    assert.equal(await hidden(null), true);
    assert.equal(await hidden(new Error("no storage")), true);
    assert.equal(await hidden({ connected: true }, true), true);
    // Asked at the start, and again when the settings of another tab connect or disconnect.
    assert.match(script, /\nvoid showCloudRow\(\);/);
    assert.match(script, /if \(area !== "local"\) return;\s*(?:\/\/[^\n]*\n\s*)*if \(changes\[CLOUD_MARK_KEY\] !== undefined\) void showCloudRow\(\);/);
  });

  it("draws no line under a menu row, and none for a row that follows the switch", async () => {
    const styles = (await source("assets/page.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    // A line stood under every row but the last one showing until D342; the
    // rows have none now, so no rule has to know which row closes the menu
    // - nor one that hides with the translation switch.
    assert.doesNotMatch(styles, /\.nav-menu[^{]*\{[^}]*border-bottom:/, "a menu row draws a line under itself again");
    const menu = [...styles.matchAll(/([^{}]*\.nav-menu[^{}]*)\{/g)].map((match) => String(match[1])).join("\n");
    assert.doesNotMatch(menu, /no-translation|translation-only/, "a menu rule still knows a row that hides with the switch");
  });
});
