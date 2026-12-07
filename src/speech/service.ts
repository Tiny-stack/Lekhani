import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Talks to the speech server. Rust makes the requests; the page itself cannot reach the internet. */
export const speechApi = {
  canPlay: () => invoke<boolean>("speech_can_play"),
  /** Saves the pieces of each sentence as one WAV file. Resolves to its path, or null if cancelled. */
  save: (url: string, voice: string, name: string, sentences: string[][]) => invoke<string | null>("speech_save", { address: url, voice, name, sentences }),
  cancelSave: () => invoke<void>("speech_cancel"),
  onProgress: (handler: (done: number, total: number) => void) =>
    listen<{ done: number; total: number }>("speech-progress", (e) => handler(e.payload.done, e.payload.total)),
  voices: (url: string) => invoke<string[]>("speech_voices", { address: url }),
  speak: (url: string, voice: string, text: string) => invoke<ArrayBuffer>("speech_speak", { address: url, voice, text }),
};
