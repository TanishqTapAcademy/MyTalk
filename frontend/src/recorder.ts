// Captures the microphone in the renderer and returns 16-bit mono PCM at
// 16 kHz — the format whisper-cli wants. Uses the Web Audio API so there is
// no native dependency.
const TARGET_RATE = 16000

export class Recorder {
  private ctx?: AudioContext
  private stream?: MediaStream
  private node?: ScriptProcessorNode
  private chunks: Float32Array[] = []
  private srcRate = 48000

  async start(): Promise<void> {
    this.chunks = []
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1 },
    })
    this.ctx = new AudioContext()
    this.srcRate = this.ctx.sampleRate
    const source = this.ctx.createMediaStreamSource(this.stream)
    this.node = this.ctx.createScriptProcessor(4096, 1, 1)
    this.node.onaudioprocess = (e) => {
      this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)))
    }
    source.connect(this.node)
    this.node.connect(this.ctx.destination)
  }

  async stop(): Promise<Int16Array> {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.node?.disconnect()
    await this.ctx?.close()
    const flat = flatten(this.chunks)
    const down = downsample(flat, this.srcRate, TARGET_RATE)
    const pcm = floatToInt16(down)

    // Loudness check: peak amplitude tells us if the mic heard real sound
    // (~thousands) or just silence (~0).
    let peak = 0
    for (let i = 0; i < pcm.length; i++) {
      const v = Math.abs(pcm[i])
      if (v > peak) peak = v
    }
    console.log(`[recorder] peak amplitude: ${peak} / 32767 (${peak < 200 ? 'SILENT ⚠️' : 'has sound ✓'})`)

    return pcm
  }
}

function flatten(chunks: Float32Array[]): Float32Array {
  const len = chunks.reduce((n, c) => n + c.length, 0)
  const out = new Float32Array(len)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

export function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (to >= from) return input
  const ratio = from / to
  const outLen = Math.floor(input.length / ratio)
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) out[i] = input[Math.floor(i * ratio)]
  return out
}

export function floatToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

export const SAMPLE_RATE = TARGET_RATE
