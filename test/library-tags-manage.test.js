/**
 * Renaming and deleting tags, and tags that travel in files (D333): what a
 * typed name would do, the window's page and hands, the writes, and the
 * promises of the user guide. The rules of the tags themselves are in
 * `tags.test.js`, the backup's in `progress-file.test.js`, the Markdown
 * files' in `markdown.test.js` and `markdown-file.test.js`.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { renameVerdict, renamedTags, withoutTag } from "../src/lib/store/tags.js";

/** @param {string} path */
const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/**
 * @param {string} script
 * @param {string} name
 * @returns {string} the function's text, to the next function at the margin
 */
function bodyOf(script, name) {
  const at = script.search(new RegExp(`\\n(?:export )?(?:async )?function\\*? ${name}\\(`));
  assert.notEqual(at, -1, `no function ${name}`);
  const rest = script.slice(at + 1);
  const end = rest.search(/\n\}\n/);
  return rest.slice(0, end);
}

describe("what a name typed over a tag would do (D333)", () => {
  const all = ["ai", "work", "To Read"];

  it("does nothing with no name, or with the tag's own as it stands", () => {
    assert.deepEqual(renameVerdict("ai", "", all), { kind: "none" });
    assert.deepEqual(renameVerdict("ai", "   ", all), { kind: "none" });
    assert.deepEqual(renameVerdict("ai", "#", all), { kind: "none" });
    assert.deepEqual(renameVerdict("ai", "ai", all), { kind: "none" });
    assert.deepEqual(renameVerdict("ai", "  ai ", all), { kind: "none" });
  });

  it("renames to a name no tag has, taken by the rule of every name", () => {
    assert.deepEqual(renameVerdict("ai", "machine learning", all), { kind: "rename", to: "machine learning" });
    assert.deepEqual(renameVerdict("ai", " #machine,  learning ", all), { kind: "rename", to: "machine learning" });
  });

  it("takes the same name in other letters' case as a new spelling, not as a second tag", () => {
    assert.deepEqual(renameVerdict("ai", "AI", all), { kind: "rename", to: "AI" });
  });

  it("joins with another tag when the name is that tag's, in that tag's own spelling", () => {
    assert.deepEqual(renameVerdict("ai", "work", all), { kind: "join", to: "work" });
    assert.deepEqual(renameVerdict("ai", "to read", all), { kind: "join", to: "To Read" });
  });

  it("makes of two tags one on a document that had both, and renames in place on one that had the first", () => {
    const verdict = renameVerdict("ai", "WORK", all);
    assert.equal(verdict.kind, "join");
    const to = verdict.kind === "join" ? verdict.to : "";
    assert.deepEqual(renamedTags(["x", "ai", "work"], "ai", to), ["x", "work"]);
    assert.deepEqual(renamedTags(["x", "ai"], "ai", to), ["x", "work"]);
    assert.deepEqual(renamedTags(["x"], "ai", to), ["x"]);
  });

  it("deletes by the rule that takes a tag off one document", () => {
    assert.deepEqual(withoutTag(["x", "AI", "y"], "ai"), ["x", "y"]);
  });
});

