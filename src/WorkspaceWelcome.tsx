import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ArrowUpRight, FileSpreadsheet, FileText, ScanLine, Table2, Upload } from 'lucide-react'
import { riseIn } from './rise'

type Props = {
  onPick: (accept?: string) => void
  onFile: (file: File) => void
  busy: boolean
  configured: boolean
  onConfigure: () => void
  onPublic: () => void
  onSample: () => void
  onDemo: () => void
  onAsk: (question: string) => void
  onTour: () => void
}

const FORMATS = [
  { accept: '.xlsx,.xls', Icon: FileSpreadsheet, title: 'Excel', detail: '选工作表与表头' },
  { accept: '.csv', Icon: Table2, title: 'CSV', detail: '读取并检查原值' },
  { accept: '.pdf', Icon: FileText, title: 'PDF', detail: '提取表格后核对' },
  { accept: '.png,.jpg,.jpeg,.webp', Icon: ScanLine, title: '截图', detail: '视觉转录后核对' },
]

const STEPS = [
  { title: '读取并体检', detail: '字段类型与完整度' },
  { title: '确认口径', detail: '确认分组、指标与筛选' },
  { title: '执行 SQL', detail: '只读 SQL，参数留痕' },
  { title: '核对来源', detail: '点分组回到原始记录' },
  { title: '导出与复现', detail: '报告、Excel、SQL 包' },
]

const CHAIN = ['原文件', '参数化 SQL', '结果快照', '可复现包']

// Real monthly sums of cnt from public/demo/uci-bike-sharing-day.csv (2011-01 … 2012-12).
// This card previews the bundled data; the button recomputes it in the browser.
// Real per-month facts from public/demo/uci-bike-sharing-day.csv (2011-01 … 2012-12).
// The card previews shipped data; the button recomputes in the browser.
const DEMO = [{m:'2011-01',days:31,sum:38189,maxCnt:1985,maxDay:'2011-01-25'},{m:'2011-02',days:28,sum:48215,maxCnt:2927,maxDay:'2011-02-18'},{m:'2011-03',days:31,sum:64045,maxCnt:3239,maxDay:'2011-03-18'},{m:'2011-04',days:30,sum:94870,maxCnt:5312,maxDay:'2011-04-30'},{m:'2011-05',days:31,sum:135821,maxCnt:5805,maxDay:'2011-05-21'},{m:'2011-06',days:30,sum:143512,maxCnt:5515,maxDay:'2011-06-30'},{m:'2011-07',days:31,sum:141341,maxCnt:6043,maxDay:'2011-07-04'},{m:'2011-08',days:31,sum:136691,maxCnt:5895,maxDay:'2011-08-23'},{m:'2011-09',days:30,sum:127418,maxCnt:5423,maxDay:'2011-09-24'},{m:'2011-10',days:31,sum:123511,maxCnt:5511,maxDay:'2011-10-09'},{m:'2011-11',days:30,sum:102167,maxCnt:4486,maxDay:'2011-11-14'},{m:'2011-12',days:31,sum:87323,maxCnt:3940,maxDay:'2011-12-02'},{m:'2012-01',days:31,sum:96744,maxCnt:4521,maxDay:'2012-01-07'},{m:'2012-02',days:29,sum:103137,maxCnt:5062,maxDay:'2012-02-23'},{m:'2012-03',days:31,sum:164875,maxCnt:8362,maxDay:'2012-03-23'},{m:'2012-04',days:30,sum:174224,maxCnt:7460,maxDay:'2012-04-14'},{m:'2012-05',days:31,sum:195865,maxCnt:8294,maxDay:'2012-05-19'},{m:'2012-06',days:30,sum:202830,maxCnt:8120,maxDay:'2012-06-02'},{m:'2012-07',days:31,sum:203607,maxCnt:8173,maxDay:'2012-07-25'},{m:'2012-08',days:31,sum:214503,maxCnt:7865,maxDay:'2012-08-18'},{m:'2012-09',days:30,sum:218573,maxCnt:8714,maxDay:'2012-09-15'},{m:'2012-10',days:31,sum:198841,maxCnt:8156,maxDay:'2012-10-05'},{m:'2012-11',days:30,sum:152664,maxCnt:6852,maxDay:'2012-11-11'},{m:'2012-12',days:31,sum:123713,maxCnt:6606,maxDay:'2012-12-04'}]
const DEMO_TOTAL = DEMO.reduce((n, d) => n + d.sum, 0)
const DEMO_PEAK = DEMO.reduce((best, d, i) => (d.sum > DEMO[best].sum ? i : best), 0)

