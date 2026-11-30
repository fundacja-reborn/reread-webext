/**
 * The pages of a document laid out as one long column (D233), and where each
 * begins - without a DOM, for the reason `paging.js` gives about its own
 * arithmetic: the rule decides what a reader on an e-ink panel sees at every
 * turn, and every case of it has to run under `node --test`.
 *
 * The document stays the window's scroller (D59). What the paged layout adds
 * is a table of page tops - document coordinates a turn scrolls to, one under
 * the stuck chrome - cut so that a page begins with a whole line and ends
 * with one: a block that fits goes on the page, a block cut by the page's
 * edge is opened into its lines and cut between two of them, and whatever
 * stands past the cut opens the next page. The line cut at the foot of the
 * window is hidden by the curtain (`curtain` below), so no page ever shows
 * half a sentence at either end - what a page of paper does, and what the
 * browser's own paging cannot do (D127, D143: it knows neither the lines nor
 * the bar).
 *
 * Boxes are `{top, bottom}` in document coordinates. The lines of a block are
 * asked for only when the block is cut, because measuring every line of every
 * block is the one cost that grows with the article, and one page cuts one or
 * two blocks.
 */

import { FOLD_REACH } from "./position.js";

/** @typedef {{ top: number, bottom: number }} Box */

/**
 * Within a pixel is on the line: rects come back fractional, and a line
 * ending a hair past the page's edge is a line that fits.
 */
const EPS = 1;

/** @typedef {{ index: number, top: number, bottom: number }} Block */

/**
 * Where every page begins.
 *
 * Cut from the document's head by default: page after page down the flow.
 * Given an `anchor` - the top of the page being read, when the band was
 * cut short or long by a bar standing up, the count's footer, the browser's
 * own bar sliding in (D238) - the pages are cut from the anchor both ways:
 * on from it exactly as from the head, and back from it so that the page
 * before ends exactly on it. The page being read keeps its first line
 * whatever the band did, and only its foot moves; a table cut from the head
 * again moved the first line of every page after the change, and on an
 * e-ink panel a moved page is a full refresh and a lost place (Michał's
 * smoke, 2026-09-17: the page began a paragraph earlier once the pen was
 * out). The named artefact: the first page of the part may come up short,
 * the way the last page of a chapter does. An anchor at the head, or past
 * the flow's end, is no anchor.
 *
 * @param {Box[]} blocks the flow's blocks in order, document coordinates;
 *   boxes without height are skipped (a hidden row measures as nothing)
 * @param {(index: number) => Box[]} linesOf the line boxes of one block,
 *   sorted by top - asked only for a block the page's edge cuts; an empty
 *   answer means a block with no lines to cut between (a picture, a rule)
 * @param {number} height the readable band's height - one page's worth
 * @param {number} [first] where the first page begins - what the window
 *   shows under the stuck chrome before anything has scrolled, breathing
 *   room and all; the first block's top when not given
 * @param {number} [anchor] the top of a page to keep - a line's top, or a
 *   block's - from which the table is cut both ways
 * @returns {number[]} the top of every page, ascending; one page at least
 */
export function pageTops(blocks, linesOf, height, first, anchor) {
  /** @type {Block[]} */
  const flow = [];
  for (const [index, box] of blocks.entries()) {
    if (box.bottom - box.top > 0) flow.push({ index, top: box.top, bottom: box.bottom });
  }
  const start = first ?? flow[0]?.top ?? 0;
  if (flow.length === 0 || !(height > 0)) return [start];
  const end = flow[flow.length - 1]?.bottom ?? start;
  if (anchor === undefined || anchor <= start + EPS || anchor >= end - EPS) {
    return pagesOn(flow, linesOf, height, start);
  }
  const back = pagesBack(flow, linesOf, height, anchor, start);
  // The head's page is what is left above the pages cut back - unless the
  // cut reached the first block itself, and the only thing left is the
  // paper above it: then that page is the head's, and nobody is shown a
  // page of margin.
  const highest = back[back.length - 1];
  const head = highest !== undefined && highest <= (flow[0]?.top ?? start) + EPS ? highest : start;
  if (head !== start) back.pop();
  return [head, ...back.reverse(), ...pagesOn(flow, linesOf, height, anchor)];
}

/**
 * The pages from `top` on, `top` itself the first.
 *
 * @param {Block[]} flow
 * @param {(index: number) => Box[]} linesOf
 * @param {number} height
 * @param {number} top
 * @returns {number[]}
 */
function pagesOn(flow, linesOf, height, top) {
  const tops = [top];
  let at = 0;
  // Whatever stands wholly above the first page is not on any page.
  while (at < flow.length && (flow[at]?.bottom ?? 0) <= top + EPS) at += 1;
  for (;;) {
    const limit = top + height;
    // The first block not wholly on this page: cut by the edge, or below it.
    let cut = at;
    while (cut < flow.length && (flow[cut]?.bottom ?? 0) <= limit + EPS) cut += 1;
    const block = flow[cut];
    if (block === undefined) return tops;

    let next;
    if (block.top >= limit - EPS) {
      // The block begins past the edge: it opens the next page whole.
      next = block.top;
    } else {
      const lines = linesOf(block.index);
      const line = lines.find((one) => one.bottom > limit + EPS);
      if (line === undefined) {
        // Every line fits and only the box's own foot runs past the edge - or
        // a block with no lines at all. One that began on this page and would
        // fit on a page of its own moves whole (a picture is never cut in
        // two); one taller than a page, or one that began above this page,
        // is cut at the edge and goes on.
        const fits = block.bottom - block.top <= height + EPS;
        next = lines.length === 0 && fits && block.top > top + EPS ? block.top : limit;
      } else if (line.top <= top + EPS) {
        // The cut line is the page's first - a line taller than the page.
        next = limit;
      } else {
        next = line.top;
      }
    }
    // A page has to move the reading on: whatever the measurement said, the
    // next page begins below this one.
    if (next <= top + EPS) next = limit;
    tops.push(next);
    top = next;
    at = cut;
  }
}

