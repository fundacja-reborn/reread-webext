/**
 * The native side, asked from the top document only: the bridge answers
 * there and nowhere else, so the frames ask through the top one.
 */

import { App } from "@capacitor/app";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { base64Of } from "./network.js";

/** Three bytes are four characters, so a piece of this size joins with the next one. */
const PIECE = 3 * 1024 * 1024;

/** @returns {ReturnType<typeof make> | null} null in a browser, where the pages are tried out */
export function nativeSide() {
  return Capacitor.isNativePlatform() ? make() : null;
}

function make() {
  const http = /** @type {import("./network.js").NativeHttp} */ (/** @type {unknown} */ (registerPlugin("RereadHttp")));
  const pages =
    /** @type {{ open: (asked: { url: string, script: string, save: string, close: string }) => Promise<{ page: string | null }> }} */ (
      /** @type {unknown} */ (registerPlugin("RereadPages"))
    );
  /** @type {any} */
  const speech = registerPlugin("RereadSpeech");

  return {
    os: Capacitor.getPlatform(),
    http,
    fileUrl: (/** @type {string} */ path) => Capacitor.convertFileSrc(path),
    pages,
    speech: {
      voices: () => speech.voices(),
      speak: (/** @type {any} */ asked) => speech.speak(asked),
      stop: () => speech.stop(),
    },
    listenToSpeech: (/** @type {(event: import("./speech.js").SpeechEvent) => void} */ heard) =>
      void speech.addListener("speech", heard),

    /** @param {string} name @param {Uint8Array} bytes */
    async saveFile(name, bytes) {
      const path = `export/${name}`;
      await Filesystem.writeFile({
        path,
        directory: Directory.Cache,
        data: base64Of(bytes.subarray(0, PIECE)),
        recursive: true,
      });
      for (let at = PIECE; at < bytes.length; at += PIECE) {
        await Filesystem.appendFile({ path, directory: Directory.Cache, data: base64Of(bytes.subarray(at, at + PIECE)) });
      }
      const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
      // Closing the sheet without an answer is an answer, and not an error.
      await Share.share({ files: [uri] }).catch(() => undefined);
    },

    /** Android's Back: a step back in the app, and out of it from the first page. */
    followBack() {
      void App.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack) history.back();
        else void App.minimizeApp();
      });
    },
  };
}
