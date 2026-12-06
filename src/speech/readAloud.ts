import { ask, showNotice } from "../bookApp";
import { Reader } from "./reader";
import { speechApi } from "./service";
import { DEFAULT_URL, SPEEDS, isLocal, setSpeech, useSpeech, whereItGoes } from "./settings";
import { sentences } from "./text";

export const reader = new Reader({
  speak: speechApi.speak,
  clip: () => new Audio(),
  link: (blob) => URL.createObjectURL(blob),
  unlink: (url) => URL.revokeObjectURL(url),
});

const errorText = (e: unknown) => (e as { message?: string })?.message ?? String(e);

/** Reading more than this many characters asks first, since it can take a while and send a lot. */
const ASK_ABOVE = 5000;

/**
 * Explains where the text goes, connects to the server, and lets the writer choose a voice and a
 * speed. Resolves true once read aloud is on.
 */
export async function setupSpeech(): Promise<boolean> {
  const now = useSpeech.getState();
  const first = await ask({
    title: "Read aloud",
    message:
      "Read aloud sends the text you choose to a speech server, one sentence at a time, and plays the audio it returns. " +
      "A server on this computer (an address starting http://127.0.0.1 or http://localhost) keeps the text here. " +
      "Any other server must use https and gets your text over the internet. Nothing is sent until you ask for text to be read. " +
      "These settings are kept on this computer, not in the book.",
    fields: [{ label: "Speech server address", initial: now.url || DEFAULT_URL }],
    choices: [{ label: "Connect", value: "connect" }],
  });
  if (!first) return false;
  const url = first.inputs[0].trim();
  let voices: string[];
  try {
    voices = await speechApi.voices(url);
  } catch (e) {
    showNotice(errorText(e));
    return false;
  }
  const chosen = await ask({
    title: "Choose a voice",
    message: `Connected. ${whereItGoes(url)}`,
    fields: [
      { label: "Voice", initial: voices.includes(now.voice) ? now.voice : voices[0], options: voices.map((v) => ({ value: v, label: v })) },
      { label: "Speed", initial: String(now.speed), options: SPEEDS.map((s) => ({ value: String(s), label: `${s}×` })) },
    ],
    choices: [{ label: "Turn on read aloud", value: "on" }],
  });
  if (!chosen) return false;
  setSpeech({ enabled: true, url, voice: chosen.inputs[0], speed: Number(chosen.inputs[1]) });
  return true;
}

export function turnOffSpeech() {
  reader.stop();
  setSpeech({ enabled: false });
}

/**
 * Reads `source` aloud. With `base`, the sentences' places are counted from there, so they can be
 * highlighted in a text that `source` was cut from. Returns false if nothing was started.
 */
export async function readAloud(source: string, base = 0): Promise<boolean> {
  // Without the audio parts the web view hangs, so say so instead of starting.
  if (!(await speechApi.canPlay().catch(() => true))) {
    showNotice("This computer cannot play audio from Lekhani: the GStreamer audio plugins are missing. Install gstreamer1.0-plugins-good (Debian, Ubuntu) or gst-plugins-good (Arch, Fedora), then restart Lekhani.");
    return false;
  }
  if (!useSpeech.getState().enabled && !(await setupSpeech())) return false;
  const list = sentences(source, base);
  if (!list.length) {
    showNotice("There is nothing to read there.");
    return false;
  }
  const settings = useSpeech.getState();
  const size = list.reduce((n, s) => n + s.text.length, 0);
  if (size > ASK_ABOVE) {
    const ok = await ask({
      title: "Read this much aloud?",
      message: `That is about ${size.toLocaleString()} characters in ${list.length.toLocaleString()} sentences. ${whereItGoes(settings.url)} ${isLocal(settings.url) ? "It may take a while on a slow computer." : ""}`.trim(),
      choices: [{ label: "Read aloud", value: "read" }],
    });
    if (!ok) return false;
  }
  reader.start(list, { url: settings.url, voice: settings.voice, speed: settings.speed });
  return true;
}