/**
 * The pages above `bottom`, the nearest first: each ends exactly where the
 * one below begins and opens on the earliest line from which everything
 * down to that edge fits the band - the mirror of `pagesOn`, cut upward.
 * Stops above `start`, the head's own page, which takes whatever is left
 * however short it comes up.
 *
 * @param {Block[]} flow
 * @param {(index: number) => Box[]} linesOf
 * @param {number} height
 * @param {number} bottom
 * @param {number} start
 * @returns {number[]} tops, descending
 */
function pagesBack(flow, linesOf, height, bottom, start) {
  /** @type {number[]} */
  const tops = [];
  for (;;) {
    const limit = bottom - height;
    // What is left fits the head's page.
    if (limit <= start + EPS) return tops;
    // The last block not wholly on this page: cut by the edge, or above it.
    let cut = -1;
    while (cut + 1 < flow.length && (flow[cut + 1]?.top ?? Infinity) < limit - EPS) cut += 1;
    const block = flow[cut];
    // The block after it is the first that may open this page whole - if it
    // stands above the edge at all.
    const after = flow[cut + 1];
    const opener = after !== undefined && after.top < bottom - EPS ? after.top : null;

    let top;
    if (block === undefined) {
      // No block begins above the edge: the page opens with the flow's
      // first, and the paper above that is nobody's page.
      top = opener ?? limit;
    } else if (block.bottom <= limit + EPS) {
      // The block ends above the edge: the page opens with the next one.
      top = opener ?? limit;
    } else {
      const lines = linesOf(block.index);
      const line = lines.find((one) => one.top >= limit - EPS);
      if (line === undefined) {
        // No line begins on this page: every line stands above the edge and
        // only the box's own foot reaches past it, or the edge runs through
        // the block's last line - a picture, which is one line however tall
        // - or through a block with no lines at all.
        const fits = block.bottom - block.top <= height + EPS;
        if ((lines.length > 0 || fits) && opener !== null) {
          // It moves whole onto the page before, and this page opens with
          // the next block.
          top = opener;
        } else {
          // Nothing else begins between the block and the page below, so
          // the page holds what the edge runs through and nothing more: the
          // block itself when it has no lines, its last line otherwise. One
          // that fits a page opens this page whole - a band's worth from
          // its top shows all of it, and what is left under it down to the
          // page below is margin. Cut at the edge instead, the page opened
          // a few pixels into a cover that filled the band, with the top of
          // the picture left on the head's page (Michał's report,
          // 2026-09-21). One taller than a page is cut at the edge, as the
          // forward cut cuts it.
          const held = lines.length === 0 ? block : (lines.find((one) => one.bottom > limit + EPS) ?? null);
          top = held !== null && held.top < limit && held.bottom - held.top <= height + EPS ? held.top : limit;
        }
      } else if (line.bottom >= bottom - EPS) {
        // The line found is the page's last and only - taller than the page.
        top = limit;
      } else {
        top = line.top;
      }
    }
    // A page has to reach back: whatever the measurement said, this page
    // begins above the one below it.
    if (top >= bottom - EPS) top = limit;
    if (top <= start + EPS) return tops;
    tops.push(top);
    bottom = top;
  }
}

/**
 * The page a document coordinate falls on: the last page beginning at or
 * above it. Before the first page is the first page.
 *
 * @param {number[]} tops
 * @param {number} y
 * @returns {number}
 */
export function pageAt(tops, y) {
  let page = 0;
  for (const [index, top] of tops.entries()) {
    if (top <= y + EPS) page = index;
    else break;
  }
  return page;
}

/**
 * The page a remembered block reopens on.
 *
 * The reading position names a block: the one under the first line of the
 * page being read, which is the block that line stands in or, with the line
 * in no block (the head of an article, a gap), the first block under it
 * (`blockAtLine`, `FOLD_REACH` in `position.js`). Most pages of prose open
 * in the middle of a paragraph that began at the foot of the page before,
 * so the page the block's first line stands on is the page BEFORE the one
 * that was read. Landing there reopened three pages of ordinary prose in
 * four a page early - and a page earlier again at every reopening that
 * turned nothing, since the save taken on the page landed on names the
 * block that page opens in (Michał's report, 2026-11-17).
 *
 * So the answer is the save's own rule read backwards: the page under
 * whose first line the save would have named this block. A block inside a
 * page, with another block above it there, is named on no page of this
 * table - the position was saved over other pages, or by scrolling - and
 * reopens on the page it stands on. A block named on several pages - one
 * taller than a page, or the first under a page's head that runs on over
 * the next - is told apart by the stored percent, which read by pages is
 * the page out of the pages (`pagePercent`); with nothing to tell them
 * apart, the earliest, which may repeat text and never skips any.
 *
 * Exact while the pages are cut as they were when the position was saved.
 * Cut otherwise - another window, another type size, a table that was cut
 * from the page being read (D238) - the block's lines may fall on two
 * pages either of which could be the one meant; the block alone cannot say
 * which, and the answer is then within a page of the place.
 *
 * @param {number[]} tops
 * @param {Box} block the remembered block, document coordinates
 * @param {number} before where the block before it ends, document
 *   coordinates; `-Infinity` for the first block
 * @param {number} [percent] the position's stored percent, if it has one
 * @returns {number}
 */
export function reopenedPage(tops, block, before, percent) {
  /** @type {number[]} */
  const named = [];
  for (const [index, top] of tops.entries()) {
    const line = top + FOLD_REACH;
    if (line >= block.bottom) break;
    if (line >= before) named.push(index);
  }
  const first = named[0];
  if (first === undefined) return pageAt(tops, block.top);
  if (named.length === 1 || typeof percent !== "number" || !Number.isFinite(percent)) return first;
  let page = first;
  let gap = Infinity;
  for (const one of named) {
    const away = Math.abs(pagePercent(one, tops.length) - percent);
    // Strictly nearer, so that pages the percent cannot tell apart - more
    // than a hundred of them share its whole numbers - answer the earliest.
    if (away < gap) {
      gap = away;
      page = one;
    }
  }
  return page;
}

