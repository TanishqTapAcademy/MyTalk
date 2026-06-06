import { app } from "electron";
import path from "node:path";
import fs from "node:fs/promises";

// Wrap raw 16-bit mono PCM in a WAV container (44-byte header) — the format
// whisper-cli expects.
export function encodeWav(samples: Int16Array, sampleRate: number): Buffer {
  const numChannels = 1;
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  return buf;
}

export async function writeTempWav(
  pcm: Int16Array,
  sampleRate: number
): Promise<string> {
  const wav = encodeWav(pcm, sampleRate);
  const file = path.join(app.getPath("temp"), `shuuuu-${process.pid}.wav`);
  await fs.writeFile(file, wav);
  return file;
}

export async function cleanupWav(file: string): Promise<void> {
  await fs.rm(file, { force: true });
}
