# Local STT Desktop App — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cross-platform (Mac + Windows) desktop app that records the mic on a global hotkey, transcribes locally with a bundled static whisper.cpp binary, and pastes the text into the active app — with zero setup for the user.

**Architecture:** One Electron app. React+TypeScript renderer for a tiny tray/settings UI. Node.js main process owns the global hotkey, mic capture, whisper-cli invocation (via `child_process`), clipboard, and auto-paste. The STT engine (`whisper-cli` + a `ggml` model file) is bundled as `extraResources` — our own CPU-only static build per OS — so the user installs nothing extra.

**Tech Stack:** Electron, React, TypeScript, Vite (renderer bundling), electron-builder (packaging: `.dmg` + `.exe`), Vitest (unit tests), whisper.cpp (`whisper-cli`), Web Audio API (16-bit WAV capture).

---

## Key constraints locked from research

- **Windows binary must be our own static CPU-only build** (`/MT`, `BUILD_SHARED_LIBS=OFF`, no BLAS/CUDA/Vulkan/OpenMP), verified with `dumpbin` to have **no** VC++ runtime DLL dependency. Never assume the official zip is static.
- **whisper-cli expects 16-bit mono WAV.** We capture at 16 kHz mono and encode 16-bit PCM ourselves.
- **macOS auto-paste requires a one-time Accessibility permission** (OS security — unavoidable for simulating Cmd+V). We detect it and guide the user once. This is the only "user does something" moment, and it is an OS requirement, not our choice. Documented in Task 11.
- **Binaries must live outside `app.asar`** (Electron cannot execute files inside asar). Use `extraResources` + `process.resourcesPath`.
- Phase 1 interaction = **toggle** (press to start, press again to stop). Hold-to-talk is later.

---

## File Structure

```
shuuuu/
├── package.json
├── tsconfig.json
├── vite.config.ts                  # renderer build
├── electron-builder.yml            # packaging config
├── .gitignore
├── src/
│   ├── main/                       # Node.js / main process
│   │   ├── main.ts                 # app entry, tray, hotkey wiring
│   │   ├── paths.ts                # resolve bundled binary + model per OS  [TDD]
│   │   ├── whisper.ts              # run whisper-cli, return transcript     [TDD]
│   │   ├── transcript.ts           # clean whisper stdout into final text   [TDD]
│   │   ├── audio.ts                # receive PCM from renderer, write WAV    [TDD: wav encoder]
│   │   ├── paste.ts                # clipboard + OS keystroke paste
│   │   └── ipc.ts                  # IPC channel constants
│   ├── preload/
│   │   └── preload.ts              # safe bridge renderer <-> main
│   └── renderer/                   # React + TS
│       ├── index.html
│       ├── main.tsx
│       ├── App.tsx                 # settings UI
│       └── recorder.ts             # mic capture -> 16-bit PCM              [TDD: encoder bits]
├── tests/
│   ├── paths.test.ts
│   ├── whisper.test.ts
│   ├── transcript.test.ts
│   └── wav.test.ts
├── resources/
│   ├── whisper/
│   │   ├── mac-arm64/whisper-cli        # our static build (added in Task 12)
│   │   ├── mac-x64/whisper-cli
│   │   └── win-x64/whisper-cli.exe
│   └── models/
│       └── ggml-base.en.bin
└── docs/superpowers/plans/2026-05-31-local-stt-app.md
```

Each main-process module has one responsibility and a clean interface so it can be unit-tested without launching Electron.

---

## PHASE 0 — Foundation

### Task 1: Initialize repo and tooling

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`

- [ ] **Step 1: Init git and npm**

```bash
cd /Users/tanishqbhosale/Desktop/projects/shuuuu
git init
npm init -y
```

- [ ] **Step 2: Install dependencies**

```bash
npm install --save-dev electron@^31 electron-builder@^24 typescript@^5 vite@^5 \
  @vitejs/plugin-react vitest@^2 @types/node react react-dom @types/react @types/react-dom \
  concurrently cross-env
