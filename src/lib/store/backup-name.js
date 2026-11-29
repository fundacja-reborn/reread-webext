/**
 * What the backup of everything is called (D310). A module of its own, with
 * nothing imported, because two pages need the name and only one of them
 * writes the file: the reading list names the download with it, and the
 * settings page shows it under the field where a device is named - without
 * taking the archive's writers along (`backup-file.js`).
 */

/** What every backup's name begins with. */
const BACKUP_BASENAME = "reread-backup";

/**
 * The day in the reader's own time zone, as `2026-11-29`: the day they
 * pressed Export on, which near midnight is not the day UTC has, and a
 * form that sorts a folder of backups by age.
 *
 * @param {number} now epoch milliseconds
 * @returns {string}
 */
function localDay(now) {
  const date = new Date(now);
  /** @param {number} part */
  const two = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/**
 * The Latin letters that carry no accent to take off: decomposing leaves
 * them whole, so they are written out, or "Łódź" would be `-odz`.
 *
 * @type {Readonly<Record<string, string>>}
 */
const PLAIN_LETTERS = Object.freeze({
  ł: "l",
  Ł: "L",
  ß: "ss",
  œ: "oe",
  Œ: "OE",
  æ: "ae",
  Æ: "AE",
  ø: "o",
  Ø: "O",
  đ: "d",
  Đ: "D",
});

/**
 * The device's name as a piece of a file name (D310), in plain ASCII: the
 * letters a-z in either case, digits, the hyphen and the underscore. A
 * letter with an accent loses the accent (`ó` is `o`, `ł` is `l`), and
 * every run of anything else - a space, a dot, a slash, a letter of another
 * script - is one hyphen. So "Mój Mac" is `Moj-Mac`, and nothing typed can
 * add a folder or a second ending to the name. Empty when nothing usable
 * was typed; the file is then named without it.
 *
 * ASCII on purpose (Michał's call, 2026-11-29): this file's job is to
 * cross devices, and the one place a name outside ASCII still goes wrong
 * is on the way - macOS and the rest of the world spell an accented letter
 * in two different ways, and tools that carry files between them trip over
 * it. The name is a label to tell files apart; it loses nothing by being
 * plain.
 *
 * @param {string} name as the settings keep it
 * @returns {string}
 */
export function fileLabel(name) {
  return name
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^A-Za-z0-9_-]/g, (letter) => PLAIN_LETTERS[letter] ?? " ")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * What the export is called (D310): `reread-backup-2026-11-29.zip`, the
 * day it was written in its name, and after it the name the reader gave
 * this device, when they gave one: `reread-backup-2026-11-29-mac.zip`. It had no date while it was a file kept
 * against a loss - a browser numbers a second download by itself - and it
 * has one since the file also travels between a reader's own devices and
 * stands in a folder beside the ones before it, where "(3)" says nothing
 * about which is the newest. A second export on the same day is still the
 * browser's to number. Nothing reads the name back: an import goes by the
 * file's ending and then by its manifest (`import-kind.js`), so every file
 * written under the old name imports as it did.
 *
 * @param {number} now epoch milliseconds
 * @param {string} [deviceName] the settings' name for this device; none by default
 * @returns {string}
 */
export function backupFilename(now, deviceName = "") {
  const label = fileLabel(deviceName);
  return `${BACKUP_BASENAME}-${localDay(now)}${label === "" ? "" : `-${label}`}.zip`;
}
