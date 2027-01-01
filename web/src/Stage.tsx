import { useEffect, useRef } from 'react'

/** 右から来る声の波が、左へ進みながら文字に落ち着いていく。録音中は実際のマイクの音で揺れる。 */
interface Props {
  rows: readonly string[]
  /** 録音中の音量（0〜1）。無ければ、話し声らしい強弱を自分で作る。 */
  level?: () => number
  className?: string
}

const CORAL = [255, 138, 112] as const
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

export function Stage({ rows, level, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const levelRef = useRef(level)
  levelRef.current = level

  useEffect(() => {
    const canvas = ref.current!
    const g = canvas.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0
    let h = 0
    let size = 20
    let widths: number[][] = []
    let totals: number[] = []
    const pointer = { x: -1, y: -1, pull: 0 }
    const energy = rows.map(() => 0.3)

    const layout = () => {
      const dpr = Math.min(2, devicePixelRatio || 1)
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      size = Math.min(26, Math.max(16, (h / rows.length) * 0.42))
      g.font = `700 ${size}px "LINE Seed JP", sans-serif`
      widths = rows.map((r) => [...r].map((c) => g.measureText(c).width + size * 0.06))
      totals = widths.map((a) => a.reduce((x, y) => x + y, 0))
    }

    const draw = (ms: number) => {
      const t = ms / 1000
      g.clearRect(0, 0, w, h)
      g.font = `700 ${size}px "LINE Seed JP", sans-serif`
      g.textBaseline = 'middle'
      g.lineCap = 'round'
      // 録音中は文字を流さず、声の波だけを端から端まで描く
      const gate = levelRef.current ? -w * 0.1 : w * (w < 700 ? 0.56 : 0.6)
      const blend = w * 0.2
      const gap = h / rows.length
      const live = levelRef.current?.()
      pointer.pull *= 0.97

      rows.forEach((text, r) => {
        const base = gap * (r + 0.5)
        // 話し声のような強弱。行ごとに時間をずらす
        const talk = smooth(Math.sin(t * 0.55 + r * 2.1) * 0.9 + Math.sin(t * 1.7 + r * 5.3) * 0.35 + 0.35)
        const near = pointer.y < 0 ? 0 : Math.exp(-(((pointer.y - base) / gap) ** 2)) * pointer.pull
        const goal = (live === undefined ? 0.3 + talk * 0.7 : Math.min(1, Math.sqrt(live) * 1.5) * (0.6 + 0.4 * talk)) + near
        energy[r] += (goal - energy[r]) * 0.08
        const e = energy[r]
        const wave = (x: number, shift = 0) => {
          const p = x + t * 190 + shift
          const k = smooth((x - (gate - blend)) / (blend * 1.7))
          const carrier = Math.sin(p * 0.055 + r) * 0.55 + Math.sin(p * 0.021 + r * 3) * 0.3 + Math.sin(p * 0.13 + r * 7) * 0.25
          const swell = 0.55 + 0.45 * Math.sin(p * 0.0085 + r * 1.9)
          return Math.max(-1, Math.min(1, carrier)) * swell * k * Math.min(1, e) * gap * 0.62
        }

        // 声の線
        const fade = g.createLinearGradient(gate - blend * 0.35, 0, w, 0)
        fade.addColorStop(0, 'rgba(255,255,255,0)')
        fade.addColorStop(0.2, 'rgba(255,214,203,.75)')
        fade.addColorStop(0.5, `rgba(${CORAL},1)`)
        fade.addColorStop(1, `rgba(${CORAL},.85)`)
        g.strokeStyle = fade
        for (let s = 4; s >= 0; s--) {
          // 1 本の声を、少しずつずれた弦の束として描く
          const spread = smooth((Math.min(1, e) - 0.2) / 0.8)
          g.globalAlpha = s ? 0.34 - s * 0.055 : 1
          g.lineWidth = s ? 1.2 : 2 + e * 1.2
          g.beginPath()
          for (let x = gate - blend * 0.35; x <= w + 6; x += 4) g.lineTo(x, base + wave(x, s * 13) * (1 + s * 0.16 * spread))
          g.stroke()
        }
        g.globalAlpha = 1

        // 文字。波に乗って現れ、左へ進むほどまっすぐになる
        const total = totals[r] + size * 3
        let x = -((t * (26 + (r % 3) * 5) + r * 137) % total)
        const chars = [...text]
        while (x < gate) {
          for (let i = 0; i < chars.length; i++) {
            const cw = widths[r][i]
            if (x + cw > 0 && x < gate + blend * 0.15) {
              const a = 1 - smooth((x - (gate - blend * 0.7)) / (blend * 0.8))
              const edge = smooth(x / (w * 0.05))
              const mid = x + cw / 2
              const y = wave(mid) * 0.9
              g.globalAlpha = a * edge
              g.fillStyle = '#fff'
              g.save()
              g.translate(mid, base + y)
              g.rotate(Math.atan((wave(mid + 3) - wave(mid - 3)) / 6) * 0.6)
              g.fillText(chars[i], -cw / 2, 0)
              g.restore()
            }
            x += cw
          }
          x += size * 3
        }
        g.globalAlpha = 1
      })
    }

    layout()
    let frame = 0
    let visible = true
    const loop = (ms: number) => {
      draw(ms)
      frame = visible ? requestAnimationFrame(loop) : 0
    }
    const begin = () => {
      if (still) draw(4200)
      else if (!frame) frame = requestAnimationFrame(loop)
    }
    const size$ = new ResizeObserver(() => {
      layout()
      if (still) draw(4200)
    })
    size$.observe(canvas)
    const seen$ = new IntersectionObserver(([x]) => {
      visible = x.isIntersecting
      if (visible) begin()
    })
    seen$.observe(canvas)
    document.fonts?.load('700 20px "LINE Seed JP"', rows.join('')).then(layout, () => {})
    begin()
    const move = (e: PointerEvent) => {
      const b = canvas.getBoundingClientRect()
      const y = e.clientY - b.top
      pointer.pull = Math.min(0.9, pointer.pull + Math.abs(y - pointer.y) * 0.02)
      pointer.y = y
    }
    canvas.addEventListener('pointermove', move)
    return () => {
      cancelAnimationFrame(frame)
      size$.disconnect()
      seen$.disconnect()
      canvas.removeEventListener('pointermove', move)
    }
  }, [rows])

  return <div className={`stage ${className ?? ''}`} aria-hidden="true"><canvas ref={ref} /></div>
}