```

(React/react-dom are runtime deps but installing together is fine for a desktop app.)

- [ ] **Step 3: Write `.gitignore`**

```
node_modules/
dist/
out/
release/
*.log
.DS_Store
resources/whisper/**/whisper-cli
resources/whisper/**/whisper-cli.exe
resources/models/*.bin
```

(Large binaries/models are not committed; CI fetches/builds them — see Task 12.)

- [ ] **Step 4: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "jsx": "react-jsx",
    "outDir": "dist",
    "types": ["node", "vitest/globals"]
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: initialize project tooling"
```

---

### Task 2: Minimal Electron window + React renderer (hello world)

**Files:**
- Create: `vite.config.ts`, `src/main/main.ts`, `src/preload/preload.ts`, `src/renderer/index.html`, `src/renderer/main.tsx`, `src/renderer/App.tsx`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Write `vite.config.ts`**

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "src/renderer",
  plugins: [react()],
  build: { outDir: "../../dist/renderer", emptyOutDir: true },
});
```

- [ ] **Step 2: Write `src/renderer/index.html`**

```html
<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Shuuuu</title></head>
  <body><div id="root"></div><script type="module" src="./main.tsx"></script></body>
</html>
```

- [ ] **Step 3: Write `src/renderer/App.tsx` and `src/renderer/main.tsx`**

```tsx
// App.tsx
export default function App() {
  return <div style={{ fontFamily: "system-ui", padding: 24 }}>
    <h1>Shuuuu</h1>
    <p>Press the hotkey, speak, press again. Text appears.</p>
  </div>;
}
```

```tsx
// main.tsx
import { createRoot } from "react-dom/client";
import App from "./App";
createRoot(document.getElementById("root")!).render(<App />);
```

- [ ] **Step 4: Write `src/preload/preload.ts` (empty bridge for now)**

```ts
import { contextBridge } from "electron";
contextBridge.exposeInMainWorld("shuuuu", {});
```

- [ ] **Step 5: Write `src/main/main.ts`**

```ts
import { app, BrowserWindow } from "electron";
import path from "node:path";

const isDev = !app.isPackaged;

function createWindow() {
  const win = new BrowserWindow({
    width: 420, height: 320, show: true,
    webPreferences: { preload: path.join(__dirname, "../preload/preload.js") },
  });
  if (isDev) win.loadURL("http://localhost:5173");
  else win.loadFile(path.join(__dirname, "../renderer/index.html"));
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
```

- [ ] **Step 6: Add a tiny build step for main/preload + scripts in `package.json`**

```json
{
  "main": "dist/main/main.js",
  "scripts": {
    "build:main": "tsc -p tsconfig.json --outDir dist && node -e \"console.log('main built')\"",
    "dev:renderer": "vite",
    "dev": "concurrently -k \"npm:dev:renderer\" \"npm:dev:electron\"",
    "dev:electron": "cross-env NODE_ENV=development electron .",
    "test": "vitest run"
  }
}
```

> Note: a clean main/preload bundle is easiest with `tsc`. If module interop with Electron's CommonJS main is awkward, switch `module` to `CommonJS` for a dedicated `tsconfig.main.json`. Keep it simple; adjust if `electron .` fails to load `dist/main/main.js`.

- [ ] **Step 7: Run it**

Run: `npm run build:main && npm run dev`
Expected: An Electron window opens showing "Shuuuu" and the tagline.

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -m "feat: minimal electron + react window"
```

---

## PHASE 1 — Core logic (TDD pure modules, no Electron needed)

### Task 3: Platform binary/model path resolver

**Files:**
- Create: `src/main/paths.ts`
- Test: `tests/paths.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/paths.test.ts
import { describe, it, expect } from "vitest";
import { whisperSubdir } from "../src/main/paths";

describe("whisperSubdir", () => {
  it("maps mac arm64", () => expect(whisperSubdir("darwin", "arm64")).toBe("mac-arm64"));
  it("maps mac x64", () => expect(whisperSubdir("darwin", "x64")).toBe("mac-x64"));
  it("maps windows x64", () => expect(whisperSubdir("win32", "x64")).toBe("win-x64"));
  it("throws on unsupported", () => expect(() => whisperSubdir("linux", "x64")).toThrow());
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/paths.test.ts`
Expected: FAIL — `whisperSubdir` not exported.

- [ ] **Step 3: Write minimal implementation**

```ts
// src/main/paths.ts
import path from "node:path";

export function whisperSubdir(platform: string, arch: string): string {
  if (platform === "darwin" && arch === "arm64") return "mac-arm64";
  if (platform === "darwin" && arch === "x64") return "mac-x64";
  if (platform === "win32" && arch === "x64") return "win-x64";
  throw new Error(`Unsupported platform/arch: ${platform}/${arch}`);
}

export function binaryName(platform: string): string {
  return platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
}

// resourcesRoot: app.isPackaged ? process.resourcesPath : <repo>/resources
export function whisperBinaryPath(resourcesRoot: string, platform = process.platform, arch = process.arch): string {
  return path.join(resourcesRoot, "whisper", whisperSubdir(platform, arch), binaryName(platform));
}

export function modelPath(resourcesRoot: string): string {
  return path.join(resourcesRoot, "models", "ggml-base.en.bin");
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/paths.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: platform-aware whisper binary path resolver"
```

---

### Task 4: Transcript cleaner

**Files:**
- Create: `src/main/transcript.ts`
- Test: `tests/transcript.test.ts`

whisper-cli with `-nt` prints clean lines but may include leading/trailing spaces, blank lines, and bracketed non-speech tokens like `[BLANK_AUDIO]` or `(silence)`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/transcript.test.ts
import { describe, it, expect } from "vitest";
import { cleanTranscript } from "../src/main/transcript";

describe("cleanTranscript", () => {
  it("joins lines and trims", () => {
    expect(cleanTranscript("  Hello there \n world \n")).toBe("Hello there world");
  });
  it("drops non-speech brackets", () => {
    expect(cleanTranscript("[BLANK_AUDIO]\nHello\n(silence)")).toBe("Hello");
  });
  it("returns empty string for empty input", () => {
    expect(cleanTranscript("\n  \n")).toBe("");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/transcript.test.ts`
Expected: FAIL — `cleanTranscript` not defined.

- [ ] **Step 3: Write minimal implementation**

```ts
// src/main/transcript.ts
const NON_SPEECH = /^[\[(].*[\])]$/; // whole-line bracketed tokens like [BLANK_AUDIO], (silence)

export function cleanTranscript(raw: string): string {
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !NON_SPEECH.test(l))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/transcript.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: transcript cleaner"
```

---

### Task 5: WAV encoder (16-bit PCM mono)

**Files:**
- Create: `src/main/wav.ts`
- Test: `tests/wav.test.ts`

Shared encoder used by `audio.ts`. Takes Int16 samples + sample rate, returns a WAV `Buffer` with a correct 44-byte header.

- [ ] **Step 1: Write the failing test**

```ts
// tests/wav.test.ts
import { describe, it, expect } from "vitest";
import { encodeWav } from "../src/main/wav";

describe("encodeWav", () => {
  it("writes a 44-byte header + data", () => {
    const samples = Int16Array.from([0, 1, -1, 32767, -32768]);
    const buf = encodeWav(samples, 16000);
    expect(buf.length).toBe(44 + samples.length * 2);
    expect(buf.toString("ascii", 0, 4)).toBe("RIFF");
    expect(buf.toString("ascii", 8, 12)).toBe("WAVE");
    expect(buf.readUInt16LE(22)).toBe(1);       // mono
    expect(buf.readUInt32LE(24)).toBe(16000);   // sample rate
    expect(buf.readUInt16LE(34)).toBe(16);      // bits per sample
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/wav.test.ts`
Expected: FAIL — `encodeWav` not defined.

- [ ] **Step 3: Write minimal implementation**

```ts
// src/main/wav.ts
export function encodeWav(samples: Int16Array, sampleRate: number): Buffer {
  const numChannels = 1, bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);               // fmt chunk size
  buf.writeUInt16LE(1, 20);                // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28); // byte rate
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);              // block align
  buf.writeUInt16LE(16, 34);               // bits per sample
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(samples[i], 44 + i * 2);
  return buf;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/wav.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: 16-bit PCM WAV encoder"
```

---

### Task 6: Whisper runner (wrap whisper-cli)

**Files:**
- Create: `src/main/whisper.ts`
- Test: `tests/whisper.test.ts`

The runner spawns the binary and resolves with cleaned text. To unit-test without a real binary, inject a `spawn`-like function. In production it uses Node's `child_process.execFile`.

- [ ] **Step 1: Write the failing test (with a fake runner)**

```ts
// tests/whisper.test.ts
import { describe, it, expect } from "vitest";
import { runWhisper } from "../src/main/whisper";

describe("runWhisper", () => {
  it("returns cleaned transcript from stdout", async () => {
    const fakeExec = async () => ({ stdout: "[BLANK_AUDIO]\n Hello world \n", stderr: "" });
    const text = await runWhisper(
      { binary: "/x/whisper-cli", model: "/x/m.bin", wavPath: "/x/a.wav" },
      fakeExec
    );
    expect(text).toBe("Hello world");
  });

  it("throws when the binary errors", async () => {
    const fakeExec = async () => { throw new Error("spawn ENOENT"); };
    await expect(
      runWhisper({ binary: "/x/whisper-cli", model: "/x/m.bin", wavPath: "/x/a.wav" }, fakeExec)
    ).rejects.toThrow(/whisper failed/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/whisper.test.ts`
Expected: FAIL — `runWhisper` not defined.

- [ ] **Step 3: Write minimal implementation**

```ts
// src/main/whisper.ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cleanTranscript } from "./transcript";

export interface WhisperOptions { binary: string; model: string; wavPath: string; }
export type ExecFn = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;

const defaultExec: ExecFn = promisify(execFile) as unknown as ExecFn;

export async function runWhisper(opts: WhisperOptions, exec: ExecFn = defaultExec): Promise<string> {
  const args = ["-m", opts.model, "-f", opts.wavPath, "-nt", "-np", "-l", "en"];
  try {
    const { stdout } = await exec(opts.binary, args);
    return cleanTranscript(stdout);
  } catch (err) {
    throw new Error(`whisper failed: ${(err as Error).message}`);
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/whisper.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: whisper-cli runner with injectable exec"
```

---

## PHASE 2 — Audio capture (renderer) + WAV write (main)

### Task 7: Mic capture in renderer → Int16 PCM

**Files:**
- Create: `src/renderer/recorder.ts`
- Modify: `src/main/wav.ts` is reused; downsample helper lives here.

Capture mic with `getUserMedia`, read Float32 frames via an `AudioWorklet` (or `ScriptProcessorNode` fallback), accumulate, downsample to 16 kHz, convert to Int16.

- [ ] **Step 1: Write `recorder.ts`**

```ts
// src/renderer/recorder.ts
const TARGET_RATE = 16000;

export class Recorder {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private chunks: Float32Array[] = [];
  private srcRate = 48000;

  async start(): Promise<void> {
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    this.ctx = new AudioContext();
    this.srcRate = this.ctx.sampleRate;
    const source = this.ctx.createMediaStreamSource(this.stream);
    const node = this.ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    source.connect(node);
    node.connect(this.ctx.destination);
  }

  async stop(): Promise<Int16Array> {
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close();
    const flat = flatten(this.chunks);
    const down = downsample(flat, this.srcRate, TARGET_RATE);
    return floatToInt16(down);
  }
}

function flatten(chunks: Float32Array[]): Float32Array {
  const len = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(len);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

export function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (to >= from) return input;
  const ratio = from / to;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) out[i] = input[Math.floor(i * ratio)];
  return out;
}

export function floatToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
```

- [ ] **Step 2: Add a unit test for the pure helpers**

```ts
// tests/recorder.test.ts
import { describe, it, expect } from "vitest";
import { downsample, floatToInt16 } from "../src/renderer/recorder";

describe("audio helpers", () => {
  it("downsamples by ratio", () => {
    const out = downsample(Float32Array.from([0,1,2,3,4,5,6,7]), 48000, 24000);
    expect(out.length).toBe(4);
  });
  it("clamps and scales to int16", () => {
    const out = floatToInt16(Float32Array.from([0, 1, -1, 2]));
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(32767);
    expect(out[2]).toBe(-32768);
    expect(out[3]).toBe(32767); // clamped
  });
});
```

- [ ] **Step 3: Run tests**

Run: `npx vitest run tests/recorder.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: renderer mic capture + downsample to 16k int16"
```

---

### Task 8: IPC + main writes WAV to temp file

**Files:**
- Create: `src/main/ipc.ts`, `src/main/audio.ts`
- Modify: `src/preload/preload.ts`, `src/main/main.ts`

- [ ] **Step 1: Write `src/main/ipc.ts`**

```ts
export const IPC = {
  TRANSCRIBE: "shuuuu:transcribe", // renderer -> main: ArrayBuffer of int16 pcm + sampleRate
} as const;
```

- [ ] **Step 2: Write `src/main/audio.ts`**

```ts
import { app } from "electron";
import path from "node:path";
import fs from "node:fs/promises";
import { encodeWav } from "./wav";

export async function writeTempWav(pcm: Int16Array, sampleRate: number): Promise<string> {
  const wav = encodeWav(pcm, sampleRate);
  const file = path.join(app.getPath("temp"), `shuuuu-${process.pid}-${pcm.length}.wav`);
  await fs.writeFile(file, wav);
  return file;
}

export async function cleanupWav(file: string): Promise<void> {
  await fs.rm(file, { force: true });
}
```

> Note: temp filename avoids `Date.now()` (uses pid + sample count) to keep it deterministic-ish; collisions are harmless since we delete after use.

- [ ] **Step 3: Expose a bridge in `preload.ts`**

```ts
import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "../main/ipc";

contextBridge.exposeInMainWorld("shuuuu", {
  transcribe: (pcm: ArrayBuffer, sampleRate: number): Promise<string> =>
    ipcRenderer.invoke(IPC.TRANSCRIBE, pcm, sampleRate),
});
```

- [ ] **Step 4: Wire the handler in `main.ts`**

```ts
import { ipcMain } from "electron";
import { IPC } from "./ipc";
import { writeTempWav, cleanupWav } from "./audio";
import { runWhisper } from "./whisper";
import { whisperBinaryPath, modelPath } from "./paths";

function resourcesRoot(): string {
  return app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), "resources");
}

ipcMain.handle(IPC.TRANSCRIBE, async (_e, pcmBuf: ArrayBuffer, sampleRate: number) => {
  const pcm = new Int16Array(pcmBuf);
  const wav = await writeTempWav(pcm, sampleRate);
  try {
    return await runWhisper({
      binary: whisperBinaryPath(resourcesRoot()),
      model: modelPath(resourcesRoot()),
      wavPath: wav,
    });
  } finally {
    await cleanupWav(wav);
  }
});
```

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: IPC transcribe pipeline (renderer pcm -> wav -> whisper)"
```

---

## PHASE 3 — Hotkey, paste, tray, full wiring

### Task 9: Global hotkey toggle

**Files:**
- Modify: `src/main/main.ts`; add `src/main/recordingState.ts`

- [ ] **Step 1: Write `src/main/recordingState.ts`**

```ts
let recording = false;
export function toggleRecording(): boolean { recording = !recording; return recording; }
export function isRecording(): boolean { return recording; }
```

- [ ] **Step 2: Register the global shortcut in `main.ts`**

```ts
import { globalShortcut, BrowserWindow } from "electron";
import { toggleRecording } from "./recordingState";

const HOTKEY = process.platform === "darwin" ? "Alt+Space" : "Control+Space";

function registerHotkey(win: BrowserWindow) {
  const ok = globalShortcut.register(HOTKEY, () => {
    const nowRecording = toggleRecording();
    win.webContents.send("shuuuu:hotkey", nowRecording); // tell renderer to start/stop
  });
  if (!ok) console.error("Hotkey registration failed:", HOTKEY);
}
// call registerHotkey(win) after createWindow; app.on("will-quit", () => globalShortcut.unregisterAll());
```

- [ ] **Step 3: Add `onHotkey` to preload bridge**

```ts
// add inside exposeInMainWorld object in preload.ts
onHotkey: (cb: (recording: boolean) => void) =>
  ipcRenderer.on("shuuuu:hotkey", (_e, recording: boolean) => cb(recording)),
```

- [ ] **Step 4: Manual verification**

Run: `npm run build:main && npm run dev`, press the hotkey twice, confirm console/logs toggle.
Expected: toggling logs `true` then `false`.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: global hotkey toggle wiring"
```

---

### Task 10: Clipboard + OS-level auto-paste

**Files:**
- Create: `src/main/paste.ts`
- Modify: `src/main/main.ts` (paste after transcript)

Uses OS built-ins only (no bundled binary): `osascript` on Mac, PowerShell SendKeys on Windows.

- [ ] **Step 1: Write `src/main/paste.ts`**

```ts
import { clipboard } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);

export async function pasteText(text: string): Promise<void> {
  if (!text) return;
  clipboard.writeText(text);
  if (process.platform === "darwin") {
    await exec("osascript", ["-e", 'tell application "System Events" to keystroke "v" using command down']);
  } else if (process.platform === "win32") {
    await exec("powershell", ["-NoProfile", "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')"]);
  }
}
```

- [ ] **Step 2: Call it after transcription in the IPC handler**

Modify the `IPC.TRANSCRIBE` handler so after `runWhisper` returns `text`, it calls `await pasteText(text)` before returning. (Paste happens in main; renderer just triggers.)

```ts
const text = await runWhisper({ /* ...as before... */ });
await pasteText(text);
return text;
```

- [ ] **Step 3: Manual verification (Mac)**

Run the app, focus a text field in another app, run the full flow.
Expected: text is pasted. **First run on Mac will prompt for Accessibility permission** — this is expected (see Task 11).

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: clipboard + OS auto-paste"
```

