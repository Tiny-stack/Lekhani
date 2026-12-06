import { invoke } from "@tauri-apps/api/core";

/** Talks to the speech server. Rust makes the requests; the page itself cannot reach the internet. */
export const speechApi = {
  canPlay: () => invoke<boolean>("speech_can_play"),
  voices: (url: string) => invoke<string[]>("speech_voices", { address: url }),
  speak: (url: string, voice: string, text: string) => invoke<ArrayBuffer>("speech_speak", { address: url, voice, text }),
};
