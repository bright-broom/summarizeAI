import { useEffect, useRef, useState } from 'react'
import { About } from './About'
import { canCaptureScreen } from './audio'
import { clock, day, toMarkdown } from './text'
import type { AsrModel, Line, Meeting } from './types'
import { useEngine } from './useEngine'

const REPO = 'https://github.com/bright-broom/summarizeAI'
const mb = (n: number) => `${Math.round(n / 1e6).toLocaleString()} MB`

const SAMPLE: Line[] = [
  { t: 3, text: 'では始めます。今日は新サービスの公開日を決めたいと思います。', peaks: [0.1, 0.5, 0.7, 0.6, 0.8, 0.5, 0.3, 0.6, 0.8, 0.7, 0.5, 0.6, 0.4, 0.7, 0.8, 0.6, 0.5, 0.7, 0.5, 0.4, 0.3, 0.1] },
  { t: 14, text: '予約の画面はできています。残りは決済で、金曜までには直せます。', peaks: [0.1, 0.4, 0.5, 0.4, 0.5, 0.6, 0.2, 0.1, 0.5, 0.6, 0.4, 0.5, 0.3, 0.2, 0.5, 0.6, 0.5, 0.4, 0.6, 0.4, 0.2, 0.1] },
  { t: 26, text: 'それなら、予定どおり二月十日でいきましょう。', peaks: [0.1, 0.6, 0.9, 0.7, 0.5, 0.2, 0.7, 0.8, 0.6, 0.8, 0.7, 0.5, 0.6, 0.3, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1] },
]

function Wave({ peaks }: { peaks: number[] }) {
  return (
    <svg className="wave" viewBox={`0 0 ${peaks.length * 4} 24`} preserveAspectRatio="none" aria-hidden="true">
      {peaks.map((p, i) => {
        const h = Math.max(1.5, p * 22)
        return <rect key={i} x={i * 4 + 1} y={12 - h / 2} width="2" height={h} rx="1" />
      })}
    </svg>
  )
}

function Lines({ lines }: { lines: Line[] }) {
  return (
    <ol className="lines">
      {lines.map((l, i) => (
        <li key={i}>
          <div className="margin">
            <time>{clock(l.t)}</time>
            <Wave peaks={l.peaks} />
          </div>
          <p>{l.text}</p>
        </li>
      ))}
    </ol>
  )
}

/** 録音中、いま入っている声を余白の続きに描く。 */
function LiveWave({ level, since }: { level: () => number; since: number }) {
  const [peaks, setPeaks] = useState<number[]>(() => Array(22).fill(0.05))
  const [now, setNow] = useState(since)
  const quietSince = useRef(Date.now())
  useEffect(() => {
    const t = setInterval(() => {
      const v = level()
      if (v > 0.012) quietSince.current = Date.now()
      setPeaks((p) => [...p.slice(1), Math.min(1, Math.sqrt(v * 1.6))])
      setNow(Date.now())
    }, 90)
    return () => clearInterval(t)
  }, [level])
  return (
    <div className="live">
      <div className="margin">
        <time>{clock((now - since) / 1000)}</time>
        <Wave peaks={peaks} />
      </div>
      <p>{now - quietSince.current > 8000 ? 'マイクに音が入っていません。接続と音量を確認してください。' : '聞いています。話が途切れると、ここに文字が出ます。'}</p>
    </div>
  )
}