function demoChart(selected: number, width = 340, height = 118) {
  const min = Math.min(...DEMO.map(d => d.sum))
  const max = Math.max(...DEMO.map(d => d.sum))
  const x = (i: number) => (i / (DEMO.length - 1)) * (width - 10) + 5
  const y = (v: number) => 10 + (1 - (v - min) / (max - min)) * (height - 26)
  const line = DEMO.map((d, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(d.sum).toFixed(1)).join(' ')
  return {
    line,
    area: line + ' L' + x(DEMO.length - 1).toFixed(1) + ',' + (height - 4) + ' L5,' + (height - 4) + ' Z',
    points: DEMO.map((d, i) => ({ x: x(i), y: y(d.sum), d })),
    selected,
  }
}

export default function WorkspaceWelcome({ onPick, onFile, busy, configured, onConfigure, onPublic, onSample, onDemo, onAsk, onTour }: Props) {
  const [dragging, setDragging] = useState(false)
  const [question, setQuestion] = useState('')
  const [picked, setPicked] = useState(DEMO_PEAK)
  const flow = useRef<HTMLOListElement>(null)
  const chain = useRef<HTMLDivElement>(null)
  const chart = demoChart(picked)

  useEffect(() => {
    const element = flow.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      if (flow.current) riseIn(flow.current, { stagger: 55, distance: 12, duration: 420 })
      if (chain.current) riseIn(chain.current, { stagger: 60, distance: 8, duration: 380 })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return <section className="workspace-welcome refined" aria-label="开始数据分析">
    <div className="welcome-field" aria-hidden="true"><span className="welcome-glow welcome-glow-a" /><span className="welcome-glow welcome-glow-b" /></div>

    <div className="welcome-bar">
      <span className="welcome-bar-title"><i />数鉴 · 数据分析工作台</span>
      <span className="welcome-bar-state">表格本地计算 · 识图需授权</span>
    </div>

    <div className="hero-grid">
      <div className="hero-copy">
        <span className="welcome-eyebrow">证据绑定 · 本地计算</span>
        <h1><span className="line">数据不该只是<wbr />被展示，</span><span className="line"><em>它应该被证明。</em></span></h1>
        <p>导入表格或截图，在本机分析并核对原始记录。</p>
    <div className={'import-strip' + (dragging ? ' is-dragging' : '')}
      onDragOver={event => { event.preventDefault(); setDragging(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        const file = event.dataTransfer.files[0]
        if (file) onFile(file)
      }}>
      <span className="import-strip-label">拖入文件<small>单文件最大 30 MB</small></span>
      <button className="primary" disabled={busy} onClick={() => onPick()}><Upload size={16} />选择文件</button>
      <div className="tray-formats">
        {FORMATS.map(({ accept, Icon, title, detail }) => <button key={title} onClick={() => onPick(accept)} disabled={busy} title={detail}>
          <Icon size={15} /><span>{title}</span><ArrowUpRight size={11} />
        </button>)}
      </div>
      <div className="import-strip-sources">
        <button className="text-button" onClick={onPublic} disabled={busy}>公开数据<small>OWID 能源数据</small></button>
        <button className="text-button" onClick={onSample} disabled={busy}>载入示例<small>UCI 骑行日 · 731 天</small></button>
      </div>

    </div>

        <button className="primary quick-proof" onClick={onDemo} disabled={busy}>用真实数据核对月总量和日均 <ArrowUpRight size={16}/></button>
        <form className="hero-ask" onSubmit={event => { event.preventDefault(); const q = question.trim(); if (q) onAsk(q) }}>
          <input aria-label="分析问题" value={question} onChange={event => setQuestion(event.target.value)} placeholder="用骑行示例提问…" disabled={busy} />
          <button type="submit" disabled={busy || !question.trim()}>开始分析</button>
        </form>
        <div className="hero-chips">
          {['按月看，租车量怎么变化？', '天气类型和租车量有什么关系？', '哪一个月最高？'].map(text => <button type="button" key={text} onClick={() => setQuestion(text)}>{text.replace(/，|？/g, '')}</button>)}
        </div>
        <div className="hero-actions">
          <button className="text-button hero-connect" onClick={onConfigure}><span className={configured ? 'is-on' : ''} />{configured ? 'AI 已连接' : '连接 AI 助手'}<ArrowUpRight size={13} /></button>
        </div>
      </div>

      <aside className="hero-demo" aria-label="示例分析预览">
        <header><span>UCI 共享单车 · 骑行示例</span><b>月度预览</b></header>
        <p className="demo-question">每月租车量</p>
        <div className="demo-stat"><strong key={picked}>{DEMO[picked].sum.toLocaleString()}</strong><span>次</span>
          <div className="month-control">
            <button aria-label="上个月" disabled={!picked} onClick={() => setPicked(picked - 1)}><ChevronLeft size={16}/></button>
            <select aria-label="查看月份" value={picked} onChange={event => setPicked(Number(event.target.value))}>
              {DEMO.map((d,i) => <option key={d.m} value={i}>{d.m}</option>)}
            </select>
            <button aria-label="下个月" disabled={picked === DEMO.length - 1} onClick={() => setPicked(picked + 1)}><ChevronRight size={16}/></button>
          </div>
        </div>
        <div className="demo-chart">
          <svg viewBox="0 0 340 118" role="group" aria-label="UCI 骑行数据按月的租车总量折线图，可点选月份">
            <defs><linearGradient id="demo-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--obs-lime)" stopOpacity=".26" /><stop offset="100%" stopColor="var(--obs-lime)" stopOpacity="0" /></linearGradient></defs>
            {[0, 1, 2].map(i => <line key={i} x1="5" x2="335" y1={14 + i * 36} y2={14 + i * 36} stroke="rgba(70,55,35,.10)" strokeDasharray="2 6" />)}
            <path d={chart.area} fill="url(#demo-area)" />
            <path className="trace" pathLength="1" d={chart.line} fill="none" stroke="var(--obs-lime)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
            <line x1={chart.points[picked].x} x2={chart.points[picked].x} y1={chart.points[picked].y} y2="112" stroke="rgba(191,85,34,.4)" strokeDasharray="3 4" />
            {chart.points.map((p, i) => <g key={p.d.m} role="button" tabIndex={i === picked ? 0 : -1} aria-pressed={i === picked} aria-label={p.d.m + ' ' + p.d.sum.toLocaleString() + ' 次'} onClick={() => setPicked(i)} onKeyDown={event => { if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault()
                const next = event.key === 'ArrowRight' ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling
                if (next instanceof SVGGElement) { next.focus(); setPicked(i + (event.key === 'ArrowRight' ? 1 : -1)) }
              } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setPicked(i) } }} style={{ cursor: 'pointer' }}>
              <circle className="hit" cx={p.x} cy={p.y} r="9" fill="transparent" />
              <circle cx={p.x} cy={p.y} r={i === picked ? 5 : 2.4} fill={i === picked ? 'var(--obs-lime)' : 'var(--obs-surface)'} stroke="var(--obs-lime)" strokeWidth="1.6" />
            </g>)}
          </svg>
          <div className="month-ticks"><span>2011.01</span><span>2011.07</span><span>2012.01</span><span>2012.07</span><span>2012.12</span></div>
        </div>
        <div className="month-readout" aria-live="polite">
          <span>{DEMO[picked].days} 天 · 日均 <b>{(DEMO[picked].sum / DEMO[picked].days).toLocaleString('zh-CN',{maximumFractionDigits:1})}</b> 次</span>
          <span>{DEMO[picked].maxDay.slice(5).replace('-', '/')} 峰值 <b>{DEMO[picked].maxCnt.toLocaleString()}</b> 次</span>
        </div>
        <dl className="demo-facts">
          <div><dt>分组</dt><dd>{DEMO.length} 个月</dd></div>
          <div><dt>有效记录</dt><dd>731 天</dd></div>
          <div><dt>总计</dt><dd>{DEMO_TOTAL.toLocaleString()}</dd></div>
        </dl>
        <div className="demo-actions"><button className="text-button demo-cta" onClick={onDemo} disabled={busy}>核对月总量和日均<ArrowUpRight size={14} /></button><button className="text-button" onClick={onTour} disabled={busy}>60 秒导览</button></div>
        <small>月总量更高，日均也会更高吗？点击核对，在本机重算。</small>
      </aside>
    </div>

    <div className="deck-lower">
      <ol className="audit-flow" ref={flow} aria-label="从文件到证据的流程">
        {STEPS.map((step, index) => <li className="flow-node" key={step.title}>
          <span className="flow-index">{String(index + 1).padStart(2, '0')}</span>
          <strong>{step.title}</strong>
          <small>{step.detail}</small>
        </li>)}
      </ol>

      <div className="evidence-chain" ref={chain} aria-label="证据链">
        <span className="chain-label">证据链</span>
        {CHAIN.map((item, index) => <span className="chain-item" key={item}>
          <i>{String(index + 1).padStart(2, '0')}</i>{item}
        </span>)}
        <em>每个数字都能回到它来自的那一行</em>
      </div>
    </div>
  </section>
}

