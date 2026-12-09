import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, FileSpreadsheet, FileText, ScanLine, Table2, Upload } from 'lucide-react'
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
}

const FORMATS = [
  { accept: '.xlsx,.xls', Icon: FileSpreadsheet, title: 'Excel', detail: '选工作表与表头' },
  { accept: '.csv', Icon: Table2, title: 'CSV', detail: '读取并检查原值' },
  { accept: '.pdf', Icon: FileText, title: 'PDF', detail: '提取表格后核对' },
  { accept: '.png,.jpg,.jpeg,.webp', Icon: ScanLine, title: '截图', detail: '视觉转录后核对' },
]

// Five stages of the same lane the rest of the app follows. The list is not
// decoration: every node names a state the workspace actually passes through.
const STEPS = [
  { title: '读取并体检', detail: '字段类型与完整度' },
  { title: '确认口径', detail: '确认分组、指标与筛选' },
  { title: '执行 SQL', detail: '只读 SQL，参数留痕' },
  { title: '核对来源', detail: '点分组回到原始记录' },
  { title: '导出与复现', detail: '报告、Excel、SQL 包' },
]

const CHAIN = ['原文件', '参数化 SQL', '结果快照', '可复现包']

const SparkIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" /></svg>

export default function WorkspaceWelcome({ onPick, onFile, busy, configured, onConfigure, onPublic, onSample, onDemo }: Props) {
  const [dragging, setDragging] = useState(false)
  const flow = useRef<HTMLOListElement>(null)
  const chain = useRef<HTMLDivElement>(null)

  // One entrance per visit, transform + opacity only: no loop, no layout work.
  // riseIn() drops its inline transform when it finishes and does nothing under
  // prefers-reduced-motion, so the page is fully readable either way.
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
        <h1>把问题，<br /><span>变成能回查的答案。</span></h1>
        <p>上传表格或表格截图，先用一句话说清要算什么。确认口径后，计算在你的浏览器里执行：图表、只读 SQL 和原始行互相对应。</p>
        <div className="hero-actions">
          <button className="primary" onClick={onDemo} disabled={busy}><SparkIcon />用示例走一遍<ArrowRight size={16} /></button>
          <button className="secondary" onClick={() => onPick()} disabled={busy}><Upload size={16} />上传自己的文件</button>
          <button className="text-button hero-connect" onClick={onConfigure}><span className={configured ? 'is-on' : ''} />{configured ? 'AI 已连接' : '连接 AI 助手'}<ArrowUpRight size={13} /></button>
        </div>
        <ul className="hero-proof">
          <li><Check size={14} />AI 只规划，不产生数字</li>
          <li><Check size={14} />只读 SQL，参数与快照留痕</li>
          <li><Check size={14} />结果可导出复跑包</li>
        </ul>
      </div>

      <aside className="hero-demo" aria-label="示例分析预览">
        <header><span>示例 · UCI 骑行日</span><b>真实计算</b></header>
        <p className="demo-question">按月看，租车量怎么变化？</p>
        <div className="demo-stat"><strong>218,573</strong><span>次 · 最高月 2012-09</span></div>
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
