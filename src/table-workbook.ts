import { tagNote } from './tag-groups'
import type { Dataset } from './data'
import type { ExploreResult } from './analytics'
import type { reconcile } from './reconcile'

type Cell = string | number | null
export type Sheet = { name: string; rows: Cell[][] }
export type WorkbookJob = { name:string; sheets:Sheet[] }
export type PairRow = ReturnType<typeof reconcile>[number]
export const comparisonHeaders=['键值','原表记录号','原表原文','核对表记录号','核对表原文','核对结论','差值（核对表减原表）']
export function comparisonValues({key,l,r,status,delta}:PairRow):Cell[]{
  return [key,...[l,r].flatMap(items=>{
    if(items.length>100)return [items.length+' 条记录','见对应来源工作表']
    const joined=items.map(i=>i.raw??'').join('、')
    return [items.map(i=>i.row).join('、'),joined.length>32767?'见对应来源工作表':joined]
  }),status,delta]
}

export function comparisonWorkbook(pairs:PairRow[],left:Dataset,right:Dataset,x:string,y:string,a:string,b:string):WorkbookJob{
  const sheets:Sheet[]=[
    {name:'核对结果',rows:[comparisonHeaders,...pairs.map(comparisonValues)]},
    {name:'来源',rows:[['文件','数据指纹','键','指标'],[left.title,left.fingerprint,x,a],[right.title,right.fingerprint,y,b]]}
  ]
  for(const [name,data,key,metric] of [['原表',left,x,a],['核对表',right,y,b]] as const){
    sheets.push({name,rows:[['记录号',key,metric,'来源位置'],...data.rows.map((row,i)=>[
      data.sourceRecords?.[i]??i+2,row[key],row[metric],data.origin?.locations[i]??''
    ])]})
  }
  return {name:'数鉴-双表核对.xlsx',sheets}
}

export function exploreWorkbook(data:Dataset,result:ExploreResult):WorkbookJob{
  const source:Sheet={name:'来源记录',rows:[['结果行','快照记录号','原始记录号','来源位置']]}
  result.rowIds.forEach((ids,i)=>{
    for(const id of ids){
      const location=data.origin?.locations[id-2]
      source.rows.push([i+2,id,data.sourceRecords?.[id-2]??(location?'':id),location??''])
    }
  })
  return {name:'数鉴-探索结果.xlsx',sheets:[
    {name:'计算结果',rows:[result.columns,...result.rows]},
    {name:'计算口径',rows:[['文件',data.title],['数据指纹',data.fingerprint],...(result.spec.tagSeparator?[['标签统计',tagNote(result.spec.tagSeparator)]]:[]),['SQL',result.sql],['绑定参数',JSON.stringify(result.parameters)]]},
    source
  ]}
}
