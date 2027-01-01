/** 音声を無音で区切り、1 発話ずつ取り出す。文の途中で切ると誤認識が増えるため、短い間では区切らない。 */
export interface Utterance {
  /** 開始位置（秒） */
  t: number
  audio: Float32Array
}

const FRAME = 0.03
const PRE_ROLL = 0.3
const SILENCE = 0.7
const SHORT_SILENCE = 1.2
const MERGE_MIN = 4
const MAX = 25
const MIN_VOICED = 0.18
const MIN_LEVEL = 0.004

const rms = (a: Float32Array, from: number, to: number) => {
  let e = 0
  for (let i = from; i < to; i++) e += a[i] * a[i]
  return Math.sqrt(e / Math.max(1, to - from))
}

export class Segmenter {
  private frame: number
  private rest = new Float32Array(0)
  private frames: Float32Array[] = []
  private levels: number[] = []
  private speaking = false
  private silent = 0
  private voiced = 0
  private run = 0
  private floor = 0.002
  /** 受け取り済みフレーム数 */
  private seen = 0

  constructor(
    rate: number,
    private emit: (u: Utterance) => void,
  ) {
    this.frame = Math.round(rate * FRAME)
  }

  push(chunk: Float32Array) {
    const all = new Float32Array(this.rest.length + chunk.length)
    all.set(this.rest)
    all.set(chunk, this.rest.length)
    let i = 0
    for (; i + this.frame <= all.length; i += this.frame) this.take(all.slice(i, i + this.frame))
    this.rest = all.slice(i)
  }

  /** 録音の終わり。話している途中なら、そこまでを 1 発話として渡す。 */
  flush() {
    if (this.speaking) this.cut(this.frames.length)
    this.frames = []
    this.levels = []
    this.speaking = false
  }

  private take(f: Float32Array) {
    const level = rms(f, 0, f.length)
    // 周囲の雑音の大きさを追いかける（静かになればすぐ下げ、うるさくなればゆっくり上げる）
    this.floor = level < this.floor ? this.floor * 0.9 + level * 0.1 : this.floor * 1.002
    this.floor = Math.min(Math.max(this.floor, 0.0005), 0.03)
    const voice = level > Math.max(MIN_LEVEL, this.floor * 3)
    this.seen++
    this.frames.push(f)
    this.levels.push(level)

    if (!this.speaking) {
      this.run = voice ? this.run + 1 : 0
      const keep = Math.round(PRE_ROLL / FRAME) + this.run
      while (this.frames.length > keep) {
        this.frames.shift()
        this.levels.shift()
      }
      if (this.run >= 3) {
        this.speaking = true
        this.voiced = this.run
        this.silent = 0
      }
      return
    }

    if (voice) {
      this.voiced++
      this.silent = 0
    } else this.silent++

    const length = this.frames.length * FRAME
    const gap = this.silent * FRAME
    if ((length >= MERGE_MIN && gap >= SILENCE) || gap >= SHORT_SILENCE) {
      this.cut(this.frames.length)
      this.speaking = false
      this.run = 0
    } else if (length >= MAX) {
      // 長く続くときは、直近 3 秒でいちばん静かな所で区切る
      const from = this.frames.length - Math.round(3 / FRAME)
      let at = from
      for (let i = from; i < this.levels.length; i++) if (this.levels[i] < this.levels[at]) at = i
      this.cut(at + 1)
    }
  }

  private cut(n: number) {
    const start = this.seen - this.frames.length
    const head = this.frames.splice(0, n)
    this.levels.splice(0, n)
    const voiced = this.voiced * FRAME
    this.voiced = this.frames.length
    if (voiced < MIN_VOICED) return
    const audio = new Float32Array(head.length * this.frame)
    head.forEach((f, i) => audio.set(f, i * this.frame))
    this.emit({ t: start * FRAME, audio })
  }
}

/** 余白に描く波形の高さ（0〜1）。小さい声でも形が見えるよう平方根で持ち上げる。 */
export function peaksOf(audio: Float32Array, bins = 22): number[] {
  const size = Math.max(1, Math.floor(audio.length / bins))
  return Array.from({ length: bins }, (_, b) => {
    const v = rms(audio, b * size, Math.min(audio.length, (b + 1) * size))
    return Math.round(Math.min(1, Math.sqrt(v * 4)) * 100) / 100
  })
}
