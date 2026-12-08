import { useEffect, useState } from 'react'
import { ArrowUpRight, MousePointer2 } from 'lucide-react'
import { download, formatNumber } from './data'
import { chartPNG } from './chart-image'
import { ExportMenu } from './ExportMenu'
import type { ExportItem } from './ExportMenu'
import { exportBundleWorkbook, readableTime } from './export-workbook'
import { ResultSheet, SHEET_STEPS } from './ResultSheet'
import type { SheetStep } from './ResultSheet'
import type { Analysis, AnalysisScope, Dataset } from './data'
import type { CheckupOverrides } from './checkup'
import type { Fact, PlanResponse, Review, PlanExecution } from './ai'
import { useLabels } from './labels'
import { StatusPill } from './ui/StatusPill'
import { EvidenceChip } from './ui/EvidenceChip'
export type AnalysisBundle = { id?: string; response: PlanResponse; results: Analysis[]; facts: Fact[]; review: Review | null; failures: PlanExecution['failures'] }
export function ScopeSummary({ scope, onParent }: {scope: AnalysisScope; onParent?: (id:number)=>void}) {
 const labels=useLabels()
 return <aside className="scope-summary" aria-label="本次追问范围"><span className="scope-eyebrow">分组追问 · 范围已锁定</span><div><strong>{scope.label}</strong><span>{scope.rowIds.length.toLocaleString()} 条匹配记录</span></div><p>来源：分析 #{scope.parentAnalysisId} · {scope.parentTitle}</p><p>原分组结果：{formatNumber(scope.baseline.value,4)}{scope.baseline.unit}{scope.baseline.counts ? '（分子 '+scope.baseline.counts.numerator+' / 分母 '+scope.baseline.counts.denominator+'；排除 '+scope.baseline.counts.excluded+'）' : ' · '+labels.field(scope.baseline.metric)}。以下各项均在该分组范围内计算，进一步筛选可能减少记录。</p>{onParent && <button className="text-button" onClick={()=>onParent(scope.parentAnalysisId)}>返回来源分析对照 <ArrowUpRight size={14}/></button>}</aside>
}
export function AnalysisResults({ bundle, dataset, overrides, onEvidence, onFollowUp, onParent, onBackToCheckup, onRoles, onUnit }: {bundle:AnalysisBundle;dataset:Dataset;overrides?:CheckupOverrides;onEvidence:(id:number,label?:string)=>void;onFollowUp?:(result:Analysis,label:string)=>void;onParent?:(id:number)=>void;onBackToCheckup?:()=>void;onRoles?:()=>void;onUnit?:(id:number,unit:string)=>void}) {
 const [focused,setFocused]=useState(bundle.results[0]?.id)
 const [exportError,setExportError]=useState('')
 const [step,setStep]=useState<SheetStep>('conclusion')
 const chartNode=(id:number)=>document.getElementById('bundle-chart-'+id) as SVGSVGElement | null
 // The sheet owns its own scroll spy; this one only keeps the left rail index
 // in sync with the sheet that is currently on screen.
 useEffect(()=>{
  let frame=0
  const read=()=>{
   frame=0
   let current:SheetStep='conclusion'
   for(const key of SHEET_STEPS.map(s=>s.key)){
    const node=document.getElementById('sheet-'+key+'-'+focused)
    if(node && node.getBoundingClientRect().top<=168) current=key
   }
   setStep(previous=>previous===current?previous:current)
  }
  const onScroll=()=>{ if(!frame) frame=window.requestAnimationFrame(read) }
  read()
  window.addEventListener('scroll',onScroll,{passive:true})
  return ()=>{ window.removeEventListener('scroll',onScroll); if(frame) window.cancelAnimationFrame(frame) }
 },[focused])
 const jumpTo=(id:number,key:SheetStep)=>document.getElementById('sheet-'+key+'-'+id)?.scrollIntoView({behavior:'auto',block:'start'})
 const frameOf=(result:Analysis)=>({
  title:result.ai?.taskTitle||result.question,
  subtitle:[result.mapping.metric+(result.mapping.unit?'（'+result.mapping.unit+'）':''),result.points.length+' 个分组',result.usedRows.toLocaleString('zh-CN')+' 条有效记录','数据：'+dataset.title,'快照 '+result.datasetHash.slice(0,16)].join(' · '),
  footnote:'数值来自本地 SQL 计算，未经 AI 生成 · '+readableTime(result.createdAt),
 })
 const bundleItems:ExportItem[]=[
  {format:'HTML',label:'完整分析报告',hint:'图表、SQL 与来源记录，单文件离线可看',run:()=>exportBundle(dataset,bundle)},
  {format:'XLSX',label:'全部结果 Excel',hint:'每个任务一张表，附汇总、口径与图表图片',run:async()=>{
   const charts=await Promise.all(bundle.results.map(async result=>{
    const node=chartNode(result.id);if(!node)return null
    try{return await chartPNG(node,2,frameOf(result))}catch{return null}
   }))
   await exportBundleWorkbook(dataset,bundle,charts)
  }},
 ]
 return <section className="analysis-bundle" aria-label="本轮完整分析">
  <header className="bundle-heading"><div><StatusPill tone="ok">{bundle.response.scope?'分组追问 · 已计算':'分析结果 · 已计算'}</StatusPill><h2 className="bundle-goal" title={bundle.response.plan.goal}>{bundle.response.plan.goal}</h2><p>{bundle.results.length} 项真实计算 · {dataset.title}</p></div><div className="bundle-heading-actions">{onBackToCheckup&&<button className="text-button" onClick={onBackToCheckup}>回到数据体检</button>}{onRoles&&<button className="text-button" onClick={onRoles}>纠正字段类型</button>}<ExportMenu label="导出本轮结果" title="本轮分析" summary={bundle.results.length+' 项计算 · 图表与结果表'} items={bundleItems} onError={setExportError}/></div></header>
  {bundle.response.scope && <ScopeSummary scope={bundle.response.scope} onParent={onParent}/>}
  <div className="sheet-stats" role="list" aria-label="本轮分析概览">
    <div role="listitem"><span>计算任务</span><strong>{bundle.results.length}<small>项</small></strong></div>
    <div role="listitem"><span>引用事实</span><strong>{bundle.facts.length}<small>条</small></strong></div>
    <div role="listitem"><span>有效记录</span><strong>{Math.max(...bundle.results.map(r=>r.usedRows)).toLocaleString()}<small>条</small></strong></div>
    <div role="listitem"><span>数据快照</span><strong className="is-mono">{bundle.results[0]?.datasetHash.slice(0,10) ?? '—'}</strong></div>
  </div>
  {exportError && <div role="status" className="bundle-warning">导出未完成：{exportError}</div>}
  {bundle.failures.length>0 && <div role="status" className="bundle-warning">{bundle.failures.length} 项任务失败，以下仅展示成功计算；请在助手中查看错误并修正。</div>}
  <p className="bundle-interaction-hint"><MousePointer2 size={15}/>点击图表或表格中的分组，可限定范围继续分析；点击记录数查看来源。</p>
  <div className={'result-workspace'+(bundle.results.length>1?' has-rail':'')}>
  {bundle.results.length>1&&<nav className="result-navigation" aria-label="本轮分析任务">{bundle.results.map((r,i)=><button key={r.id} className={focused===r.id?'active':''} aria-pressed={focused===r.id} onClick={()=>{setFocused(r.id);setStep('conclusion')}}><span className="result-nav-index">{String(i+1).padStart(2,'0')}</span><span className="result-nav-label">{r.ai?.taskTitle||r.question}</span></button>)}<div className="rail-index" aria-label="本页分节"><span className="rail-index-caption">本页</span>{SHEET_STEPS.map(item=><button key={item.key} className={step===item.key?'is-current':''} aria-pressed={step===item.key} onClick={()=>jumpTo(focused,item.key)}><span className="rail-index-no">{item.no}</span><span className="rail-index-label">{item.label}</span></button>)}</div></nav>}
  <div className={'bundle-grid'+(bundle.results.length===1?' single-result':'')}>{bundle.results.map(result=>{
   const planChart=bundle.response.plan.tasks.find(t=>t.id===result.ai?.taskId)?.chart==='line'?'line':'bar'
   return <ResultSheet key={result.id} result={result} dataset={dataset} overrides={overrides} onEvidence={onEvidence} onFollowUp={onFollowUp} onUnit={onUnit} hidden={focused!==result.id} preferredChart={planChart} />
  })}</div>
  </div>
  {bundle.review&&<div className="bundle-review"><h3>结合证据解读</h3><p className="review-caption">解读引用本轮计算结果；候选解释仍需进一步验证。</p>{bundle.review.findings.map((f,i)=><article className="review-finding" key={i}><span className={f.interpretation==='hypothesis'?'finding-kind is-hypothesis':'finding-kind'}>{f.interpretation==='hypothesis'?'待验证解释':'数据观察'}</span><p>{f.statement}</p><div className="review-evidence">{f.evidenceIds.map((id,index)=>{
   const fact=bundle.facts.find(f=>f.id===id), result=bundle.results.find(r=>r.id===fact?.analysisId), point=result?.points.find(p=>p.label===fact?.label)
   return fact?<EvidenceChip key={id} index={index+1} label={point?.label} value={point?formatNumber(point.value,2):undefined} unit={result?.mapping.unit} title={id} onClick={()=>onEvidence(fact.analysisId,fact.label)}/>:null
  })}</div></article>)}{bundle.review.insight && <div className="review-insight-block"><h4>可能意味着什么 / 可以拿来做什么</h4><p className="review-caption">以下条目由模型依据本轮计算证据提出，属于候选解释与可核查的下一步；引用有效不等于解释成立。</p>{([['possibleMeanings', '可能意味着什么'], ['possibleUses', '可以拿来做什么']] as const).map(([key, title]) => <section key={key}><strong>{title}</strong>{bundle.review!.insight![key].length ? <ul>{bundle.review!.insight![key].map((item, index) => <li key={index}><p>{item.statement}</p><div className="review-evidence">{item.evidenceIds.map(id => { const fact = bundle.facts.find(f => f.id === id), result = bundle.results.find(r => r.id === fact?.analysisId), point = result?.points.find(p => p.label === fact?.label); return fact ? <EvidenceChip key={id} label={point?.label} value={point ? formatNumber(point.value, 2) : undefined} unit={result?.mapping.unit} title={id} onClick={() => onEvidence(fact.analysisId, fact.label)} /> : null })}</div></li>)}</ul> : <p className="review-caption">模型没有给出有证据支持的条目。</p>}</section>)}</div>}<details><summary>分析边界与后续核查</summary><ul>{bundle.review.limitations.map((l,i)=><li key={i}>{l}</li>)}</ul></details></div>}
 </section>
}
async function exportBundle(dataset:Dataset,bundle:AnalysisBundle){const {bundleHTML}=await import('./bundle-report');download(bundleHTML(dataset,bundle),'text/html;charset=utf-8','数鉴-完整分析报告.html')}
