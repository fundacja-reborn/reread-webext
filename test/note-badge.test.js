import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { SIZE } from "../src/lib/config.js";
import { NOTE_BADGE_REACH, noteBadgePlace } from "../src/lib/reader/marks.js";
import { bodyOf } from "./openings.js";

/** @param {string} path */
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

/**
 * The two kinds of face the reader sets, by the numbers their fonts carry:
 * how tall a character's box is, how far below its top the capitals begin
 * and how far below the baseline the box reaches, all in ems (Georgia; the
 * system sans of macOS).
 */
const FACES = [
  { name: "serif", box: 1.136, capitals: 0.225, descent: 0.219 },
  { name: "sans", box: 1.193, capitals: 0.247, descent: 0.241 },
];

/** Every text size the Aa panel can reach. */
const SIZES = Array.from({ length: SIZE.max - SIZE.min + 1 }, (_, step) => SIZE.min + step);

/** The article's three leadings (reader.css, D225). */
const TIGHT = 1.4;
const NORMAL = 1.65;
const LOOSE = 1.9;

/**
 * The drawing of a badge standing by a mark's last character, and the lines
 * it has to stay between.
 *
 * @param {{ box: number, capitals: number, descent: number }} face
 * @param {number} fontSize
 * @param {number} leading the line's height in ems
 */
function drawn(face, fontSize, leading) {
  const height = face.box * fontSize;
  const tail = { top: 500, bottom: 500 + height, left: 290, right: 300, width: 10, height };
  const lineHeight = leading * fontSize;
  const place = noteBadgePlace(tail, lineHeight);
  return {
    size: place.size,
    left: place.left,
    top: place.top,
    bottom: place.top + place.size,
    // Where this line's capitals begin, where the line above ends - the
    // foot of its box, which is as far as its descenders reach - and how
    // much of that box is the descenders' room.
    capitals: tail.top + face.capitals * fontSize,
    lineAbove: tail.top - (lineHeight - height),
    descenders: face.descent * fontSize,
    tail,
  };
}

/**
 * @param {(badge: ReturnType<typeof drawn>, where: string) => void} check
 * @param {number[]} leadings
 * @param {number[]} [sizes]
 */
function everywhere(check, leadings, sizes = SIZES) {
  for (const face of FACES) {
    for (const fontSize of sizes) {
      for (const leading of leadings) {
        check(drawn(face, fontSize, leading), `${face.name} ${fontSize}px at ${leading}`);
      }
    }
  }
}