describe("renaming and deleting tags (D333) - the page", () => {
  const page = file("src/reader/reader.html");
  const css = file("src/reader/reader.css").replace(/\/\*[\s\S]*?\*\//g, "");

  it("has its way in at the foot of the list of tags the filter drops, a finger high", () => {
    const panel = page.slice(page.indexOf('id="library-tag-panel"'), page.indexOf('id="library-pick-line"'));
    const list = panel.indexOf('id="library-tag-list"');
    const door = panel.indexOf('id="library-tag-manage"');
    assert.ok(list !== -1 && door > list, "the way in is not under the rows");
    assert.match(panel, /<button type="button" id="library-tag-manage" class="tag-panel-manage" data-i18n="reader_tags_manage">\s*Rename or delete tags\s*<\/button>/);
    assert.match(css, /\.tag-panel-manage \{[^}]*min-height: 44px;[^}]*border-top: 1px solid var\(--ui-separator\);/);
    // The foot's row is taken out of the rows' share of a low window.
    assert.match(css, /\.tag-panel > \.tag-list \{\s*max-height: min\(calc\(7\.5 \* 44px\), calc\(40dvh - 44px\)\);/);
    // The drop-down clips what is drawn outside it: the keyboard's ring is inside.
    assert.match(css, /\.tag-panel-manage:focus-visible \{\s*outline-offset: -2px;/);
  });

  it("is a window of its own: a field that finds a tag, the rows, what was done, and the way out", () => {
    const from = page.indexOf('<dialog id="tags-manage-dialog"');
    assert.ok(from > page.indexOf('<dialog id="tags-dialog"'), "the window does not follow the Tags window");
    const dialog = page.slice(from, page.indexOf("</dialog>", from));
    assert.match(dialog, /<dialog id="tags-manage-dialog" class="note-dialog tags-dialog" aria-labelledby="tags-manage-heading">/);
    assert.match(dialog, /<h2 id="tags-manage-heading" data-i18n="reader_tags_manage">Rename or delete tags<\/h2>/);
    assert.match(dialog, /id="tags-manage-find"\s+class="title-field"[\s\S]*?data-i18n-placeholder="reader_tags_find"[\s\S]*?data-i18n-aria-label="reader_tags_find"\s+hidden/);
    assert.match(dialog, /id="tags-manage-list"\s+class="tag-list"\s+role="group"\s+aria-label="Tags"\s+data-i18n-aria-label="reader_tags"/);
    assert.match(dialog, /<p id="tags-manage-none" class="hint tags-empty" data-i18n="reader_tags_manage_none" hidden>\s*No tag has these letters\.\s*<\/p>/);
    assert.match(dialog, /<p id="tags-manage-status" class="hint tags-empty tags-manage-status" role="status"><\/p>/);
    // No Save for the whole window: each change is written at its own press.
    assert.match(dialog, /<p class="note-acts">\s*<button type="button" id="tags-manage-done" data-i18n="close">Close<\/button>\s*<\/p>/);
    assert.doesNotMatch(dialog, /action_save|action_cancel/);
    const order = ["tags-manage-find", "tags-manage-list", "tags-manage-none", "tags-manage-status", "tags-manage-done"].map((id) => dialog.indexOf(`id="${id}"`));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), "the window's parts are not in reading order");
    assert.match(dialog, /<template id="tag-rename-icon">/);
    assert.match(dialog, /<template id="tag-cancel-icon">/);
  });

  it("gives each act a finger's square, and the row no hover of its own", () => {
    assert.match(css, /\.tag-manage-act \{[^}]*width: 44px;\s*height: 44px;/);
    assert.match(css, /\.tag-manage-row \{[^}]*flex-wrap: wrap;[^}]*min-height: 44px;/);
    assert.doesNotMatch(css, /\.tag-manage-row:hover/);
    // A long name is cut on the acts' line, not sent to a line of its own.
    assert.match(css, /\.tag-manage-row > \.tag-row-name \{\s*flex: 1 1 0;/);
    // What a change will do stands on a line of its own under the name.
    assert.match(css, /\.tag-manage-hint \{\s*flex: 0 0 100%;/);
    assert.match(css, /\.tag-manage-field \{\s*flex: 1 1 100%;[^}]*font: inherit;\s*font-size: 1rem;/);
    // Two acts wider than the row stand one under the other, not past its edge.
    assert.match(css, /\.tag-manage-acts \{[^}]*flex-wrap: wrap;\s*justify-content: flex-end;/);
    // The question wears the asking dress of the page's other deletions.
    assert.match(css, /\.tag-manage-sure \{[^}]*border-color: var\(--page-accent\);\s*background: color-mix\(in srgb, var\(--page-accent\) 12%, transparent\);/);
    assert.match(css, /\.tags-manage-status:empty \{\s*margin: 0;/);
  });
});

describe("renaming and deleting tags (D333) - the window's hands", () => {
  const script = file("src/reader/tags-manage.js");

  it("writes names as text and as a field's value, never as markup", () => {
    assert.doesNotMatch(script, /innerHTML|insertAdjacentHTML|outerHTML/);
    assert.match(bodyOf(script, "plainRow"), /name\.textContent = tag\.name;/);
    assert.match(bodyOf(script, "renamingRow"), /field\.value = tag\.name;/);
  });

  it("draws a row with the name, the number of documents and the two acts, named for the tag", () => {
    const row = bodyOf(script, "plainRow");
    assert.match(row, /count\.textContent = tag\.count\.toLocaleString\(\);/);
    assert.match(row, /button\("rename", t\("reader_tags_manage_rename", tag\.name\), glyph\(renameIcon\)\)/);
    assert.match(row, /button\("delete", t\("reader_tags_manage_delete", tag\.name\), glyph\(deleteIcon\)\)/);
    assert.match(row, /row\.append\(name, count, rename, remove\);/);
  });

  it("asks a deletion twice on one spot, and says what it takes", () => {
    const asking = bodyOf(script, "askingRow");
    // The question is the row's last act, where the bin stood, with the way
    // back before it and the sentence under the name.
    assert.match(asking, /for \(const act of row\.querySelectorAll\("button"\)\) act\.remove\(\);/);
    assert.match(asking, /t\("reader_tags_manage_delete_confirm", tag\.name\),\s*t\("reader_delete_confirm"\),\s*"tag-manage-sure",/);
    assert.match(asking, /row\.append\(back, sure, hint\(plural\(tag\.count, "reader_tags_manage_delete_ask"\)\)\);/);
    assert.match(asking, /sure\.addEventListener\("click", \(\) => void remove\(tag\)\);/);
    // The first press only asks.
    assert.match(bodyOf(script, "plainRow"), /remove\.addEventListener\("click", \(\) => change\(\{ kind: "delete", name: tag\.name \}\)\);/);
  });

  it("says what a typed name would do before the press, and saves only a name that changes something", () => {
    const renaming = bodyOf(script, "renamingRow");
    assert.match(renaming, /const verdict = renameVerdict\(tag\.name, field\.value, names\);/);
    assert.match(renaming, /save\.disabled = verdict\.kind === "none";/);
    assert.match(renaming, /save\.textContent = verdict\.kind === "join" \? t\("reader_tags_manage_join"\) : t\("action_save"\);/);
    assert.match(renaming, /joins\.hidden = verdict\.kind !== "join";\s*joins\.textContent = verdict\.kind === "join" \? t\("reader_tags_manage_join_hint", verdict\.to\) : "";/);
    assert.match(renaming, /field\.addEventListener\("input", judge\);/);
    // Enter saves, unless it closes a word an input method is composing.
    assert.match(renaming, /if \(event\.key !== "Enter" \|\| event\.isComposing\) return;\s*event\.preventDefault\(\);\s*take\(\);/);
    assert.match(renaming, /if \(verdict\.kind !== "none"\) void rename\(tag, verdict\.to, row\);/);
  });

  it("changes one row at a time, and puts the focus where the next press is", () => {
    const changing = bodyOf(script, "change");
    assert.match(changing, /if \(writing\) return;/);
    assert.match(changing, /field\.focus\(\{ preventScroll: true \}\);\s*field\.select\(\);/);
    assert.match(changing, /const sure = row\?\.querySelector\('\[data-act="confirm"\]'\);\s*if \(sure instanceof HTMLElement\) sure\.focus\(\{ preventScroll: true \}\);/);
    // Typing in the field that finds a tag lets an open change go.
    assert.match(script, /find\?\.addEventListener\("input", \(\) => \{[\s\S]*?changing = null;\s*draw\(\);/);
  });

  it("shows a row that is being changed whole: the box scrolls to it, and nothing else does", () => {
    // Chrome: the acts of a rename and the sentence of a deletion were cut
    // at the box's foot, because the row grows where it stands.
    const keep = bodyOf(script, "keepInView");
    assert.match(keep, /if \(list === null \|\| row === null \|\| !row\.isConnected\) return;/);
    assert.match(keep, /if \(own\.bottom > bottom\) list\.scrollTop \+= Math\.min\(own\.bottom - bottom, own\.top - top\);\s*else if \(own\.top < top\) list\.scrollTop -= top - own\.top;/);
    assert.doesNotMatch(script, /scrollIntoView/);
    assert.match(bodyOf(script, "change"), /const row = rowOf\(next\.name\);\s*keepInView\(row\);/);
    // The line about joining two tags appears under the typing hand.
    assert.match(bodyOf(script, "renamingRow"), /joins\.textContent = [^;]+;\s*(?:\/\/[^\n]*\n\s*)*keepInView\(row\);/);
    assert.match(bodyOf(script, "busy"), /line\.textContent = t\("reader_tags_manage_busy", [^;]+;\s*keepInView\(row\);/);
  });

  it("lets Escape take back an open change before it closes the window", () => {
    assert.match(script, /dialog\?\.addEventListener\("cancel", \(event\) => \{\s*if \(changing === null \|\| writing\) return;\s*event\.preventDefault\(\);\s*change\(null\);\s*\}\);/);
  });

  it("holds every row still while a change is written, and counts the documents", () => {
    const busy = bodyOf(script, "busy");
    assert.match(busy, /writing = true;\s*if \(list !== null\) list\.inert = true;/);
    assert.match(busy, /if \(row === null \|\| all < 2\) return;/);
    assert.match(busy, /t\("reader_tags_manage_busy", \[done\.toLocaleString\(\), all\.toLocaleString\(\)\]\)/);
  });

  it("shows the tags as they stand after the write, says what was done or that it was not, and shuts with the last tag", () => {
    const settle = bodyOf(script, "settle");
    assert.match(settle, /writing = false;\s*changing = null;\s*if \(list !== null\) list\.inert = false;\s*if \(outcome !== null\) tags = outcome\.tags;/);
    assert.match(settle, /status\.textContent = outcome\?\.landed === true \? done : t\("reader_list_write_failed"\);/);
    assert.match(settle, /if \(tags\.length === 0\) \{[\s\S]*?close\(\);\s*return;\s*\}/);
    assert.match(bodyOf(script, "rename"), /joined \? t\("reader_tags_manage_joined", names\) : t\("reader_tags_manage_renamed", names\)/);
    assert.match(bodyOf(script, "remove"), /settle\(outcome, t\("reader_tags_manage_deleted", tag\.name\)\);/);
  });

  it("finds a tag by typed letters over a list longer than its box, which keeps its height", () => {
    const draw = bodyOf(script, "draw");
    assert.match(draw, /tagCloud\(\s*tags\.map\(\(tag\) => tag\.name\),\s*typed,\s*\)\.tags/);
    assert.match(draw, /list\.toggleAttribute\("data-long", tags\.length > LIST_ROWS\);/);
    assert.match(draw, /if \(find !== null\) find\.hidden = tags\.length <= LIST_ROWS;/);
    assert.match(draw, /const at = list\.scrollTop;\s*list\.replaceChildren\(\.\.\.rows\);\s*list\.scrollTop = at;/);
    assert.match(script, /const LIST_ROWS = 5;/);
  });

  it("opens without the keyboard on a device with a finger", () => {
    assert.match(bodyOf(script, "openTagsManage"), /if \(!touch\(\) && find !== null && !find\.hidden\) find\.focus\(\);/);
    assert.match(script, /const touch = \(\) => navigator\.maxTouchPoints > 0;/);
  });
});

describe("renaming and deleting tags (D333) - the reader page", () => {
  const script = file("src/reader/reader.js");

  it("opens from the foot of the filter's list, which shuts, over the tags read from the stores", () => {
    assert.match(script, /libraryTagManage\?\.addEventListener\("click", \(\) => void onTagManagePress\(\)\);/);
    const press = bodyOf(script, "onTagManagePress");
    assert.match(press, /closeTagPanel\(\);/);
    assert.match(press, /tags = await readingListTags\(\);/);
    assert.match(press, /if \(tags\.length === 0\) return;/);
    assert.match(bodyOf(script, "readingListTags"), /return tagUse\(\s*\[\.\.\.metas, \.\.\.books\]\.map\(\(row\) => row\.tags\),\s*uiLocale\(\),\s*\);/);
  });

  it("writes a change to every document that has the tag, articles and books, through the store's own writers", () => {
    const retag = bodyOf(script, "retagDocuments");
    assert.match(retag, /\.filter\(\(meta\) => hasTag\(meta\.tags \?\? \[\], name\)\)/);
    assert.match(retag, /\.filter\(\(book\) => hasTag\(book\.tags \?\? \[\], name\)\)/);
    // One press, one moment for every document the change reaches (D356).
    assert.match(retag, /const at = Date\.now\(\);\s*for \(const doc of docs\) \{/);
    assert.match(retag, /const next = change\(doc\.tags\);\s*if \(doc\.kind === "book"\) await setBookTags\(doc\.id, next, at\);\s*else await setArticleTags\(doc\.id, next, at\);\s*done \+= 1;\s*onStep\(done, docs\.length\);/);
    const press = bodyOf(script, "onTagManagePress");
    assert.match(press, /retagDocuments\(from, \(worn\) => renamedTags\(worn, from, to\), onStep\)/);
    assert.match(press, /retagDocuments\(name, \(worn\) => withoutTag\(worn, name\), onStep\)/);
  });

  it("draws the list again whether or not every write landed, and says which", () => {
    const press = bodyOf(script, "onTagManagePress");
    assert.match(press, /let landed = true;\s*try \{\s*await write\(\);\s*after\?\.\(\);\s*\} catch \{\s*landed = false;\s*\}\s*await refreshLibrary\(\);\s*return \{ tags: await readingListTags\(\), landed \};/);
  });

  it("keeps a renamed tag chosen in the filter under its new name", () => {
    const press = bodyOf(script, "onTagManagePress");
    assert.match(press, /if \(!hasTag\(libraryTags\.tags, from\)\) return;\s*libraryTags = \{ \.\.\.libraryTags, tags: \[\.\.\.renamedTags\(libraryTags\.tags, from, to\)\] \};/);
  });

  it("hands the focus to the Tags button when the window closes: the drop-down it came from is shut", () => {
    assert.match(script, /document\.getElementById\("tags-manage-dialog"\)\?\.addEventListener\("close", \(\) => \{\s*if \(libraryTagsButton !== null && !libraryTagsButton\.hidden\) libraryTagsButton\.focus\(\);\s*\}\);/);
  });

  it("leaves Escape to the window while it is open", () => {
    assert.match(script, /if \(tagsDialogOpen\(\) \|\| tagsManageOpen\(\)\) return;/);
  });
});

describe("tags in Markdown files (D333) - the reader page", () => {
  it("puts a text's own tags on the book it becomes, in the spelling the reading list has", () => {
    const importer = file("src/reader/import-markdown.js");
    assert.match(importer, /tags: await inTheListsSpelling\(parsed\.tags\),/);
    const spelling = bodyOf(importer, "inTheListsSpelling");
    assert.match(spelling, /if \(tags\.length === 0\) return \[\];/);
    assert.match(spelling, /const known = allTags\(\[\.\.\.metas, \.\.\.books\]\.map\(\(row\) => row\.tags\)\);\s*return asTags\(tags\.map\(\(name\) => spelledAs\(name, known\)\)\);/);
    // A list that cannot be read is no reason to lose the file's tags.
    assert.match(spelling, /\} catch \{\s*return asTags\(tags\);\s*\}/);
  });

  it("hands a document's tags to the file it is exported as", () => {
    const exporter = file("src/reader/export-doc.js");
    assert.match(exporter, /markdownWriter\(\{ title: article\.title, source: url, at: article\.savedAt, tags: article\.tags \}, article\.title\)/);
    assert.match(exporter, /markdownWriter\(\{ title: book\.title, source: book\.author, at: book\.addedAt, tags: book\.tags \}, book\.title\)/);
  });
});

describe("renaming, deleting and carrying tags in the user guide (D333)", () => {
  const guide = file("docs/GUIDE.md");

  it("is promised in the user guide: the window, a rename, two tags made one, a deletion asked twice", () => {
    assert.match(guide, /\*\*Rename or delete a tag\.\*\* At the end of the list of tags that the \*\*Tags\*\* button opens, \*\*Rename or delete tags\*\* opens a window with all your tags/);
    assert.match(guide, /the tag has the new name on every document that had it/);
    assert.match(guide, /the button reads \*\*Join\*\*: the two tags become one/);
    assert.match(guide, /A name that differs only in capital letters changes how the tag is spelled\./);
    assert.match(guide, /\*\*Sure\?\*\* stands where the bin was; the second press takes the tag off all of them\. The documents themselves stay\./);
    assert.match(guide, /this window does not take it back/);
    assert.match(guide, /A tag chosen in the filter stays chosen under its new name\./);
  });

  it("is promised in the user guide: tags in a Markdown file, in and out", () => {
    assert.match(guide, /a front matter block's title, author and language are read too, and so are its tags, which become the document's tags/);
    assert.match(guide, /A tag you already have keeps your spelling of it\./);
    assert.match(guide, /The file of a document that has tags starts with a front matter block that lists them/);
    assert.match(guide, /the file of a document with no tags has no such block/);
  });

  it("is promised in the user guide: a document that is on both devices takes the tags a backup has for it when they were changed there later", () => {
    assert.match(guide, /While the box \*\*Take what is newer in the copy too\*\* is ticked, such a document takes the tags it has in a backup of everything when you changed them there later than here/);
  });
});
