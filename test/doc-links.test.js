/**
 * A link between the repository's documents names a file, and often a heading in it. GitHub
 * makes the address of a heading from its words, so renaming a section breaks every link to
 * it without a word from anybody: the reader lands at the top of a long document. It happened
 * when "A copy in your cloud" in PRIVACY.md became "Sync through your cloud".
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const documents = ["", "docs"].flatMap((folder) =>
  readdirSync(join(root, folder))
    .filter((name) => name.endsWith(".md") && name !== "CLAUDE.md")
    .map((name) => join(folder, name)),
);

/** @param {string} path */
const textOf = (path) => readFileSync(join(root, path), "utf8");

/**
 * The address GitHub gives a heading: lower case, punctuation left out, a hyphen for a space.
 *
 * @param {string} heading
 */
const addressOf = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

/** @param {string} path */
const headingsOf = (path) =>
  new Set([...textOf(path).matchAll(/^#{1,6}\s+(.+)$/gm)].map((found) => addressOf(found[1] ?? "")));

describe("the links between the documents", () => {
  it("lead to a file that exists, and to a heading that is in it", () => {
    /** @type {string[]} */
    const broken = [];
    let followed = 0;
    for (const path of documents) {
      for (const found of textOf(path).matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)) {
        const target = found[1] ?? "";
        const [file = "", heading] = target.split("#");
        const to = file === "" ? path : normalize(join(dirname(path), file));
        followed += 1;
        const there = existsSync(join(root, to));
        if (!there || (heading !== undefined && to.endsWith(".md") && !headingsOf(to).has(heading))) {
          broken.push(`${path}: ${target}`);
        }
      }
    }
    assert.deepEqual(broken, []);
    assert.ok(followed > 50, `only ${followed} links were found, so the pattern no longer fits them`);
  });
});
