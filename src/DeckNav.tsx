import { useEffect, useRef, useState } from 'react'
import { BarChart3, ChevronLeft, ChevronRight, Database, GitBranch, ListChecks, Search, Settings2, ShieldCheck } from 'lucide-react'
import type { WorkspaceView } from './workspace'

const SHORT_LABELS: Record<WorkspaceView, string> = {
  workspace: '分析', explore: '探索', compare: '对比', query: 'SQL', prepare: '处理', source: '来源', branches: '分支',
}

const NAV_GROUPS: { label: string; items: { key: WorkspaceView; label: string; icon: typeof BarChart3 }[] }[] = [
  { label: '分析', items: [
    { key: 'workspace', label: '分析工作台', icon: BarChart3 },
    { key: 'explore', label: '探索分析', icon: Search },
    { key: 'compare', label: '对比诊断', icon: ListChecks },
    { key: 'query', label: 'SQL 查询', icon: Database },
  ] },
  { label: '数据', items: [
    { key: 'prepare', label: '数据处理', icon: Settings2 },
    { key: 'source', label: '数据与来源', icon: ShieldCheck },
  ] },
  { label: '记录', items: [
    { key: 'branches', label: '分析分支', icon: GitBranch },
  ] },
]

export default function DeckNav({ view, onSelect, branchCount }: { view: WorkspaceView; onSelect: (key: WorkspaceView) => void; branchCount: number }) {
  const navRef = useRef<HTMLElement>(null)
  const [edges, setEdges] = useState({ overflow: false, prev: false, next: false })

  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const update = () => {
      const max = Math.max(0, el.scrollWidth - el.clientWidth)
      const overflow = max > 2
      const prev = overflow && el.scrollLeft > 2
      const next = overflow && el.scrollLeft < max - 2
      setEdges(s => (s.overflow === overflow && s.prev === prev && s.next === next ? s : { overflow, prev, next }))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    for (const child of Array.from(el.children)) ro.observe(child)
    window.addEventListener('resize', update)
    if (document.fonts?.ready) void document.fonts.ready.then(update).catch(() => undefined)
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  // Vertical mouse wheel scrolls the tab strip horizontally while it has room;
  // at either end the page keeps its normal wheel behaviour.
  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      const max = el.scrollWidth - el.clientWidth
      if (max <= 2) return
      if ((el.scrollLeft <= 0 && e.deltaY < 0) || (el.scrollLeft >= max - 2 && e.deltaY > 0)) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Keep a destination fully inside the clear (unfaded) part of the strip.
  const revealButton = (target: HTMLElement, smooth: boolean) => {
    const el = navRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const item = target.getBoundingClientRect()
    // Clear zone sits inside the 28px edge fade and the overlaid scroll arrows.
    const pad = el.scrollWidth > el.clientWidth + 2 ? 44 : 12
    if (item.left < box.left + pad) {
      el.scrollTo({ left: Math.max(0, el.scrollLeft - (box.left - item.left) - pad), behavior: smooth ? 'smooth' : 'auto' })
    } else if (item.right > box.right - pad) {
      const max = el.scrollWidth - el.clientWidth
      el.scrollTo({ left: Math.min(max, el.scrollLeft + (item.right - box.right) + pad), behavior: smooth ? 'smooth' : 'auto' })
    }
  }

  // Keyboard Tab / Shift+Tab focus moves between tabs that may sit in the edge
  // fade; browsers only scroll when an element is completely outside, so bring
  // partially faded-out focused tabs fully into view ourselves.
  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const onFocusIn = (e: FocusEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest?.('.deck-nav-item') as HTMLElement | null
      if (btn) revealButton(btn, true)
    }
    el.addEventListener('focusin', onFocusIn)
    return () => el.removeEventListener('focusin', onFocusIn)
  }, [])

  // Keep the active destination fully visible (horizontal scroll of the strip only).
  useEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('.deck-nav-item.active')
    if (active) revealButton(active, true)
  }, [view])

  const pageBy = (dir: -1 | 1) => {
    const el = navRef.current
    if (!el) return
    el.scrollBy({ left: dir * Math.max(160, Math.round(el.clientWidth * 0.6)), behavior: 'smooth' })
  }

  return (
    <div className={`deck-nav-shell${edges.overflow ? ' is-overflowing' : ''}${edges.prev ? ' can-prev' : ''}${edges.next ? ' can-next' : ''}`}>
      <button type="button" className="deck-nav-arrow is-prev" aria-label="向左滚动功能导航" title="向左查看更多功能" hidden={!edges.overflow} disabled={!edges.prev} onClick={() => pageBy(-1)}><ChevronLeft size={14} /></button>
      <nav ref={navRef} className="deck-nav" aria-label="功能导航">
        {NAV_GROUPS.map(group => <div className="deck-nav-group" key={group.label}>
          {group.items.map(({ key, label, icon: Icon }) => <button type="button" key={key} className={'deck-nav-item' + (view === key ? ' active' : '')} aria-label={label} title={label} aria-current={view === key ? 'page' : undefined} onClick={() => onSelect(key)}>
            <Icon size={15} /><span>{label}</span><span className="nav-short">{SHORT_LABELS[key]}</span>{key === 'branches' && branchCount > 0 && <b>{branchCount}</b>}
          </button>)}
        </div>)}
      </nav>
      <button type="button" className="deck-nav-arrow is-next" aria-label="向右滚动功能导航" title="向右查看更多功能" hidden={!edges.overflow} disabled={!edges.next} onClick={() => pageBy(1)}><ChevronRight size={14} /></button>
    </div>
  )
}
