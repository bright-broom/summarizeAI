import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button, GridList, GridListItem, Input, Menu, MenuItem, MenuTrigger, Popover, SearchField, TextField, Tooltip, TooltipTrigger,
} from 'react-aria-components'
import { Copy, More, Search, Spark } from './icons'
import { Stage } from './Stage'
import { clock, day, summaryText, toMarkdown } from './text'
import type { Meeting } from './types'
import { Confirm, copy, DownloadBar } from './ui'
import type { Engine } from './useEngine'
import { Wave } from './Wave'

const LIVE_ROWS = ['　', '　', '　'] as const

function saveFile(m: Meeting) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([toMarkdown(m)], { type: 'text/markdown' }))
  a.download = `${m.title.replace(/[\\/:*?"<>|]/g, ' ')}.md`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function Recorder({ m, e }: { m: Meeting; e: Engine }) {
  const [now, setNow] = useState(Date.now())
  const heard = useRef(Date.now())
  useEffect(() => {
    const t = setInterval(() => {
      if (e.level() > 0.012) heard.current = Date.now()
      setNow(Date.now())
    }, 200)
    return () => clearInterval(t)
  }, [e.level])
  const silent = now - heard.current > 8000
  return (
    <div className="recorder">
      <Stage rows={LIVE_ROWS} level={e.level} className="recorder-stage" />
      <div className="recorder-bar">
        <span className="recorder-time" role="timer">{clock((now - m.createdAt) / 1000)}</span>
        <p role="status">{silent ? 'マイクに音が入っていません。接続と音量を確認してください' : '聞いています。話が途切れると文字になります'}</p>
        <Button className="btn stop" onPress={() => void e.stop()}>録音を止める</Button>
      </div>
    </div>
  )
}

function SummaryPane({ m, e, active }: { m: Meeting; e: Engine; active: boolean }) {
  if (active && e.phase === 'summarizing')
    return (
      <section className="pane summary" aria-busy="true">
        <h2>要約</h2>
        {e.download ? <DownloadBar d={e.download} /> : (
          <>
            <p role="status" className="soft">全体を読んで、まとめています{e.progress && `（${e.progress.step + 1} / ${e.progress.steps}）`}</p>
            <div className="writing" aria-hidden="true"><i /><i /><i /><i /></div>
          </>
        )}
      </section>
    )
  if (m.summary)
    return (
      <section className="pane summary">
        <div className="pane-head">
          <h2>要約</h2>
          <TooltipTrigger delay={400}>
            <Button className="icon-btn" aria-label="要約をコピー" onPress={() => void copy(summaryText(m.summary!), '要約')}><Copy /></Button>
            <Tooltip className="tip">要約をコピー</Tooltip>
          </TooltipTrigger>
        </div>
        <p className="overview">{m.summary.overview}</p>
        {m.summary.points.length > 0 && <ul>{m.summary.points.map((p) => <li key={p}>{p}</li>)}</ul>}
        <p className="soft small">AI が書いた要約です。数字や名前は文字起こしで確かめてください。</p>
      </section>
    )
  if (active) {
    return (
      <section className="pane summary empty">
        <h2>要約</h2>
        <p className="soft">{e.phase === 'recording' ? '録音を止めると、ここに要約ができます。' : 'すべて文字になったら、要約を始めます。'}</p>
      </section>
    )
  }
  const can = e.device?.webgpu && !e.device.phone
  return (
    <section className="pane summary empty">
      <h2>要約</h2>
      <p className="soft">{!m.lines.length ? '話し声が見つからなかったため、要約はありません。' : can ? 'まだ要約がありません。' : '要約は、パソコンの Chrome か Edge で使えます。'}</p>
      {can && m.lines.length > 0 && (
        <Button className="btn blue" isDisabled={e.phase !== 'idle'} onPress={() => e.startSummary(m.id)}><Spark />要約を作る</Button>
      )}
    </section>
  )
}

