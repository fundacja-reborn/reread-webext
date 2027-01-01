import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * The menu and the dialogs (D342).
 *
 * The menu's rows draw no line under themselves; a line stands between two
 * groups of rows, and a row says its group in the markup. On a window with
 * room the reader's menu is a drop-down under its button, over a page that
 * is not dimmed. A dialog is a surface raised over the page, with the
 * shared ring and shadow and a frame only on e-ink.
 */

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const shared = file("src/assets/page.css").replace(/\/\*[\s\S]*?\*\//g, "");
const reader = file("src/reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, "");
const page = file("src/reader/reader.html").replace(/<!--[\s\S]*?-->/g, "");
const script = file("src/reader/reader.js");

const GROUPS = ["text", "document", "files", "remove", "pages"];

/**
 * The inside of the first media block that opens with `condition` and
 * holds `mark`.
 *
 * @param {string} sheet
 * @param {string} condition
 * @param {string} mark
 * @returns {string}
 */
function mediaWith(sheet, condition, mark) {
  const opening = `@media ${condition} {`;
  let from = sheet.indexOf(opening);
  while (from !== -1) {
    let depth = 0;
    let at = from + opening.length - 1;
    for (; at < sheet.length; at += 1) {
      if (sheet[at] === "{") depth += 1;
      if (sheet[at] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const block = sheet.slice(from + opening.length, at);
    if (block.includes(mark)) return block;
    from = sheet.indexOf(opening, at);
  }
  assert.fail(`no media block for ${condition} holds ${mark}`);
}

describe("the menu's rows (D342)", () => {
  it("are rows with a wash under the pointer and no line under them", () => {
    const row = /\.nav-menu a,\s*\.nav-menu button:not\(\.panel-more\) \{([^}]*)\}/.exec(shared);
    assert.ok(row !== null, "the row's rule is gone");
    const dress = String(row?.[1]);
    assert.match(dress, /min-height: var\(--menu-row\);/);
    // The words keep the column's edge; the row reaches past them, and
    // that is the wash's room.
    assert.match(dress, /width: calc\(100% \+ 1\.2rem\);[\s\S]*margin-inline: -0\.6rem;\s*padding: var\(--menu-row-air\) 0\.6rem;/);
    assert.match(dress, /border: none;\s*border-radius: var\(--ui-radius-m\);\s*background: none;/);
    assert.match(shared, /\.nav-menu a:hover,\s*\.nav-menu button:not\(\.panel-more\):hover \{\s*background: var\(--ui-fill-hover\);\s*\}/);
    assert.doesNotMatch(shared, /\.nav-menu[^{]*\{[^}]*border-bottom:/);
  });

  it("are 36px tall, and 44px on a touch screen (D394)", () => {
    const tokens = [...shared.matchAll(/--menu-row: ([^;]+);\s*--menu-row-air: ([^;]+);/g)].map((match) => [match[1], match[2]]);
    assert.deepEqual(tokens, [["2.25rem", "0.35rem"], ["44px", "0.55rem"]]);
    assert.match(shared, /@media \(pointer: coarse\) \{\s*:root \{\s*--menu-row: 44px;/, "a finger on a phone gets a mouse's row, or a Boox does not get the 36px");
    // No sheet gives a row another height of its own.
    for (const sheet of [reader, file("src/options/options.css"), file("src/vocab/vocab.css")]) {
      assert.doesNotMatch(sheet, /\.nav-menu (?:a|button)[^{]*\{[^}]*(?:min-)?height:/);
    }
  });

  it("say their group in the reader's menu, and the groups stand unbroken in one order", () => {
    const menu = page.slice(page.indexOf('<nav id="menu-panel"'), page.indexOf("</nav>", page.indexOf('<nav id="menu-panel"')));
    const rows = [...menu.matchAll(/<(?:button|a) id="([^"]+)"([^>]*)>/g)].filter((match) => !String(match[2]).includes("panel-more"));
    assert.ok(rows.length >= 15, `only ${rows.length} rows found in the menu`);
    const said = rows.map((match) => {
      const group = /data-group="([^"]+)"/.exec(String(match[2]));
      assert.ok(group !== null, `#${match[1]} names no group`);
      return String(group?.[1]);
    });
    // Each group once, in the order the lines are written for: a row put
    // back among another group's would draw a line in the middle of it.
    assert.deepEqual([...new Set(said)], GROUPS);
    assert.deepEqual(said, [...said].sort((a, b) => GROUPS.indexOf(a) - GROUPS.indexOf(b)), "a row stands outside its group");
    // The acts on the document are one group, and Delete is alone in its.
    assert.equal(said.filter((group) => group === "remove").length, 1);
    assert.match(menu, /<button id="nav-delete" type="button" data-group="remove"/);
    assert.match(menu, /<button id="nav-mark-read" type="button" data-group="document"/);
  });

  it("stand a step apart between two groups, with the line in the middle of the step", () => {
    for (const group of GROUPS.slice(1)) {
      const first = `.nav-menu [data-group="${group}"]:not([hidden], [data-group="${group}"]:not([hidden]) ~ *)`;
      assert.ok(shared.includes(`${first},`) || shared.includes(`${first} {`), `no step before the ${group} group`);
      assert.ok(shared.includes(`${first}::before`), `no line before the ${group} group`);
    }
    // The first group has nothing over it.
    assert.doesNotMatch(shared, /\[data-group="text"\]/);
    assert.match(shared, /~ \*\) \{\s*margin-top: calc\(0\.8rem \+ 1px\);\s*\}/);
    // 0.4rem of air on each side of a 1px line: clear of both rows' washes.
    assert.match(shared, /~ \*\)::before \{\s*content: "";\s*position: absolute;\s*top: calc\(-0\.4rem - 1px\);\s*inset-inline: 0\.6rem;\s*border-top: 1px solid var\(--ui-separator\);\s*pointer-events: none;\s*\}/);
  });

  it("frame the row that asks Sure? in the accent, without moving it", () => {
    assert.match(
      reader,
      /\.nav-menu #nav-delete\[data-armed\],\s*\.nav-menu #nav-delete\[data-armed\]:hover \{\s*padding: calc\(var\(--menu-row-air\) - 1px\) calc\(0\.6rem - 1px\);\s*border: 1px solid var\(--page-accent\);\s*background: none;/,
    );
  });
});

describe("the reader's menu on a wide window (D342)", () => {
  const wide = mediaWith(reader, "(min-width: 48rem)", ".reader-chrome > .nav-menu");

  it("is a drop-down under its button: its own width, the shared ring and shadow", () => {
    const menu = /\.reader-chrome > \.nav-menu \{([^}]*)\}/.exec(wide);
    assert.ok(menu !== null);
    const dress = String(menu?.[1]);
    // Its far edge is its button's, past the column by the air the button
    // has round its glyph (D382): the token page.css gives the tools.
    assert.match(dress, /inset-inline: auto calc\(-1 \* var\(--tool-overhang\)\);\s*width: 21rem;\s*max-width: 100%;/);
    assert.match(dress, /border: 1px solid var\(--ui-outline\);\s*border-radius: var\(--ui-radius-l\);\s*box-shadow: var\(--ui-shadow-pop\);/);
    // Still scrolling within itself in a low window, a step shorter for
    // the gap it hangs by.
    assert.match(dress, /margin-top: 0\.4rem;\s*max-height: calc\(100dvh - var\(--header-h\) - 1\.4rem\);/);
  });

  it("does not dim the page, and the bar casts no shadow for it", () => {
    assert.match(wide, /body\.reader:has\(#menu-panel:not\(\[hidden\]\)\) \.panel-scrim \{\s*background: transparent;\s*\}/);
    assert.match(wide, /body\.reader:has\(#menu-panel:not\(\[hidden\]\)\) \.reader-chrome::before \{\s*box-shadow: none;\s*\}/);
    // The scrim still stands - it takes the press that closes the menu.
    assert.match(script, /panelScrim\.hidden = !anyPanelOpen\(\);/);
  });

  it("is still measured as chrome while it is open", () => {
    // The voice parks no line under an open menu and the bubble does not
    // stand beneath it, drop-down or sheet.
    assert.match(script, /for \(const panel of \[displayPanel, menuPanel\]\) \{\s*if \(panel === null \|\| panel\.hidden\) continue;\s*fold = Math\.max\(fold, panel\.getBoundingClientRect\(\)\.bottom\);/);
  });
});

describe("a dialog (D342)", () => {
  it("is a surface raised over the page: the shared ring and shadow, a frame only on e-ink", () => {
    for (const name of [".toc-dialog", ".note-dialog"]) {
      // A dialog's dress may stand in more than one rule under its name.
      const rules = [...reader.matchAll(new RegExp(String.raw`\n${name.replace(".", "\\.")} \{([^}]*)\}`, "g"))];
      assert.ok(rules.length > 0, `no rule for ${name}`);
      const dress = rules.map((rule) => String(rule[1])).join("\n");
      assert.match(dress, /border: 1px solid var\(--ui-outline\);\s*border-radius: var\(--ui-radius-l\);/, `${name} has a frame of its own`);
      assert.match(dress, /box-shadow: var\(--ui-shadow-pop\);/, `${name} is not raised`);
      assert.match(reader, new RegExp(String.raw`${name.replace(".", "\\.")}::backdrop \{\s*background: rgb\(0 0 0 / 0\.4\);`), `${name} dims the page some other way`);
    }
    // The contents sheet stands at the window's edge and keeps its corners.
    assert.match(reader, /#toc-dialog \{[^}]*border: none;\s*border-inline-end: 1px solid var\(--page-line\);\s*border-radius: 0;/);
  });
});
