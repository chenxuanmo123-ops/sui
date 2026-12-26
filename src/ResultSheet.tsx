import { tagNote } from './tag-groups'
import MonthReview from './MonthReview'
import { useEffect, useState } from 'react'
import { ArrowUpRight, CornerDownRight, MousePointer2, ShieldCheck, X } from 'lucide-react'
import DataChart from './DataChart'
import { analysisReference } from './chart-model'
import { aggregateNames, download, formatNumber } from './data'
import { chartPNG, chartSVGMarkup, downloadChartPNG } from './chart-image'
import { ExportMenu } from './ExportMenu'
import type { ExportItem } from './ExportMenu'
import { exportResultWorkbook, readableTime, resultCSV, safeName } from './export-workbook'
import InsightBrief from './InsightBrief'
import NextCuts from './NextCuts'
import { ResultTable } from './ResultTable'
import { UnitDeclaration } from './UnitDeclaration'
import type { Analysis, Dataset } from './data'
import type { CheckupOverrides } from './checkup'
import { useLabels } from './labels'
import { StatusPill } from './ui/StatusPill'
import VerdictHero from './VerdictHero'

export type SheetStep = 'conclusion' | 'chart' | 'reading' | 'evidence'
/** The result sheet is read top to bottom as a four-part audit record; the same
 * four keys drive the in-page index and the scroll spy. */
export const SHEET_STEPS: { key: SheetStep; no: string; label: string }[] = [
  { key: 'conclusion', no: '01', label: '结论与口径' },
  { key: 'chart', no: '02', label: '图表与分组' },
  { key: 'reading', no: '03', label: '解读' },
  { key: 'evidence', no: '04', label: '证据' },
]

/** One computed result, rendered as the same four-part sheet whether it came
 * from an AI-confirmed plan or a manual/checkup calculation. Nothing here
 * recomputes or invents values; every number comes from `result.points`. */