function Detail({ m, e }: { m: Meeting; e: Engine }) {
  const active = e.activeId === m.id
  const [title, setTitle] = useState(m.title)
  const [asking, setAsking] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => setTitle(m.title), [m.title])
  useEffect(() => {
    if (active && e.phase === 'recording' && m.lines.length) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [m.lines.length, active, e.phase])
  const commit = () => (title.trim() ? title.trim() !== m.title && e.rename(m.id, title.trim()) : setTitle(m.title))

  return (
    <article className="detail">
      {active && e.phase === 'recording' && <Recorder m={m} e={e} />}
      {active && e.phase !== 'summarizing' && e.download && (
        <DownloadBar d={e.download} note={e.phase === 'recording' ? '話した内容はあとから文字になるので、そのまま続けてください。' : ''} />
      )}
      <header className="detail-head">
        <div>
          <TextField aria-label="題名" value={title} onChange={setTitle} onBlur={commit} onKeyDown={(k) => k.key === 'Enter' && !k.nativeEvent.isComposing && (k.target as HTMLElement).blur()}>
            <Input className="title" />
          </TextField>
          <p className="soft">{day(m.createdAt)}{m.seconds > 0 && `（${clock(m.seconds)}）`}</p>
        </div>
        {!active && (
          <MenuTrigger>
            <Button className="icon-btn" aria-label="この記録の操作"><More /></Button>
            <Popover className="popover" placement="bottom end">
              <Menu
                onAction={(k) => {
                  if (k === 'copy') void copy(m.lines.map((l) => `${clock(l.t)} ${l.text}`).join('\n'), '文字起こし')
                  if (k === 'save') saveFile(m)
                  if (k === 'again') e.startSummary(m.id)
                  if (k === 'delete') setAsking(true)
                }}
              >
                <MenuItem id="copy" className="option">文字起こしをコピー</MenuItem>
                <MenuItem id="save" className="option">ファイルに保存</MenuItem>
                {m.summary && e.phase === 'idle' ? <MenuItem id="again" className="option">要約を作り直す</MenuItem> : null}
                <MenuItem id="delete" className="option warn">削除</MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
        )}
      </header>

      <div className="panes">
        <SummaryPane m={m} e={e} active={active} />
        <section className="pane script">
          <div className="pane-head">
            <h2>文字起こし</h2>
            {active && e.waiting > 0 && <p className="soft" role="status">残り {e.waiting} か所</p>}
          </div>
          {m.lines.length === 0 && <p className="soft">{active ? '話した内容が、ここに並びます。' : '話し声が見つかりませんでした。'}</p>}
          <ol className="lines">
            {m.lines.map((l, i) => (
              <li key={i}>
                <div className="gutter"><time>{clock(l.t)}</time><Wave peaks={l.peaks} /></div>
                <p>{l.text}</p>
              </li>
            ))}
          </ol>
          <div ref={end} />
        </section>
      </div>
      <Confirm
        isOpen={asking} onClose={() => setAsking(false)} onConfirm={() => e.remove(m.id)}
        title="この記録を削除しますか" body={`「${m.title}」の文字起こしと要約が消えます。元に戻せません。`} action="削除する"
      />
    </article>
  )
}

export function Studio({ e, openId, onOpen }: { e: Engine; openId: string | null; onOpen: (id: string) => void }) {
  const [q, setQ] = useState('')
  const shown = e.meetings.find((m) => m.id === openId) ?? e.meetings[0]
  const list = useMemo(() => {
    const k = q.trim().toLowerCase()
    return k ? e.meetings.filter((m) => toMarkdown(m).toLowerCase().includes(k)) : e.meetings
  }, [q, e.meetings])
  return (
    <div className="studio">
      <aside>
        <SearchField className="search" aria-label="記録を検索" value={q} onChange={setQ}>
          <Search /><Input placeholder="記録を検索" />
        </SearchField>
        <GridList
          aria-label="記録" className="records" selectionMode="single" disallowEmptySelection
          selectedKeys={shown ? [shown.id] : []}
          onSelectionChange={(k) => k !== 'all' && [...k][0] && onOpen(String([...k][0]))}
          renderEmptyState={() => <p className="soft">見つかりません。</p>}
          items={list} dependencies={[e.activeId, e.phase]}
        >
          {(m) => (
            <GridListItem id={m.id} textValue={m.title} className="entry">
              <b>{m.title}</b>
              <span>{e.activeId === m.id ? { recording: '録音中', transcribing: '文字にしています', summarizing: '要約しています', idle: '' }[e.phase] : day(m.createdAt)}</span>
            </GridListItem>
          )}
        </GridList>
      </aside>
      {shown && <Detail key={shown.id} m={shown} e={e} />}
    </div>
  )
}