---

### Task 11: Tray icon, background mode, and macOS Accessibility guidance

**Files:**
- Modify: `src/main/main.ts`; add `resources/icon/trayTemplate.png`

- [ ] **Step 1: Make the app live in the tray and not quit on window close**

```ts
import { Tray, Menu, nativeImage } from "electron";
let tray: Tray | null = null;

function createTray(win: BrowserWindow) {
  const icon = nativeImage.createFromPath(path.join(resourcesRoot(), "icon", "trayTemplate.png"));
  tray = new Tray(icon);
  tray.setToolTip("Shuuuu — press hotkey to dictate");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Settings", click: () => win.show() },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]));
}
// On macOS, hide dock so it's a background app: app.dock?.hide();
// Change window-all-closed handler to NOT quit (stay in tray).
```

- [ ] **Step 2: Add macOS Accessibility check + guidance**

```ts
import { systemPreferences, shell } from "electron";

function ensureMacAccessibility() {
  if (process.platform !== "darwin") return;
  const trusted = systemPreferences.isTrustedAccessibilityClient(true); // true => prompt
  if (!trusted) {
    // Show a friendly note in the settings window directing the user to grant access.
    shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility");
  }
}
```

> This is the single unavoidable user action on macOS, required by the OS to allow simulated Cmd+V. App should show a one-time friendly explainer in `App.tsx`. Windows needs no equivalent.

