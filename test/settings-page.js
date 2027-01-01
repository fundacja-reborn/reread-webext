import { readFile } from "node:fs/promises";

/**
 * The settings page's own markup as a tree a script can walk, for the tests
 * that run the search over it. Not a browser: tags, attributes, text and
 * `hidden`, and the handful of selectors the search asks with. What is drawn,
 * measured or focused is a smoke test's question.
 */

const VOID = new Set(["input", "br", "hr", "img", "link", "meta", "path", "circle", "rect", "line", "use"]);

export class FakeNode extends EventTarget {
  /** @param {string} tag @param {Map<string, string>} attributes */
  constructor(tag, attributes) {
    super();
    this.tagName = tag.toUpperCase();
    this.attributes = attributes;
    /** @type {(FakeNode | string)[]} */
    this.childNodes = [];
    /** @type {FakeNode | null} */
    this.parentElement = null;
    /** @type {Record<string, string>} */
    this.dataset = {};
    for (const [name, value] of attributes) if (name.startsWith("data-")) this.dataset[name.slice(5).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] = value;
    this.hidden = attributes.has("hidden");
    this.checked = attributes.has("checked");
    this.disabled = attributes.has("disabled");
    this.value = "";
    this.style = {};
  }
  get id() {
    return this.attributes.get("id") ?? "";
  }
  get hash() {
    return this.attributes.get("href") ?? "";
  }
  get className() {
    return this.attributes.get("class") ?? "";
  }
  set className(text) {
    this.attributes.set("class", text);
  }
  /** @returns {FakeNode[]} */
  get children() {
    return this.childNodes.filter((one) => one instanceof FakeNode);
  }
  /** @returns {string} */
  get textContent() {
    return this.childNodes.map((one) => (typeof one === "string" ? one : one.textContent)).join("");
  }
  set textContent(text) {
    this.childNodes = text === "" ? [] : [text];
  }
  get classList() {
    const names = () => this.className.split(/\s+/).filter((name) => name !== "");
    return {
      /** @param {string} name */
      contains: (name) => names().includes(name),
      /** @param {string} name @param {boolean} [on] */
      toggle: (name, on = !names().includes(name)) => void (this.className = [...names().filter((one) => one !== name), ...(on ? [name] : [])].join(" ")),
    };
  }
  /** @returns {FakeNode | null} */
  get previousElementSibling() {
    const all = this.parentElement?.children ?? [];
    return all[all.indexOf(this) - 1] ?? null;
  }
  /** @param {string} name */
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  /** @param {string} name @param {string} value */
  setAttribute(name, value) {
    this.attributes.set(name, value);
  }
  /** @param {(FakeNode | string)[]} nodes */
  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof FakeNode) node.parentElement = this;
      this.childNodes.push(node);
    }
  }
  /** @param {(FakeNode | string)[]} nodes */
  replaceChildren(...nodes) {
    this.childNodes = [];
    this.append(...nodes);
  }
  remove() {
    const parent = this.parentElement;
    if (parent !== null) parent.childNodes = parent.childNodes.filter((one) => one !== this);
    this.parentElement = null;
  }
  focus() {}
  /** @returns {FakeNode[]} */
  descendants() {
    return this.children.flatMap((one) => [one, ...one.descendants()]);
  }
  /** @param {string} selector */
  matches(selector) {
    return selector.split(/,\s*/).some((one) => matchesPath(this, one.trim().split(/\s+/), null));
  }
  /** @param {string} selector @returns {FakeNode | null} */
  closest(selector) {
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
  }
  /** @param {string} selector */
  querySelectorAll(selector) {
    const paths = selector.split(/,\s*/).map((one) => one.trim().split(/\s+/));
    return this.descendants().filter((node) => paths.some((path) => matchesPath(node, path, this)));
  }
  /** @param {string} selector */
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/** @param {FakeNode} node @param {string} simple @returns {boolean} */
function matchesOne(node, simple) {
  const parts = simple.match(/:not\([^)]*\)|\[[^\]]*\]|[.#]?[\w*-]+/g) ?? [];
  return parts.every((part) => {
    if (part.startsWith(":not(")) return !matchesOne(node, part.slice(5, -1));
    if (part.startsWith(".")) return node.classList.contains(part.slice(1));
    if (part.startsWith("#")) return node.id === part.slice(1);
    if (!part.startsWith("[")) return part === "*" || node.tagName === part.toUpperCase();
    const [, name = "", how, value = ""] = /^\[([\w-]+)(?:(\^?=)["']([^"']*)["'])?\]$/.exec(part) ?? [];
    if (name === "hidden") return node.hidden;
    const held = node.getAttribute(name);
    return held !== null && (how === undefined || (how === "=" ? held === value : held.startsWith(value)));
  });
}

/** @param {FakeNode} node @param {string[]} path @param {FakeNode | null} scope @returns {boolean} */
function matchesPath(node, path, scope) {
  const last = path[path.length - 1] ?? "";
  if (last === ":scope") return node === scope && path.length === 1;
  if (!matchesOne(node, last)) return false;
  if (path.length === 1) return true;
  if (path[path.length - 2] === ">") return node.parentElement !== null && matchesPath(node.parentElement, path.slice(0, -2), scope);
  for (let up = node.parentElement; up !== null; up = up.parentElement) if (matchesPath(up, path.slice(0, -1), scope)) return true;
  return false;
}

/**
 * The page in one of its languages.
 *
 * @param {string} locale
 */
export async function settingsPage(locale) {
  const markup = (await readFile(new URL("../src/options/options.html", import.meta.url), "utf8")).replace(/<!--[\s\S]*?-->|<!doctype[^>]*>/gi, "");
  const catalog = JSON.parse(await readFile(new URL(`../src/_locales/${locale}/messages.json`, import.meta.url), "utf8"));
  const root = new FakeNode("document", new Map());
  let at = root;
  for (const [, close, tag = "", attributes = "", self, text] of markup.matchAll(/<(\/)?([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/)?>|([^<]+)/g)) {
    if (text !== undefined) at.append(text);
    else if (close !== undefined) at = at.parentElement ?? root;
    else {
      const node = new FakeNode(tag, new Map([...attributes.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map((one) => [String(one[1]), one[2] ?? ""])));
      at.append(node);
      if (self === undefined && !VOID.has(tag.toLowerCase())) at = node;
    }
  }
  for (const node of root.descendants()) {
    const message = catalog[node.dataset["i18n"] ?? ""]?.message;
    if (message !== undefined) node.textContent = message;
  }
  return { root, catalog };
}
