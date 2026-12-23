import { numberValue, type Dataset } from './data'

type Item = { raw:string|null; row:number }
function indexRows(data:Dataset, key:string, metric:string){
  const index = new Map<string,Item[]>()
  data.rows.forEach((row,i)=>{
    const value=row[key]??''
    const entries=index.get(value)??[]
    entries.push({raw:row[metric],row:data.sourceRecords?.[i]??i+2})
    index.set(value,entries)
  })
  return index
}

export function reconcile(left:Dataset,right:Dataset,x:string,y:string,a:string,b:string){
  const first=indexRows(left,x,a), second=indexRows(right,y,b)
  return Array.from(new Set([...second.keys(),...first.keys()]),key=>{
    const l=first.get(key)??[], r=second.get(key)??[]
    const lv=numberValue(l[0]?.raw), rv=numberValue(r[0]?.raw)
    const status=!key.trim()?'键为空':l.length>1||r.length>1?'重复键':!l.length?'仅核对表':!r.length?'仅原表':
      !Number.isFinite(lv)||!Number.isFinite(rv)?'原文待核对':
      lv===rv?'一致':'数值不同'
    const delta=status==='一致'||status==='数值不同'?rv-lv:null
    return {key,l,r,status,delta}
  })
}

export function summaryOf(pairs:ReturnType<typeof reconcile>){
  const count = new Map<string,number>()
  for(const item of pairs) count.set(item.status,(count.get(item.status)??0)+1)
  const same=count.get('一致')??0
  const onlyLeft=count.get('仅原表')??0
  const onlyRight=count.get('仅核对表')??0
  const different=count.get('数值不同')??0
  return {count,same,onlyLeft,onlyRight,different,uncertain:pairs.length-same-onlyLeft-onlyRight-different}
}

type Group = {sum:number; n:number}
function add(groups:Map<string,Group>,key:string,v:number){
  const g=groups.get(key)??{sum:0,n:0}
  g.sum+=v
  g.n++
  groups.set(key,g)
}
const mean=(group:Group)=>group.sum/group.n

export function inspectMetric(data:Dataset,metric:string,group:string,layer:string,base:string){
  const groups=new Map<string,Group>()
  const strata=new Map<string,Map<string,Group>>()
  const values:number[]=[]
  let total=0, excluded=0, blanks=0, ungrouped=0, unlayered=0, badBase=0, validSum=0, baseSum=0
  let peak:{value:number;row:number}|undefined
  data.rows.forEach((row,i)=>{
    const v=numberValue(row[metric]), denom=numberValue(row[base])
    if(base&&(!Number.isFinite(denom)||denom<=0)) badBase++
    if(!Number.isFinite(v)){
      if(!row[metric]?.trim()) blanks++
      else excluded++
      return
    }
    if(base&&Number.isFinite(denom)&&denom>0){validSum+=v; baseSum+=denom}
    values.push(v)
    total+=v
    if(!peak||v>peak.value)peak={value:v,row:data.sourceRecords?.[i]??i+2}
    if(!group)return
    const name=row[group]
    if(!name?.trim()){ungrouped++;return}
    add(groups,name,v)
    if(!layer)return
    const split=row[layer]
    if(!split?.trim()){unlayered++;return}
    const subset=strata.get(split)??new Map<string,Group>()
    add(subset,name,v)
    strata.set(split,subset)
  })
  const n=values.length
  values.sort((a,b)=>a-b)
  const median=n?(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2:null
  const bySize=Array.from(groups).sort((a,b)=>b[1].n-a[1].n)
  const [first,second]=bySize
  const comparisons=first&&second&&layer?Array.from(strata,([label,items])=>{
    const a=items.get(first[0]),b=items.get(second[0])
    return {label,a,b,delta:a&&b?mean(a)-mean(b):null}
  }):[]
  const delta=first&&second?mean(first[1])-mean(second[1]):null
  const complete=!unlayered&&comparisons.length>=2&&comparisons.every(c=>c.delta!==null)
  const reversal=complete&&delta!==null&&comparisons.every(c=>Math.sign(c.delta!)*Math.sign(delta)===-1)
  return {n,blanks,excluded,median,average:n?total/n:null,peak,without:n>1&&peak?(total-peak.value)/(n-1):null,
    badBase,ratio:baseSum?validSum/baseSum:null,ungrouped,bySize,comparisons,delta,complete,reversal,
    small:bySize.filter(([,g])=>g.n<5).length}
}