/**
 * The page of a table that opens on a remembered line (D303), or null when
 * none does and the pages have to be cut from that line (`pageTops` with an
 * anchor) for the document to reopen on it.
 *
 * A page opens on the line when its top stands between `from` and the
 * line's own top: for a line inside a block the two are one coordinate, and
 * for a block's first line `from` is the block's top - a page that opens
 * with a block opens on its edge or on its first line as the cut fell, and
 * either is the same page to its reader.
 *
 * @param {number[]} tops
 * @param {number} from how far up the page may open, document coordinates
 * @param {number} top the line's top
 * @returns {number | null}
 */
export function pageOpeningOn(tops, from, top) {
  const page = pageAt(tops, top);
  const opens = tops[page];
  return opens !== undefined && opens >= from - EPS && opens <= top + EPS ? page : null;
}

/**
 * The picture a page opens on, when the page's first line is a picture's
 * own - or null when the line has a character to be kept by, as every other
 * line has (`pageTops`, the anchor).
 *
 * A page's first line is kept as a place in the text, so that the pages cut
 * again for another band open the same page on it (D238). A character names
 * a line of words; a picture's line has none, and the first character at or
 * under it is the NEXT line's - the caption's, or the paragraph's after the
 * picture. Kept by that one, the page opened on the caption after the next
 * cut and its picture stood a page back: fold the bar away over a page that
 * opens with a picture, and the picture was gone (found 2026-11-30, behind
 * the notice that offers the way back from a picture's place, D319 -
 * closing it cut the pages again and took the picture off the screen).
 *
 * The picture is the one whose box begins on the page's top, with that
 * first character standing under it. A picture set in a line of words has
 * the character beside it, not under it, and the line is kept by the
 * character - words are found again after a re-wrap wherever they went.
 *
 * @param {number} top the page's top, document coordinates
 * @param {Box[]} pictures the boxes of the pictures in the block the page
 *   opens in, in the document's order; a box without height is a picture
 *   out of the layout
 * @param {number} [text] the top of the first character at or under the
 *   page's top; nothing when no character stands there
 * @returns {number | null} which of `pictures`
 */
export function pictureOpening(top, pictures, text) {
  for (const [index, box] of pictures.entries()) {
    if (box.bottom - box.top <= 0 || Math.abs(box.top - top) > EPS) continue;
    return text === undefined || text >= box.bottom - EPS ? index : null;
  }
  return null;
}

/**
 * The page a turn lands on, or null when there is no page that way - which
 * is the caller's cue to turn the part of a book instead. `first` and `last`
 * are the ends of the table, and always land.
 *
 * @param {number[]} tops
 * @param {number} page the page on screen
 * @param {import("./paging.js").PageTurn} turn
 * @returns {number | null}
 */
export function turnTarget(tops, page, turn) {
  if (turn === "first") return 0;
  if (turn === "last") return tops.length - 1;
  const next = turn === "down" ? page + 1 : page - 1;
  return next < 0 || next >= tops.length ? null : next;
}

/**
 * How far above the next page's top the curtain begins. A line's top comes
 * back fractional, and the browser paints a fixed box on whole device pixels:
 * a curtain laid exactly on the line's top was snapped half a pixel down and
 * left the line's anti-aliased first row showing as a faint dotted seam
 * over the footer (Michał's screenshots from Chrome, 2026-09-17). Two pixels
 * reach nothing but leading: the previous line's glyphs end at least a
 * heading's half-leading (three and a half pixels) above the next line's
 * glyph box, and a block's top stands its own half-leading above its first
 * glyphs.
 */
export const CURTAIN_OVERLAP = 2;

/**
 * Where the curtain begins, in window coordinates: a little above where the
 * next page begins (`CURTAIN_OVERLAP`), covering the lines and the pictures
 * the browser would still show under the page's last whole line - the
 * curtain itself runs down to the window's foot, under the footer. Null for
 * the last page, which ends where the document does, and when the next page
 * begins under the footer anyway.
 *
 * @param {number[]} tops
 * @param {number} page the page on screen
 * @param {number} scrollY
 * @param {number} floor where the footer (or a bar) begins, window coordinates
 * @returns {number | null}
 */
export function curtainTop(tops, page, scrollY, floor) {
  const next = tops[page + 1];
  if (next === undefined) return null;
  const top = next - scrollY - CURTAIN_OVERLAP;
  return top >= floor ? null : top;
}

/**
 * Whether the window stands on a page: within a pixel of where a turn to that
 * page would have scrolled it. A page is shown off its top by the bubble's
 * own scrolling (D97, D138) or by a scroll the browser made itself, and then
 * the curtain would cover the wrong lines.
 *
 * @param {number} scrollY
 * @param {number} pageTop the page's top, document coordinates
 * @param {number} fold the lower edge of the stuck chrome
 * @returns {boolean}
 */
export function onPage(scrollY, pageTop, fold) {
  return Math.abs(scrollY - Math.max(0, pageTop - fold)) <= EPS;
}

/**
 * The page to turn to so that a sentence being read stays on screen - or
 * null to stay where the window is, because a line of the sentence already
 * stands on the page shown. A sentence straddling the page's head is read
 * from its start while its head stays behind the curtain: the voice begins
 * a page with the first sentence any part of which is visible, and turning
 * back for its first line turned every such page back (Michał's smoke,
 * 2026-09-17). A sentence with no line on the page - the one that opens
 * the next page, or one far away after a skip - turns to the page its first
 * line stands on. Nothing to measure is nowhere to go.
 *
 * The word being spoken asks with `onward`: a word on a later page - the
 * tail of a long sentence under the foot's curtain - turns the page on, so
 * the reader follows the voice, but a word on an earlier page never turns it
 * back: it belongs to the sentence read from its start behind the head's
 * curtain, and the same smoke's second round watched every such page turn
 * back on its first word.
 *
 * @param {number[]} tops
 * @param {number} page the page on screen
 * @param {number[]} lines the tops of the sentence's or the word's lines,
 *   document coordinates, in reading order
 * @param {boolean} [onward] whether only a page further on may be turned to
 * @returns {number | null}
 */
export function revealTarget(tops, page, lines, onward = false) {
  const first = lines[0];
  if (first === undefined) return null;
  const top = tops[page] ?? 0;
  const next = tops[page + 1] ?? Number.POSITIVE_INFINITY;
  if (lines.some((line) => line >= top - EPS && line < next - EPS)) return null;
  const target = pageAt(tops, first);
  return onward && target < page ? null : target;
}

