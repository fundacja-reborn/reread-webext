import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

/**
 * The list of sections with its second level (D378), run as it is: which line
 * is marked for which place on the page, in the column and in the bar's list.
 * The page is a stand-in of boxes on one long sheet - the verdicts here are
 * arithmetic over where the headings are, and nothing of a browser's own.
 */

const BAR = 60;
const WINDOW = 660;
const STEP = String.fromCodePoint(0x2003);

class Box extends EventTarget {
  /** @type {Map<string, string>} */
  attributes = new Map();
  /** @type {Record<string, string>} */
  dataset = {};
  hidden = false;
  id = "";
  tagName = "DIV";
  textContent = "";
  className = "";
  top = 0;
  height = 20;
  gone = false;
  classList = {
    /** @param {string} name */
    contains: (name) => this.className.split(" ").includes(name),
    /** @param {string} name */
    add: (name) => void (this.classList.contains(name) || (this.className = `${this.className} ${name}`.trim())),
    /** @param {string} name */
    remove: (name) => void (this.className = this.className.split(" ").filter((one) => one !== name).join(" ")),
  };
  /** @returns {Box | null} */
  get offsetParent() {
    return this.gone ? null : page.body;
  }
  getClientRects() {
    return this.gone ? [] : [1];
  }
  getBoundingClientRect() {
    const top = this.top - window.scrollY;
    return { top, bottom: top + this.height, height: this.height };
  }
  /** @param {string} name */
  getAttribute = (name) => this.attributes.get(name) ?? null;
  /** @param {string} name */
  hasAttribute = (name) => this.attributes.has(name);
  /** @param {string} name @param {string} value */
  setAttribute = (name, value) => void this.attributes.set(name, value);
  /** @param {string} name */
  removeAttribute = (name) => void this.attributes.delete(name);
  scrollIntoView() {
    window.scrollY = Math.max(0, Math.min(this.top - BAR, page.documentElement.scrollHeight - WINDOW));
  }
  focus() {}
  closest() {
    return this;
  }
}

class Link extends Box {
  hash = "";
}

class Option extends Box {
  value = "";
  get selected() {
    return select.value === this.value;
  }
}

class Select extends Box {
  value = "";
  /** @type {Option[]} */
  options = [];
  replaceChildren() {
    this.options = [];
    this.value = "";
  }
  /** @param {Option} option */
  append(option) {
    this.options.push(option);
    // A select with lines and none chosen shows the first.
    if (this.value === "") this.value = option.value;
  }
}

/** The page: where each heading is on the sheet, and whether its line is a part's. */
const SHEET = /** @type {const} */ ([
  ["languages", 100, false],
  ["translation-models", 500, true],
  ["dictionaries", 1500, true],
  ["bubble-and-phrases", 2500, false],
  ["bubble", 2600, true],
  ["saved-phrases", 3000, true],
  ["custom-css", 3700, false],
  ["about", 3900, false],
  ["support", 4050, true],
]);

/** @type {Map<string, Box>} */
const headings = new Map();
/** @type {Link[]} */
let links = [];
const column = Object.assign(new Box(), { id: "sections", scrollTop: 0, clientHeight: 400, scrollHeight: 300 });
const select = new Select();
const chrome = Object.assign(new Box(), { height: BAR });
const page = Object.assign(new EventTarget(), {
  body: new Box(),
  documentElement: { scrollHeight: 4200 },
  /** @param {string} id */
  getElementById: (id) => (id === "section-jump" ? select : id === "sections" ? column : (headings.get(id) ?? null)),
  querySelectorAll: () => links,
  querySelector: () => chrome,
  createElement: () => new Option(),
});
Object.assign(globalThis, {
  document: page,
  window: Object.assign(new EventTarget(), { scrollY: 0, innerHeight: WINDOW }),
  history: { replaceState: () => {} },
  location: { hash: "" },
  HTMLElement: Box,
  Element: Box,
  HTMLAnchorElement: Link,
  HTMLSelectElement: Select,
  HTMLInputElement: class {},
});
const { armSections, fillSectionSelect } = await import("../src/options/sections.js");

/** What the list says: the marked line, and the section named with it when the line is a part's. */
const said = () => links.filter((link) => link.getAttribute("aria-current") === "location" || link.classList.contains("is-around")).map((link) => link.hash.slice(1));
/** @param {number} y */
const scroll = (y) => {
  window.scrollY = y;
  window.dispatchEvent(new Event("resize"));
};
/** @param {string} id */
const press = (id) => {
  const event = new Event("click", { cancelable: true });
  Object.defineProperty(event, "target", { value: links.find((link) => link.hash === `#${id}`) });
  column.dispatchEvent(event);
  return event;
};

