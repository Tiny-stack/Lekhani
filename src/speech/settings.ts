import { create } from "zustand";

/** Kept on this computer, never in the book, so a shared book carries no speech settings. */
export interface SpeechSettings {
  /** Off until the writer has read where the text goes and turned it on. */
  enabled: boolean;
  url: string;
  voice: string;
  speed: number;
}

export const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
export const DEFAULT_URL = "http://127.0.0.1:8000";

const KEY = "lekhani.speech";
const DEFAULTS: SpeechSettings = { enabled: false, url: DEFAULT_URL, voice: "", speed: 1 };

function stored(): SpeechSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<SpeechSettings>;
    return {
      enabled: saved.enabled === true,
      url: typeof saved.url === "string" && saved.url ? saved.url : DEFAULTS.url,
      voice: typeof saved.voice === "string" ? saved.voice : "",
      speed: SPEEDS.includes(saved.speed as number) ? (saved.speed as number) : 1,
    };
  } catch {
    return DEFAULTS;
  }
}

export const useSpeech = create<SpeechSettings>(() => stored());

export function setSpeech(change: Partial<SpeechSettings>) {
  useSpeech.setState(change);
  try {
    localStorage.setItem(KEY, JSON.stringify(useSpeech.getState()));
  } catch {
    // The settings just last until the window closes.
  }
}

/** Whether the server is this computer, so the text stays here. */
export function isLocal(address: string): boolean {
  try {
    const u = new URL(address.trim());
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

/** Where the text goes, in words for the writer. */
export function whereItGoes(address: string): string {
  return isLocal(address)
    ? `The text you read is sent to the speech server on this computer (${address.trim()}); it does not leave this computer.`
    : `The text you read is sent over the internet to ${address.trim()}, one sentence at a time. Use a service you trust with your manuscript.`;
}