/**
 * Which way a tap turns the page: the left third of the window turns back,
 * the right third turns on, and the middle - where a thumb rests, and where
 * a tap is most likely aimed at a word - turns nothing. The reading edge is
 * the right one on purpose even in a right-to-left text: a page turns the
 * way the book is held, and the convention every e-reader settled on is the
 * right side for onward.
 *
 * @param {number} x the tap, window coordinates
 * @param {number} width the window's width
 * @returns {import("./paging.js").PageTurn | null}
 */
export function tapZone(x, width) {
  if (!(width > 0) || x < 0 || x > width) return null;
  if (x < width / 3) return "up";
  if (x > (width * 2) / 3) return "down";
  return null;
}

/**
 * What a pointer did between landing and lifting, and where - everything the
 * rules below need to tell a tap meant to turn the page from the hand that
 * is holding the device (D250).
 *
 * The zones stay thirds: narrowing them does not help, because the thumb
 * holding a phone with slim bezels touches the very edge rather than a third
 * of the width, and a narrower zone only makes a deliberate tap harder to
 * land. What tells the two apart is the signature: a resting thumb lies on
 * the glass for seconds, slides, spreads a wide contact, lands within the
 * bezel's reach and usually beside a second finger; a tap is brief, still,
 * small and alone.
 *
 * @typedef {object} TapSignature
 * @property {string} pointerType as `PointerEvent` names it
 * @property {number} downAt when the pointer landed
 * @property {number} upAt when it lifted
 * @property {number} dx how far it travelled before lifting
 * @property {number} dy
 * @property {number | null} width the contact's size, or null when the
 *   device's own numbers say nothing (`blobTrusted`)
 * @property {number | null} height
 * @property {number} x where it landed, window coordinates - what the zone
 *   and the dead strips are read from, because that is the point the hand
 *   chose
 * @property {number} y
 * @property {number} viewportW the window
 * @property {number} viewportH
 * @property {number[]} otherPointers when the other pointers of the moment
 *   landed - a grip puts two contacts down together
 */

/**
 * How long a contact may last and still be a tap. A thumb holding the device
 * lies there for as long as the reading does, so this one test takes most of
 * the accidents. Just under the hold that starts a selection (`HOLD_MS`, 400
 * in `content/select.js`, which is Android's own long-press timing): a
 * contact that nearly became a hold was not a tap either way. The cost,
 * deliberately paid: no "tap and hold to fly through pages", which does not
 * exist here anyway.
 */
export const TAP_HOLD_MS = 350;

/**
 * How far a tap may travel. A grip's contact slides; a tap barely moves. A
 * shade under what the gesture module lets a tap roll as it lifts
 * (`TAP_SLOP`, 10): turning the page is a bigger thing to do by mistake
 * than selecting a word, so it asks for a little more certainty.
 */
export const TAP_DRIFT = 8;

/**
 * How wide a contact may be. A thumb laid on its side reports 35-50 CSS
 * pixels, a fingertip 15-25. Never the only reason to refuse a turn - a
 * large thumb tapping deliberately must still turn the page - which is why
 * it stands beside the tests above rather than in front of them, and why it
 * is skipped entirely on a device whose numbers mean nothing (`blobTrusted`).
 */
export const TAP_BLOB = 28;

/**
 * How close to the window's top edge a tap is taken for a finger that came
 * in from behind the bezel rather than one aimed at the page. The other
 * three edges stand further in (below).
 */
export const TAP_EDGE = 8;

/**
 * The dead strips: down each side, where the bezel is and where a hand
 * wraps, and along the foot, where the thumb holding a phone rests. Nobody
 * aims at the last two dozen pixels of the screen, so the strips cost a
 * deliberate tap nothing - and the corners, where an accidental contact
 * gathers, stop turning pages.
 */
export const TAP_DEAD_SIDE = 24;
export const TAP_DEAD_FOOT = 40;

/**
 * How close together two contacts have to land to be one grip. A thumb that
 * has been resting for seconds is not this - it must not block a deliberate
 * tap - but a second contact arriving with this one is a hand shifting its
 * hold, never a page being turned.
 */
export const TAP_ALONE_MS = 100;

/**
 * Whether a pointer could be asking for a turn at all: the pen never turns
 * a page - it is the highlighter's, and every tap with it in hand is the
 * marker's - and a contact that landed beside another is a grip.
 *
 * @param {TapSignature} tap
 * @returns {boolean}
 */
function meansToTurn(tap) {
  if (tap.pointerType === "pen") return false;
  return !tap.otherPointers.some((at) => Math.abs(at - tap.downAt) <= TAP_ALONE_MS);
}

/**
 * Which way a tap turns the page, or null - the whole signature, not the
 * position alone (D250). Every test has to pass; the order is cheapest
 * first, and each of them is one line of the table in `planning/
 * reread-przewracanie-input-i-sygnal.md`.
 *
 * @param {TapSignature} tap
 * @returns {import("./paging.js").PageTurn | null}
 */
export function tapIntent(tap) {
  if (!meansToTurn(tap)) return null;
  // The strips, and the window's own top edge with them.
  if (tap.x < TAP_DEAD_SIDE || tap.x > tap.viewportW - TAP_DEAD_SIDE) return null;
  if (tap.y < TAP_EDGE || tap.y > tap.viewportH - TAP_DEAD_FOOT) return null;
  if (tap.upAt - tap.downAt >= TAP_HOLD_MS) return null;
  if (Math.hypot(tap.dx, tap.dy) >= TAP_DRIFT) return null;
  const blob = Math.max(tap.width ?? 0, tap.height ?? 0);
  if (blob >= TAP_BLOB) return null;
  return tapZone(tap.x, tap.viewportW);
}

/**
 * How long a finger may lie on a button and still have pressed it
 * (`meantPress`). Longer than a tap that turns a page (`TAP_HOLD_MS`): a
 * button is aimed at, and a slow, careful press on one is as meant as a
 * quick one - refusing it would punish exactly the hand that needs the time.
 * What this keeps out is the thumb that holds the device, which lies on the
 * glass for as long as the page is read.
 */
export const PRESS_HOLD_MS = 1000;