let armed = false;
beforeEach(() => {
  headings.clear();
  links = SHEET.map(([id, top, part]) => {
    headings.set(id, Object.assign(new Box(), { id, top, tagName: part ? "H3" : "H2" }));
    return Object.assign(new Link(), { hash: `#${id}`, textContent: id, className: part ? "sub" : "" });
  });
  column.scrollHeight = 300;
  column.scrollTop = 0;
  window.scrollY = 0;
  if (armed) fillSectionSelect();
  else armSections();
  armed = true;
  scroll(0);
});

describe("the list of sections with the parts under them (D378)", () => {
  it("marks the part being read and names its section with it", () => {
    assert.deepEqual(said(), ["languages"]);
    scroll(1000);
    assert.deepEqual(said(), ["languages", "translation-models"]);
    scroll(1600);
    assert.deepEqual(said(), ["languages", "dictionaries"]);
    scroll(2250);
    assert.deepEqual(said(), ["bubble-and-phrases"]);
    scroll(2900);
    assert.deepEqual(said(), ["bubble-and-phrases", "saved-phrases"]);
    assert.equal(links.filter((link) => link.hasAttribute("aria-current")).length, 1);
    scroll(2250);
    assert.deepEqual(links.filter((link) => link.classList.contains("is-around")), [], "a section is named twice over");
  });

  it("marks what was pressed, where the next heading is close and where the page ends", () => {
    // "bubble" is 100 px under it, past the line already.
    assert.equal(press("bubble-and-phrases").defaultPrevented, true);
    assert.deepEqual(said(), ["bubble-and-phrases"]);
    for (const [id, both] of /** @type {[string, string[]][]} */ ([["custom-css", ["custom-css"]], ["about", ["about"]], ["support", ["about", "support"]], ["bubble", ["bubble-and-phrases", "bubble"]]])) {
      press(id);
      assert.deepEqual(said(), both, id);
      assert.equal(select.value, id);
    }
    // Until the page moves: then the headings say it again.
    press("bubble-and-phrases");
    scroll(window.scrollY + 1);
    assert.deepEqual(said(), ["bubble-and-phrases", "bubble"]);
    press("custom-css");
    scroll(window.scrollY - 400);
    assert.deepEqual(said(), ["bubble-and-phrases", "saved-phrases"]);
  });

  it("does not hold on to a pressed line whose section has left the page", () => {
    press("translation-models");
    const gone = headings.get("translation-models");
    assert.ok(gone !== undefined);
    gone.gone = true;
    window.dispatchEvent(new Event("resize"));
    assert.deepEqual(said(), ["languages"]);
  });

  it("sets the parts a step in where the bar lists them, and not in the bar's own title", () => {
    const lines = () => select.options.map((option) => option.textContent);
    assert.deepEqual(lines(), ["languages", `${STEP}translation-models`, `${STEP}dictionaries`, "bubble-and-phrases", `${STEP}bubble`, `${STEP}saved-phrases`, "custom-css", "about", `${STEP}support`]);
    // Chosen in the list itself: the value is there before the page hears of it.
    select.value = "dictionaries";
    const event = new Event("change");
    Object.defineProperty(event, "target", { value: select });
    select.dispatchEvent(event);
    assert.deepEqual(lines().slice(0, 3), ["languages", `${STEP}translation-models`, "dictionaries"]);
    assert.deepEqual(said(), ["languages", "dictionaries"]);
    scroll(2250);
    assert.deepEqual([select.value, lines()[2]], ["bubble-and-phrases", `${STEP}dictionaries`]);
    // And a list built again while a part is being read.
    scroll(1600);
    fillSectionSelect();
    assert.deepEqual([select.value, lines()[1], lines()[2]], ["dictionaries", `${STEP}translation-models`, "dictionaries"]);
  });

  it("brings the marked line into a column that is taller than the window, and leaves the page alone", () => {
    column.scrollHeight = 900;
    for (const [at, link] of links.entries()) Object.defineProperty(link, "getBoundingClientRect", { value: () => ({ top: at * 100 - column.scrollTop, bottom: at * 100 + 30 - column.scrollTop, height: 30 }) });
    column.getBoundingClientRect = () => ({ top: 0, bottom: 400, height: 400 });
    scroll(2900);
    assert.deepEqual([column.scrollTop, window.scrollY], [130, 2900]);
    // Not taken back from a hand that scrolls the column while the same part is read.
    column.scrollTop = 0;
    scroll(2901);
    assert.equal(column.scrollTop, 0);
    // In sight already: nothing moves.
    scroll(2250);
    assert.equal(column.scrollTop, 0);
    column.scrollTop = 500;
    scroll(0);
    assert.equal(column.scrollTop, 0);
  });
});
