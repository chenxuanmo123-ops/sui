import { formatNumber } from './data'
import type { Analysis } from './data'

/** The answer is the number, not the sentence around it.
 *
 * This block promotes the computed value to the page headline and turns every
 * group into a bar that can be clicked. Values are read straight from
 * result.points — nothing is recomputed, re-aggregated or invented here, and the
 * highest/lowest group are stated as such rather than as a total.
 */
export default function VerdictHero({ result, labels, selected, onSelect }: {
 result: Analysis
 labels: { field: (key: string) => string; value: (key: string, value: string) => string }
 selected?: string
 onSelect: (label: string) => void
}) {
 const sorted = [...result.points].sort((a, b) => b.value - a.value)
 const top = sorted[0], low = sorted[sorted.length - 1]
 const max = Math.max(...result.points.map(p => Math.abs(p.value)), 1)
 const focus = result.points.find(point=>point.label===selected)
 const heroValue = result.rateSummary ? result.rateSummary.value : (focus??top)?.value
 const heroUnit = result.rateSummary ? '%' : result.mapping.unit
 return <div className="verdict-hero">
  <div className="verdict-lead">
   <span className="verdict-tag">{result.rateSummary ? '总体比例 · 已真实计算' : focus ? '所选分组 · 已真实计算' : '全期概览 · 已真实计算'}</span>
   <div className="verdict-number"><strong>{heroValue === undefined ? '—' : formatNumber(heroValue, 2)}</strong><small>{heroUnit}</small></div>
   <p className="verdict-caption">{result.rateSummary ? '当前范围按总分子 ÷ 总分母' : focus ? <>当前分组 · <b>{labels.value(result.mapping.x,focus.label)}</b></> : <>最高分组 · <b>{top ? labels.value(result.mapping.x, top.label) : '—'}</b></>}</p>
   <dl className="verdict-facts">
    <div><dt>分组</dt><dd>{result.points.length}</dd></div>
    <div><dt>有效记录</dt><dd>{result.usedRows.toLocaleString()}</dd></div>
    <div><dt>最低分组</dt><dd>{low ? formatNumber(low.value, 2) : '—'}{result.mapping.unit && <i>{result.mapping.unit}</i>}</dd></div>
   </dl>
  </div>
  <div className={'verdict-dist' + (result.points.length > 40 ? ' is-dense' : '')}>
   <div className="verdict-bars">
    {result.points.map(p => <button
      key={p.label}
      type="button"
      className={'verdict-bar' + (selected === p.label ? ' is-on' : '')}
      style={{ height: Math.max(3, Math.round(Math.abs(p.value) / max * 100)) + '%' }}
      aria-label={labels.value(result.mapping.x, p.label) + '：' + formatNumber(p.value, 2) + (result.mapping.unit || '')}
      aria-pressed={selected === p.label}
      title={labels.value(result.mapping.x, p.label) + ' · ' + formatNumber(p.value, 2) + (result.mapping.unit ? ' ' + result.mapping.unit : '')}
      onClick={() => onSelect(p.label)}
    />)}
   </div>
   <span className="verdict-axis"><i>{formatNumber(max, 0)}{result.mapping.unit ? ' ' + result.mapping.unit : ''}</i><i>0</i></span>
   <p className="verdict-axis-note">每根柱是一个分组；点柱定位该分组，再在下方图表或来源里核对。</p>
  </div>
 </div>
}