/**
 * Whether a press on a control that stands in the window's foot was meant
 * (D278) - the contents' button in the page's foot strip. That strip is
 * where the thumb holding a phone rests, which is why no tap there turns a
 * page (`TAP_DEAD_FOOT`); a button put there is pressed by the same
 * accidents. What tells them from a press is asked here - and only what
 * does: the touch was alone, and it did not lie there. A hand shifting its
 * grip puts two contacts down together; the thumb that holds the device
 * lies on the glass for as long as the page is read. A mouse and a pen aim,
 * and a press with no pointer behind it (a key, a screen reader) was asked
 * for by name; all three are meant.
 *
 * Neither the contact's size nor its travel is asked, though a tap that
 * turns a page answers for both (`tapIntent`). The first release asked, and
 * on a phone the button opened the contents once or twice and then never
 * again until the page was loaded anew (Michał's report from a Pixel,
 * 2026-09-21): a button in the corner of a phone held in one hand is
 * pressed with that hand's thumb - the widest contact a hand makes, well
 * past a fingertip's - and the size test only begins to answer once the
 * device's numbers have been measured over a session's first touches
 * (`blobTrusted`), so the first presses passed and every later one was
 * refused. A wide contact is how a button in a corner is pressed; and how
 * far a touch may roll and still be a tap is the browser's to say, which
 * has said it by the time there is a press to ask about.
 *
 * @param {TapSignature | null} tap the pointer that lifted just before the
 *   press, or null when none did
 * @returns {boolean}
 */
export function meantPress(tap) {
  if (tap === null || tap.pointerType !== "touch") return true;
  if (tap.otherPointers.some((at) => Math.abs(at - tap.downAt) <= TAP_ALONE_MS)) return false;
  return tap.upAt - tap.downAt < PRESS_HOLD_MS;
}

/**
 * How far a swipe has to travel to turn the page, and how much further
 * along its own axis than across it. A gesture that has to move is the one
 * input a resting hand cannot make by accident, which is why it is the
 * default where a hand wraps around the screen (`effectiveTouchTurn`).
 */
export const SWIPE_MIN = 40;
export const SWIPE_AXIS = 2;

/**
 * Which way a swipe turns the page, or null. Leftward turns on, the way the
 * right-hand zone does and the way a page of paper goes; no hold, no time
 * limit - a gesture that held first belongs to the selection, which claims
 * it before this is ever asked.
 *
 * Upward turns on too, and downward back (D279): the drag a hand makes to
 * scroll a text. Read by pages the window does not follow the finger, and a
 * reader who has scrolled every text they ever read drags upward out of
 * habit and gets nothing - so the habit is answered with what it was
 * reaching for, the text that comes next. That drag is asked for in both
 * touch settings, the thirds' included: it cannot be made by a hand at rest,
 * which is the one thing the thirds were chosen against. The sideways slide
 * stays the swipe setting's own (`sideways`).
 *
 * A finger's only. A mouse that travels with its button down is drawing a
 * selection - across a line, or down a paragraph - and has a wheel and keys
 * to turn pages with; until D279 a sideways mouse drag in a narrow window
 * turned the page under the selection it had just made.
 *
 * A travel that is neither mostly sideways nor mostly up or down is nobody's.
 *
 * @param {TapSignature} tap
 * @param {boolean} [sideways] whether the slide to the left and right turns
 *   pages too - the swipe setting - or only the drag up and down
 * @returns {import("./paging.js").PageTurn | null}
 */
export function swipeIntent(tap, sideways = true) {
  if (tap.pointerType !== "touch" || !meansToTurn(tap)) return null;
  const across = Math.abs(tap.dx);
  const along = Math.abs(tap.dy);
  if (sideways && across >= SWIPE_MIN && across > SWIPE_AXIS * along) return tap.dx < 0 ? "down" : "up";
  if (along >= SWIPE_MIN && along > SWIPE_AXIS * across) return tap.dy < 0 ? "down" : "up";
  return null;
}

/** How many contacts are measured before the blob test is trusted or dropped. */
export const BLOB_SAMPLES = 6;

/**
 * Whether a device's contact sizes say anything. `PointerEvent.width` and
 * `height` are optional in practice: some devices answer 0, some answer 1,
 * some answer the same constant to every touch there ever was. A test read
 * off a constant refuses nothing or refuses everything, so it is measured
 * first and dropped for the whole session if the numbers are flat.
 *
 * Only real touches are measured - a mouse reports a single pixel by
 * definition, and counting it would drop the test on every device with both.
 *
 * @param {number[]} samples the larger of width and height, one per touch
 * @returns {boolean}
 */
export function blobTrusted(samples) {
  if (samples.length < BLOB_SAMPLES) return false;
  if (samples.every((one) => one <= 1)) return false;
  return new Set(samples).size > 1;
}

/**
 * How far a wheel's notches have to be apart to be two turns. A trackpad
 * sends a burst of small deltas for one flick, and a page a notch would be a
 * chapter a flick.
 */
export const WHEEL_COOLDOWN_MS = 250;

/**
 * The turn a wheel event asks for, or null: nothing for a sideways scroll or
 * a zoom chord, and nothing within the cooldown of the last turn. The caller
 * remembers when it last turned.
 *
 * @param {{ deltaX: number, deltaY: number, ctrl: boolean }} wheel
 * @param {number} now
 * @param {number} lastTurnAt
 * @returns {import("./paging.js").PageTurn | null}
 */
export function wheelTurn(wheel, now, lastTurnAt) {
  if (wheel.ctrl || wheel.deltaY === 0 || Math.abs(wheel.deltaX) > Math.abs(wheel.deltaY)) return null;
  if (now - lastTurnAt < WHEEL_COOLDOWN_MS) return null;
  return wheel.deltaY > 0 ? "down" : "up";
}

/**
 * How far the reading has reached, in whole percent, when the reading goes
 * by pages: the page on screen counts as read - the scroll mode's own
 * reading of the bottom edge (`position.js`), said in pages.
 *
 * @param {number} page
 * @param {number} count
 * @returns {number}
 */
export function pagePercent(page, count) {
  if (!(count > 0)) return 0;
  return Math.min(100, Math.max(0, Math.round(((page + 1) / count) * 100)));
}

