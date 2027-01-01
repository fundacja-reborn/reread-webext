import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FakeNode, settingsPage } from "./settings-page.js";

/**
 * The search, run over the settings page's own markup in every language it
 * speaks. The rule - which words answer - is held in `options-search`; here
 * it is what stays on the page when they do, and what is there afterwards.
 */

/** @param {string} tag */
const kind = (tag) => ({ [Symbol.hasInstance]: (/** @type {unknown} */ one) => one instanceof FakeNode && one.tagName === tag });

/** @param {string} locale */
async function open(locale) {
  const { root, catalog } = await settingsPage(locale);
  const body = root.querySelector("body");
  assert.ok(body !== null);
  Object.assign(globalThis, {
    HTMLElement: FakeNode,
    Element: FakeNode,
    HTMLAnchorElement: kind("A"),
    HTMLInputElement: kind("INPUT"),
    HTMLButtonElement: kind("BUTTON"),
    HTMLTextAreaElement: kind("TEXTAREA"),
    HTMLSelectElement: kind("SELECT"),
    window: { matchMedia: () => ({ matches: true, addEventListener: () => {} }) },
    document: {
      body,
      querySelector: root.querySelector.bind(root),
      querySelectorAll: root.querySelectorAll.bind(root),
      getElementById: (/** @type {string} */ id) => root.querySelector(`#${id}`),
      createElement: (/** @type {string} */ tag) => new FakeNode(tag, new Map()),
      addEventListener: () => {},
    },
    browser: {
      runtime: { id: "test" },
      i18n: {
        getUILanguage: () => locale,
        getMessage: (/** @type {string} */ key, /** @type {string | string[]} */ args = []) => (catalog[key]?.message ?? "").replace(/\$\w+\$/g, () => String([args].flat()[0] ?? "")),
      },
    },
  });
  const { armSearch } = await import("../src/options/search.js");
  armSearch();
  // What the page's own script does with the rows of a switch that is off.
  for (const row of root.querySelectorAll(".row[data-parent]")) row.hidden = true;
  const field = root.querySelector("#settings-search-field");
  const status = root.querySelector("#search-status");
  assert.ok(field !== null && status !== null);
  /** @param {string} id */
  const at = (id) => {
    const node = root.querySelector(`#${id}`);
    assert.ok(node !== null, `no #${id}`);
    return node;
  };
  return {
    root,
    catalog,
    at,
    /** @param {string} id */
    shown: (id) => at(id).closest("[hidden]") === null,
    status: () => (status.hidden ? "" : status.textContent),
    hidden: () => root.descendants().filter((node) => node.hidden && node !== status),
    links: () => root.querySelectorAll("#sections a"),
    /** @param {string} query */
    search: (query) => {
      field.value = query;
      field.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key: query === "" ? "Escape" : "Enter" }));
    },
  };
}

describe("the search over the whole settings page", () => {
  for (const locale of ["en", "pl", "de", "fr", "es", "uk"]) {
    it(`finds every section and every part by its own name, and by the words kept for it (${locale})`, async () => {
      const page = await open(locale);
      const none = page.catalog.options_search_none.message.split("$")[0];
      const were = page.hidden();
      const names = page.links().filter((link) => link.hash !== "#first-steps").map((link) => [link.hash.slice(1), link.textContent]);
      assert.equal(names.length, 16);
      const kept = page.root.querySelectorAll("section[data-keywords]").flatMap((section) => page.catalog[section.dataset["keywords"] ?? ""].message.split(", ").map((/** @type {string} */ word) => [section.getAttribute("aria-labelledby"), word]));
      assert.ok(kept.length > 10);
      for (const [id, query] of [...names, ...kept]) {
        page.search(query);
        assert.ok(page.shown(id), `"${query}" does not find #${id}`);
        assert.ok(page.status() !== "" && !page.status().startsWith(none), `"${query}": ${page.status()}`);
        // And its line in the list beside the page is not a dimmed one.
        assert.ok(!page.links().find((link) => link.hash === `#${id}`)?.classList.contains("is-empty"), `"${query}" dims the line of #${id}`);
      }
      page.search("");
      assert.deepEqual(page.hidden().map((node) => node.id || node.className), were.map((node) => node.id || node.className), "the page is not as it was before the search");
    });
  }

  it("shows a part with all it holds when its name answers, and puts its neighbours away", async () => {
    const page = await open("en");
    page.search("nextcloud");
    assert.deepEqual([page.shown("cloud-copy"), page.shown("cloud-intro"), page.root.querySelector(".card.cloud")?.hidden, page.shown("data")], [true, true, false, true]);
    assert.deepEqual([page.shown("copies"), page.shown("s-storage"), page.shown("languages"), page.shown("support")], [false, false, false, false]);
    assert.equal(page.status(), page.catalog.options_search_found_one.message.replace(/\$\w+\$/, "1"));
    const lit = page.links().filter((link) => !link.classList.contains("is-empty")).map((link) => link.hash);
    assert.deepEqual(lit, ["#data", "#cloud-copy"]);
    // One thing found, however many blocks it is made of.
    page.search("translation models");
    assert.deepEqual([page.status(), page.shown("translation-models-available")], [page.catalog.options_search_found_one.message.replace(/\$\w+\$/, "1"), true]);
  });

  it("finds a row that stands in a card beside a table, without the table", async () => {
    const page = await open("en");
    const table = page.root.querySelector("table.copies");
    assert.ok(table !== null);
    page.search("name of this device");
    assert.deepEqual([page.shown("s-deviceName"), page.shown("s-libraryCopy"), table.hidden], [true, false, true]);
    page.search("backup");
    assert.deepEqual([page.shown("s-deviceName"), page.shown("s-libraryCopy"), table.hidden], [true, true, false]);
    page.search("");
    assert.equal(table.hidden, false);
  });

  it("does not open what its owner has folded, nor a row whose switch is off", async () => {
    const page = await open("en");
    page.search("switched-off sites");
    assert.deepEqual([page.shown("switched-off-sites"), page.shown("more-disabled-sites")], [true, false]);
    page.search("speed");
    assert.equal(page.shown("s-ttsRate"), true, "a row whose switch is off is not found");
    page.search("");
    assert.deepEqual([page.at("s-ttsRate").hidden, page.at("s-bubbleOff").hidden, page.at("more-disabled-sites").hidden], [true, true, true]);
    // And it comes back with the switch.
    const box = page.root.querySelector('.row[data-setting="ttsOff"] input[type="checkbox"]');
    assert.ok(box !== null);
    box.checked = true;
    page.search("cloud");
    page.search("");
    assert.equal(page.at("s-ttsRate").hidden, false);
  });
});
