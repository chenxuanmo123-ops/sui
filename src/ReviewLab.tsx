import { lazy, Suspense, useMemo, useState } from 'react'
import { formatNumber as fmt, type Dataset } from './data'
import type { Checkup } from './checkup'
import { inspectMetric, reconcile } from './reconcile'
import { useLabels } from './labels'
import type { useModelProfiles } from './models'

const ImportDialog=lazy(()=>import('./ImportDialog'))
type Props={data:Dataset; checkup:Checkup; models:ReturnType<typeof useModelProfiles>; configure:()=>void; ask:(question:string)=>void}

function picker(data:Dataset,label:string,key:string,set:(key:string)=>void,optional=false,field=(s:string)=>s){
  return <label>{label}<select value={key} onChange={e=>set(e.target.value)}>
    {optional&&<option value="">不使用</option>}
    {data.headers.map(k=><option key={k} value={k}>{field(k)===k?k:field(k)+' · '+k}</option>)}
  </select></label>
}

function Match({data,other,metric,date}:{data:Dataset;other:Dataset;metric:string;date:string}){
  const [x,setX]=useState(date)
  const [y,setY]=useState(other.headers.includes(date)?date:other.headers[0])
  const [b,setB]=useState(other.headers.includes(metric)?metric:other.headers[1]??other.headers[0])
  const [error,setError]=useState('')
  const [diff,setDiff]=useState(true)
  const pairs=useMemo(()=>reconcile(data,other,x,y,metric,b),[data,other,x,y,metric,b])
  const issues=pairs.filter(item=>item.status!=='一致')
  const rows=(diff?issues:pairs).slice(0,40)
  const headers=['键值','原表记录号','原表原文','核对表记录号','核对表原文','核对结论']
  const values=({key,l,r,status}:typeof pairs[number])=>[key,...[l,r].flatMap(items=>[items.map(i=>i.row).join('、'),items.map(i=>i.raw??'').join('、')]),status]
  async function save(){
    try{
      const excel=await import('xlsx')
      const book=excel.utils.book_new()
      const add=(name:string,rows:unknown[][])=>excel.utils.book_append_sheet(book,excel.utils.aoa_to_sheet(rows),name)
      add('核对结果',[headers,...pairs.map(values)])
      add('来源',[['文件','数据指纹','键','指标'],[data.title,data.fingerprint,x,metric],[other.title,other.fingerprint,y,b]])
      for(const [name,ds,key,value] of [['原表',data,x,metric],['核对表',other,y,b]] as const)
        add(name,[['记录号',key,value],...ds.rows.map((r,i)=>[ds.sourceRecords?.[i]??i+2,r[key],r[value]])])
      excel.writeFile(book,'数鉴-双表核对.xlsx')
      setError('')
    }catch(e){setError(String(e))}
  }
  return <section>
    <h3>逐项核对 · {other.title}</h3>
    <div className="lab-fields">{picker(data,'原表匹配键',x,setX)}{picker(other,'核对表匹配键',y,setY)}{picker(other,'核对表指标',b,setB)}</div>
    <p>按键原文精确匹配，逐项比较数值。重复键不自动合并。请先核对两表的单位和粒度。</p>
    <p role="status">{pairs.length-issues.length} 项一致 · {issues.length} 项待核对</p>
    <div className="lab-tools"><button className="secondary" onClick={()=>setDiff(!diff)}>{diff?'显示全部':'只看差异'}</button>
    <button className="primary" onClick={save}>导出核对 Excel</button></div>
    {error&&<p role="alert">{error}</p>}
    {!!rows.length&&<div className="lab-scroll"><table><caption>预览前 {rows.length} 项，导出含完整原文</caption>
      <thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(item=><tr key={item.key}>{values(item).map((v,i)=><td key={i}>{v||'—'}</td>)}</tr>)}</tbody>
    </table></div>}
  </section>
}

export default function ReviewLab({data,checkup,models,configure,ask}:Props){
  const {field}=useLabels()
  const plan=checkup.questions.find(q=>q.execution.kind==='aggregate')?.execution
  const [metric,setMetric]=useState(plan?.kind==='aggregate'?plan.mapping.metric:checkup.measures[0]?.key??data.headers[0])
  const [group,setGroup]=useState(checkup.categories[0]?.key??checkup.binaries[0]?.key??'')
  const [layer,setLayer]=useState('')
  const [base,setBase]=useState('')
  const [file,setFile]=useState<File|null>(null)
  const [other,setOther]=useState<Dataset|null>(null)
  const r=useMemo(()=>inspectMetric(data,metric,group,layer,base),[data,metric,group,layer,base])
  const [first,second]=r.bySize
  return <div className="lab-content">
    <div className="lab-fields">{picker(data,'原表指标',metric,setMetric,false,field)}{picker(data,'分组',group,setGroup,true,field)}
      {group&&picker(data,'再按一列拆分',layer,setLayer,true,field)}{picker(data,'比值分母',base,setBase,true,field)}</div>
    <p>按原表全量检查 · 有效 {r.n} 条，空值 {r.blanks} 条，其他原文 {r.excluded} 条。仅用有效数值计算。</p>
    {!!r.n&&<><h3>均值 {fmt(r.average)} · 中位数 {fmt(r.median)}</h3>
      <p>最大值 {fmt(r.peak?.value)} 在记录 {r.peak?.row}。{r.n>1?'暂不计入这条，均值为 '+fmt(r.without)+'。原表保持不变。':'仅有一条有效记录。'}</p></>}
    {group&&<p>{field(group)} 共 {r.bySize.length} 组，{r.small} 组少于 5 条，仅作提醒。另有 {r.ungrouped} 条缺少分组。</p>}
    {base&&<p>同一批有效行的分子合计 ÷ 正分母合计为 {fmt(r.ratio,5)}。分母缺失、非数或非正共 {r.badBase} 条。</p>}
    {group&&layer&&<div>{first&&second?<><strong>样本最多的两组 {first[0]} 和 {second[0]}，均值差为 {fmt(r.delta)}。</strong>
      <p>{!r.complete?'至少需要两个完整分层，且每层都有两组记录，暂不判断反转。':r.reversal?'每一层的差值方向都与整体相反。建议检查各组样本构成。':'未发现所有分层均与整体反向。'}</p>
      <div className="lab-scroll">{r.comparisons.map(c=><p key={c.label}>{field(layer)} {c.label} · 样本 {c.a?.n??0} / {c.b?.n??0} · 均值差 {fmt(c.delta)}</p>)}</div></>:<p>有效分组少于两个，保留整体结果。</p>}</div>}
    <div className="lab-tools">
      <label className="primary">核对另一份表或截图<input type="file" className="sr-only" accept=".csv,.xls,.xlsx,.pdf,.png,.jpg,.jpeg,.webp" onChange={e=>{setFile(e.target.files?.[0]??null);e.target.value=''}}/></label>
      <button className="text-button" onClick={()=>ask('检查 '+metric+' 的均值与中位数差异，'+(group?'按 '+group+' 分组，':'')+(group&&layer?'再按 '+layer+' 分层，':'')+'说明缺失值和小样本的影响。')}>让 AI 继续检查</button>
    </div>
    {file&&<Suspense fallback={<p>正在读取核对表…</p>}><ImportDialog compare file={file} models={models.profiles} selected={models.selected} onSelect={models.setSelectedId} onConfigure={configure} onClose={()=>setFile(null)} onImport={ds=>{setOther(ds);setFile(null)}}/></Suspense>}
    {other&&<Match key={other.fingerprint} data={data} other={other} metric={metric} date={checkup.timeField?.key??data.headers[0]}/>}
  </div>
}
