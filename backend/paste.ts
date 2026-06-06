import { clipboard } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Put text on the clipboard, then simulate the paste keystroke into whatever
// app currently has focus. Uses OS built-ins only (no bundled binary):
//   macOS   -> osascript (System Events) Cmd+V
//   Windows -> PowerShell SendKeys Ctrl+V
// Note: on macOS the user must grant Accessibility permission once for the
// keystroke to be allowed (handled/guided in a later task).
export async function pasteText(text: string): Promise<void> {
  if (!text) return;
  clipboard.writeText(text);

  if (process.platform === "darwin") {
    await execFileAsync("osascript", [
      "-e",
      'tell application "System Events" to keystroke "v" using command down',
    ]);
  } else if (process.platform === "win32") {
    await execFileAsync("powershell", [
      "-NoProfile",
      "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')",
    ]);
  }
}
