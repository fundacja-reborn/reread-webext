/**
 * What a finger meets on a page of the app, written down for the trial: on an
 * iPad a hold stopped taking words, and nothing on the screen says why. Every
 * touch leaves one line - what it landed on, what the browser had under it
 * when the hold was due, whether the page was scrolling, how it ended - and
 * so does every error of a page. Lengths and names of elements only, never
 * the text that is read.
 *
 * It listens and changes nothing: passive, and ahead of the page's own
 * listeners, so it hears a touch the page then keeps for itself.
 */

const KEY = "touch-log";
const LINES = 40;
/** A little after the reader's own hold (400 ms), so that what it took is there to be seen. */
const DUE_MS = 480;

/** The names `select.js` paints its selection and the pen's stroke under. */
const PAINTED = ["reread-selection", "reread-marker-draft"];

/** @returns {string[]} */
export function touchLines() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? kept.map(String) : [];
  } catch {
    return [];
  }
}

/** @param {string} line */
function keep(line) {
  localStorage.setItem(KEY, JSON.stringify([...touchLines(), line].slice(-LINES)));
}

/** @param {unknown} target @returns {string} */
export function nameOf(target) {
  if (target === null || target === undefined) return "nothing";
  if (target === document) return "document";
  if (target instanceof Text) return `text in ${nameOf(target.parentElement)}`;
  if (!(target instanceof Element)) return "something else";
  const id = target.id === "" ? "" : `#${target.id}`;
  const classes = [...target.classList].slice(0, 2).map((name) => `.${name}`).join("");
  return `${target.localName}${id}${classes}`;
}

/** Whether the system may select there by itself, and whether the finger reaches it. @param {unknown} target */
function fingerOf(target) {
  if (!(target instanceof Element)) return "";
  const { userSelect, webkitUserSelect, pointerEvents } = getComputedStyle(target);
  return ` (select ${webkitUserSelect ?? userSelect}, pointer ${pointerEvents})${inLink(target)}`;
}

/** Some books keep a whole chapter in one `<a>` without an address. @param {Node | null} node */
function inLink(node) {
  const link = (node instanceof Element ? node : (node?.parentElement ?? null))?.closest("a") ?? null;
  return link === null ? "" : link.hasAttribute("href") ? " in a link" : " in <a> without an address";
}

/**
 * How far the letter the browser names stands from the finger. In a paragraph
 * inside an inline element WebKit names one from another line (D403), and the
 * reader then takes nothing.
 *
 * @param {{ offsetNode: Node, offset: number } | null} caret @param {number} x @param {number} y
 */
function awayFrom(caret, x, y) {
  if (!(caret?.offsetNode instanceof Text) || caret.offsetNode.length === 0) return "";
  const range = document.createRange();
  const at = Math.min(caret.offset, caret.offsetNode.length - 1);
  range.setStart(caret.offsetNode, at);
  range.setEnd(caret.offsetNode, at + 1);
  const box = range.getBoundingClientRect();
  return `, letter ${Math.round(box.left - x)} right and ${Math.round((box.top + box.bottom) / 2 - y)} down from the finger`;
}

export function keepTouches() {
  /** @type {{ at: number, from: string }[]} */
  let scrolls = [];
  /** @type {{ id: number, at: number, x: number, y: number, moved: number, head: string, due: string, timer: ReturnType<typeof setTimeout> } | null} */
  let touch = null;

  const recent = () => {
    const now = performance.now();
    scrolls = scrolls.filter(({ at }) => now - at < 1000);
    const last = scrolls.at(-1);
    return last === undefined ? "no scroll" : `${scrolls.length} scrolls in 1 s, last ${Math.round(now - last.at)} ms ago on ${last.from}`;
  };

  /** What stands under the finger when the hold is due. @param {number} x @param {number} y */
  const under = (x, y) => {
    const caret = document.caretPositionFromPoint?.(x, y) ?? null;
    const painted = PAINTED.filter((name) => (CSS.highlights?.get(name)?.size ?? 0) > 0);
    return [
      `caret ${caret === null ? "none" : nameOf(caret.offsetNode)}${inLink(caret?.offsetNode ?? null)}${awayFrom(caret, x, y)}`,
      `layers ${document.elementsFromPoint(x, y).slice(0, 5).map(nameOf).join(" > ")}`,
      `took ${painted.length === 0 ? "nothing" : painted.join("+")}`,
      recent(),
    ].join(", ");
  };

  window.addEventListener("scroll", (event) => scrolls.push({ at: performance.now(), from: nameOf(event.target) }), {
    capture: true,
    passive: true,
  });

  window.addEventListener(
    "touchstart",
    (event) => {
      const first = event.changedTouches[0];
      if (touch !== null || first === undefined) return;
      const { clientX: x, clientY: y } = first;
      const kind = /** @type {{ touchType?: string }} */ (first).touchType ?? "touch";
      const { readerLayout: layout = "no layout", readerLinks: links = "unknown", readerPictures: pictures = "as they are" } = document.documentElement.dataset;
      const pen = document.querySelector('.reader-chrome [aria-pressed="true"]');
      const began = {
        id: first.identifier,
        at: performance.now(),
        x,
        y,
        moved: 0,
        head: `${kind} ${Math.round(x)},${Math.round(y)} of ${innerWidth}x${innerHeight}, ${layout}, links ${links}, pictures ${pictures}, on ${nameOf(event.target)}${fingerOf(event.target)}, ${event.touches.length} down, ${recent()}${pen === null ? "" : `, pressed ${nameOf(pen)}`}`,
        due: "; lifted before the hold",
        timer: setTimeout(() => (began.due = `; at ${Math.round(performance.now() - began.at)} ms: ${under(x, y)}`), DUE_MS),
      };
      touch = began;
    },
    { capture: true, passive: true },
  );

  window.addEventListener(
    "touchmove",
    (event) => {
      const began = touch;
      const now = began === null ? undefined : [...event.changedTouches].find(({ identifier }) => identifier === began.id);
      if (began === null || now === undefined) return;
      began.moved = Math.max(began.moved, Math.hypot(now.clientX - began.x, now.clientY - began.y));
    },
    { capture: true, passive: true },
  );

  for (const type of /** @type {const} */ (["touchend", "touchcancel"])) {
    window.addEventListener(
      type,
      (event) => {
        const began = touch;
        if (began === null || ![...event.changedTouches].some(({ identifier }) => identifier === began.id)) return;
        touch = null;
        clearTimeout(began.timer);
        const took = Math.round(performance.now() - began.at);
        keep(`${began.head}${began.due}; ${type} after ${took} ms, moved ${Math.round(began.moved)}`);
      },
      { capture: true, passive: true },
    );
  }

  window.addEventListener("error", (event) => keep(`ERROR ${event.message} at ${event.filename?.split("/").pop()}:${event.lineno}`));
  window.addEventListener("unhandledrejection", (event) => keep(`REJECTED ${String(event.reason?.message ?? event.reason)}`));
}