/**
 * How far into a whole book the reading has reached, in whole percent, when
 * a long book is read by pages (D273) - what the foot of the page says over
 * such a book, where it used to count the pages of the stretch on screen
 * and start again from one at every stretch, giving away a division that is
 * said nowhere (D270).
 *
 * The arithmetic is the reading list's, on purpose and to the rounding:
 * the stretches before the one on screen count as read through, and the one
 * on screen as far as `pagePercent` says - the very number the position row
 * stores for it - so the foot and the book's row in the list say one number
 * (`overallPercent` in `position.js`; the test holds the two together).
 * Whole percent because that is what the list shows and what e-readers
 * show; in a long book one percent is a dozen pages, so the number moves
 * every dozen turns rather than at each.
 *
 * @param {number} index the stretch on screen
 * @param {number} count how many stretches the book is kept in
 * @param {number} page the page on screen, within the stretch
 * @param {number} pages how many pages the stretch was cut into
 * @returns {number} 0-100
 */
export function bookPercent(index, count, page, pages) {
  if (!Number.isInteger(count) || count <= 1) return pagePercent(page, pages);
  const within = pagePercent(page, pages) / 100;
  const whole = (Math.min(Math.max(0, index), count - 1) + within) / count;
  return Math.min(100, Math.max(0, Math.round(whole * 100)));
}

/**
 * What the foot of a page counts (D238, D273): the page out of the pages,
 * wherever that is the truth about the whole document - an article, a book
 * short enough to be kept in one stretch - and the percent of the whole
 * book over a book kept in more. The pages of the rest of a long book are
 * not laid out, so there is no honest "page 412 of 1630" to say; an
 * estimate would change from stretch to stretch.
 *
 * @param {{ page: number, pages: number, segment: { index: number, count: number } | null }} at
 *   `segment` is a book's place in its stretches, null over everything else
 * @returns {{ kind: "pages", page: number, pages: number } | { kind: "percent", percent: number }}
 */
export function pageFootCount({ page, pages, segment }) {
  if (segment === null || !Number.isInteger(segment.count) || segment.count <= 1) {
    return { kind: "pages", page: page + 1, pages };
  }
  return { kind: "percent", percent: bookPercent(segment.index, segment.count, page, pages) };
}

/**
 * The page turned from the window's edge while a range is being stretched
 * (D239): a finger dragging a selection, a handle or the pen's stroke to
 * the foot of the page turns it under the finger and goes on, the way
 * Kindle, Apple Books and KOReader turn theirs. Nothing turns at once - a
 * finger grazing the edge to take the last line must not lose the page:
 * the first turn after a stay this long in the zone, the next ones this
 * far apart while the pointer stays. An e-ink panel needs the time to
 * refresh, and the eye to find the new page. Starting values, to be tuned
 * on the panel.
 */
export const EDGE_TURN_FIRST_MS = 700;
export const EDGE_TURN_REPEAT_MS = 1200;

/**
 * The zones never reach into the text (D294, Michał's report from the Boox,
 * 2026-10-05): until then the head's zone was the chrome and the top 24
 * pixels of the band - the whole first line of the page at a reading size,
 * so a hold on a word there, slid along the line to take the next word,
 * turned the page back under the finger - and the foot's began exactly
 * where the last full line's box ends, a millimetre under its glyphs, where
 * a fingertip selecting that line lands as often as not; and where the
 * strip under the line was thin, the zone was pushed up into the line to
 * stay 24 pixels tall.
 *
 * So the zone is the strip beyond the line: above the first line's box,
 * below the last full line's - the margin, the curtain, the chrome, the
 * foot's strip, a bar (the pointer is captured, so a bar hears nothing) -
 * entered a fingertip's offset past the line where the strip has that much
 * room (`EDGE_CLEARANCE`), and at the line's very edge where it has not.
 * The clearance is only ever taken from a strip that keeps `EDGE_ZONE_MIN`
 * of zone within the window, so a thin strip stays a zone and the line
 * stays text. The other half of the rule - that the pointer has to have
 * travelled toward the edge from where it landed - is `edgeReached`.
 */
export const EDGE_ZONE_MIN = 24;
export const EDGE_CLEARANCE = 16;

/**
 * How far past the line's edge the zone begins, given the strip of window
 * beyond the line: the clearance, as much of it as leaves the zone its
 * least height, and nothing when the strip has not even that.
 *
 * @param {number} strip how much window lies beyond the line, CSS pixels
 * @returns {number}
 */
function zoneInset(strip) {
  return Math.max(0, Math.min(EDGE_CLEARANCE, strip - EDGE_ZONE_MIN));
}

/** @typedef {"down" | "up"} EdgeZone */

/**
 * The edge zone a pointer stands in, or null. Dead at the part's ends -
 * the range cannot leave the part, whose next page is another document.
 *
 * @param {number} y the pointer, window coordinates
 * @param {number} head where the page's first line stands - the top of its
 *   box; the strip of window above it is the chrome and the margin
 * @param {number} foot where the page's last full line ends - the
 *   curtain's edge, or the band's foot
 * @param {number} bottom the window's foot
 * @param {{ up: boolean, down: boolean }} turns whether there is a page that way
 * @returns {EdgeZone | null}
 */
export function edgeZone(y, head, foot, bottom, turns) {
  if (y >= foot + zoneInset(bottom - foot)) return turns.down ? "down" : null;
  if (y < head - zoneInset(head)) return turns.up ? "up" : null;
  return null;
}

/**
 * How far the pointer has to have travelled toward the edge, from where it
 * landed, before its stay in the zone counts (`edgeReached`, D294). A
 * fingertip lands below the word it is aimed at, so a hold on the page's
 * last line can begin inside the foot's zone (tight leading, a pin of a
 * mark that ends on that line) - and a hold that begins there and goes
 * sideways is selecting that line, not asking for the next page. The
 * travel is what the hand adds on purpose: Kindle's "drag to the edge" is a
 * drag, and a finger that never moved toward the edge never dragged there.
 * About two and a half millimetres on a phone or an e-ink panel, about
 * half a line at a reading size: a slide along the last line that drifts
 * does not reach it, a finger that means to does easily.
 */