- [ ] **Step 3: Manual verification**

Run the app; confirm it appears in the tray, window can hide/show, and the Accessibility prompt appears once on Mac.

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: tray + background mode + macOS accessibility guidance"
```

---

### Task 12: Wire the renderer hotkey → record → transcribe loop

**Files:**
- Modify: `src/renderer/App.tsx`

- [ ] **Step 1: Connect recorder to hotkey events**

```tsx
import { useEffect, useRef, useState } from "react";
import { Recorder } from "./recorder";

declare global {
  interface Window {
    shuuuu: {
      transcribe: (pcm: ArrayBuffer, sampleRate: number) => Promise<string>;
      onHotkey: (cb: (recording: boolean) => void) => void;
    };
  }
}

export default function App() {
  const rec = useRef(new Recorder());
  const [status, setStatus] = useState("Idle");

  useEffect(() => {
    window.shuuuu.onHotkey(async (recording) => {
      if (recording) { setStatus("Recording…"); await rec.current.start(); }
      else {
        setStatus("Transcribing…");
        const pcm = await rec.current.stop();
        const text = await window.shuuuu.transcribe(pcm.buffer, 16000);
        setStatus(text ? "Pasted ✓" : "No speech");
      }
    });
  }, []);

  return <div style={{ fontFamily: "system-ui", padding: 24 }}>
    <h1>Shuuuu</h1><p>Status: {status}</p>
  </div>;
}
```

- [ ] **Step 2: Manual end-to-end verification**

Requires Task 13 (a real binary + model present). Then: hotkey → speak → hotkey → text pastes into the focused app.

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "feat: end-to-end renderer record/transcribe loop"
```

