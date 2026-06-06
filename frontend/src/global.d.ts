// Type for the secure bridge the backend exposes via preload (backend/preload.ts).
export interface ShuuuuBridge {
  platform: NodeJS.Platform | string
  transcribe: (pcm: ArrayBuffer, sampleRate: number, language: string) => Promise<string>
  onHotkey: (cb: (recording: boolean) => void) => void
}

declare global {
  interface Window {
    shuuuu?: ShuuuuBridge
  }
}

export {}
