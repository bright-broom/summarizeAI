import { useCallback, useEffect, useRef, useState } from 'react'
import { readFile, record, to16k, type Recording } from './audio'
import { allMeetings, deleteMeeting, saveMeeting } from './db'
import { peaksOf, type Utterance } from './segment'
import { day } from './text'
import type { AsrModel, FromWorker, Meeting, ToWorker } from './types'

export type Phase = 'idle' | 'recording' | 'transcribing' | 'summarizing'
export interface Device {
  webgpu: boolean
  f16: boolean
  phone: boolean
}
export interface Download {
  what: 'asr' | 'llm'
  loaded: number
  total: number
}

const isPhone = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))

async function detect(): Promise<Device> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu
  const adapter = await gpu?.requestAdapter().catch(() => null)
  return { webgpu: !!adapter, f16: !!adapter?.features.has('shader-f16'), phone: isPhone }
}

const micError = (e: unknown): string => {
  const name = e instanceof DOMException ? e.name : ''
  if (e instanceof Error && e.message === 'NO_SCREEN_AUDIO')
    return '画面の音が共有されていません。もう一度録音を始め、共有の画面で「音声も共有」をオンにしてください。'
  if (name === 'NotAllowedError')
    return 'マイクまたは画面の共有が許可されていません。アドレスバーの左のアイコンから許可して、もう一度録音を始めてください。'
  if (name === 'NotFoundError') return 'マイクが見つかりません。接続を確認して、もう一度録音を始めてください。'
  return `録音を始められませんでした。ほかのアプリがマイクを使っていないか確認してください。（${e instanceof Error ? e.message : e}）`
}