function Sheet({ m, e }: { m: Meeting; e: ReturnType<typeof useEngine> }) {
  const [copied, setCopied] = useState('')
  const active = e.activeId === m.id
  const copy = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(what)
    setTimeout(() => setCopied(''), 1600)
  }
  const save = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([toMarkdown(m)], { type: 'text/markdown' }))
    a.download = `${m.title.replace(/[\\/:*?"<>|]/g, ' ')}.md`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const canSummarize = e.device?.webgpu && !e.device.phone
  return (
    <article className="sheet">
      <header className="sheet-head">
        <input
          key={m.title}
          className="title"
          aria-label="題名"
          defaultValue={m.title}
          onBlur={(ev) => ev.target.value.trim() && ev.target.value !== m.title && e.rename(m.id, ev.target.value.trim())}
          onKeyDown={(ev) => ev.key === 'Enter' && ev.currentTarget.blur()}
        />
        <p className="meta">
          {day(m.createdAt)}
          {m.seconds > 0 && `（${clock(m.seconds)}）`}
        </p>
      </header>

      {m.summary && (
        <section className="summary" aria-label="要約">
          <p>{m.summary.overview}</p>
          {m.summary.points.length > 0 && (
            <ul>
              {m.summary.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <p className="caution">AI による要約です。大事な数字や名前は、下の文字起こしで確かめてください。</p>
        </section>
      )}
      {active && e.phase === 'summarizing' && (
        <p className="status" role="status">
          {e.download?.what === 'llm' ? '要約の AI を取り込んでいます' : '要約を作っています'}
          {!e.download && e.progress && `（${e.progress.step + 1} / ${e.progress.steps}）`}
        </p>
      )}

      <Lines lines={m.lines} />
      {active && e.phase === 'recording' && <LiveWave level={e.level} since={m.createdAt} />}
      {active && e.phase === 'transcribing' && (
        <p className="status" role="status">
          文字にしています{e.waiting > 0 && `（残り ${e.waiting} か所）`}
        </p>
      )}

      {!active && (
        <footer className="sheet-foot">
          {m.summary && (
            <button onClick={() => copy('s', [m.summary!.overview, ...m.summary!.points.map((p) => `- ${p}`)].join('\n'))}>
              {copied === 's' ? 'コピーしました' : '要約をコピー'}
            </button>
          )}
          {m.lines.length > 0 && (
            <>
              <button onClick={() => copy('t', m.lines.map((l) => `${clock(l.t)} ${l.text}`).join('\n'))}>
                {copied === 't' ? 'コピーしました' : '文字起こしをコピー'}
              </button>
              <button onClick={save}>ファイルに保存</button>
              {canSummarize && e.phase === 'idle' && (
                <button onClick={() => e.startSummary(m.id)}>{m.summary ? '要約を作り直す' : '要約を作る'}</button>
              )}
            </>
          )}
          <button
            className="danger"
            onClick={() => confirm('この記録を削除しますか？元に戻せません。') && e.remove(m.id)}
          >
            削除
          </button>
        </footer>
      )}
    </article>
  )
}

export function App() {
  const e = useEngine()
  const [openId, setOpenId] = useState<string | null>(null)
  const [model, setModel] = useState<AsrModel>(() => (localStorage.getItem('asr') === 'light' ? 'light' : 'accurate'))
  const [screen, setScreen] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const busy = e.phase !== 'idle'
  const light = e.device ? e.device.phone || !e.device.webgpu : false
  const using: AsrModel = light ? 'light' : model
  const shown = e.meetings.find((m) => m.id === (openId ?? e.activeId))

  useEffect(() => localStorage.setItem('asr', model), [model])
  useEffect(() => {
    if (e.activeId) setOpenId(e.activeId)
  }, [e.activeId])

  return (
    <>
      <header className="bar">
        <a className="name" href="/" onClick={(ev) => { ev.preventDefault(); setOpenId(null); scrollTo({ top: 0 }) }}>
          <img src="/icon.svg" alt="" width="28" height="28" />
          summarizeAI
        </a>
        <nav>
          <a href="#about">About</a>
          <a href={REPO}>GitHub</a>
        </nav>
      </header>

      <main className={e.meetings.length ? 'desk with-list' : 'desk'}>
        {e.meetings.length > 0 && (
          <aside aria-label="記録の一覧">
            <h2>記録</h2>
            <ul>
              {e.meetings.map((m) => (
                <li key={m.id}>
                  <button aria-current={shown?.id === m.id} onClick={() => setOpenId(m.id)}>
                    <b>{m.title}</b>
                    <span>{day(m.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}

        <div className="work">
          {!shown && (
            <div className="intro">
              <h1>会議の録音を、文字と要約に。</h1>
              <p>AI はこのブラウザの中で動きます。音声も文字も、どこにも送りません。</p>
            </div>
          )}

          <div className="controls">
            {e.phase === 'recording' ? (
              <button className="rec on" onClick={e.stop}>録音を止める</button>
            ) : (
              <button className="rec" disabled={busy || !e.device} onClick={() => e.start(using, screen)}>録音を始める</button>
            )}
            <button className="plain" disabled={busy || !e.device} onClick={() => file.current?.click()}>音声ファイルを選ぶ</button>
            <input
              ref={file} type="file" accept="audio/*,video/mp4,.m4a" hidden
              onChange={(ev) => {
                const f = ev.target.files?.[0]
                ev.target.value = ''
                if (f) void e.openFile(using, f)
              }}
            />
            {!busy && (
              <div className="options">
                {canCaptureScreen && !e.device?.phone && (
                  <label>
                    <input type="checkbox" checked={screen} onChange={(ev) => setScreen(ev.target.checked)} />
                    オンライン会議の相手の声も録る
                  </label>
                )}
                {!light && (
                  <label>
                    精度
                    <select value={model} onChange={(ev) => setModel(ev.target.value as AsrModel)}>
                      <option value="accurate">高い（初回 約 560〜760 MB）</option>
                      <option value="light">軽い（初回 約 410〜590 MB、速い）</option>
                    </select>
                  </label>
                )}
              </div>
            )}
          </div>

          {e.download && (
            <div className="download" role="status">
              <p>
                {e.download.what === 'asr' ? '文字起こしの AI' : '要約の AI'}を取り込んでいます。初回だけです。
                {e.phase === 'recording' && '話した内容は残るので、そのまま続けてください。'}
              </p>
              <progress value={e.download.loaded} max={e.download.total || 1} />
              <span>{mb(e.download.loaded)} / {mb(e.download.total)}</span>
            </div>
          )}
          {e.notice && (
            <div className="notice" role="alert">
              <p>{e.notice}</p>
              <button onClick={e.dismiss}>閉じる</button>
            </div>
          )}
          {light && !shown && (
            <p className="limit">
              {e.device?.phone
                ? 'スマートフォンとタブレットでは、文字起こしまで使えます。要約はパソコンの Chrome か Edge で使えます。'
                : 'このブラウザでは、文字起こしまで使えます（時間がかかります）。要約には、最新の Chrome か Edge を使ってください。'}
            </p>
          )}

          {shown ? (
            <Sheet key={shown.id} m={shown} e={e} />
          ) : (
            <figure className="sheet sample">
              <figcaption>できあがりの例</figcaption>
              <section className="summary">
                <p>新サービスの公開日について話し合いました。予約画面は完成し、残る決済は金曜までに直す見込みです。公開日は予定どおり2月10日に決まりました。</p>
              </section>
              <Lines lines={SAMPLE} />
            </figure>
          )}
        </div>
      </main>
      <About repo={REPO} />
    </>
  )
}
