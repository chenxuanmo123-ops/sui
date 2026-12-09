import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, FileSpreadsheet, FileText, ScanLine, Table2, Upload } from 'lucide-react'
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
const DEMO_MONTHLY = [38189, 48215, 64045, 94870, 135821, 143512, 141341, 136691, 127418, 123511, 102167, 87323, 96744, 103137, 164875, 174224, 195865, 202830, 203607, 214503, 218573, 198841, 152664, 123713]
const DEMO_MAX = Math.max(...DEMO_MONTHLY)
const DEMO_PEAK = DEMO_MONTHLY.indexOf(DEMO_MAX)

function demoChart(width = 340, height = 112) {
  const min = Math.min(...DEMO_MONTHLY)
  const x = (i: number) => (i / (DEMO_MONTHLY.length - 1)) * (width - 8) + 4
  const y = (v: number) => 8 + (1 - (v - min) / (DEMO_MAX - min)) * (height - 24)
  const line = DEMO_MONTHLY.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  return {
    line,
    area: `${line} L${x(DEMO_MONTHLY.length - 1).toFixed(1)},${height - 4} L4,${height - 4} Z`,
    peak: { x: x(DEMO_PEAK), y: y(DEMO_MAX) },
  }
}

export default function WorkspaceWelcome({ onPick, onFile, busy, configured, onConfigure, onPublic, onSample, onDemo, onAsk }: Props) {
  const [dragging, setDragging] = useState(false)
  const [question, setQuestion] = useState('')
  const flow = useRef<HTMLOListElement>(null)
  const chain = useRef<HTMLDivElement>(null)
  const chart = demoChart()

  useEffect(() => {
    if (flow.current) riseIn(flow.current, { stagger: 55, distance: 12, duration: 420 })
    if (chain.current) riseIn(chain.current, { stagger: 60, distance: 8, duration: 380 })
  }, [])

  return <section className="workspace-welcome" aria-label="开始数据分析">
    <div className="welcome-field" aria-hidden="true"><span className="welcome-glow welcome-glow-a" /><span className="welcome-glow welcome-glow-b" /></div>

    <div className="welcome-bar">
      <span className="welcome-bar-title"><i />数鉴 · 数据分析工作台</span>
      <span className="welcome-bar-state">本地运行 · 原文件不上传</span>
    </div>

    <div className="hero-grid">
      <div className="hero-copy">
        <span className="welcome-eyebrow">证据绑定 · 本地计算</span>
        <h1><span className="line">数据不该只是<wbr />被展示，</span><span className="line"><em>它应该被证明。</em></span></h1>
        <p>把表格或一张截图交给数鉴。它先用一句话说清要算什么，再由你在浏览器里确认、计算；每个数字都能退回到原始行。</p>
        <form className="hero-ask" onSubmit={event => { event.preventDefault(); const q = question.trim(); if (q) onAsk(q) }}>
          <input aria-label="分析问题" value={question} onChange={event => setQuestion(event.target.value)} placeholder="问一个关于这份数据的问题…" disabled={busy} />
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
        <header><span>示例 · UCI 骑行日</span><b>真实计算</b></header>
        <p className="demo-question">按月看，租车量怎么变化？</p>
        <div className="demo-stat"><strong>{DEMO_MAX.toLocaleString()}</strong><span>次 · 最高月 2012-09</span></div>
        <div className="demo-chart">
          <svg viewBox="0 0 340 112" role="img" aria-label="UCI 骑行数据按月的租车总量折线图">
            <defs><linearGradient id="demo-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--obs-lime)" stopOpacity=".26" /><stop offset="100%" stopColor="var(--obs-lime)" stopOpacity="0" /></linearGradient></defs>
            {[0, 1, 2].map(i => <line key={i} x1="4" x2="336" y1={12 + i * 36} y2={12 + i * 36} stroke="rgba(240,244,250,.08)" strokeDasharray="2 6" />)}
            <path d={chart.area} fill="url(#demo-area)" />
            <path d={chart.line} fill="none" stroke="var(--obs-lime)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
            <line x1={chart.peak.x} x2={chart.peak.x} y1={chart.peak.y} y2="104" stroke="rgba(240,160,60,.4)" strokeDasharray="3 4" />
            <circle cx={chart.peak.x} cy={chart.peak.y} r="3.4" fill="var(--obs-void)" stroke="var(--obs-lime)" strokeWidth="1.8" />
            <text x={chart.peak.x - 8} y={chart.peak.y - 8} textAnchor="end" fontSize="10" fontWeight="600" fill="var(--obs-text)">2012-09 · {DEMO_MAX.toLocaleString()}</text>
          </svg>
        </div>
        <dl className="demo-facts">
          <div><dt>分组</dt><dd>24 个月</dd></div>
          <div><dt>有效记录</dt><dd>731 天</dd></div>
          <div><dt>执行</dt><dd>只读 SQL</dd></div>
        </dl>
        <div className="demo-proof">
          <span><i>01</i>计划：按 dteday 月度分组 · 求和 cnt</span>
          <span><i>02</i>SQL：浏览器内执行，参数与快照留痕</span>
          <span><i>03</i>来源：任一月可回到原始行</span>
        </div>
        <button className="text-button demo-cta" onClick={onDemo} disabled={busy}>用这份数据算一遍<ArrowUpRight size={14} /></button>
        <small>示例数值来自随应用附带的真实 CSV；点击后在本机重新计算，不调用模型。</small>
      </aside>
    </div>

    <div className={'import-strip' + (dragging ? ' is-dragging' : '')}
      onDragOver={event => { event.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        const file = event.dataTransfer.files[0]
        if (file) onFile(file)
      }}>
      <span className="import-strip-label">导入数据<small>拖到这里，或选择格式</small></span>
      <button className="primary" disabled={busy} onClick={() => onPick()}><Upload size={16} />选择文件</button>
      <div className="tray-formats">
        {FORMATS.map(({ accept, Icon, title, detail }) => <button key={title} onClick={() => onPick(accept)} disabled={busy} title={detail}>
          <Icon size={15} /><span>{title}</span><ArrowUpRight size={11} />
        </button>)}
      </div>
      <div className="import-strip-sources">
        <button className="text-button" onClick={onPublic} disabled={busy}>从网页载入公开数据<small>OWID 能源 · 校验 SHA-256</small></button>
        <button className="text-button" onClick={onSample} disabled={busy}>载入内置示例<small>UCI 骑行日 · 731 天</small></button>
      </div>
      <span className="import-strip-note"><i className="dot-ok" />原文件不上传 · 单文件 30 MB</span>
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
