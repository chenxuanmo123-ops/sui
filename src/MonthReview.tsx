import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ArrowLeftRight, Download } from 'lucide-react'
import { SAMPLE_DATA_SHA256 } from './sampleData'
import { download } from './data'
import type { Analysis, Dataset } from './data'
import { amount, auditMonths, change, direction, medianReversed, reversed, wantsMedian } from './monthly-audit'
import type { Pair } from './monthly-audit'
import { useLabels } from './labels'
import './month-review.css'

type Props = { result: Analysis; dataset: Dataset; onFocusMonth: (month:string)=>void; onRows: (month: string) => void }

export default function MonthReview({result,dataset,onRows,onFocusMonth}: Props) {
  const audit = useMemo(() => auditMonths(result,dataset), [result,dataset])
  const [mode,setMode] = useState<'median'|'total' | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [error,setError] = useState('')
  const graph = useRef<SVGSVGElement>(null)
  const labels = useLabels()
  const defaultMedian = wantsMedian(audit,[result.ai?.goal,result.ai?.taskTitle,result.question].join(' '))
  const defaultPair = defaultMedian ? audit?.medianReversed[0] : audit?.reversed[0]
  const defaultMonth = (defaultPair?.[1] ?? audit?.months[1])?.label
  useEffect(()=>{
    if(defaultMonth)onFocusMonth(defaultMonth)
  },[defaultMonth,onFocusMonth])
  if (!audit) return null
  const {months,skipped} = audit
  const median = mode ? mode==='median' : defaultMedian
  const flips = median ? audit.medianReversed : audit.reversed
  const keys = median ? ['daily','median'] as const : ['total','daily'] as const
  const captions = median ? ['日均','每日中位数'] : ['月总量','日均']
  const description = captions.join('和')
  const explanation = median ? '将每天的数值排序，取中间值。偶数天取中间两项的平均。' : '日均 = 月总量 ÷ 自然日数。已核对每天的记录。'
  const switchMode = (mode:'median'|'total') => {
    setMode(mode)
    setPicked([])
    const first = (mode==='median' ? audit.medianReversed : audit.reversed)[0]
    onFocusMonth((first?.[1] ?? months[1])?.label ?? '')
    setError('')
  }
  const exceptions = skipped.length > 0 && <details className="mr-skipped">
    <summary>有 {skipped.length} 个分组仅保留月合计，查看原因</summary>
    {skipped.map(item => <button key={item.label} onClick={() => onRows(item.label)}>{item.label} · {item.reason} <ArrowUpRight size={13}/></button>)}
  </details>
  if (months.length < 2) return <div className="month-review">日均对照需要至少两个完整月，每天一条有效记录。{exceptions}</div>
  const chosen = picked.map(id => months.find(m=>m.label===id))
  const pair: Pair = chosen[0] && chosen[1] ? [chosen[0],chosen[1]] : flips[0] ?? [months[0],months[1]]
  const [a,b] = pair
  const flipped = median ? medianReversed(pair) : reversed(pair)
  const metric = dataset.fingerprint === SAMPLE_DATA_SHA256 && result.mapping.metric === 'cnt' ? '租车量' : labels.field(result.mapping.metric)
  const title = metric + (result.mapping.unit ? '（'+result.mapping.unit+'）' : '')
  const name = description+'-'+a.label+'-'+b.label
  const compare = (i: number, label: string) => {
    const next = [a.label,b.label]
    next[i] = label
    setPicked(next.sort()); onFocusMonth(label)
  }
  const exportPair = async (svg: boolean) => {
    setError('')
    try {
      if (svg && graph.current) {
        const node = graph.current.cloneNode(true) as SVGSVGElement
        node.setAttribute('xmlns','http://www.w3.org/2000/svg')
        node.setAttribute('viewBox','0 -38 380 234')
        const line = (y:number, text:string) => {
          const label = document.createElementNS(node.namespaceURI,'text')
          label.setAttribute('x','12')
          label.setAttribute('y',String(y))
          label.setAttribute('font-size','12')
          label.textContent = text
          node.append(label)
        }
        line(-14, title+' · '+description)
        line(158,median ? '每日中位数取排序中间值，偶数天取中间两项平均' : '日均 = 月总量 ÷ 自然日数 · '+a.days+' 天 / '+b.days+' 天')
        line(181,'来源 '+dataset.title.slice(0,22)+' · 快照 '+result.datasetHash.slice(0,10))
        download(new XMLSerializer().serializeToString(node),'image/svg+xml',name+'.svg')
        return
      }
      const x = await import('xlsx')
      const book = x.utils.book_new()
      const add = (title:string, rows:(string|number|null)[][], widths:number[]) => {
        const sheet = x.utils.aoa_to_sheet(rows)
        sheet['!cols'] = widths.map(wch=>({wch}))
        x.utils.book_append_sheet(book,sheet,title)
      }
      add('口径对照',[['月份','自然日数','月总量','日均','每日中位数','指标'],...pair.map(m=>[m.label,m.days,m.total,m.daily,m.median,title])],[14,14,20,22,20,32])
      add('每日来源',[['快照记录号',result.mapping.x,result.mapping.metric],...pair.flatMap(m=>m.ids.map(id=>[id,dataset.rows[id-2][result.mapping.x],dataset.rows[id-2][result.mapping.metric]]))],[18,26,22])
      add('计算说明',[['来源',dataset.title],['快照',result.datasetHash],['原始指标',result.mapping.metric],['日均','月总量除以自然日数，每天一条有效记录'],['当前对照',description],['每日中位数','按天排序数值，取中间值，偶数天取中间两项的平均'],['月总量 SQL',result.sql ?? '未提供'],['查询参数',JSON.stringify(result.parameters ?? [])]],[20,88])
      x.writeFile(book,name+'.xlsx')
    } catch { setError('导出未完成，请重试。') }
  }
  const y = (key:'total'|'daily'|'median', i:number) => 83 + direction(a[key],b[key]) * (i ? -28 : 28)
  return <section className="month-review" aria-label={description+'对照'}>
    <div className="mr-switch" role="group" aria-label="对照方式">
      <button aria-pressed={!median} onClick={()=>switchMode('total')}>月总量与日均</button>
      <button aria-pressed={median} onClick={()=>switchMode('median')}>日均与中位数</button>
    </div>
    <div className="mr-body">
      <div>
        <div className="mr-label"><ArrowLeftRight size={16}/>口径核验 · {title}</div>
        <div aria-live="polite">
          <h4>{description+(flipped ? '的排名相反' : '对照')}</h4>
          <p>{b.label} 比 {a.label}，<span>{captions[0]}{change(a[keys[0]],b[keys[0]])}，</span><span>{captions[1]}{change(a[keys[1]],b[keys[1]])}。</span></p>
        </div>
        <div className="mr-controls">
          {pair.map((m,i)=><div key={i}>
            <select aria-label={i?'第二个月':'第一个月'} value={m.label} onChange={e=>compare(i,e.target.value)}>
              {months.map(v=><option key={v.label} disabled={v===pair[1-i]}>{v.label}</option>)}
            </select>
            <button type="button" onClick={()=>onRows(m.label)} aria-label={'查看'+m.label+'原始记录'}>{m.days} 天明细 <ArrowUpRight size={13}/></button>
          </div>)}
        </div>
        <small>{explanation}</small>
      </div>
      <svg ref={graph} viewBox="0 0 380 139" role="img" aria-label={title+' '+description+'的名次连线图'} fontFamily="system-ui, sans-serif" fill="#362b24">
        <text x="12" y="21" fontSize="13">{captions[0]}</text>
        <text x="368" y="21" textAnchor="end" fontSize="13">{captions[1]}</text>
        <text x="190" y="21" textAnchor="middle" fontSize="11" fill="#6a5a48">按名次连线</text>
        {pair.map((m,i)=>{
          const color = i ? '#b54614' : '#255a95'
          const start = y(keys[0],i), end = y(keys[1],i)
          return <g key={name+m.label}>
            <path className="mr-line" d={'M122 '+start+' L258 '+end} fill="none" stroke={color} strokeWidth="2.4" strokeDasharray={i?undefined:'6 4'} />
            {keys.map((key,j)=>{
              const cy=y(key,i)
              const offset = direction(a[key],b[key])===0 ? (i?24:-24) : 0
              return <g key={key} fill={color}>
                <circle cx={j?258:122} cy={cy} r="4"/>
                <text x={j?368:12} y={cy-5+offset} fontSize="11" textAnchor={j?'end':'start'}>{m.label}</text>
                <text x={j?368:12} y={cy+14+offset} fontSize="16" fontWeight="600" textAnchor={j?'end':'start'}>{amount(m[key]).length > 11 ? m[key].toExponential(3) : amount(m[key])}</text>
              </g>
            })}
          </g>
        })}
      </svg>
    </div>
    <div className="mr-foot">
      <span>已核验 {months.length} 个完整月，{flips.length} 组相邻月份排名反转{!picked.length && flips.length>0 ? ' · 已定位首组' : ''}</span>
      {(flips.length>1 || (flips.length===1 && (flips[0][0]!==a || flips[0][1]!==b))) && <button onClick={()=>{const i=flips.findIndex(f=>f[0]===a && f[1]===b);const next=flips[(i+1)%flips.length];setPicked(next.map(m=>m.label));onFocusMonth(next[1].label)}}>{flips.length===1?'定位反转月份':'下一组反转'}</button>}
      <button onClick={()=>exportPair(false)}><Download size={14}/>对照 Excel</button>
      <button onClick={()=>exportPair(true)}>导出 SVG</button>
    </div>
    {exceptions}
    {error && <p role="alert">{error}</p>}
  </section>
}
