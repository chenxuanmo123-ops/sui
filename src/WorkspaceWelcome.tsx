import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, FileSpreadsheet, FileText, ScanLine, Table2, Upload } from 'lucide-react'
import { riseIn } from './rise'

type Props = {
  onPick: (accept?: string) => void
  onFile: (file: File) => void
  busy: boolean
  configured: boolean
  onConfigure: () => void
  onPublic: () => void
  onSample: () => void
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

export default function WorkspaceWelcome({ onPick, onFile, busy, configured, onConfigure, onPublic, onSample }: Props) {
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

    <div className="deck-main">
      <div className="deck-lead">
        <span className="welcome-eyebrow">从一份真实文件开始</span>
        <h1>把数据放进来，<br /><span>从第一个<span className="nowrap">问题</span>开始。</span></h1>
        <p>拖入一份表格、报告或表格截图，几秒内完成读取与体检。图表、结论和原始记录互相对应，每个数字都能找到出处。</p>

        <dl className="deck-facts">
          <div><dt>单文件上限</dt><dd>30 MB</dd></div>
          <div><dt>原文件上传</dt><dd>0 字节</dd></div>
          <div><dt>可在结果上回查</dt><dd>每一行</dd></div>
        </dl>
      </div>

      <div className="deck-tray">
        <div className="tray-head">
          <span>导入数据</span>
          <small>CSV · Excel · PDF · 截图</small>
        </div>

        <div
          className={'deck-drop' + (dragging ? ' is-dragging' : '')}
          onDragOver={event => { event.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault()
            setDragging(false)
            const file = event.dataTransfer.files[0]
            if (file) onFile(file)
          }}
        >
          <span className="tray-icon" aria-hidden="true"><Table2 size={22} strokeWidth={1.5} /></span>
          <div className="tray-copy">
            <strong>把文件放在这里</strong>
            <p>也可以从电脑中选取，全程在本机读取</p>
          </div>
          <button className="primary" disabled={busy} onClick={() => onPick()}><Upload size={16} />选择文件<ArrowRight size={16} /></button>
        </div>

        <div className="tray-formats">
          {FORMATS.map(({ accept, Icon, title, detail }) => <button key={title} onClick={() => onPick(accept)} disabled={busy} title={detail}>
            <Icon size={16} />
            <span>{title}</span>
            <ArrowUpRight size={12} />
          </button>)}
        </div>

        <div className="tray-sources">
          <button className="text-button" onClick={onPublic} disabled={busy}>
            <span>从网页载入公开数据</span><small>OWID 能源 · 提交 CSV · 校验 SHA-256</small>
          </button>
          <button className="text-button" onClick={onSample} disabled={busy}>
            <span>载入随应用附带的真实示例</span><small>UCI 骑行日 · 731 天 · 16 字段</small>
          </button>
        </div>

        <div className="tray-foot">
          <span><i className="dot-ok" />原文件不会上传</span>
          <button className="text-button" onClick={onConfigure}>{configured ? 'AI 已连接' : '连接 AI 助手'}<ArrowUpRight size={12} /></button>
        </div>
      </div>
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
