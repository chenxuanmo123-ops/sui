import type { Analysis, Dataset, Point } from './data'
import { numberValue } from './data'

export type Month = { label: string; days: number; total: number; daily: number; median: number; ids: number[] }
export type Pair = [Month, Month]
export type Audit = {
  months: Month[]
  skipped: {label: string; reason: string}[]
  reversed: Pair[]
  medianReversed: Pair[]
}

// The denominator is calendar days, never a count of rows with missing dates.
function inspect(point: Point, result: Analysis, dataset: Dataset): Month | string {
  const { label, rowIds, scopeRowIds, value } = point
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(label)) return '月份格式不明确'
  const days = new Date(Date.UTC(+label.slice(0,4), +label.slice(5), 0)).getUTCDate()
  const scope = new Set(scopeRowIds ?? rowIds)
  if (scope.size !== rowIds.length || rowIds.some(id => !scope.has(id))) return '部分记录没有有效数值'
  const seen = new Set<number>()
  const values: number[] = []
  let sum = 0
  for (const id of rowIds) {
    const row = dataset.rows[id - 2]
    const date = row?.[result.mapping.x]?.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/)
    if (!date || date[1] + '-' + date[2].padStart(2,'0') !== label || +date[3] < 1 || +date[3] > days) return '无法核对到具体日期'
    if (seen.has(+date[3])) return '同一天有多条记录'
    seen.add(+date[3])
    const n = numberValue(row[result.mapping.metric])
    if (!Number.isFinite(n)) return '有无效数值'
    values.push(n)
    sum += n
  }
  if (seen.size !== days) return '仅覆盖 ' + seen.size + '/' + days + ' 天'
  if (!Number.isFinite(value) || !Number.isFinite(sum) || direction(sum, value)) return '合计与来源不一致'
  values.sort((a,b) => a-b)
  const mid = Math.floor(days/2)
  const median = days%2 ? values[mid] : values[mid-1]/2 + values[mid]/2
  return { label, days, median, total: value, daily: value / days, ids: rowIds }
}

export function direction(a: number, b: number) {
  return Math.abs(a-b) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-12 ? 0 : Math.sign(b-a)
}

export function reversed([a,b]: Pair) {
  return direction(a.total,b.total) * direction(a.daily,b.daily) < 0
}

export function medianReversed([a,b]: Pair) {
  return direction(a.daily,b.daily) * direction(a.median,b.median) < 0
}

export function wantsMedian(audit: Audit | null, text: string) {
  if (/中位数|中位值|典型一天|median/i.test(text)) return true
  if (/总量|合计|总额/.test(text) && /日均|每天平均/.test(text)) return false
  return !!audit && !audit.reversed.length && audit.medianReversed.length > 0
}

export function auditMonths(result: Analysis, dataset: Dataset): Audit | null {
  const m = result.mapping
  if (result.datasetHash !== dataset.fingerprint || m.timeBucket !== 'month' ||
      m.aggregate !== 'sum' || m.rate || result.points.length < 2) return null
  const audit: Audit = {months: [], skipped: [], reversed: [], medianReversed: []}
  for (const p of result.points) {
    const item = inspect(p, result, dataset)
    if (typeof item === 'string') audit.skipped.push({label:p.label, reason:item})
    else audit.months.push(item)
  }
  audit.months.sort((a,b) => a.label.localeCompare(b.label))
  const index = (m: Month) => +m.label.slice(0,4)*12 + +m.label.slice(5)
  for (let i=1;i<audit.months.length;i++) {
    const pair: Pair = [audit.months[i-1], audit.months[i]]
    if (index(pair[1])-index(pair[0]) !== 1) continue
    if (reversed(pair)) audit.reversed.push(pair)
    if (medianReversed(pair)) audit.medianReversed.push(pair)
  }
  return audit
}

export function amount(n: number) {
  return n !== 0 && Math.abs(n) < .01 ? n.toExponential(3) : n.toLocaleString('zh-CN',{maximumFractionDigits:2})
}
export function change(a: number, b: number) {
  const sign = direction(a,b)
  if (!sign) return '持平'
  const pct = Math.abs((b-a)/a*100)
  const relative = a>0 && b>=0 && Number.isFinite(pct)
  return (sign>0 ? '增加 ' : '减少 ') + (relative ? amount(pct)+'%' : amount(Math.abs(b-a)))
}
