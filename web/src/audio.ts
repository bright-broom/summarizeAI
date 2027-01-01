import { Segmenter, type Utterance } from './segment'

/** 画面の音も録れるブラウザか（パソコンの Chrome・Edge など）。 */
export const canCaptureScreen = typeof navigator.mediaDevices?.getDisplayMedia === 'function'

export async function to16k(audio: Float32Array, rate: number): Promise<Float32Array> {
  if (rate === 16000) return audio
  const off = new OfflineAudioContext(1, Math.ceil((audio.length * 16000) / rate), 16000)
  const buf = off.createBuffer(1, audio.length, rate)
  buf.copyToChannel(audio as Float32Array<ArrayBuffer>, 0)
  const src = off.createBufferSource()
  src.buffer = buf
  src.connect(off.destination)
  src.start()
  return (await off.startRendering()).getChannelData(0)
}

export interface Recording {
  level: () => number
  stop: () => Promise<void>
}

export async function record(
  opts: { screen: boolean; onUtterance: (u: Utterance, rate: number) => void; onEnded: () => void },
): Promise<Recording> {
  const streams: MediaStream[] = []
  const release = () => streams.forEach((s) => s.getTracks().forEach((t) => t.stop()))
  try {
    // 画面の共有は、ボタンを押した直後でないと許可されないため先に求める
    if (opts.screen) {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      streams.push(s)
      if (!s.getAudioTracks().length) throw new Error('NO_SCREEN_AUDIO')
    }
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true },
    })
    streams.push(mic)
    const ctx = new AudioContext()
    await ctx.resume()
    await ctx.audioWorklet.addModule('/recorder-worklet.js')
    const node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 1 })
    for (const s of streams) ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(node)
    node.connect(ctx.destination) // 出力は無音。つながないと処理が始まらないブラウザがある

    const seg = new Segmenter(ctx.sampleRate, (u) => opts.onUtterance(u, ctx.sampleRate))
    let level = 0
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      let p = 0
      for (const v of e.data) p = Math.max(p, Math.abs(v))
      level = Math.max(p, level * 0.7)
      seg.push(e.data)
    }
    mic.getAudioTracks()[0].onended = opts.onEnded
    return {
      level: () => level,
      stop: async () => {
        mic.getAudioTracks()[0].onended = null
        release()
        node.disconnect()
        await ctx.close()
        seg.flush()
      },
    }
  } catch (e) {
    release()
    throw e
  }
}

export async function readFile(file: File, onUtterance: (u: Utterance, rate: number) => void): Promise<number> {
  const ctx = new OfflineAudioContext(1, 1, 16000)
  const buf = await ctx.decodeAudioData(await file.arrayBuffer())
  const mono = new Float32Array(buf.length)
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels
  }
  const seg = new Segmenter(buf.sampleRate, (u) => onUtterance(u, buf.sampleRate))
  seg.push(mono)
  seg.flush()
  return buf.duration
}
