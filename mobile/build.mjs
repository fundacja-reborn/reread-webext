// Builds the app's pages into `www/`: the extension's own pages and scripts,
// as `tools/build.mjs` makes them for a browser, with two things added to
// each page - the policy a browser would take from the manifest, and the
// script that stands in for the browser (`src/shell.js`).
//
// Usage: node mobile/build.mjs

import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { STATIC_FILES, VENDOR_FILES, localeCatalogues } from "../tools/package-files.mjs";
import { direct } from "./src/engine-direct.js";
import { plainCatalogue } from "./src/messages.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const SRC = join(ROOT, "src");
const OUT = join(HERE, "www");

/** The extension's pages the app shows, and the scripts behind them. */
const PAGES = ["reader/reader.html", "options/options.html", "vocab/vocab.html"];
const SCRIPTS = ["background/index.js", "background/engine.worker.js", "options/options.js", "reader/reader.js", "vocab/vocab.js"];
/** What belongs to a browser's toolbar and to other people's pages. */
const NOT_HERE = ["popup/index.html", "popup/popup.css"];

/** @type {esbuild.BuildOptions} */
const COMMON = {
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome128", "safari18"],
  minify: false,
  sourcemap: true,
  sourcesContent: true,
  logLevel: "warning",
  define: { "process.env.NODE_ENV": '"production"' },
};

const manifest = JSON.parse(await readFile(join(SRC, "manifest.json"), "utf8"));
/**
 * The extension's policy; `'unsafe-inline'` for styles as on Chromium, and for its reason (D94).
 * `blob:` lets a page read back a file it has just made itself: that is how one is saved
 * (`src/files.js`).
 */
const policy = [
  ["style-src 'self'", "style-src 'self' 'unsafe-inline'"],
  ["connect-src 'self'", "connect-src 'self' blob:"],
].reduce((text, [from, to]) => {
  if (!text.includes(from)) throw new Error(`The extension's policy has no ${from}`);
  return text.replace(from, to);
}, String(manifest.content_security_policy.extension_pages));

/** @param {string} html @param {string} where */
function dressed(html, where) {
  // After the line that says how the page is written: the scripts are read the same way.
  const charset = '<meta charset="utf-8" />';
  const head = html.indexOf(charset);
  if (head < 0) throw new Error(`${where} does not say its charset`);
  const at = head + charset.length;
  const added = [
    `<meta http-equiv="Content-Security-Policy" content="${policy}" />`,
    '<script src="../app/data.js"></script>',
    '<script src="../app/shell.js"></script>',
  ];
  return `${html.slice(0, at)}\n    ${added.join("\n    ")}${html.slice(at)}`;
}

/** @param {string} file @param {string} text */
async function put(file, text) {
  await mkdir(dirname(join(OUT, file)), { recursive: true });
  await writeFile(join(OUT, file), text);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

await Promise.all([
  esbuild.build({
    ...COMMON,
    entryPoints: SCRIPTS.map((file) => join(SRC, file)),
    outdir: OUT,
    outbase: SRC,
    external: ["../vendor/fflate/browser.js"],
  }),
  esbuild.build({ ...COMMON, entryPoints: ["shell.js", "start.js"].map((file) => join(HERE, "src", file)), outdir: join(OUT, "app") }),
  esbuild.build({
    ...COMMON,
    sourcemap: false,
    entryPoints: [join(HERE, "src/grab.js")],
    outfile: join(OUT, "app/grab.js"),
    globalName: "rereadGrab",
    // The script's last value is what the native side gets back.
    footer: { js: "JSON.stringify(rereadGrab.grab());" },
  }),
]);

for (const file of [...STATIC_FILES, "assets/icons/icon.svg"]) {
  if (PAGES.includes(file) || NOT_HERE.includes(file)) continue;
  await mkdir(dirname(join(OUT, file)), { recursive: true });
  await cp(join(SRC, file), join(OUT, file));
}
for (const file of VENDOR_FILES) {
  await mkdir(dirname(join(OUT, file)), { recursive: true });
  await cp(join(ROOT, file), join(OUT, file));
}
// The engine calls its kernels straight here; the trial keeps the one it was made from, to compare.
const ENGINE = "vendor/bergamot/bergamot-translator-worker.wasm";
const engine = await readFile(join(ROOT, ENGINE));
await writeFile(join(OUT, ENGINE), new Uint8Array(direct(engine.buffer.slice(engine.byteOffset, engine.byteOffset + engine.byteLength))));
await cp(join(ROOT, ENGINE), join(OUT, "app/engine-before.wasm"));
for (const page of PAGES) await put(page, dressed(await readFile(join(SRC, page), "utf8"), page));
for (const page of ["background.html", "start.html"]) {
  await put(`app/${page}`, dressed(await readFile(join(HERE, "src", page), "utf8"), page));
}
// Capacitor opens this one; the pages all live a folder down, where their addresses are written from.
await cp(join(HERE, "src/start.css"), join(OUT, "app/start.css"));
await put("index.html", '<!doctype html>\n<meta http-equiv="refresh" content="0; url=app/start.html" />\n<title>re/read</title>\n');

/** @type {Record<string, Record<string, string>>} */
const catalogues = {};
for (const file of await localeCatalogues(SRC)) {
  catalogues[file.split("/")[1] ?? ""] = plainCatalogue(JSON.parse(await readFile(join(SRC, file), "utf8")));
}
const carried = { name: manifest.name, short_name: manifest.short_name, version: manifest.version };
await put("app/data.js", `globalThis.rereadData = ${JSON.stringify({ manifest: carried, catalogues })};\n`);

console.log(`[build] app ${manifest.version} -> mobile/www`);