export const EDGE_REACH = 16;

/**
 * Whether a pointer standing in a zone has reached it: travelled
 * `EDGE_REACH` toward that edge from where it landed. Measured from the
 * landing rather than from the stay's start, so a zone entered by a slide
 * from the lines above is reached at once (the slide is the travel), and a
 * hold that began in the zone is reached only once it moves on toward the
 * edge.
 *
 * @param {EdgeZone} zone
 * @param {number} fromY where the pointer landed, window coordinates
 * @param {number} y where it stands
 * @returns {boolean}
 */
export function edgeReached(zone, fromY, y) {
  return (zone === "down" ? y - fromY : fromY - y) >= EDGE_REACH;
}

/**
 * Whether the stay in a zone has earned a turn: the first after
 * `EDGE_TURN_FIRST_MS` in the zone, each next one `EDGE_TURN_REPEAT_MS`
 * after the last. The caller keeps the clocks; leaving the zone resets
 * them by starting a new stay.
 *
 * @param {EdgeZone | null} zone
 * @param {number} enteredAt when the stay began
 * @param {number | null} turnedAt when the stay last turned, or null
 * @param {number} now
 * @returns {boolean}
 */
export function edgeTurn(zone, enteredAt, turnedAt, now) {
  if (zone === null) return false;
  return turnedAt === null ? now - enteredAt >= EDGE_TURN_FIRST_MS : now - turnedAt >= EDGE_TURN_REPEAT_MS;
}

/**
 * Why the window is being moved to another page (D251). A turn asked for by
 * the hand - a key, the wheel, a tap, a swipe - is the one the reader has to
 * notice; the rest are the reader's own machinery going somewhere, and a
 * machine announcing itself is noise.
 *
 * @typedef {"turn" | "jump" | "speech" | "drag"} TurnReason
 */

/**
 * How long the band stands in ink before the new page is uncovered, and how
 * far apart two flashes have to be. The gap is a brake on the hardware keys
 * of an e-reader, which repeat while they are held: a series of full-band
 * inversions faster than three a second is flicker in the sense of WCAG
 * 2.3.1, and half a second holds us well under it. It is also what keeps a
 * reader flipping through pages from watching a strobe.
 */
export const FLASH_HOLD_MS = 150;
export const FLASH_GAP_MS = 500;

/**
 * Whether a turn may flash the band (D251).
 *
 * Not while the voice reads - a flash at every turn of a page nobody is
 * looking at is a refresh a minute for nothing; not while a range is being
 * stretched across the page's edge (D239), where a black band under the
 * finger in the middle of a selection says less than it costs; not for a
 * jump, which is not a page being turned at all; and not within `minGap` of
 * the last one.
 *
 * @param {TurnReason} reason
 * @param {number} lastFlashAt
 * @param {number} now
 * @param {number} [minGap]
 * @returns {boolean}
 */
export function flashAllowed(reason, lastFlashAt, now, minGap = FLASH_GAP_MS) {
  if (reason !== "turn") return false;
  return now - lastFlashAt >= minGap;
}

/**
 * How a turn moves the window (D251): instantly, as every movement in the
 * reader has been until now; smoothly, which shows the direction on a screen
 * that can draw motion; or behind a flash of the band, which is the one
 * extra frame an e-ink panel draws well - the signal Kindle and Kobo turn
 * their pages with, and the reason a reader looking at the middle of a page
 * knows it has changed at all.
 *
 * Only a turn from the hand is dressed either way. A jump - a search hit, a
 * heading, the reading position restored - is a landing somewhere else, and
 * a smooth scroll through half an article is slow and sickening; the voice
 * and a stretched range have their own reasons above.
 *
 * @param {object} how
 * @param {"smooth" | "flash" | "off"} how.effect the setting - what to do is
 *   the reader's own choice now, not the theme's (D251, Michał's call
 *   2026-09-19): the flash is for the panel it is drawn well on, and the
 *   theme is only a look, which somebody may wear on glass
 * @param {boolean} how.reduced whether the system asked for less motion -
 *   which takes the flash as well as the scroll: a band going black and
 *   back is motion, whatever draws it
 * @param {TurnReason} how.reason
 * @param {number} how.lastFlashAt
 * @param {number} how.now
 * @returns {"instant" | "smooth" | "flash"}
 */
export function turnMotion(how) {
  if (how.effect === "off" || how.reduced || how.reason !== "turn") return "instant";
  if (how.effect === "flash") return flashAllowed(how.reason, how.lastFlashAt, how.now) ? "flash" : "instant";
  return "smooth";
}

/**
 * Scrolling past the end of the text (D275). A long book is rendered one
 * stretch at a time, so in the scroll layout the window ends where the
 * stretch does, in the middle of a chapter - and since D270 that border is
 * said nowhere. What carries the reading over it is the gesture the reader
 * is already making: at the text's very end, one more push the same way
 * opens what follows; at its very beginning, one more pull opens what came
 * before, at its end. The two quiet steps around the text stay as the
 * accessible road (a screen reader, a dragged scrollbar, a switch device).
 *
 * The rule every input shares: **the gesture has to begin at the edge.** The
 * push that arrives at the end of the text only arrives - a trackpad's
 * momentum, a flung finger and a held key all run into the end from
 * somewhere else, and none of them may throw the text over. Only a gesture
 * that starts with the window already standing at the edge goes on. Reading
 * by pages needs none of this: there a turn past a stretch's last page has
 * opened the next one since D233.
 */

/** Where the window stands against the two ends of the text. */
/** @typedef {"top" | "bottom" | "both" | null} WindowEdge */

/**
 * How near an end counts as standing at it, in CSS pixels. Scroll offsets
 * are fractional on a dense screen (a Pixel's 2.625), and the last pixel is
 * not always reachable.
 */
export const EDGE_SLACK = 2;

/**
 * How long a wheel has to be still before its next event begins a new
 * gesture. A trackpad's momentum sends events tens of milliseconds apart
 * for a second and more after the fingers lift; a hand that stopped and
 * pushes again leaves a gap several times this long.
 */
export const EDGE_QUIET_MS = 300;