export function useEngine() {
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [device, setDevice] = useState<Device | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [download, setDownload] = useState<Download | null>(null)
  const [progress, setProgress] = useState<{ step: number; steps: number } | null>(null)
  const [notice, setNotice] = useState('')
  const [waiting, setWaiting] = useState(0)
  const [hosts, setHosts] = useState<string[]>([])
  const worker = useRef<Worker | null>(null)
  const list = useRef<Meeting[]>([])
  const live = useRef<Recording | null>(null)
  const sending = useRef<Promise<void>>(Promise.resolve())
  const stopRef = useRef<() => Promise<void>>(async () => {})
  const deviceRef = useRef<Device | null>(null)

  const update = useCallback((id: string, f: (m: Meeting) => Meeting) => {
    const next = list.current.map((m) => (m.id === id ? f(m) : m))
    list.current = next
    setMeetings(next)
    const m = next.find((x) => x.id === id)
    if (m) saveMeeting(m).catch(() => setNotice('記録を保存できませんでした。ブラウザの空き容量を確認してください。'))
  }, [])

  const send = (m: ToWorker, transfer: Transferable[] = []) => worker.current!.postMessage(m, transfer)

  const startSummary = useCallback((id: string) => {
    const m = list.current.find((x) => x.id === id)
    if (!m) return
    setPhase('summarizing')
    setActiveId(id)
    setProgress(null)
    send({ type: 'summarize', meetingId: id, text: m.lines.map((l) => l.text).join('\n') })
  }, [])

  useEffect(() => {
    allMeetings().then(
      (ms) => {
        list.current = ms
        setMeetings(ms)
      },
      () => setNotice('このブラウザでは記録を保存できません（プライベートウィンドウなど）。閉じると消えるので、先にコピーしてください。'),
    )
    detect().then((d) => {
      deviceRef.current = d
      setDevice(d)
    })
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onerror = () => setNotice('AI を動かす部品を読み込めませんでした。通信を確認して、ページを開き直してください。')
    w.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      switch (data.type) {
        case 'download':
          setDownload(data)
          break
        case 'ready':
          setHosts((h) => [...new Set([...h, ...data.hosts])])
          setDownload(null)
          break
        case 'line':
          setWaiting((n) => Math.max(0, n - 1))
          update(data.meetingId, (m) => ({ ...m, lines: [...m.lines, data.line] }))
          break
        case 'transcribed': {
          const m = list.current.find((x) => x.id === data.meetingId)
          const chars = m?.lines.reduce((n, l) => n + l.text.length, 0) ?? 0
          const d = deviceRef.current
          setWaiting(0)
          if (m && d?.webgpu && !d.phone && chars >= 60) startSummary(m.id)
          else {
            setPhase('idle')
            setActiveId(null)
            if (!chars) setNotice((n) => n || '話し声を見つけられませんでした。マイクの音量と、選んでいるマイクを確認してください。')
          }
          break
        }
        case 'summaryProgress':
          setProgress({ step: data.step, steps: data.steps })
          break
        case 'summary':
          update(data.meetingId, (m) => ({ ...m, title: data.title, summary: data.summary }))
          setPhase('idle')
          setActiveId(null)
          break
        case 'error':
          setDownload(null)
          if (data.what === 'summary') {
            setNotice(`要約を作れませんでした。文字起こしは残っています。ほかのタブを閉じて「要約を作る」を押してください。（${data.message}）`)
            setPhase('idle')
            setActiveId(null)
          } else if (data.what === 'asr') {
            setNotice(`文字起こしの AI を準備できませんでした。通信を確認するか、精度を「軽い」に変えて、もう一度試してください。（${data.message}）`)
            void stopRef.current()
          } else {
            setWaiting((n) => Math.max(0, n - 1))
            setNotice(`一部を文字にできませんでした。（${data.message}）`)
          }
      }
    }
    return () => w.terminate()
  }, [startSummary, update])

  const begin = (title: string): Meeting => {
    const m: Meeting = { id: crypto.randomUUID(), createdAt: Date.now(), title, seconds: 0, lines: [], summary: null }
    list.current = [m, ...list.current]
    setMeetings(list.current)
    setActiveId(m.id)
    setNotice('')
    setWaiting(0)
    return m
  }

  const feed = (id: string) => (u: Utterance, rate: number) => {
    setWaiting((n) => n + 1)
    const peaks = peaksOf(u.audio)
    sending.current = sending.current.then(async () => {
      const audio = await to16k(u.audio, rate)
      send({ type: 'transcribe', meetingId: id, t: u.t, peaks, audio }, [audio.buffer])
    })
  }

  const finish = (id: string) => {
    setPhase('transcribing')
    sending.current = sending.current.then(() => send({ type: 'endOfAudio', meetingId: id }))
  }

  const loadAsr = (model: AsrModel) => {
    const d = deviceRef.current ?? { webgpu: false, f16: false, phone: isPhone }
    send({ type: 'loadAsr', model, webgpu: d.webgpu, f16: d.f16 })
    void navigator.storage?.persist?.()
  }

  const level = useCallback(() => live.current?.level() ?? 0, [])

  const start = async (model: AsrModel, screen: boolean, shown: (id: string) => void): Promise<void> => {
    setNotice('')
    try {
      let id = ''
      const rec = await record({
        screen,
        onUtterance: (u, rate) => feed(id)(u, rate),
        onEnded: () => {
          setNotice('マイクの接続が切れたため、録音を止めました。')
          void stopRef.current()
        },
      })
      id = begin(`${day(Date.now())} の録音`).id
      const t0 = Date.now()
      live.current = rec
      stopRef.current = async () => {
        if (live.current !== rec) return
        live.current = null
        await rec.stop()
        update(id, (m) => ({ ...m, seconds: (Date.now() - t0) / 1000 }))
        finish(id)
      }
      setPhase('recording')
      loadAsr(model)
      shown(id)
    } catch (e) {
      setNotice(micError(e))
    }
  }

  const openFile = async (model: AsrModel, file: File, shown: (id: string) => void): Promise<void> => {
    setNotice('')
    const m = begin(file.name.replace(/\.[^.]+$/, ''))
    setPhase('transcribing')
    loadAsr(model)
    shown(m.id)
    try {
      const seconds = await readFile(file, feed(m.id))
      update(m.id, (x) => ({ ...x, seconds }))
      finish(m.id)
    } catch {
      setNotice('この音声を開けませんでした。mp3、m4a、wav などの音声ファイルを選んでください。')
      list.current = list.current.filter((x) => x.id !== m.id)
      setMeetings(list.current)
      setPhase('idle')
      setActiveId(null)
    }
  }

  const remove = (id: string) => {
    list.current = list.current.filter((m) => m.id !== id)
    setMeetings(list.current)
    void deleteMeeting(id)
  }

  // 録音・処理の途中で閉じようとしたら確認する。録音中は画面を暗くさせない。
  useEffect(() => {
    if (phase === 'idle') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    let lock: WakeLockSentinel | undefined
    navigator.wakeLock?.request('screen').then((l) => (lock = l), () => {})
    return () => {
      removeEventListener('beforeunload', warn)
      void lock?.release()
    }
  }, [phase])

  return {
    meetings, device, phase, activeId, download, progress, notice, waiting,
    hosts, level,
    start, stop: () => stopRef.current(), openFile, remove, startSummary,
    rename: (id: string, title: string) => update(id, (m) => ({ ...m, title })),
    dismiss: () => setNotice(''),
  }
}

export type Engine = ReturnType<typeof useEngine>