export function ResultSheet({ result, dataset, overrides, onEvidence, onFollowUp, onUnit, hidden = false, preferredChart }: {
  result: Analysis
  dataset: Dataset
  overrides?: CheckupOverrides
  onEvidence: (id: number, label?: string) => void
  onFollowUp?: (result: Analysis, label: string) => void
  onUnit?: (id: number, unit: string) => void
  hidden?: boolean
  preferredChart?: 'line' | 'bar'
}) {
  const labels = useLabels()
  const [selection, setSelection] = useState<string>('')
  const [chartKind, setChartKind] = useState<'line' | 'bar'>(preferredChart ?? 'bar')
  const [step, setStep] = useState<SheetStep>('conclusion')
  const [exportError, setExportError] = useState('')
  const point = result.points.find(p => p.label === selection)
  const chartNode = () => document.getElementById('bundle-chart-' + result.id) as SVGSVGElement | null
  const titleOf = result.ai?.taskTitle || result.question
  const frame = {
    title: titleOf,
    subtitle: [labels.field(result.mapping.metric) + (result.mapping.unit ? '（' + result.mapping.unit + '）' : ''), result.points.length + ' 个分组', result.usedRows.toLocaleString('zh-CN') + ' 条有效记录', '数据：' + dataset.title, '快照 ' + result.datasetHash.slice(0, 16)].join(' · '),
    footnote: '数值来自本地 SQL 计算，未经 AI 生成 · ' + readableTime(result.createdAt),
  }
  const exportOptions = { fieldLabel: labels.field, valueLabel: labels.value, dataset }
  const file = safeName(titleOf)
  const items: ExportItem[] = [
    { format: 'PNG', label: '图表 PNG', hint: '带标题、指标和数据来源，2× 清晰度', run: () => { const node = chartNode(); if (!node) throw new Error('图表尚未渲染完成，请稍后重试。'); return downloadChartPNG(node, '数鉴-' + file + '-图表.png', 2, frame) } },
    { format: 'SVG', label: '图表 SVG', hint: '带标题与口径的矢量图，放大不失真', run: () => { const node = chartNode(); if (!node) throw new Error('图表尚未渲染完成，请稍后重试。'); download(chartSVGMarkup(node, frame), 'image/svg+xml', '数鉴-' + file + '-图表.svg') } },
    { format: 'XLSX', label: '结果 Excel', hint: '带标题、口径、来源记录与图表图片', run: async () => { const node = chartNode(); if (!node) throw new Error('图表尚未渲染完成，请稍后重试。'); await exportResultWorkbook(result, exportOptions, await chartPNG(node, 2, frame)) } },
    { format: 'CSV', label: '结果 CSV', hint: '纯数据表，无标题行，便于导入其他工具', run: () => download(resultCSV(result, exportOptions), 'text/csv;charset=utf-8', '数鉴-' + file + '-结果.csv') },
  ]

  // Scroll spy per sheet. Hidden sheets skip so background tasks cannot move
  // the index of the sheet the reader is actually on.
  useEffect(() => {
    if (hidden) return
    let frameId = 0
    const header = document.querySelector<HTMLElement>('.app-deck')
    const article = document.getElementById('result-' + result.id)
    const updateInset = () => {
      if (header) article?.style.setProperty('--sheet-inset', header.offsetHeight + 'px')
    }
    const observer = new ResizeObserver(updateInset)
    updateInset()
    if (header) observer.observe(header)
    const read = () => {
      frameId = 0
      let current: SheetStep = 'conclusion'
      for (const key of SHEET_STEPS.map(s => s.key)) {
        const node = document.getElementById('sheet-' + key + '-' + result.id)
        if (node && node.getBoundingClientRect().top <= 168) current = key
      }
      setStep(previous => (previous === current ? previous : current))
      if (article) {
        const rect = article.getBoundingClientRect()
        const span = Math.max(1, rect.height - window.innerHeight * 0.55)
        const progress = Math.min(1, Math.max(0, (window.innerHeight * 0.35 - rect.top) / span))
        article.style.setProperty('--sheet-progress', progress.toFixed(4))
      }
    }
    const onScroll = () => { if (!frameId) frameId = window.requestAnimationFrame(read) }
    read()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { observer.disconnect(); window.removeEventListener('scroll', onScroll); if (frameId) window.cancelAnimationFrame(frameId) }
  }, [hidden, result.id])

  const jumpTo = (key: SheetStep) => {
    setStep(key)
    document.getElementById('sheet-' + key + '-' + result.id)?.scrollIntoView({ behavior: 'auto', block: 'start' })
  }

  return <article className={'bundle-result sheet' + (point ? ' has-selection' : '')} id={'result-' + result.id} hidden={hidden}>
    <header className="result-sheet-head">
      <div>
        <StatusPill tone="quiet">任务 {result.ai?.taskId ?? '手动'} · 已真实计算</StatusPill>
        <h3>{titleOf}</h3>
        <p className="result-sheet-meta">{result.usedRows.toLocaleString()} 条有效记录 · {result.points.length} 个分组 · 快照 {result.datasetHash.slice(0, 8)}</p>
      </div>
      <div className="result-sheet-actions"><ExportMenu title={titleOf} summary={result.points.length + ' 个分组 · ' + result.usedRows + ' 条有效记录'} items={items} onError={setExportError} /><button className="text-button" onClick={() => onEvidence(result.id)}>检查 SQL 与来源</button></div>
    </header>
    {exportError && <div role="status" className="bundle-warning">导出未完成：{exportError}</div>}

    <div className="sheet-jump" aria-label="本页分节">{SHEET_STEPS.map(item => <button key={item.key} className={step === item.key ? 'is-current' : ''} aria-pressed={step === item.key} onClick={() => jumpTo(item.key)}><span>{item.no}</span>{item.label}</button>)}</div>

    <section className="sheet-block verdict-block" id={'sheet-conclusion-' + result.id} data-step="conclusion" aria-label="步骤一 结论与口径">
      <header className="sheet-step"><b>01</b><span>结论与口径</span></header>
      <div className="sheet-body">
        <div data-tour="months" />
        <MonthReview onFocusMonth={setSelection} key={result.id} result={result} dataset={dataset} onRows={month=>{ setSelection(month); onEvidence(result.id,month) }} />
        <div data-tour="peak" />
        <VerdictHero result={result} labels={labels} selected={selection} onSelect={setSelection} />
        <div data-tour="summary" />
        <div className="case-summary">
          <div><b>是什么</b><p>{result.finding}</p></div>
          <div><b>为什么可信</b><p>浏览器内只读 SQL 计算；{result.points.length} 个分组、{result.usedRows.toLocaleString()} 条有效记录；实际 SQL、参数与快照可在证据里核对。</p></div>
          <div><b>不能得出</b><p>只描述当前范围内的聚合值，不解释原因，也不能外推为总体或预测。</p></div>
        </div>
        {result.rateSummary && <div className="verdict-chips">
          <span><b>分子</b> {formatNumber(result.rateSummary.numerator, 0)}</span>
          <span><b>分母</b> {formatNumber(result.rateSummary.denominator, 0)}</span>
          <span><b>排除</b> {result.rateSummary.excluded} 条未知或缺失</span>
        </div>}
        {result.mapping.tagSeparator && <p className="bundle-formula">{tagNote(result.mapping.tagSeparator)}</p>}
        {result.mapping.rate && <p className="bundle-formula">分子：{labels.field(result.mapping.metric)} = {JSON.stringify(result.mapping.rate.successValue)}；分母：{JSON.stringify(result.mapping.rate.eligibleValues)}。总体比例按总分子 ÷ 总分母计算。</p>}
        <div data-tour="receipt" />
        <div className="evidence-receipt" aria-label="这条结论的证据">
          <span className="receipt-label">证据摘要</span>
          <button type="button" onClick={() => jumpTo('chart')}><b>计划</b>{labels.field(result.mapping.x)}{result.mapping.timeBucket === 'month' ? ' 按月' : result.mapping.timeBucket === 'year' ? ' 按年' : ''}分组 · {aggregateNames[result.mapping.aggregate]} {labels.field(result.mapping.metric)}</button>
          <span className="receipt-arrow" aria-hidden="true">→</span>
          <button type="button" onClick={() => onEvidence(result.id)}><b>SQL</b>只读执行{result.parameters?.length ? ' · ' + result.parameters.length + ' 个参数' : ''}</button>
          <span className="receipt-arrow" aria-hidden="true">→</span>
          <button type="button" onClick={() => jumpTo('evidence')}><b>结果</b>{result.points.length} 组 · {result.usedRows.toLocaleString()} 条有效记录</button>
          <span className="receipt-arrow" aria-hidden="true">→</span>
          <button type="button" onClick={() => onEvidence(result.id)}><b>来源</b>逐行可回查</button>
        </div>
        {!result.mapping.rate && onUnit && <details className="unit-decl-fold"><summary>指标单位：{result.mapping.unit || '未声明'}{result.unitSource === 'user' ? '（由你声明）' : '（点开声明，不参与计算）'}</summary><UnitDeclaration id={result.id} unit={result.mapping.unit} source={result.unitSource} onSave={unit => onUnit(result.id, unit)} /></details>}
      </div>
    </section>

    <section className="sheet-block" id={'sheet-chart-' + result.id} data-step="chart" aria-label="步骤二 图表与分组">
      <header className="sheet-step"><b>02</b><span>图表与分组</span></header>
      <div className="sheet-body">
        <div data-tour="chart" />
        <div className="result-body">
          <div className="result-visual">
            <div className="chart-action-line"><label className="group-locator">定位分组<select aria-label="定位图表分组" value={selection} onChange={e => setSelection(e.target.value)}><option value="">点击图形或选择分组</option>{result.points.map(p => <option key={p.label} value={p.label}>{labels.value(result.mapping.x, p.label)}</option>)}</select></label><div className="segmented compact result-chart-kind" aria-label="结果图表类型"><button aria-pressed={chartKind === 'line'} className={chartKind === 'line' ? 'active' : ''} onClick={() => setChartKind('line')}>折线</button><button aria-pressed={chartKind === 'bar'} className={chartKind === 'bar' ? 'active' : ''} onClick={() => setChartKind('bar')}>柱状</button></div><span><MousePointer2 size={14} />选中分组后，查看来源或继续追问</span></div><div className="result-chart-table"><DataChart reference={analysisReference(result)} interaction="select" compact chartId={'bundle-chart-' + result.id} points={result.points} metric={titleOf} unit={result.mapping.unit} kind={chartKind} selected={selection} facetField={result.mapping.x} exportFrame={frame} onSelect={setSelection} />
              <aside className="result-detail" aria-label="图表分组操作">
                {point ? <div className="selected-group" aria-label="已选分组"><div className="context-heading"><StatusPill tone="info">当前选择</StatusPill><button className="icon-button" aria-label="取消分组选择" onClick={() => setSelection('')}><X size={15} /></button></div><strong title={point.label}>{labels.value(result.mapping.x, point.label)}</strong><div className="context-value">{formatNumber(point.value, 2)}<small>{result.mapping.unit}</small></div><p>{(point.scopeRowIds?.length ?? point.rowIds.length).toLocaleString()} 条匹配记录{point.rate ? <><br />分子 {point.rate.numerator.toLocaleString()} / 分母 {point.rate.denominator.toLocaleString()}</> : null}</p><div className="selected-group-actions">{onFollowUp && !!point.scopeRowIds?.length && <button className="primary" onClick={() => onFollowUp(result, point.label)}><CornerDownRight size={16} />围绕此分组追问</button>}<button className="secondary" onClick={() => onEvidence(result.id, point.label)}>查看来源记录<ArrowUpRight size={14} /></button></div><small>追问范围限定为此分组全部匹配记录；发送前仍可修改问题并核对计划。</small></div> : <div className="group-context-empty"><MousePointer2 size={22} strokeWidth={1.5} /><h4>选中分组，继续分析</h4><p>点击图形后，在这里核对数值、查看来源，或针对此分组继续分析。</p>{result.points.length > 1 && <div className="group-shortcuts">{(['max', 'min'] as const).map(kind => { const target = result.points.reduce((a, b) => (kind === 'max' ? a.value >= b.value : a.value <= b.value) ? a : b); return <button key={kind} onClick={() => setSelection(target.label)}><span>{kind === 'max' ? '数值最高' : '数值最低'}</span><strong>{labels.value(result.mapping.x, target.label)}</strong><small>{formatNumber(target.value, 2)}{result.mapping.unit}<ArrowUpRight size={12} /></small></button> })}</div>}</div>}
              </aside></div>
            {result.trend && <p className="result-trend">描述性线性趋势：按时间顺序对 {result.trend.n} 个分组拟合，平均每{result.trend.period === 'year' ? '年' : '月'}变化 {result.trend.slope >= 0 ? '+' : ''}{formatNumber(result.trend.slope, 4)}{result.mapping.unit}；R² {formatNumber(result.trend.r2, 3)}。仅描述图中聚合值，不是预测、显著性检验或因果结论。</p>}
          </div>
        </div>
      </div>
    </section>

    <div className="ledger-row">
      <section className="sheet-block" id={'sheet-reading-' + result.id} data-step="reading" aria-label="步骤三 解读">
        <header className="sheet-step"><b>03</b><span>解读</span></header>
        <div className="sheet-body">
          <aside className="result-insights" aria-label="结果解读与下一步">
            <InsightBrief result={result} compact />
            <NextCuts dataset={dataset} result={result} overrides={overrides} />
          </aside>
        </div>
      </section>

      <section className="sheet-block" id={'sheet-evidence-' + result.id} data-step="evidence" aria-label="步骤四 证据">
        <header className="sheet-step"><b>04</b><span>证据</span></header>
        <div className="sheet-body">
          <details className="result-data-details"><summary>查看分组结果表 <span>{result.points.length} 个分组 · 完整数值与来源</span></summary><ResultTable result={result} onEvidence={onEvidence} selected={selection} onSelect={setSelection} /></details>
          <div className="sheet-evidence-actions"><button className="secondary" onClick={() => onEvidence(result.id)}><ShieldCheck size={15} />核对 SQL、参数与快照</button>{point && <button className="text-button" onClick={() => onEvidence(result.id, point.label)}>查看「{labels.value(result.mapping.x, point.label)}」的原始记录<ArrowUpRight size={14} /></button>}</div>
        </div>
      </section>
    </div>
  </article>
}
