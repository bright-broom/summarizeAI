import { useEffect, useRef, useState } from 'react'
import { Button, Slider, SliderThumb, SliderTrack } from 'react-aria-components'
import { Pause, Play } from './icons'
import { clock } from './text'

/** 実際にこのアプリで処理した 45 秒の音声（読み上げ）の波形と結果。 */
const LENGTH = 45.4
const RAW =
  '524773887559440079775073585185566596805067475065776856497574944101000000000072467089176677618474877460695363707075627667798317026283697862746954647151628665340000000000005779744792996389312600000085587151917465956883873500000000004568543879909562718091666662918056547400000000007191865980796182257976637361696960696279554280607784746710'
const PEAKS = (RAW.match(/\d\d/g) ?? []).map((p) => Math.max(0.05, Number(p) / 99))

const LINES = [
  { from: 0.3, to: 9.4, text: 'はい、さあ定例始めます。今日は来月の新サービスの公開について、進み具合を確認したいと思います。' },
  { from: 10.3, to: 21.2, text: '開発の方ですが、予約画面はもうできていて、残っているのは決済のところです。テスト環境でエラーが出ていて、原因は調べています。' },
  { from: 22.9, to: 29.4, text: '決済はいつごろ直りそうですか。今週の金曜までには直せると思います。' },
  { from: 30.9, to: 36.2, text: 'わかりました。じゃあ公開日は予定通り2月の10日でいきましょう。' },
  { from: 37.5, to: 45.0, text: '広報のお知らせの文章は田中さんが書いていて、来週の水曜に1回見せてもらう予定です。' },
]
const OVERVIEW =
  '今日の会議では、新サービスの公開状況と決済のテスト環境でのエラー原因の調査について確認します。決済は今週金曜までに解決する見込みで、公開日は予定通り2月10日に設定します。広報のお知らせは田中さんが来週水曜に1回見せてもらう予定です。'
const POINTS = ['予約画面は完成しているが、決済部分が未完成', '決済は今週金曜までに解決する見込み', '公開日は予定通り2月10日とする']

export function Demo() {
  const [at, setAt] = useState(24)
  const [playing, setPlaying] = useState(false)
  const last = useRef(0)
  const done = at >= LENGTH - 0.2

  useEffect(() => {
    if (!playing) return
    let id = 0
    last.current = performance.now()
    const step = (now: number) => {
      const dt = (now - last.current) / 1000
      last.current = now
      setAt((a) => Math.min(LENGTH, a + dt * 4))
      id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [playing])
  useEffect(() => {
    if (done) setPlaying(false)
  }, [done])

  return (
    <div className="demo">
      <div className="demo-deck">
        <Button
          className="demo-play"
          aria-label={playing ? '例を止める' : '例を再生する'}
          onPress={() => {
            if (done) setAt(0)
            setPlaying(!playing)
          }}
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <Slider
          className="scrub" aria-label="例の再生位置" value={at} minValue={0} maxValue={LENGTH} step={0.1}
          onChange={(v) => { setPlaying(false); setAt(v as number) }}
        >
          <SliderTrack className="scrub-track">
            <svg viewBox={`0 0 ${PEAKS.length * 4} 64`} preserveAspectRatio="none" aria-hidden="true">
              {PEAKS.map((p, i) => (
                <rect key={i} className={(i / PEAKS.length) * LENGTH < at ? 'past' : ''} x={i * 4 + 0.6} width="2.6" rx="1.3" y={32 - p * 30} height={p * 60} />
              ))}
            </svg>
            <SliderThumb className="scrub-thumb" />
          </SliderTrack>
        </Slider>
        <span className="demo-time">{clock(at)}</span>
      </div>
      <div className="demo-out">
        <ol className="demo-lines">
          {LINES.map((l) => {
            const f = Math.min(1, Math.max(0, (at - l.from) / (l.to - l.from)))
            const n = Math.round(f * l.text.length)
            return (
              <li key={l.from} data-on={f > 0 || undefined}>
                <time>{clock(l.from)}</time>
                <p><span>{l.text.slice(0, n)}</span><span aria-hidden="true" className="ghost">{l.text.slice(n)}</span></p>
              </li>
            )
          })}
        </ol>
        <div className="demo-summary" data-done={done || undefined}>
          <h3>{done ? '要約' : '話し終わると、ここに要約が出ます'}</h3>
          <div className="demo-result" aria-hidden={!done}>
            <p>{OVERVIEW}</p>
            <ul>{POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        </div>
      </div>
    </div>
  )
}