describe("the badge of a noted mark (D350)", () => {
  it("begins four pixels after the box it stands by, clear of a selected mark's end pin", async () => {
    everywhere((badge, where) => assert.equal(badge.left, badge.tail.right + 4, where), [TIGHT, NORMAL, LOOSE]);

    // The pin the four pixels are counted from: two wide, one past the edge.
    const reader = await read("../src/reader/reader.js");
    assert.ok(reader.includes("markPinEnd.style.left = `${Math.round(last.right + window.scrollX + 1)}px`;"));
    const sheet = await read("../src/reader/reader.css");
    const pin = sheet.slice(sheet.indexOf(".mark-pin {"));
    assert.match(pin.slice(0, pin.indexOf("}")), /width:\s*2px;/);
  });

  it("stays clear of the capitals of the word after the mark, at every size and leading", () => {
    // The report: a mark ending in the middle of a line had the sheet drawn
    // over the first letter of the next word ("Throw" read "hrow").
    everywhere(
      (badge, where) =>
        assert.ok(
          badge.bottom <= badge.capitals - 0.5,
          `${where}: ${(badge.capitals - badge.bottom).toFixed(2)}px above the capitals`,
        ),
      [TIGHT, NORMAL, LOOSE],
    );
  });

  it("stays clear of the line above at the normal and the loose leading, at every size", () => {
    everywhere(
      (badge, where) =>
        assert.ok(
          badge.top >= badge.lineAbove + 0.5,
          `${where}: ${(badge.top - badge.lineAbove).toFixed(2)}px below the line above`,
        ),
      [NORMAL, LOOSE],
    );
  });

  it("pays the tight leading upward, and only out of the descenders' room", () => {
    // The named cost: tight lines leave less room than a drawing that still
    // reads as a sheet. What does not fit goes up, into the strip the line
    // above keeps for its descenders - never as far as that line's baseline,
    // and never into this line's capitals (tested above).
    everywhere(
      (badge, where) =>
        assert.ok(
          badge.lineAbove - badge.top <= badge.descenders,
          `${where}: ${(badge.lineAbove - badge.top).toFixed(2)}px up, ${badge.descenders.toFixed(2)}px of room`,
        ),
      [TIGHT],
    );
  });

  it("is as large as the room allows, between a sheet that still reads and a footnote", () => {
    everywhere(
      (badge, where) => {
        assert.ok(Number.isInteger(badge.size) && badge.size >= 8 && badge.size <= 16, `${where}: ${badge.size}`);
        // Never under half the character's box, less the rounding.
        assert.ok(badge.size > Math.min(16, badge.tail.height * 0.5) - 1, `${where}: ${badge.size}`);
      },
      [TIGHT, NORMAL, LOOSE],
    );
    const serif = FACES[0] ?? { box: 1, capitals: 0.2, descent: 0.2 };
    // Smaller than the 18px sheet it replaces, and it grows with the text
    // and with the leading.
    assert.equal(drawn(serif, 18, NORMAL).size, 11);
    assert.equal(drawn(serif, 18, TIGHT).size, 10);
    assert.equal(drawn(serif, 18, LOOSE).size, 15);
    assert.equal(drawn(serif, 14, NORMAL).size, 8);
    assert.equal(drawn(serif, 28, NORMAL).size, 16);
  });

  it("reads a line height that is not a positive number as a tight line", () => {
    // `normal` parses to NaN, and a mark that ends on a raised footnote
    // number reads that number's own line height, which is zero.
    const tail = { top: 10, bottom: 30, left: 0, right: 8, width: 8, height: 20 };
    for (const lineHeight of [Number.NaN, 0]) {
      const place = noteBadgePlace(tail, lineHeight);
      assert.equal(place.size, 10);
      assert.equal(place.left, 12);
      assert.equal(place.top, 10 + 4 - 1 - 10);
    }
  });

  it("keeps the press square the stylesheet draws, centred on the drawing", async () => {
    const sheet = await read("../src/reader/reader.css");
    const at = sheet.indexOf(".mark-note-badge {");
    const rule = sheet.slice(at, sheet.indexOf("}", at));
    assert.match(rule, new RegExp(`width:\\s*${NOTE_BADGE_REACH}px;`));
    assert.match(rule, new RegExp(`height:\\s*${NOTE_BADGE_REACH}px;`));
    assert.match(rule, /align-items:\s*center;/);
    assert.match(rule, /justify-content:\s*center;/);

    // The glyph is one em of the badge, and the badge's font size is the
    // drawing's side as `noteBadgePlace` counted it for that mark.
    const glyph = sheet.slice(sheet.indexOf(".mark-note-badge .reader-icon {"));
    assert.match(glyph.slice(0, glyph.indexOf("}")), /width:\s*1em;\s*height:\s*1em;/);

    const reader = await read("../src/reader/reader.js");
    const body = bodyOf(reader, "showNoteBadges");
    assert.ok(body.includes("getComputedStyle(line).lineHeight"), "the badge no longer reads the line's height");
    assert.ok(body.includes("noteBadgePlace(pastNoteMark(range, last), leading)"));
    assert.ok(body.includes("const inset = (NOTE_BADGE_REACH - place.size) / 2;"));
    assert.ok(body.includes("badge.style.fontSize = `${place.size}px`;"));
    assert.ok(body.includes("Math.round(place.left + window.scrollX) - inset"));
    assert.ok(body.includes("Math.round(place.top + window.scrollY) - inset"));
    assert.ok(body.includes("document.documentElement.clientWidth - NOTE_BADGE_REACH - 2"));
  });

  it("stands past a footnote's number that follows the mark", async () => {
    // A raised number takes the spot the badge takes, and a mark drawn to
    // the end of an annotated sentence ends right before one (D349).
    const reader = await read("../src/reader/reader.js");
    const body = bodyOf(reader, "pastNoteMark");
    assert.ok(body.includes("next.matches(NOTE_MARK) ? next : next.querySelector(NOTE_MARK)"));
    // Only a number glued to the mark's end, on the mark's own line.
    assert.ok(body.includes('range.endOffset < (end.textContent ?? "").length'));
    assert.ok(body.includes("box.top >= last.bottom || box.bottom <= last.top"));
    // The line is still read off the letter: only the right edge moves.
    assert.ok(body.includes("top: last.top,") && body.includes("height: last.height,"));
    assert.ok(body.includes("right: box.right,"));
  });
});
