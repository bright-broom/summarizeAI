export function Wave({ peaks, className = 'wave' }: { peaks: number[]; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${peaks.length * 4} 24`} preserveAspectRatio="none" aria-hidden="true">
      {peaks.map((p, i) => {
        const h = Math.max(1.5, p * 23)
        return <rect key={i} x={i * 4 + 0.7} y={12 - h / 2} width="2.4" height={h} rx="1.2" />
      })}
    </svg>
  )
}
