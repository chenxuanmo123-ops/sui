import { useMemo, useState } from 'react'
import { summaryOf, type reconcile } from './reconcile'

type Props={pairs:ReturnType<typeof reconcile>; save:()=>void}
export default function Comparison({pairs,save}:Props){
  const stats=useMemo(()=>summaryOf(pairs),[pairs])
  const {same,different,uncertain,onlyLeft,onlyRight,count}=stats
  const [status,setStatus]=useState(different?'数值不同':uncertain?'需确认':'全部')
  const [query,setQuery]=useState('')
  const [page,setPage]=useState(0)
  const filtered=useMemo(()=>pairs.filter(item=>{
    if(query&&!item.key.toLowerCase().includes(query.toLowerCase()))return false
    if(status==='需确认')return ['重复键','原文待核对','键为空'].includes(item.status)
    return status==='全部'||item.status===status
  }),[pairs,status,query])
  const rows=filtered.slice(page*40,(page+1)*40)
  return <>
    <p role="status">{same} 项一致 · {different} 项数值不同 · {uncertain} 项需确认</p>
    {(onlyLeft>0||onlyRight>0)&&<p>覆盖范围不同，{onlyLeft} 项仅在原表，{onlyRight} 项仅在核对表。这些键不计入数值差异。</p>}
    <div className="lab-tools">
      <label>核对状态<select value={status} onChange={e=>{setStatus(e.target.value);setPage(0)}}>
        <option>全部</option>{uncertain>0&&<option>需确认</option>}
        {Array.from(count,([key,n])=><option key={key} value={key}>{key}（{n}）</option>)}
      </select></label>
      <label>查找键值<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder="输入日期或编号"/></label>
      <button className="primary" onClick={save}>导出核对 Excel</button>
    </div>
    <div className="lab-scroll" key={page+status+query}><table>
      <thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(item=><tr key={item.key} data-different={item.status==='数值不同'}>{values(item).map((v,i)=><td key={i}>{v===null||v===''?'—':v}</td>)}</tr>)}</tbody>
    </table></div>
    <div className="lab-tools">
      <span>{filtered.length?('第 '+(page*40+1)+'–'+(page*40+rows.length)+' 项，共 '+filtered.length+' 项'):'当前筛选没有记录，可清空搜索或切换状态。'}</span>
      {filtered.length>40&&<><button className="secondary" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
      <button className="secondary" disabled={(page+1)*40>=filtered.length} onClick={()=>setPage(page+1)}>下一页</button></>}
      <small>导出包含全部键值与原始记录。</small>
    </div>
  </>
}

export const headers=['键值','原表记录号','原表原文','核对表记录号','核对表原文','核对结论','差值（核对表减原表）']
export const values=({key,l,r,status,delta}:Props['pairs'][number])=>[key,...[l,r].flatMap(items=>{
  if(items.length>100)return [items.length+' 条记录','见对应来源工作表']
  return [items.map(i=>i.row).join('、'),items.map(i=>i.raw??'').join('、')]
}),status,delta]
