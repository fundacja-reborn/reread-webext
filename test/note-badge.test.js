import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { NOTE_BADGE_REACH, noteBadgePlace } from "../src/lib/reader/marks.js";
import { bodyOf } from "./openings.js";

/** @param {string} path */
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

/**
 * The two kinds of face the reader sets, by the numbers their fonts carry:
 * how tall a character's box is and how far below its top the capitals
 * begin, both in ems (Georgia; the system sans of macOS).
 */
const FACES = [
  { name: "serif", box: 1.136, capitals: 0.224 },
  { name: "sans", box: 1.193, capitals: 0.247 },
];
const SIZES = [14, 16, 18, 20, 24, 28];

/**
 * The drawing of a badge standing by a mark's last character, and the lines
 * it must stay between.
 *
 * @param {{ box: number, capitals: number }} face
 * @param {number} fontSize
 * @param {number} leading the line's height in ems; NaN for a block that does not say
 */
function drawn(face, fontSize, leading) {
  const height = face.box * fontSize;
  const tail = { top: 500, bottom: 500 + height, left: 290, right: 300, width: 10, height };
  const lineHeight = leading * fontSize;
  const place = noteBadgePlace(tail, lineHeight);
  const left = place.left + NOTE_BADGE_REACH / 2 - place.size / 2;
  const top = place.top + NOTE_BADGE_REACH / 2 - place.size / 2;
  return {
    size: place.size,
    left,
    top,
    bottom: top + place.size,
    // Where this line's capitals begin, and where the line above ends - its
    // box's foot, which is where its descenders reach.
    capitals: tail.top + face.capitals * fontSize,
    lineAbove: tail.top - (lineHeight - height),
    tail,
  };
}

describe("the badge of a noted mark (D350)", () => {
  it("stands after the mark, never over its own last letter", () => {
    for (const face of FACES) {
      for (const fontSize of SIZES) {
        const badge = drawn(face, fontSize, 1.65);
        assert.ok(badge.left >= badge.tail.right, `${face.name} ${fontSize}px: the drawing starts inside the mark`);
        assert.ok(badge.left - badge.tail.right <= 3, `${face.name} ${fontSize}px: the drawing drifted off the mark`);
      }
    }
  });

  it("stays above the capitals of the word after the mark", () => {
    // The report: a mark ending mid-line had the sheet drawn over the first
    // letter of the next word ("Throw" read "hrow").
    for (const face of FACES) {
      for (const fontSize of SIZES) {
        for (const leading of [1.4, 1.65, 1.9]) {
          const badge = drawn(face, fontSize, leading);
          assert.ok(
            badge.bottom <= badge.capitals + 0.5,
            `${face.name} ${fontSize}px at ${leading}: ${(badge.bottom - badge.capitals).toFixed(2)}px into the capitals`,
          );
        }
      }
    }
  });

  it("stays below the line above at the normal and the loose leading", () => {
    for (const face of FACES) {
      for (const fontSize of SIZES) {
        for (const leading of [1.65, 1.9]) {
          const badge = drawn(face, fontSize, leading);
          assert.ok(
            badge.top >= badge.lineAbove - 0.5,
            `${face.name} ${fontSize}px at ${leading}: ${(badge.lineAbove - badge.top).toFixed(2)}px into the line above`,
          );
        }
      }
    }
  });

  it("is the smallest drawing at the tight leading, and reaches a quarter of a character at most into the line above", () => {
    // The named cost: the gap between tight lines is narrower than a
    // drawing that still reads as a sheet.
    for (const face of FACES) {
      for (const fontSize of SIZES) {
        const badge = drawn(face, fontSize, 1.4);
        assert.ok(badge.lineAbove - badge.top <= badge.tail.height * 0.25, `${face.name} ${fontSize}px`);
      }
    }
    assert.equal(drawn(FACES[0] ?? { box: 1, capitals: 0.2 }, 14, 1.4).size, 10);
  });

  it("is as large as the gap allows, between a sheet that still reads and a footnote", () => {
    for (const face of FACES) {
      for (const fontSize of SIZES) {
        for (const leading of [1.4, 1.65, 1.9, Number.NaN]) {
          const { size } = drawn(face, fontSize, leading);
          assert.ok(Number.isInteger(size) && size >= 10 && size <= 16, `${face.name} ${fontSize}px at ${leading}: ${size}`);
        }
      }
    }
    // Smaller than the 18px sheet it replaces at the default size, and it
    // grows with the text.
    const serif = FACES[0] ?? { box: 1, capitals: 0.2 };
    assert.equal(drawn(serif, 18, 1.65).size, 13);
    assert.ok(drawn(serif, 28, 1.65).size > drawn(serif, 14, 1.65).size);
  });

  it("answers for a block whose line height is not a number", () => {
    const place = noteBadgePlace({ top: 10, bottom: 30, left: 0, right: 8, width: 8, height: 20 }, Number.NaN);
    assert.ok(Number.isFinite(place.left) && Number.isFinite(place.top));
  });

  it("keeps the press square the stylesheet draws around the drawing", async () => {
    const sheet = await read("../src/reader/reader.css");
    const at = sheet.indexOf(".mark-note-badge {");
    const rule = sheet.slice(at, sheet.indexOf("}", at));
    assert.match(rule, new RegExp(`width:\\s*${NOTE_BADGE_REACH}px;`));
    assert.match(rule, new RegExp(`height:\\s*${NOTE_BADGE_REACH}px;`));

    // The glyph is one em of the badge, and the badge's font size is the
    // drawing's side as `noteBadgePlace` counted it for that mark.
    const glyph = sheet.slice(sheet.indexOf(".mark-note-badge .reader-icon {"));
    assert.match(glyph.slice(0, glyph.indexOf("}")), /width:\s*1em;\s*height:\s*1em;/);

    const reader = await read("../src/reader/reader.js");
    const body = bodyOf(reader, "showNoteBadges");
    assert.ok(body.includes("getComputedStyle(line).lineHeight"), "the badge no longer reads the line's height");
    assert.ok(body.includes("noteBadgePlace(last, leading)"));
    assert.ok(body.includes("badge.style.fontSize = `${place.size}px`;"));
    assert.ok(body.includes("document.documentElement.clientWidth - NOTE_BADGE_REACH - 2"));
  });
});