---

## PHASE 4 — Bundle the real engine

### Task 13: Add a dev whisper-cli + model to test end-to-end (Mac dev box)

**Files:**
- Create: `resources/whisper/mac-arm64/whisper-cli` (or mac-x64), `resources/models/ggml-base.en.bin`
- Create: `scripts/fetch-dev-engine.sh`

- [ ] **Step 1: Build/obtain a local whisper-cli for the dev machine**

```bash
# scripts/fetch-dev-engine.sh
set -euo pipefail
git clone https://github.com/ggml-org/whisper.cpp /tmp/whisper.cpp
cmake -S /tmp/whisper.cpp -B /tmp/whisper.cpp/build -DCMAKE_BUILD_TYPE=Release \
  -DGGML_NATIVE=OFF -DGGML_BLAS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF
cmake --build /tmp/whisper.cpp/build --config Release --target whisper-cli -j
mkdir -p resources/whisper/mac-arm64 resources/models
cp /tmp/whisper.cpp/build/bin/whisper-cli resources/whisper/mac-arm64/whisper-cli
# download the english base model
bash /tmp/whisper.cpp/models/download-ggml-model.sh base.en
cp /tmp/whisper.cpp/models/ggml-base.en.bin resources/models/ggml-base.en.bin
```

- [ ] **Step 2: Run end-to-end**

