import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";

const execFileAsync = promisify(execFile);

// Use all available cores to speed up CPU transcription.
const THREADS = String(Math.max(1, os.cpus().length));

// Strip whole-line non-speech tokens like [BLANK_AUDIO] or (silence),
// then join into one clean line.
function cleanTranscript(raw: string): string {
  const NON_SPEECH = /^[[(].*[\])]$/;
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !NON_SPEECH.test(l))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

// Run the bundled whisper-cli on a WAV file and return the cleaned text.
export async function transcribe(
  binary: string,
  model: string,
  wavPath: string,
  language = "en"
): Promise<string> {
  // "auto" lets whisper detect the spoken language (multilingual model only).
  const lang = language === "auto" ? "auto" : language;
  const args = [
    "-m", model,
    "-f", wavPath,
    "-nt", "-np",
    "-l", lang,
    "-t", THREADS,
  ];
  try {
    const { stdout } = await execFileAsync(binary, args, {
      maxBuffer: 16 * 1024 * 1024,
    });
    return cleanTranscript(stdout);
  } catch (err) {
    throw new Error(`whisper failed: ${(err as Error).message}`);
  }
}

// Exported for direct testing.
export const _cleanTranscript = cleanTranscript;
