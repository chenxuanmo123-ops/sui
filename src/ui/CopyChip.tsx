import { useEffect, useRef, useState } from 'react'
import { Check, Copy, TriangleAlert } from 'lucide-react'

type CopyState = 'idle' | 'done' | 'fail'

async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}

/** Copy control with a short, explicit result state instead of a silent click. */
export function CopyChip({ text, label = '复制' }: { text: string; label?: string }) {
  const [state, setState] = useState<CopyState>('idle')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current) }, [])
  const copy = async () => {
    const ok = await writeClipboard(text)
    setState(ok ? 'done' : 'fail')
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), 1600)
  }
  const Icon = state === 'done' ? Check : state === 'fail' ? TriangleAlert : Copy
  return <button type="button" className={'ui-copy is-' + state} onClick={() => void copy()} aria-label={label}>
    <span className="ui-copy__icon"><Icon size={12} strokeWidth={1.8} aria-hidden="true" /></span>
    {state === 'done' ? '已复制' : state === 'fail' ? '复制失败' : label}
  </button>
}
