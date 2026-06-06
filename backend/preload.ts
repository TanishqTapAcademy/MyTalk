import { contextBridge, ipcRenderer } from "electron";

// The BRIDGE. The only wire between the frontend (React) and the backend (Node).
// The frontend can ONLY call the functions exposed here.
contextBridge.exposeInMainWorld("shuuuu", {
  platform: process.platform,

  // Send captured 16-bit PCM to the backend; get the transcribed text back
  // (the backend also auto-pastes it into the active app).
  transcribe: (
    pcm: ArrayBuffer,
    sampleRate: number,
    language: string
  ): Promise<string> =>
    ipcRenderer.invoke("shuuuu:transcribe", pcm, sampleRate, language),

  // Subscribe to hotkey toggles. Callback receives `true` (start recording)
  // or `false` (stop recording).
  onHotkey: (cb: (recording: boolean) => void): void => {
    ipcRenderer.on("shuuuu:hotkey", (_e, recording: boolean) => cb(recording));
  },
});