Run: `npm run build:main && npm run dev`, perform full flow.
Expected: spoken words pasted into a focused text field.

- [ ] **Step 3: Commit (script only; binaries/model are gitignored)**

```bash
git add scripts/fetch-dev-engine.sh && git commit -m "chore: dev engine fetch script"
```

---

## PHASE 5 — Packaging + CI (zero-install installers)

### Task 14: electron-builder config for `.dmg` and `.exe`

**Files:**
- Create: `electron-builder.yml`
- Modify: `package.json` (build/dist scripts)

- [ ] **Step 1: Write `electron-builder.yml`**

```yaml
appId: com.shuuuu.app
productName: Shuuuu
directories:
  output: release
files:
  - dist/**
asar: true
extraResources:
  - from: resources/whisper/${os}-${arch}      # builder substitutes per target
    to: whisper/${os}-${arch}
  - from: resources/models
    to: models
  - from: resources/icon
    to: icon
mac:
  target: dmg
  category: public.app-category.productivity
  hardenedRuntime: true
  entitlements: build/entitlements.mac.plist     # mic + automation entitlements
win:
  target: nsis
nsis:
  oneClick: true
  perMachine: false                              # per-user, no admin needed
```

> Because we ship a **static** `whisper-cli.exe`, we do NOT bundle `vc_redist.x64.exe`. If a future non-static build is ever used, add a custom NSIS `include` to install it silently (fallback only).

