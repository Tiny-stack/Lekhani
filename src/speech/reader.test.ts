import { describe, expect, it, vi } from "vitest";
import { Reader, type Clip, type Deps } from "./reader";
import type { Sentence } from "./text";

const SENTENCES: Sentence[] = ["One.", "Two.", "Three."].map((text, i) => ({ text, from: i * 10, to: i * 10 + 4 }));
const SETTINGS = { url: "http://127.0.0.1:8000", voice: "v", speed: 1 };
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A clip that plays when told to, so each test decides when a sentence ends. */
function setup(speak?: Deps["speak"]) {
  const clip: Clip & { ends(): void; played: string[] } = {
    src: "",
    playbackRate: 1,
    defaultPlaybackRate: 1,
    onended: null,
    onerror: null,
    played: [],
    play: vi.fn(async () => void clip.played.push(clip.src)),
    pause: vi.fn(),
    removeAttribute: vi.fn(() => void (clip.src = "")),
    ends: () => clip.onended?.(new Event("ended")),
  };
  const asked: string[] = [];
  const deps: Deps = {
    speak: speak ?? (async (_u, _v, text) => (asked.push(text), new TextEncoder().encode(text).buffer as ArrayBuffer)),
    clip: () => clip,
    link: (blob) => `blob:${blob.size}:${Math.random()}`,
    unlink: () => {},
  };
  return { reader: new Reader(deps), clip, asked };
}

describe("Reader", () => {
  it("reads each sentence in turn, a few ahead, then goes idle", async () => {
    const { reader, clip, asked } = setup();
    reader.start(SENTENCES, SETTINGS);
    await tick();
    expect(reader.snapshot()).toMatchObject({ state: "playing", unit: 0, total: 3, text: "One.", range: { from: 0, to: 4 } });
    expect(asked).toEqual(["One.", "Two.", "Three."]);
    clip.ends();
    await tick();
    expect(reader.snapshot()).toMatchObject({ state: "playing", unit: 1 });
    clip.ends();
    await tick();
    clip.ends();
    await tick();
    expect(reader.snapshot().state).toBe("idle");
    expect(reader.active).toBe(false);
  });

  it("skips forward and back, and reuses audio it already has", async () => {
    const { reader, clip, asked } = setup();
    reader.start(SENTENCES, SETTINGS);
    await tick();
    reader.next();
    await tick();
    expect(reader.snapshot().unit).toBe(1);
    reader.previous(); // this sentence has only just begun: back to the one before
    await tick();
    expect(reader.snapshot().unit).toBe(0);
    expect(asked).toEqual(["One.", "Two.", "Three."]);
    expect(clip.played.length).toBe(3);
    reader.stop();
    reader.start(SENTENCES, SETTINGS, 2);
    await tick();
    expect(reader.snapshot().unit).toBe(2);
    expect(asked).toHaveLength(3);
  });

  it("pauses and goes on without losing its place", async () => {
    const { reader, clip } = setup();
    reader.start(SENTENCES, SETTINGS);
    await tick();
    reader.togglePause();
    expect(reader.snapshot().state).toBe("paused");
    expect(clip.pause).toHaveBeenCalled();
    reader.togglePause();
    expect(reader.snapshot()).toMatchObject({ state: "playing", unit: 0 });
  });

  it("waits to play when paused before the audio arrived", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { reader, clip } = setup(async () => (await gate, new ArrayBuffer(4)));
    reader.start(SENTENCES, SETTINGS);
    reader.togglePause();
    release();
    await tick();
    expect(reader.snapshot().state).toBe("paused");
    expect(clip.played).toHaveLength(0);
    reader.togglePause();
    await tick();
    expect(reader.snapshot().state).toBe("playing");
    expect(clip.played).toHaveLength(1);
  });

  it("stops at once, even while waiting for the server", async () => {
    const { reader } = setup(() => new Promise(() => {}));
    reader.start(SENTENCES, SETTINGS);
    await tick();
    expect(reader.snapshot().state).toBe("loading");
    reader.stop();
    expect(reader.snapshot().state).toBe("idle");
    expect(reader.active).toBe(false);
  });

  it("reports a server failure, and tries the sentence again next time", async () => {
    const speak = vi.fn<Deps["speak"]>().mockRejectedValueOnce({ kind: "io", message: "Cannot reach the speech server" }).mockResolvedValue(new ArrayBuffer(4));
    const { reader } = setup(speak);
    reader.start(SENTENCES, SETTINGS);
    await tick();
    expect(reader.snapshot()).toMatchObject({ state: "error", error: "Cannot reach the speech server" });
    expect(reader.active).toBe(false);
    reader.start(SENTENCES, SETTINGS);
    await tick();
    expect(reader.snapshot().state).toBe("playing");
  });

  it("changes speed while reading", async () => {
    const { reader, clip } = setup();
    reader.start(SENTENCES, SETTINGS);
    await tick();
    reader.setSpeed(1.5);
    expect(clip.playbackRate).toBe(1.5);
  });
});
