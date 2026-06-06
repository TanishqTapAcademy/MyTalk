import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  session,
  systemPreferences,
} from "electron";
import path from "node:path";
import { whisperBinary, modelPath } from "./paths";
import { transcribe } from "./whisper";
import { writeTempWav, cleanupWav } from "./audio";
import { pasteText } from "./paste";

// The BACKEND. Owns the hotkey, the mic→whisper→paste pipeline, and the window.
const isDev = !app.isPackaged;

let win: BrowserWindow | null = null;
let recording = false;

const HOTKEY = process.platform === "darwin" ? "Alt+Space" : "Control+Space";

function createWindow(): void {
  win = new BrowserWindow({
    width: 460,
    height: 560,
    title: "Shuuuu",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev) {
    loadDevUrlWithRetry(win, "http://localhost:5173");
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    win.loadFile(path.join(__dirname, "../../frontend/dist/index.html"));
  }
}

function loadDevUrlWithRetry(window: BrowserWindow, url: string, attempt = 0): void {
  window.loadURL(url).catch(() => {
    if (attempt > 50 || window.isDestroyed()) return;
    setTimeout(() => loadDevUrlWithRetry(window, url, attempt + 1), 200);
  });
}

// Toggle recording and tell the renderer to start/stop capturing the mic.
function onHotkey(): void {
  if (!win || win.isDestroyed()) return;
  recording = !recording;
  win.webContents.send("shuuuu:hotkey", recording);
}

// Renderer sends captured PCM here when recording stops.
// We write a WAV, run whisper, paste the result, and return the text.
ipcMain.handle(
  "shuuuu:transcribe",
  async (
    _e,
    pcmBuffer: ArrayBuffer,
    sampleRate: number,
    language = "en"
  ): Promise<string> => {
    const pcm = new Int16Array(pcmBuffer);
    const seconds = (pcm.length / sampleRate).toFixed(1);
    console.log(
      `[transcribe] received ${pcm.length} samples @ ${sampleRate}Hz (~${seconds}s), lang=${language}`
    );

    if (pcm.length === 0) {
      console.warn("[transcribe] EMPTY audio — mic likely captured nothing");
      return "";
    }

    const wav = await writeTempWav(pcm, sampleRate);
    console.log(`[transcribe] wrote WAV: ${wav}`);
    try {
      const text = await transcribe(
        whisperBinary(),
        modelPath(language),
        wav,
        language
      );
      console.log(`[transcribe] result: ${JSON.stringify(text)}`);

      // Paste failure (e.g. Accessibility not granted) must NOT lose the text —
      // it's already on the clipboard, so the user can paste manually.
      try {
        await pasteText(text);
      } catch (pasteErr) {
        console.error(
          "[transcribe] paste failed (text is on clipboard):",
          (pasteErr as Error).message
        );
      }
      return text;
    } catch (err) {
      console.error("[transcribe] whisper error:", (err as Error).message);
      throw err;
    } finally {
      await cleanupWav(wav);
    }
  }
);

app.whenReady().then(async () => {
  // Allow the renderer to use the microphone.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(permission === "media");
  });

  // macOS: explicitly trigger the system microphone permission prompt.
  // Without this, getUserMedia can silently return SILENCE in dev.
  if (process.platform === "darwin") {
    const micStatus = systemPreferences.getMediaAccessStatus("microphone");
    console.log(`[mic] permission status: ${micStatus}`);
    if (micStatus !== "granted") {
      const granted = await systemPreferences.askForMediaAccess("microphone");
      console.log(`[mic] askForMediaAccess granted: ${granted}`);
    }
  }

  createWindow();

  const ok = globalShortcut.register(HOTKEY, onHotkey);
  if (!ok) console.error("Failed to register global hotkey:", HOTKEY);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("will-quit", () => globalShortcut.unregisterAll());

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
