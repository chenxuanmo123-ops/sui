import { beforeAll, describe, expect, it } from 'vitest'
import initSqlJs from 'sql.js'
import type { Database, SqlJsStatic } from 'sql.js'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseCSV } from '../../src/data'
import type { Dataset } from '../../src/data'
import { createFollowUpScope } from '../../src/follow-up'
import { buildCheckup } from '../../src/checkup'
import { tagDefaults, tagDelimiter } from '../../src/tag-groups'
import { resultMetaRows, sourceRows } from '../../src/export-workbook'
import { exploreWorkbook } from '../../src/table-workbook'
import { installSQL, runAggregate, runExplore } from '../../src/analytics'

const raw = readFileSync(resolve('tests/fixtures/evaluation/platform/stackoverflow-data-analysis-2024-01.csv'), 'utf8')
const data: Dataset = {
  ...parseCSV(raw),
  title: 'Stack Overflow 真实 data-analysis 标签问题事件',
  sourceUrl: 'https://api.stackexchange.com/2.3/questions',
  loadedAt: '2026-10-17',
  fingerprint: 'stackoverflow-data-analysis-2024-01',
  isPublic: true,
}

let SQL: SqlJsStatic
beforeAll(async () => {
  SQL = await initSqlJs({ locateFile: file => resolve('node_modules/sql.js/dist', file) })
})

function use<T>(fn: (database: Database) => T): T {
  const database = new SQL.Database()
  installSQL(database, data)
  try {
    return fn(database)
  } finally {
    database.close()
  }
}

describe('Stack Overflow 平台事件评测集（固定查询，不代表用户偏好）', () => {
  it('筛选字段来源快照、规范化 CSV 和来源登记哈希一致', () => {
    const provenance = JSON.parse(readFileSync(resolve('tests/fixtures/evaluation/platform/provenance.json'), 'utf8'))
    const response = readFileSync(resolve('tests/fixtures/evaluation/platform/stackoverflow-api-selected-snapshot.json'))
    expect(createHash('sha256').update(raw, 'utf8').digest('hex')).toBe(provenance.fixtureSha256)
    expect(createHash('sha256').update(response).digest('hex')).toBe(provenance.sourceSnapshotSha256)
    expect(statSync(resolve('tests/fixtures/evaluation/platform/stackoverflow-api-selected-snapshot.json')).size).toBe(provenance.sourceSnapshotBytes)
    expect(response.toString('utf8')).not.toContain('owner')
    expect(provenance.rows).toBe(61)
    expect(provenance.sourceSnapshotDescription).toContain('not the complete API response')
    expect(provenance.retrievedOn).toMatch(/^2026-10-17$/)
  })

  it('保留固定问题 ID 集、事件日期和标签，逐日计数来自真实 SQL', () => use(database => {
    const orderedIds = data.rows.map(row => row.question_id).join(',')
    expect(createHash('sha256').update(orderedIds, 'utf8').digest('hex')).toBe('457afc79b38d000e8f422da8c41ebd6ca8032b2964881d099d8c37f716b021d2')
    expect(data.rows).toHaveLength(61)
    expect(data.rows.every(row => row.event_date >= '2024-01-01' && row.event_date <= '2024-01-31')).toBe(true)
    expect(data.rows.every(row => row.tags.includes('data-analysis'))).toBe(true)
    const counts = runAggregate(database, data, {
      x: 'event_date', metric: 'question_id', filter: '', value: '',
      from: '2024-01-01', to: '2024-01-31', unit: '', aggregate: 'count', timeBucket: 'none',
    }, '平台事件日计数', 10)
    expect(counts.points.map(point => [point.label, point.value])).toEqual([
      ['2024-01-01', 1], ['2024-01-02', 1], ['2024-01-03', 1], ['2024-01-05', 3],
      ['2024-01-06', 2], ['2024-01-07', 1], ['2024-01-08', 3], ['2024-01-09', 5],
      ['2024-01-10', 3], ['2024-01-11', 1], ['2024-01-12', 3], ['2024-01-15', 3],
      ['2024-01-16', 3], ['2024-01-17', 4], ['2024-01-18', 1], ['2024-01-20', 2],
      ['2024-01-21', 1], ['2024-01-22', 3], ['2024-01-23', 3], ['2024-01-24', 3],
      ['2024-01-25', 5], ['2024-01-26', 1], ['2024-01-27', 1], ['2024-01-28', 1],
      ['2024-01-29', 1], ['2024-01-30', 3], ['2024-01-31', 2],
    ])
  }))

  it('数据边界明确：事件记录不能推出平台用户总量或偏好', () => {
    const cases = JSON.parse(readFileSync(resolve('tests/evaluation/cases.json'), 'utf8'))
    const item = cases.cases.find((candidate: { id: string }) => candidate.id === 'stackoverflow-question-events')
    expect(item.negative_claims).toEqual(expect.arrayContaining([
      'the 61 questions represent all Stack Overflow users',
      'data-analysis tag counts measure platform-wide user preference',
    ]))
  })
})