/**
 * How far a wheel has to push against the edge, in CSS pixels, summed over
 * one gesture: more than one notch of a mouse wheel (about a hundred), so a
 * single stray click of the wheel opens nothing, and what a deliberate
 * two-finger push on a trackpad gives at once.
 */
export const EDGE_WHEEL_PX = 150;

/**
 * How far a finger has to travel against the edge, in CSS pixels - the
 * length of a gesture that means to scroll, well past a tap's drift.
 */
export const EDGE_TOUCH_PX = 72;

/** How much taller than wide a finger's path has to be to count as a scroll. */
export const EDGE_TOUCH_AXIS = 1.5;

/**
 * How long after one carry the next may come: a stretch short enough to
 * stand whole in the window is at both of its ends at once, and a run of
 * presses must not leaf through several of them unseen.
 */
export const EDGE_COOLDOWN_MS = 600;

/**
 * @param {number} scrollY
 * @param {number} viewportHeight
 * @param {number} scrollHeight
 * @returns {WindowEdge}
 */
export function windowEdge(scrollY, viewportHeight, scrollHeight) {
  if (!Number.isFinite(scrollY) || !Number.isFinite(viewportHeight) || !Number.isFinite(scrollHeight)) return null;
  const top = scrollY <= EDGE_SLACK;
  const bottom = scrollY + viewportHeight >= scrollHeight - EDGE_SLACK;
  if (top && bottom) return "both";
  return top ? "top" : bottom ? "bottom" : null;
}

/**
 * Whether the window stands at the end a turn pushes against.
 *
 * @param {WindowEdge} edge
 * @param {"down" | "up"} turn
 * @returns {boolean}
 */
export function atEdgeFor(edge, turn) {
  return edge === "both" || edge === (turn === "down" ? "bottom" : "top");
}

/**
 * A wheel event's vertical delta in CSS pixels. Firefox reports a mouse
 * wheel in lines and, rarely, an engine reports pages; a trackpad and
 * Chromium's wheel come in pixels already.
 *
 * @param {number} deltaY
 * @param {number} deltaMode `WheelEvent.deltaMode`: 0 pixels, 1 lines, 2 pages
 * @param {number} viewportHeight
 * @returns {number}
 */
export function wheelPixels(deltaY, deltaMode, viewportHeight) {
  if (!Number.isFinite(deltaY)) return 0;
  if (deltaMode === 1) return deltaY * 32;
  if (deltaMode === 2) return deltaY * viewportHeight;
  return deltaY;
}

/**
 * What the wheel's gesture in flight has come to: the end it began at, if
 * it began at one; how far it has pushed against it; when its last event
 * came.
 *
 * @typedef {{ against: "down" | "up" | null, sum: number, lastAt: number }} EdgeWheel
 */

/** @returns {EdgeWheel} */
export function edgeWheelStart() {
  return { against: null, sum: 0, lastAt: -Infinity };
}

/**
 * One wheel event against the edge rule: the gesture's state after it, and
 * the turn it has earned, if any. A gesture begins with the first event
 * after a still moment; it counts only if the window stood at the end it
 * pushes against at that moment; every further event the same way adds to
 * the push, an event the other way (or a window that has moved off the
 * edge) ends the gesture's claim, and the turn comes when the push reaches
 * the threshold - once, after which the rest of the gesture is nobody's.
 *
 * The edge is asked for through a callback and at most once an event, and
 * not at all in the middle of a gesture that began elsewhere: measuring the
 * document on every wheel event of every scroll would be a cost paid for
 * nothing.
 *
 * @param {EdgeWheel} state
 * @param {{ delta: number, now: number, lastTurnAt: number }} event `delta`
 *   in CSS pixels, down positive
 * @param {() => WindowEdge} edgeOf
 * @returns {{ state: EdgeWheel, turn: "down" | "up" | null }}
 */
export function edgeWheel(state, event, edgeOf) {
  const { delta, now, lastTurnAt } = event;
  if (delta === 0) return { state: { ...state, lastAt: now }, turn: null };
  const way = delta > 0 ? "down" : "up";
  let { against, sum } = state;

  if (now - state.lastAt >= EDGE_QUIET_MS) {
    // A new gesture: it counts if it begins at the end it pushes against.
    against = atEdgeFor(edgeOf(), way) ? way : null;
    sum = 0;
  } else if (against !== null && (way !== against || !atEdgeFor(edgeOf(), against))) {
    // Turned round, or the window moved off the edge: not this gesture.
    against = null;
    sum = 0;
  }
  if (against === null) return { state: { against, sum, lastAt: now }, turn: null };

  sum += Math.abs(delta);
  if (sum < EDGE_WHEEL_PX || now - lastTurnAt < EDGE_COOLDOWN_MS) {
    return { state: { against, sum, lastAt: now }, turn: null };
  }
  return { state: { against: null, sum: 0, lastAt: now }, turn: against };
}

/**
 * The turn a lifted finger has earned, or null. The finger landed with the
 * window standing at an end (`startedAt`), travelled far enough and mostly
 * vertically - up to go on, down to go back, the way the text would have
 * moved under it - alone on the glass, and the window still stands at that
 * end. A fling that ran into the end began somewhere else; a sideways drag
 * is the phrase selection's (D80); two fingers are a pinch.
 *
 * @param {object} swipe
 * @param {WindowEdge} swipe.startedAt where the window stood when the finger landed
 * @param {WindowEdge} swipe.edge where it stands now
 * @param {number} swipe.dx the finger's travel, CSS pixels
 * @param {number} swipe.dy down positive
 * @param {boolean} swipe.alone whether no other finger joined
 * @param {number} swipe.now
 * @param {number} swipe.lastTurnAt
 * @returns {"down" | "up" | null}
 */
export function edgeSwipe({ startedAt, edge, dx, dy, alone, now, lastTurnAt }) {
  if (!alone || now - lastTurnAt < EDGE_COOLDOWN_MS) return null;
  if (Math.abs(dy) < EDGE_TOUCH_PX || Math.abs(dy) < Math.abs(dx) * EDGE_TOUCH_AXIS) return null;
  const turn = dy < 0 ? "down" : "up";
  return atEdgeFor(startedAt, turn) && atEdgeFor(edge, turn) ? turn : null;
}
