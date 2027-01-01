import { describe, expect, it } from 'vitest'
import { Segmenter, type Utterance } from '../src/segment'
import { cleanPoints, cleanProse, cleanTitle, clock, isPhantom, splitText } from '../src/text'

const RATE = 16000
const tone = (sec: number, amp = 0.2) => Float32Array.from({ length: sec * RATE }, (_, i) => Math.sin(i / 5) * amp)
const quiet = (sec: number, amp = 0.0005) => tone(sec, amp)

function run(...parts: Float32Array[]) {
  const out: Utterance[] = []
  const s = new Segmenter(RATE, (u) => out.push(u))
  for (const p of parts) for (let i = 0; i < p.length; i += 2048) s.push(p.slice(i, i + 2048))
  s.flush()
  return out.map((u) => ({ t: u.t, sec: u.audio.length / RATE }))
}

describe('Segmenter', () => {
  it('無音で区切り、開始時刻を保つ', () => {
    const r = run(quiet(2), tone(5), quiet(2), tone(5), quiet(2))
    expect(r).toHaveLength(2)
    expect(r[0].t).toBeCloseTo(1.7, 0)
    expect(r[1].t).toBeCloseTo(8.7, 0)
  })
  it('息継ぎくらいの短い間では区切らない', () => {
    expect(run(quiet(1), tone(5), quiet(0.4), tone(3), quiet(2))).toHaveLength(1)
  })
  it('短い発話は次の発話とまとめる', () => {
    expect(run(quiet(1), tone(1), quiet(0.9), tone(3), quiet(2))).toHaveLength(1)
  })
  it('話し続けても 25 秒以内に区切り、音を失わない', () => {
    const r = run(quiet(1), tone(60), quiet(2))
    expect(r.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(...r.map((x) => x.sec))).toBeLessThanOrEqual(25.1)
    expect(r.reduce((a, x) => a + x.sec, 0)).toBeGreaterThan(60)
  })
  it('無音と物音だけなら何も出さない', () => {
    expect(run(quiet(5), tone(0.06), quiet(5))).toHaveLength(0)
  })
  it('話している途中で止めても最後の発話を渡す', () => {
    expect(run(quiet(1), tone(2))).toHaveLength(1)
  })
})

describe('文字の整形', () => {
  it('無音から生まれる定型文と繰り返しを捨てる', () => {
    expect(isPhantom('ご視聴ありがとうございました。')).toBe(true)
    expect(isPhantom('はいはいはいはいはいはい')).toBe(true)
    expect(isPhantom('ありがとうございました。')).toBe(false)
  })
  it('要約の途切れた末尾と重複を除く', () => {
    expect(cleanProse('進捗を確認した。進捗を確認した。公開日を決めた。次に')).toBe('進捗を確認した。公開日を決めた。')
    expect(cleanProse('句点のない出力')).toBe('句点のない出力')
  })
  it('箇条書きを取り出す', () => {
    expect(cleanPoints('要点です\n- 公開日は2月10日\n・価格は月額980円\n- 公開日は2月10日', 7)).toEqual(['公開日は2月10日', '価格は月額980円'])
  })
  it('壊れた題名は概要で補う', () => {
    expect(cleanTitle('「新サービスの公開準備」\n説明', '')).toBe('新サービスの公開準備')
    expect(cleanTitle('定例 金曜 金曜 金曜 金曜', '公開日を確認した。')).toBe('公開日を確認した')
  })
  it('長い記録を行の切れ目で分ける', () => {
    const t = Array.from({ length: 50 }, (_, i) => `発言${i}`).join('\n')
    const p = splitText(t, 60)
    expect(p.join('\n')).toBe(t)
    expect(Math.max(...p.map((x) => x.length))).toBeLessThanOrEqual(60)
  })
  it('時刻', () => {
    expect(clock(65)).toBe('01:05')
    expect(clock(3725)).toBe('1:02:05')
  })
})
