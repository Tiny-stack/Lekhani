//! Reads sentences aloud: fetches the audio a few pieces ahead, plays it one piece at a time, and
//! lets the writer pause, skip and stop. The audio already fetched is kept, so going back or
//! reading the same text again does not ask the server again.

import { chunks as toChunks, type Chunk, type Sentence } from "./text";

export type ReadState = "idle" | "loading" | "playing" | "paused" | "error";

export interface ReaderState {
  state: ReadState;
  /** The sentence being read (from 0), and how many there are. */
  unit: number;
  total: number;
  /** The place of that sentence in the source, for highlighting. */
  range: { from: number; to: number } | null;
  /** The sentence itself, and how many sentences before it are written the same. */
  text: string;
  nth: number;
  error: string | null;
}

export interface Settings {
  url: string;
  voice: string;
  speed: number;
}

/** The part of an audio element that is used, so tests can stand in for one. */
export interface Clip {
  src: string;
  playbackRate: number;
  defaultPlaybackRate: number;
  onended: ((e: Event) => void) | null;
  onerror: ((e: Event | string) => void) | null;
  play(): Promise<void>;
  pause(): void;
  removeAttribute(name: string): void;
}

export interface Deps {
  /** Audio (WAV) for a piece of text. */
  speak(url: string, voice: string, text: string): Promise<ArrayBuffer>;
  clip(): Clip;
  link(blob: Blob): string;
  unlink(url: string): void;
}

/** How many pieces are fetched ahead of the one being played. */
const LOOKAHEAD = 2;
/** The audio kept for reuse; the oldest goes first. */
const CACHE_BYTES = 48 * 1024 * 1024;

const IDLE: ReaderState = { state: "idle", unit: 0, total: 0, range: null, text: "", nth: 0, error: null };

interface Job {
  sentences: Sentence[];
  chunks: Chunk[];
  settings: Settings;
  /** The piece being played or waited for. */
  at: number;
  paused: boolean;
  /** Ends whatever the job is waiting for, so it can look again. */
  wake: (() => void) | null;
  /** Starts the clip that is ready, if it was waiting for the writer to resume. */
  resume: (() => void) | null;
}

export class Reader {
  private current: ReaderState = IDLE;
  private job: Job | null = null;
  private listeners = new Set<() => void>();
  private cache = new Map<string, Promise<Blob>>();
  private sizes = new Map<string, number>();
  private cached = 0;
  private audio: Clip | null = null;

  constructor(private deps: Deps) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  snapshot = () => this.current;

  get active() {
    return this.job !== null;
  }

  private set(change: Partial<ReaderState>) {
    this.current = { ...this.current, ...change };
    this.listeners.forEach((l) => l());
  }

  private show(job: Job, state: ReadState) {
    const unit = job.chunks[Math.min(job.at, job.chunks.length - 1)].unit;
    const s = job.sentences[unit];
    this.set({ state, unit, total: job.sentences.length, range: { from: s.from, to: s.to }, text: s.text, nth: job.sentences.slice(0, unit).filter((o) => o.text === s.text).length, error: null });
  }

  /** Starts reading `sentences`, or from the `first` one. Whatever was being read stops. */
  start(sentences: Sentence[], settings: Settings, first = 0) {
    this.stop();
    const chunks = toChunks(sentences);
    if (!chunks.length) return;
    const at = Math.max(0, chunks.findIndex((c) => c.unit >= first));
    const job: Job = { sentences, chunks, settings: { ...settings }, at, paused: false, wake: null, resume: null };
    this.job = job;
    void this.run(job);
  }

  private fetch(job: Job, i: number): Promise<Blob> {
    const { url, voice } = job.settings;
    const text = job.chunks[i].text;
    const key = `${url}\n${voice}\n${text}`;
    let found = this.cache.get(key);
    if (!found) {
      found = this.deps.speak(url, voice, text).then((bytes) => new Blob([bytes], { type: "audio/wav" }));
      this.cache.set(key, found);
      found.then(
        (blob) => {
          this.sizes.set(key, blob.size);
          this.cached += blob.size;
          this.trim();
        },
        () => this.cache.delete(key), // a failure is not kept; try again next time
      );
    }
    return found;
  }

