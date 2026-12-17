import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useState } from 'react'
import { ArrowRight, X } from 'lucide-react'

/** A walk through a real result. It only scrolls and highlights —
 * it never clicks, computes or changes data on the user's behalf. */
const STEPS = [
  { anchor: 'months', target: '.month-review', title: '总量和日均，谁更高？', body: '看交叉的两条线。两个月的天数不同，按日均计算时排名反了。点天数明细可以核对每一天。' },
  { anchor: 'peak', target: '.verdict-hero', title: '先看结论', body: '24 个月里，2012-09 的租车量最高。大数字不是模型写的，是浏览器内 SQL 聚合出来的。' },
  { anchor: 'summary', target: '.case-summary', title: '再问三件事', body: '这个结论是什么、为什么可信、不能得出什么。三句话定住边界，再看图表。' },
  { anchor: 'receipt', target: '.evidence-receipt', title: '一条证据链', body: '计划 → SQL（参数留痕）→ 结果（分组与记录数）→ 来源（逐行可回查），每一段都能点开。' },
  { anchor: 'chart', target: '.result-chart-table', title: '点一个分组', body: '点选柱形或折线上的点，再选「查看来源记录」，核对原始数据。' },
]

export default function GuidedTour({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0)
  const current = STEPS[step]

  const anchor = document.querySelector('.manual-bundle [data-tour="' + current.anchor + '"]')
  useLayoutEffect(() => {
    const element = document.querySelector('.manual-bundle ' + current.target)
    if (!element) return
    element.classList.add('tour-spot')
    const start = current.anchor === 'chart' ? anchor : element
    const top = document.querySelector('.app-deck')?.getBoundingClientRect().height ?? 60
    const space = top + 76
    window.scrollBy({top: (start ?? element).getBoundingClientRect().top - space,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
    return () => element.classList.remove('tour-spot')
  }, [current,anchor])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onClose])

  if (!anchor) return null
  return createPortal(<aside className="tour-card" role="dialog" aria-label="60 秒导览" aria-live="polite">
    <header><span>60 秒导览 · {step + 1} / {STEPS.length}</span><button className="icon-button" aria-label="结束导览" onClick={onClose}><X size={16} /></button></header>
    <h3>{current.title}</h3>
    <p>{current.body}</p>
    <div className="tour-actions">
      <button className="text-button" onClick={onClose}>结束</button>
      {step > 0 && <button className="secondary" onClick={() => setStep(step - 1)}>上一步</button>}
      {step < STEPS.length - 1
        ? <button className="primary" onClick={() => setStep(step + 1)}>下一步<ArrowRight size={15} /></button>
        : <button className="primary" onClick={onClose}>开始自己用<ArrowRight size={15} /></button>}
    </div>
  </aside>,anchor)
}
