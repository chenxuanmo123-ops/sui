import {beforeAll,describe,expect,it} from 'vitest'
import initSqlJs from 'sql.js'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {installSQL,runAggregate} from '../src/analytics'
import {parseCSV} from '../src/data'
import type {Analysis,Dataset,Mapping} from '../src/data'
import {auditMonths,change,direction,wantsMedian} from '../src/monthly-audit'
import {evidenceFacts} from '../src/ai'
import type {Plan} from '../src/ai'
import {SAMPLE_DATA_PATH,SAMPLE_DATA_SHA256,SAMPLE_SOURCE_URL,SAMPLE_TITLE} from '../src/sampleData'

const data: Dataset = {
  ...parseCSV(readFileSync(resolve('public',SAMPLE_DATA_PATH),'utf8')),
  fingerprint:SAMPLE_DATA_SHA256,title:SAMPLE_TITLE,sourceUrl:SAMPLE_SOURCE_URL,isPublic:true,loadedAt:''
}
const mapping:Mapping={x:'dteday',metric:'cnt',aggregate:'sum',timeBucket:'month',unit:'次',from:'',to:'',filter:'',value:''}
let result:Analysis
beforeAll(async()=>{
  const SQL=await initSqlJs({locateFile:f=>resolve('node_modules/sql.js/dist',f)})
  const db=new SQL.Database()
  try {
    installSQL(db,data)
    result=runAggregate(db,data,mapping,'月租车量',1)
  } finally {db.close()}
})

describe('真实日记录的口径复核',()=>{
  it('按真实 SQLite 分组定位相邻月份，支持闰年',()=>{
    const audit=auditMonths(result,data)!
    expect(audit.months).toHaveLength(24)
    expect(audit.months.find(m=>m.label==='2012-02')?.days).toBe(29)
    const [a,b]=audit.reversed.find(([m])=>m.label==='2012-06')!
    expect([a.total,b.total,a.days,b.days]).toEqual([202830,203607,30,31])
    expect(change(a.daily,b.daily)).toBe('减少 2.86%')
    expect(b.total-a.total).toBe(777)
  })
  it('逐日计算中位数，定位日均下降但中位数上升的完整相邻月份',()=>{
    const audit=auditMonths(result,data)!
    const [[a,b]]=audit.medianReversed
    expect(audit.medianReversed).toHaveLength(1)
    const onlyMedian=auditMonths({...result,points:result.points.filter(p=>p.label.startsWith('2011'))},data)!
    expect(wantsMedian(onlyMedian,'核验月度变化')).toBe(true)
    expect(wantsMedian(onlyMedian,'月总量和日均对照')).toBe(false)
    expect([a.label,b.label,a.median,b.median]).toEqual(['2011-07','2011-08',4541,4602])
    expect(b.daily-a.daily).toBeCloseTo(-150)
    expect(audit.months.find(m=>m.label==='2012-06')?.median).toBe(6988)
    expect(auditMonths({...result,points:result.points.filter(p=>p.label!=='2011-08')},data)?.medianReversed).toEqual([])
  })
  it('缺天、无效值与重复日期不生成日均，不改变原表',()=>{
    const first=result.points[0]
    const rows=[...data.rows]
    rows[0]={...rows[0],dteday:rows[1].dteday}
    expect(auditMonths(result,{...data,rows})?.skipped[0].reason).toContain('多条')
    const rowIds=first.rowIds.slice(1)
    for (const scopeRowIds of [first.scopeRowIds,rowIds]) {
      const points=[{...first,rowIds,scopeRowIds},...result.points.slice(1)]
      const audit=auditMonths({...result,points},data)!
      expect(audit.skipped.map(m=>m.label)).toEqual(['2011-01'])
    }
    expect(data.rows[0].dteday).toBe('2011-01-01')
  })
  it('跳月不做环比，其他聚合和不同快照不触发',()=>{
    const points=result.points.filter(p=>['2011-01','2012-07'].includes(p.label))
    expect(auditMonths({...result,points},data)?.reversed).toEqual([])
    expect(auditMonths({...result,datasetHash:'changed'},data)).toBeNull()
    expect(auditMonths({...result,mapping:{...mapping,aggregate:'average'}},data)).toBeNull()
  })
  it('避免浮点误判和无基数时虚构百分比',()=>{
    expect(direction(.1+.2,.3)).toBe(0)
    expect(change(0,7)).toBe('增加 7')
    expect(change(-10,-20)).toBe('减少 10')
    expect(change(5,5)).toBe('持平')
  })
  it('模型复核收到相互绑定的两个月，不发送原始行',()=>{
    const task={id:'rides',title:'月度骑行',mapping,chart:'line' as const,rationale:''}
    const plan:Plan={goal:'',scene:'',grain:'',fieldRoles:[],assumptions:[],questions:[],tasks:[task],limitations:[]}
    const ai={taskId:task.id,taskTitle:task.title,goal:'',model:'',plannedAt:''}
    const facts=evidenceFacts(plan,[{...result,ai}],data)
    expect(facts.find(f=>f.roles?.includes('最高'))?.label).toBe('2012-09')
    expect(facts.find(f=>f.roles?.includes('末项'))?.roles).not.toContain('最高')
    const checked=facts.filter(f=>f.text.includes('完整月核验'))
    expect(checked.map(f=>f.label)).toEqual(auditMonths(result,data)!.reversed[0].map(m=>m.label))
    expect(checked.every(f=>f.analysisId===result.id && f.text.includes(data.fingerprint))).toBe(true)
    expect(new Set(facts.map(f=>f.id)).size).toBe(facts.length)
    const medianFacts=evidenceFacts({...plan,goal:'比较日均与中位数'},[{...result,ai}],data).filter(f=>f.pairedWith)
    expect(medianFacts.map(f=>f.label)).toEqual(['2011-07','2011-08'])
    expect(medianFacts[0].pairedWith).toBe(medianFacts[1].id)
    expect(medianFacts[1].pairedWith).toBe(medianFacts[0].id)
    expect(medianFacts[1].text).toContain('每日中位数=4602')
    expect(JSON.stringify(medianFacts)).not.toContain('2011-08-01')
    expect(JSON.stringify(checked)).not.toContain('2012-06-01')
  })
})