describe('单标签与原始组合按不同口径计数', () => {
  const mapping = { x:'tags', metric:'question_id', filter:'', value:'', unit:'个问题', from:'', to:'',
    aggregate:'distinct' as const, timeBucket:'none' as const, tagSeparator:'|' }
  const spec = { ...mapping, kind:'bar' as const, bucket:'none' as const, sort:'desc' as const, y:'', limit:100 }
  it('61 个问题逐标签核对编号、原文行号、探索及工作簿，原始分组仍可选', () => use(db => {
    const card=buildCheckup(data).questions.find(q=>q.kind==='count')
    expect(card?.execution).toMatchObject({kind:'aggregate',mapping:{metric:'question_id',aggregate:'distinct',tagSeparator:'|'}})
    expect(tagDefaults(data,'tags')).toEqual({metric:'question_id',aggregate:'distinct',tagSeparator:'|'})
    expect(tagDelimiter(data,'title')).toBeUndefined()
    const result = runAggregate(db,data,mapping,'按标签统计问题数',1)
    const expected = new Map<string, number[]>()
    data.rows.forEach((row,i)=>{
      for (const tag of new Set(row.tags.split('|'))) expected.set(tag,[...expected.get(tag)??[],i+2])
    })
    expect(result.points).toHaveLength(68)
    expect(expected.size).toBe(68)
    expect([result.matched,result.usedRows,result.skipped]).toEqual([61,61,0])
    for(const point of result.points){
      expect(new Set(point.rowIds)).toEqual(new Set(expected.get(point.label)))
      expect(point.value).toBe(new Set(point.rowIds.map(id=>data.rows[id-2].question_id)).size)
    }
    const scope=createFollowUpScope(data,result,'powerbi')
    expect(new Set(scope.rowIds)).toEqual(new Set(expected.get('powerbi')))
    const child=runAggregate(db,data,mapping,'只看这个标签的共现问题',3,scope)
    expect(child.usedRows).toBe(24)
    expect(child.points.find(point=>point.label==='data-analysis')?.value).toBe(24)
    expect(child.points.every(p=>p.rowIds.every(id=>scope.rowIds.includes(id)))).toBe(true)
    const original=runAggregate(db,data,{...mapping,tagSeparator:undefined},'保留组合',2)
    expect(original.points).toHaveLength(48)
    const explored=runExplore(db,data,spec)
    expect(explored.rows).toHaveLength(68)
    expect(explored.rows.slice(0,4)).toEqual([['data-analysis',61],['powerbi',24],['powerbi-desktop',20],['dax',16]])
    expect([explored.total,explored.excluded]).toEqual([61,0])
    const excel=exploreWorkbook(data,explored)
    expect(JSON.stringify(excel.sheets[1])).toContain('不能相加')
    expect(JSON.stringify(resultMetaRows(result))).toContain('不能相加')
    expect(sourceRows(result).filter(row=>row[0]==='powerbi')).toHaveLength(24)
    expect(excel.sheets[2].rows).toHaveLength(sourceRows(result).length)
  }))
  it('先按原表筛选，再拆分标签，显示前三名不改变参与行数', () => use(db => {
    const filter={ filter:'is_answered',value:'false' }
    const n=data.rows.filter(r=>r.is_answered==='false').length
    const a=runAggregate(db,data,{...mapping,...filter,from:'powerbi',to:'powerbi'},'筛选后统计',3)
    const e=runExplore(db,data,{...spec,...filter,limit:3})
    expect(e.rows[0]).toEqual(['data-analysis',n])
    expect(e.total).toBe(n)
    expect(e.excluded).toBe(0)
    expect(e.truncated).toBe(true)
    expect(a.points).toHaveLength(1)
    expect(a.points[0].value).toBe(data.rows.filter(r=>r.is_answered==='false' && r.tags.split('|').includes('powerbi')).length)
    expect(a.parameters).toEqual(['false','|','powerbi','powerbi'])
  }))
  it('重复问题、同一行重复标签、空标签及带引号的标签均保留可核对的来源', () => {
    const row=data.rows[0]
    const rows=[row,{...row,tags:' powerbi |powerbi||dax|"dax"|'},{...row,tags:'  | '}]
    const d={...data,rows}
    const db=new SQL.Database()
    try {
      installSQL(db,d)
      const a=runAggregate(db,d,mapping,'按编号去重',4)
      expect(a.points.find(p=>p.label==='powerbi')).toMatchObject({value:1,rowIds:[2,3]})
      expect(a.points.find(p=>p.label==='"dax"')?.value).toBe(1)
      expect([a.matched,a.usedRows,a.skipped]).toEqual([2,2,1])
      const r=runExplore(db,d,{...spec,aggregate:'count'})
      expect(r.rows.find(p=>p[0]==='powerbi')).toEqual(['powerbi',2])
      expect(r.excluded).toBe(1)
    } finally { db.close() }
  })
})