- [ ] **Step 2: Create `build/entitlements.mac.plist` (mic + Apple events)**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.device.audio-input</key><true/>
  <key>com.apple.security.automation.apple-events</key><true/>
  <key>com.apple.security.cs.allow-jit</key><true/>
</dict></plist>
```

- [ ] **Step 3: Add dist scripts to `package.json`**

```json
{
  "scripts": {
    "build": "npm run build:main && vite build",
    "dist:mac": "npm run build && electron-builder --mac",
    "dist:win": "npm run build && electron-builder --win"
  }
}
```

- [ ] **Step 4: Build a Mac installer and verify it runs**

Run: `npm run dist:mac`
Expected: `release/Shuuuu-*.dmg` produced; installing + launching works end-to-end.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "build: electron-builder dmg + nsis packaging"
```

---

### Task 15: CI — build static whisper-cli per OS, verify, sign

**Files:**
- Create: `.github/workflows/release.yml`, `scripts/build-whisper-win.ps1`, `scripts/verify-win-static.ps1`

- [ ] **Step 1: Windows static build script**

```powershell
# scripts/build-whisper-win.ps1
git clone https://github.com/ggml-org/whisper.cpp whisper.cpp
cmake -S whisper.cpp -B whisper.cpp/build -G "Visual Studio 17 2022" -A x64 `
  -DCMAKE_POLICY_DEFAULT_CMP0091=NEW -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded `
  -DBUILD_SHARED_LIBS=OFF -DGGML_STATIC=ON -DGGML_NATIVE=OFF -DGGML_BLAS=OFF `
  -DGGML_CUDA=OFF -DGGML_VULKAN=OFF -DGGML_OPENMP=OFF `
  -DWHISPER_SDL2=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF
cmake --build whisper.cpp/build --config Release --target whisper-cli
New-Item -ItemType Directory -Force resources/whisper/win-x64
Copy-Item whisper.cpp/build/bin/Release/whisper-cli.exe resources/whisper/win-x64/whisper-cli.exe
```

