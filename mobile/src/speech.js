/**
 * `speechSynthesis` for the one place that has none: the WebView of Android.
 * The extension's code speaks through the Web API and stays as it is; this
 * is that API, as much of it as the code uses, over Android's own speech
 * service - so the voices are the ones chosen in the phone's settings.
 *
 * @typedef {{ name: string, lang: string, voiceURI: string, localService: boolean, default: boolean }} Voice
 * @typedef {{ id: string, type: "start" | "boundary" | "end" | "error", charIndex?: number, charLength?: number, error?: string }} SpeechEvent
 * @typedef {{
 *   voices: () => Promise<{ voices: Voice[] }>,
 *   speak: (asked: { id: string, text: string, lang: string, rate: number, voice: string | null }) => Promise<void>,
 *   stop: () => Promise<void>,
 * }} NativeSpeech
 */

/**
 * @param {{ speech: NativeSpeech, listen: (heard: (event: SpeechEvent) => void) => void }} given
 */
export function speechOver({ speech, listen }) {
  class Utterance extends EventTarget {
    /** @param {string} [text] */
    constructor(text = "") {
      super();
      this.text = text;
      this.lang = "";
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
      /** @type {Voice | null} */
      this.voice = null;
    }
  }

  /** What was handed over and has not ended, the one being said first. @type {Map<string, Utterance>} */
  const queue = new Map();
  /** @type {Voice[]} */
  let voices = [];

  /**
   * @param {Utterance} utterance
   * @param {string} type
   * @param {Record<string, unknown>} [said]
   */
  function tell(utterance, type, said = {}) {
    utterance.dispatchEvent(Object.assign(new Event(type), { utterance, ...said }));
  }

  class Synthesis extends EventTarget {
    get speaking() {
      return queue.size > 0;
    }
    get pending() {
      return queue.size > 1;
    }
    get paused() {
      return false;
    }
    getVoices() {
      return [...voices];
    }
    /** @param {Utterance} utterance */
    speak(utterance) {
      const id = crypto.randomUUID();
      queue.set(id, utterance);
      speech
        .speak({
          id,
          text: utterance.text,
          lang: utterance.voice?.lang ?? utterance.lang,
          rate: utterance.rate,
          voice: utterance.voice?.voiceURI ?? null,
        })
        .catch(() => {
          if (queue.delete(id)) tell(utterance, "error", { error: "synthesis-failed" });
        });
    }
    cancel() {
      const stopped = [...queue.values()];
      queue.clear();
      void speech.stop().catch(() => undefined);
      // In a task of its own, as a browser does it: whoever cancels is not
      // in the middle of hearing that it happened.
      setTimeout(() => stopped.forEach((utterance) => tell(utterance, "error", { error: "canceled" })), 0);
    }
    pause() {}
    resume() {}
  }

  const synthesis = new Synthesis();

  listen((event) => {
    const utterance = queue.get(event.id);
    if (utterance === undefined) return;
    if (event.type === "end" || event.type === "error") queue.delete(event.id);
    tell(
      utterance,
      event.type,
      event.type === "boundary"
        ? { name: "word", charIndex: event.charIndex ?? 0, charLength: event.charLength ?? 0 }
        : event.type === "error"
          ? { error: event.error ?? "synthesis-failed" }
          : {},
    );
  });

  void speech
    .voices()
    .then((answer) => {
      voices = Array.from(answer.voices, (voice) => ({ ...voice }));
      synthesis.dispatchEvent(new Event("voiceschanged"));
    })
    .catch(() => undefined);

  return { synthesis, Utterance };
}

/**
 * The one `speechSynthesis` of the app, for a frame in it. WebKit tells a
 * page's spoken words and ended sentences to one `speechSynthesis` only: the
 * one made last, in whichever frame (`SpeechSynthesis.cpp`, `setObserver`),
 * and reading the property is what makes it. So a frame with one of its own
 * takes the events away from the reader, which then marks no words and never
 * goes on to the next sentence.
 *
 * @param {object} frame the frame's window
 * @param {{ speechSynthesis: unknown }} top the window the frame stands in
 */
export function speakThrough(frame, top) {
  Object.defineProperty(frame, "speechSynthesis", {
    get: () => top.speechSynthesis,
    configurable: true,
  });
}