  private trim() {
    for (const key of this.cache.keys()) {
      if (this.cached <= CACHE_BYTES) break;
      const size = this.sizes.get(key);
      if (size === undefined) continue; // still being fetched
      this.cache.delete(key);
      this.sizes.delete(key);
      this.cached -= size;
    }
  }

  private async run(job: Job) {
    try {
      while (this.job === job && job.at < job.chunks.length) {
        for (let k = job.at; k <= Math.min(job.at + LOOKAHEAD, job.chunks.length - 1); k++) {
          this.fetch(job, k).catch(() => {}); // a failure shows when that piece is wanted
        }
        this.show(job, job.paused ? "paused" : "loading");
        const at = job.at;
        const woken = new Promise<null>((resolve) => (job.wake = () => resolve(null)));
        const blob = await Promise.race([this.fetch(job, at), woken]);
        job.wake = null;
        if (this.job !== job) return;
        if (blob === null || job.at !== at) continue; // skipped while waiting
        if ((await this.play(job, blob)) === "ended") job.at++;
      }
      if (this.job === job) this.finish();
    } catch (e) {
      if (this.job !== job) return;
      this.finish();
      this.set({ state: "error", error: (e as { message?: string })?.message ?? String(e) });
    }
  }

  /** Resolves when the piece has been played, or when something else (skip, stop) ended it. */
  private play(job: Job, blob: Blob): Promise<"ended" | "interrupted"> {
    const audio = (this.audio ??= this.deps.clip());
    return new Promise((resolve, reject) => {
      const url = this.deps.link(blob);
      const done = (how: "ended" | "interrupted", error?: Error) => {
        audio.onended = audio.onerror = null;
        job.wake = job.resume = null;
        this.deps.unlink(url);
        error ? reject(error) : resolve(how);
      };
      job.wake = () => done("interrupted");
      audio.onended = () => done("ended");
      audio.onerror = () => done("interrupted", new Error("The audio could not be played."));
      audio.src = url;
      audio.defaultPlaybackRate = audio.playbackRate = job.settings.speed;
      const begin = () => {
        this.show(job, "playing");
        audio.play().catch((e: { name?: string }) => {
          // pause() or a new source interrupts play(); that is not a failure.
          if (e?.name !== "AbortError" && this.job === job) done("interrupted", new Error("The audio could not be played."));
        });
      };
      if (job.paused) {
        job.resume = begin;
        this.show(job, "paused");
      } else {
        begin();
      }
    });
  }

  private finish() {
    this.job = null;
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
    }
    this.set({ ...IDLE });
  }

  stop() {
    const job = this.job;
    if (!job) return;
    this.job = null;
    job.wake?.();
    this.finish();
  }

  /** Pauses, or goes on. */
  togglePause() {
    const job = this.job;
    if (!job) return;
    job.paused = !job.paused;
    if (job.paused) {
      this.audio?.pause();
      this.show(job, "paused");
    } else if (job.resume) {
      const begin = job.resume;
      job.resume = null;
      begin();
    } else if (this.audio?.src) {
      this.show(job, "playing");
      void this.audio.play().catch(() => {});
    } else {
      this.show(job, "loading");
    }
  }

  private seek(unit: number) {
    const job = this.job;
    if (!job) return;
    const target = Math.min(Math.max(unit, 0), job.sentences.length - 1);
    job.at = job.chunks.findIndex((c) => c.unit === target);
    this.audio?.pause();
    job.wake?.();
  }

  next() {
    if (this.job) this.seek(this.current.unit + 1);
  }

  /** Back to the start of this sentence, or of the one before if it has only just begun. */
  previous() {
    const job = this.job;
    if (!job) return;
    const first = job.chunks.findIndex((c) => c.unit === this.current.unit);
    this.seek(job.at > first ? this.current.unit : this.current.unit - 1);
  }

  /** Clears a failure shown after reading stopped. */
  dismiss() {
    if (!this.job) this.set({ ...IDLE });
  }

  setSpeed(speed: number) {
    if (this.job) this.job.settings.speed = speed;
    if (this.audio) this.audio.defaultPlaybackRate = this.audio.playbackRate = speed;
  }
}