- [ ] **Step 2: Windows dependency verification (fail build if VC++ DLLs present)**

```powershell
# scripts/verify-win-static.ps1
$bad = @("VCRUNTIME140","MSVCP140","CONCRT140","VCOMP140","libomp","OpenBLAS","cublas","cudart")
$deps = dumpbin /dependents resources/whisper/win-x64/whisper-cli.exe
foreach ($b in $bad) {
  if ($deps -match $b) { Write-Error "FORBIDDEN dependency found: $b"; exit 1 }
}
Write-Host "Static verification passed: no VC++/BLAS/GPU DLL dependencies."
```

- [ ] **Step 3: CI workflow (matrix mac + windows)**

```yaml
# .github/workflows/release.yml
name: release
on: { workflow_dispatch: {}, push: { tags: ["v*"] } }
jobs:
  build:
    strategy:
      matrix:
        include:
          - os: macos-14
            cmd: npm run dist:mac
          - os: windows-2022
            cmd: npm run dist:win
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - name: Build static whisper (win)
        if: runner.os == 'Windows'
        run: |
          ./scripts/build-whisper-win.ps1
          ./scripts/verify-win-static.ps1
      - name: Build static whisper (mac)
        if: runner.os == 'macOS'
        run: bash scripts/fetch-dev-engine.sh
      - name: Download model
        run: bash scripts/download-model.sh   # downloads ggml-base.en.bin into resources/models
      - run: npm ci
      - run: ${{ matrix.cmd }}
      - uses: actions/upload-artifact@v4
        with: { name: installer-${{ matrix.os }}, path: release/* }
```

> Signing/notarization secrets (Apple `CSC_LINK`/`CSC_KEY_PASSWORD`/notary creds, Windows code-signing cert) are added as repo secrets and consumed by electron-builder. Documented separately; not required for first internal test builds.

- [ ] **Step 4: Manual CI trigger and artifact check**

Trigger the workflow; confirm both `installer-macos-14` and `installer-windows-2022` artifacts are produced and the Windows static verification step passed.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "ci: cross-platform static whisper build, verify, package"
```

---

## Self-Review

**Spec coverage:**
- One Electron app, Mac+Win → Tasks 2, 14, 15. ✓
- React+TS tiny UI/tray → Tasks 2, 11, 12. ✓
- Global hotkey (background) → Task 9. ✓
- Mic record → 16-bit WAV → Tasks 5, 7, 8. ✓
- Run whisper.cpp locally → Tasks 4, 6, 13. ✓
- Clipboard + Cmd+V/Ctrl+V paste → Task 10. ✓
- Bundled static engine, zero user install → Tasks 13, 14, 15. ✓
- Windows static, dumpbin-verified, no VC++/BLAS/GPU → Task 15. ✓
- Binaries outside asar via extraResources → Tasks 8 (path), 14 (config). ✓
- Toggle interaction (phase 1) → Tasks 9, 12. ✓
- macOS Accessibility one-time grant honestly handled → Task 11. ✓

**Placeholder scan:** No "TBD"/"handle errors"/"similar to" — each code step is concrete. Signing secrets are intentionally deferred (noted), not a code placeholder.

**Type consistency:** `whisperBinaryPath`/`modelPath`/`resourcesRoot` (paths.ts, main.ts), `runWhisper({binary,model,wavPath})` (whisper.ts, main.ts), `encodeWav(Int16Array, number)` (wav.ts, audio.ts), `transcribe(ArrayBuffer, number)` (preload, App.tsx), `onHotkey(boolean)` (preload, main.ts, App.tsx) — names match across tasks. ✓

**Known open items (intentional, not gaps):**
- `download-model.sh` referenced in CI is a trivial wrapper around whisper.cpp's `download-ggml-model.sh`; create alongside Task 13 if not already present.
- macOS `mac-x64` vs `mac-arm64`: dev script builds for the dev machine's arch; CI on `macos-14` (arm64) produces arm64. Add an Intel runner later if x64 Macs must be supported.
