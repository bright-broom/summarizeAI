/// <reference lib="webworker" />
import { env, pipeline, type AutomaticSpeechRecognitionPipeline, type TextGenerationPipeline } from '@huggingface/transformers'
import { cleanPoints, cleanProse, cleanTitle, isPhantom, splitText } from './text'
import type { AsrModel, FromWorker, ToWorker } from './types'

env.allowLocalModels = false

/** モデルは版（コミット）まで固定する。配布元で中身が変わっても、確認した版が動き続ける。 */
const ASR = {
  accurate: { id: 'onnx-community/whisper-large-v3-turbo', revision: '20ccdf3fb3c2a33b7f66a4da0ce50b4b1c2db0c0' },
  light: { id: 'onnx-community/whisper-small', revision: '36050c46d777d46dc4b5f43f6d90574fc38f8732' },
}
const LLM = { id: 'LiquidAI/LFM2.5-1.2B-JP-ONNX', revision: '26dcd28f768336eb3e8424cab958725f79a7a900' }

const post = (m: FromWorker) => self.postMessage(m)
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** このワーカーが実際に通信した相手（画面の「通信した相手」に出す）。 */
const hosts = () => [
  ...new Set(performance.getEntriesByType('resource').flatMap((e) => (e.name.startsWith('http') ? [new URL(e.name).hostname] : []))),
]

function downloadReporter(what: 'asr' | 'llm') {
  const files = new Map<string, { loaded: number; total: number }>()
  let last = 0
  return (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== 'progress' || !p.file) return
    files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 })
    if (Date.now() - last < 150) return
    last = Date.now()
    let loaded = 0
    let total = 0
    for (const f of files.values()) {
      loaded += f.loaded
      total += f.total
    }
    post({ type: 'download', what, loaded, total })
  }
}

let asr: AutomaticSpeechRecognitionPipeline | null = null
let asrKey = ''
let asrFailed = ''
let wanted: { model: AsrModel; webgpu: boolean; f16: boolean } | null = null
let llm: TextGenerationPipeline | null = null

async function ensureAsr() {
  if (!wanted) throw new Error('文字起こしの準備ができていません')
  const key = JSON.stringify(wanted)
  if (asr && asrKey === key) return asr
  await asr?.dispose()
  asr = null
  await llm?.dispose()
  llm = null
  const { model, webgpu, f16 } = wanted
  const turbo = f16 ? 'q4f16' : 'q4'
  const dtype = (
    !webgpu ? 'q8' : model === 'accurate' ? { encoder_model: turbo, decoder_model_merged: turbo } : { encoder_model: f16 ? 'fp16' : 'fp32', decoder_model_merged: 'q4' }
  ) as 'q8'
  asr = (await pipeline('automatic-speech-recognition', ASR[model].id, {
    revision: ASR[model].revision,
    device: webgpu ? 'webgpu' : 'wasm',
    dtype,
    progress_callback: downloadReporter('asr') as never,
  })) as AutomaticSpeechRecognitionPipeline
  asrKey = key
  post({ type: 'ready', what: 'asr', hosts: hosts() })
  return asr
}

async function ensureLlm() {
  if (llm) return llm
  // 2 つの AI を同時に置くとメモリが足りない端末があるため、先に文字起こしの方を片付ける
  await asr?.dispose()
  asr = null
  llm = (await pipeline('text-generation', LLM.id, {
    revision: LLM.revision,
    device: 'webgpu',
    dtype: 'q4',
    progress_callback: downloadReporter('llm') as never,
  })) as TextGenerationPipeline
  post({ type: 'ready', what: 'llm', hosts: hosts() })
  return llm
}

const ROLE =
  'あなたは正確な書記です。文字起こしに書かれていることだけを使い、推測や言い換えで意味を変えません。前置きや説明は書きません。'
const OVERVIEW = '次の文字起こしの内容を、日本語の自然な文章2〜3文で要約してください。'
const POINTS =
  '次の文字起こしから、決まったこと、予定、担当者、期限、金額、心配ごとなどの大事な内容を、「- 」で始まる短い箇条書きで最大7個書き出してください。あいさつやお礼は書かないでください。'
const MERGE = '次は、長い会議を前から順に区切って要約したものです。全体を、日本語の自然な文章3〜4文にまとめてください。'
const TITLE = '次の文章の題名を、20字以内で1つだけ書いてください。題名だけを書いてください。'

async function ask(question: string, text: string, max: number) {
  const g = await ensureLlm()
  const out = (await g(
    [
      { role: 'system', content: ROLE },
      { role: 'user', content: `${question}\n\n---\n${text}` },
    ] as never,
    { max_new_tokens: max, do_sample: false, repetition_penalty: 1.05 } as never,
  )) as unknown as { generated_text: { content: string }[] }[]
  return out[0].generated_text.at(-1)!.content
}

async function summarize(meetingId: string, text: string) {
  const parts = splitText(text, 3000)
  const steps = parts.length * 2 + (parts.length > 1 ? 1 : 0) + 1
  let step = 0
  const tick = () => post({ type: 'summaryProgress', meetingId, step: step++, steps })
  const overviews: string[] = []
  const points: string[] = []
  for (const p of parts) {
    tick()
    overviews.push(cleanProse(await ask(OVERVIEW, p, 320)))
    tick()
    points.push(...cleanPoints(await ask(POINTS, p, 400), 7))
  }
  let overview = overviews[0]
  if (parts.length > 1) {
    tick()
    overview = cleanProse(await ask(MERGE, overviews.join('\n\n').slice(0, 6000), 400))
  }
  if (!overview && !points.length) throw new Error('AI が要約を書けませんでした')
  tick()
  const title = cleanTitle(await ask(TITLE, overview || points.join('\n'), 24), overview)
  post({ type: 'summary', meetingId, title, summary: { overview, points: [...new Set(points)] } })
}

async function handle(m: ToWorker) {
  if (m.type === 'loadAsr') {
    wanted = { model: m.model, webgpu: m.webgpu, f16: m.f16 }
    asrFailed = ''
    try {
      await ensureAsr()
    } catch (e) {
      asrFailed = reason(e)
      post({ type: 'error', what: 'asr', message: asrFailed })
    }
  } else if (m.type === 'transcribe') {
    if (asrFailed) return
    try {
      const a = await ensureAsr()
      const r = (await a(m.audio, { language: 'ja', task: 'transcribe', max_new_tokens: 220 } as never)) as { text: string }
      const text = r.text.trim()
      if (!isPhantom(text)) post({ type: 'line', meetingId: m.meetingId, line: { t: m.t, text, peaks: m.peaks } })
    } catch (e) {
      post({ type: 'error', what: 'line', meetingId: m.meetingId, message: reason(e) })
    }
  } else if (m.type === 'endOfAudio') {
    post({ type: 'transcribed', meetingId: m.meetingId })
  } else {
    try {
      await summarize(m.meetingId, m.text)
    } catch (e) {
      post({ type: 'error', what: 'summary', meetingId: m.meetingId, message: reason(e) })
    }
  }
}

// 届いた順に 1 つずつ処理する
let queue: Promise<void> = Promise.resolve()
self.onmessage = (e: MessageEvent<ToWorker>) => {
  queue = queue.then(() => handle(e.data))
}
