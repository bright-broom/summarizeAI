export type AsrModel = 'accurate' | 'light'

export interface Line {
  /** 録音開始からの秒 */
  t: number
  text: string
  /** 余白に描く波形（0〜1） */
  peaks: number[]
}

export interface Summary {
  overview: string
  points: string[]
}

export interface Meeting {
  id: string
  createdAt: number
  title: string
  seconds: number
  lines: Line[]
  summary: Summary | null
}

export type ToWorker =
  | { type: 'loadAsr'; model: AsrModel; webgpu: boolean; f16: boolean }
  | { type: 'transcribe'; meetingId: string; t: number; peaks: number[]; audio: Float32Array }
  | { type: 'endOfAudio'; meetingId: string }
  | { type: 'summarize'; meetingId: string; text: string }

export type FromWorker =
  | { type: 'download'; what: 'asr' | 'llm'; loaded: number; total: number }
  | { type: 'ready'; what: 'asr' | 'llm'; hosts: string[] }
  | { type: 'line'; meetingId: string; line: Line }
  | { type: 'transcribed'; meetingId: string }
  | { type: 'summaryProgress'; meetingId: string; step: number; steps: number }
  | { type: 'summary'; meetingId: string; title: string; summary: Summary }
  | { type: 'error'; what: 'asr' | 'line' | 'summary'; meetingId?: string; message: string }
