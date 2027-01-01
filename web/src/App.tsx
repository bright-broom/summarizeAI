import { useEffect, useState } from 'react'
import { Button, DropZone, FileTrigger } from 'react-aria-components'
import { flushSync } from 'react-dom'
import { canCaptureScreen } from './audio'
import { Back, FileAudio } from './icons'
import { Landing, REPO } from './Landing'
import { Studio } from './Studio'
import type { AsrModel } from './types'
import { Choice, Toasts, Toggle } from './ui'
import { useEngine } from './useEngine'

/** 画面の切り替えをなめらかにつなぐ（対応していないブラウザではそのまま切り替える）。 */
function morph(change: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  document.startViewTransition(() => flushSync(change))
}

export function App() {
  const e = useEngine()
  const [view, setView] = useState<'home' | 'studio'>('home')
  const [openId, setOpenId] = useState<string | null>(null)
  const [model, setModel] = useState<AsrModel>(() => (localStorage.getItem('asr') === 'light' ? 'light' : 'accurate'))
  const [screen, setScreen] = useState(false)
  const busy = e.phase !== 'idle'
  const ready = !!e.device
  const light = ready && (e.device!.phone || !e.device!.webgpu)
  const using: AsrModel = light ? 'light' : model

  useEffect(() => localStorage.setItem('asr', model), [model])
  useEffect(() => {
    if (view === 'studio' && !e.meetings.length) setView('home')
  }, [view, e.meetings.length])

  const show = (id: string | null) => {
    if (!id) return
    morph(() => {
      setOpenId(id)
      setView('studio')
      scrollTo(0, 0)
    })
  }
  const go = (v: 'home' | 'studio') => morph(() => { setView(v); scrollTo(0, 0) })
  const start = () => e.start(using, screen, show)
  const open = (f?: File | null) => f && void e.openFile(using, f, show)

  const actions = (
    <div className="actions">
      <div className="actions-main">
        <Button className="btn record" isDisabled={!ready || busy} onPress={() => void start()}>録音を始める</Button>
        <FileTrigger acceptedFileTypes={['audio/*', '.m4a', 'video/mp4']} onSelect={(l) => open(l?.[0])}>
          <Button className="btn outline" isDisabled={!ready || busy}><FileAudio />音声ファイルを開く</Button>
        </FileTrigger>
      </div>
      <div className="actions-options">
        {canCaptureScreen && !e.device?.phone && <Toggle isSelected={screen} onChange={setScreen}>相手の声も録る</Toggle>}
        {!light && (
          <Choice
            label="精度" value={model} onChange={setModel}
            options={[
              { id: 'accurate', name: '高い', note: '聞き取りが正確。初回 約 560〜760 MB' },
              { id: 'light', name: '軽い', note: '古いパソコン向け。初回 約 410〜590 MB' },
            ]}
          />
        )}
      </div>
    </div>
  )

  return (
    <DropZone
      className="app" data-view={view}
      getDropOperation={(t) => (!busy && [...(['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg', 'audio/flac', 'audio/aac', 'video/mp4'])].some((x) => t.has(x)) ? 'copy' : 'cancel')}
      onDrop={async (d) => {
        const item = d.items.find((i) => i.kind === 'file')
        if (item?.kind === 'file') open(await item.getFile())
      }}
    >
      <header className="bar">
        {view === 'studio' ? (
          <Button className="name" onPress={() => go('home')}><Back />summarizeAI</Button>
        ) : (
          <a className="name" href="/"><i className="logo" aria-hidden="true" />summarizeAI</a>
        )}
        <nav>
          {view === 'home' && e.meetings.length > 0 && <Button className="nav-btn" onPress={() => go('studio')}>記録（{e.meetings.length}）</Button>}
          {view === 'home' && <a href="#about">About</a>}
          {view === 'home' && <a href={REPO}>GitHub</a>}
          {view === 'studio' && !busy && <Button className="btn record small" onPress={() => void start()}>録音を始める</Button>}
        </nav>
      </header>
      {e.notice && (
        <div className="notice" role="alert">
          <p>{e.notice}</p>
          <Button className="btn quiet" onPress={e.dismiss}>閉じる</Button>
        </div>
      )}
      <main>
        {view === 'home' ? (
          <Landing device={e.device} workerHosts={e.hosts} actions={actions} />
        ) : (
          <Studio e={e} openId={openId} onOpen={(id) => setOpenId(id)} />
        )}
      </main>
      <div className="drop-hint" aria-hidden="true"><p>ここに置くと、文字にします</p></div>
      <Toasts />
    </DropZone>
  )
}
