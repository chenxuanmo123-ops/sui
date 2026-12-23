import {expect,it} from 'vitest'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {parseCSV, type Dataset} from '../src/data'
import {SAMPLE_DATA_PATH,SAMPLE_DATA_SHA256,SAMPLE_SOURCE_URL,SAMPLE_TITLE} from '../src/sampleData'
import {inspectMetric,reconcile,summaryOf} from '../src/reconcile'
import {retrieveReferences} from '../src/references'

const data: Dataset = {
  ...parseCSV(readFileSync(resolve('public',SAMPLE_DATA_PATH),'utf8')),
  fingerprint:SAMPLE_DATA_SHA256,title:SAMPLE_TITLE,sourceUrl:SAMPLE_SOURCE_URL,isPublic:true,loadedAt:''
}

it('真实日表按日期重新排序后仍能核对',()=>{
  expect(reconcile(data,{...data,rows:[...data.rows].reverse()},'dteday','dteday','cnt','cnt').every(r=>r.status==='一致')).toBe(true)
})
it('保留重复键、单侧缺行及不同指标的两份原文',()=>{
  const short={...data,rows:data.rows.slice(0,20)}
  const pairs=reconcile(data,short,'dteday','dteday','cnt','casual')
  expect(pairs.filter(p=>p.status==='仅原表')).toHaveLength(711)
  expect(pairs[0]).toMatchObject({status:'数值不同',l:[{raw:'985',row:2}],r:[{raw:'331',row:2}]})
  expect(reconcile(data,short,'season','season','cnt','cnt')[0].status).toBe('重复键')
})
it('日期作为数值时保留原文，不按零值匹配',()=>{
  expect(reconcile(data,data,'instant','instant','cnt','dteday')[0].status).toBe('原文待核对')
  expect(inspectMetric(data,'dteday','','','').average).toBeNull()
})
it('复核峰值、分母与分层覆盖',()=>{
  const r=inspectMetric(data,'cnt','workingday','season','holiday')
  expect(r.n).toBe(731)
  expect(r.peak?.value).toBe(8714)
  expect(r.without).toBeLessThan(r.average!)
  expect(r.badBase).toBe(data.rows.filter(row=>row.holiday==='0').length)
  expect(r.comparisons).toHaveLength(4)
  expect(r.complete).toBe(true)
  expect(inspectMetric(data,'cnt','workingday','dteday','').complete).toBe(false)
})
it('中英同义表达能召回上传片段，领域门槛保持有效',()=>{
  for(const [query,text] of [['中间值','median'],['极端值','outlier'],['每日平均','daily mean'],['分母','denominator'],['空值','missing values']]){
    const refs=retrieveReferences([{id:'file',name:'notes',source:'file',chunks:[{text}],chars:text.length}],query)
    expect(refs.some(r=>r.text===text)).toBe(true)
  }
})

it('截图仅覆盖前八天时不把其他日期算作数值错误',()=>{
  const eight={...data,rows:data.rows.slice(0,8)}
  const same=reconcile(data,eight,'dteday','dteday','cnt','cnt')
  expect(summaryOf(same)).toMatchObject({same:8,onlyLeft:723,different:0,uncertain:0})
  expect(same[0].delta).toBe(0)
  expect(same[8].delta).toBeNull()
  const changed=reconcile(eight,data,'dteday','dteday','cnt','casual')
  expect(summaryOf(changed)).toMatchObject({same:0,onlyRight:723,different:8,uncertain:0})
  expect(changed[0].delta).toBe(-654)
})
