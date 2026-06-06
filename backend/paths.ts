import { app } from "electron";
import path from "node:path";

// Picks the right bundled binary folder for the machine we're running on.
function whisperSubdir(): string {
  const p = process.platform;
  const a = process.arch;
  if (p === "darwin" && a === "arm64") return "mac-arm64";
  if (p === "darwin" && a === "x64") return "mac-x64";
  if (p === "win32") return "win-x64";
  throw new Error(`Unsupported platform/arch: ${p}/${a}`);
}

// Where the bundled engine + model live.
// - Dev: <repo>/resources
// - Packaged: process.resourcesPath (electron-builder extraResources target)
export function resourcesRoot(): string {
  return app.isPackaged
    ? process.resourcesPath
    : path.join(app.getAppPath(), "resources");
}

export function whisperBinary(): string {
  const name = process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
  return path.join(resourcesRoot(), "whisper", whisperSubdir(), name);
}

// English ("en")  -> small English model: fast + accurate for English.
// Anything else    -> medium multilingual model: best accuracy for Kannada,
//                     Hindi, etc. (slower, but only used when auto-detecting).
export function modelPath(language: string): string {
  const file = language === "en" ? "ggml-small.en.bin" : "ggml-medium.bin";
  return path.join(resourcesRoot(), "models", file);
}
