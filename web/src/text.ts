import type { Meeting, Summary } from './types'

/** 無音や雑音から Whisper が作りがちな定型文。短い発話に含まれていれば捨てる。 */
const PHANTOM = ['ご視聴', 'チャンネル登録', '高評価', '最後までご覧いただき', '字幕', '次回もお楽しみに']

export function isPhantom(text: string): boolean {
  const t = text.replace(/[\s。、.!！?？・…「」]/g, '')
  if (!t) return true
  if (t.length <= 40 && PHANTOM.some((p) => t.includes(p))) return true
  for (const n of [1, 2, 3, 4]) {
    if (t.length < n * 6) continue
    const k = Math.floor(t.length / n)
    if (t.slice(0, n).repeat(k) === t.slice(0, n * k)) return true
  }
  return false
}

/** 長い記録を、文の切れ目で分ける。 */
export function splitText(text: string, size: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length + 1 > size) {
      out.push(cur)
      cur = ''
    }
    cur += (cur ? '\n' : '') + line
  }
  if (cur) out.push(cur)
  return out
}

/** 途中で切れた最後の文と、同じ文の繰り返しを取り除く。 */
export function cleanProse(raw: string): string {
  const parts = raw.replace(/^#+.*$/gm, '').replace(/\*\*/g, '').trim().match(/.+?[。！？!?]+|.+$/gs) ?? []
  const seen = new Set<string>()
  const kept = parts
    .map((p) => p.trim())
    .filter((p) => p && !seen.has(p) && seen.add(p))
  const whole = kept.filter((p) => /[。！？!?]$/.test(p))
  return (whole.length ? whole : kept).join('')
}

export function cleanPoints(raw: string, max: number): string[] {
  const seen = new Set<string>()
  return raw
    .split('\n')
    .map((l) => l.match(/^\s*(?:[-*・•]|\d+[.)、])\s*(.+)$/)?.[1]?.replace(/\*\*/g, '').trim() ?? '')
    .filter((l) => l.length >= 6 && !seen.has(l) && seen.add(l))
    .slice(0, max)
}

export function cleanTitle(raw: string, overview: string): string {
  const t = (raw.trim().split('\n')[0] ?? '')
    .replace(/^(題名|タイトル)\s*[:：]\s*/, '')
    .replace(/[「」『』*#"。]/g, '')
    .trim()
  const words = t.split(/[\s、]+/)
  const looped = words.length > 3 && new Set(words).size < words.length
  if (t.length >= 3 && t.length <= 32 && !looped) return t
  const head = overview.split(/[。、]/)[0] ?? ''
  return head.length > 24 ? head.slice(0, 24) + '…' : head || '録音'
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const mm = String(Math.floor(s / 60) % 60).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`
}

export const day = (ms: number) =>
  new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' })

export const summaryText = (s: Summary) => [s.overview, '', ...s.points.map((p) => `- ${p}`)].join('\n').trim()

export function toMarkdown(m: Meeting): string {
  const body = [`# ${m.title}`, '', new Date(m.createdAt).toLocaleString('ja-JP')]
  if (m.summary) body.push('', '## 要約', '', summaryText(m.summary))
  body.push('', '## 文字起こし', '', ...m.lines.map((l) => `[${clock(l.t)}] ${l.text}`))
  return body.join('\n') + '\n'
}
