import { profileDataset } from './data'
import type { Dataset } from './data'
import type { ConfirmedRoles } from './ai'
import { inspectQuality } from './preparation'
import type { ReferenceDoc } from './references'

// Dataset Profile RAG: compact, local-only summaries of THIS table's field
// names, type candidates and aggregate counts. Privacy boundary matches
// datasetContext defaults: never include raw samples, category values,
// min/max numbers, concrete date values or warning.detail prose. Only counts
// (missing / nonempty / numeric / duplicate rows / outlier candidates) and
// field names + labels + roles travel, and only when a card is retrieved.

const CONFIRMED_LABEL: Record<NonNullable<ConfirmedRoles[string]>, string> = {
  time: '时间维度',
  measure: '指标（度量）',
  category: '分类维度',
  binary: '二值结果',
  identifier: '标识字段',
  text: '文本说明',
}

const TYPE_LABEL: Record<string, string> = {
  数值: '数值类型候选',
  文本: '文本类型候选',
  时间候选: '时间类型候选',
}

function packLines(head: string, items: string[], tail: string, limit = 1140): string {
  const out = [head]
  let length = head.length + tail.length + 48
  let used = 0
  for (const item of items) {
    if (length + item.length + 1 > limit) break
    out.push(item)
    length += item.length + 1
    used++
  }
  if (used < items.length) out.push(`（单段长度所限，其余 ${items.length - used} 个字段未逐条展开，字段总数 ${items.length} 个。）`)
  out.push(tail)
  return out.join('\n')
}

function makeDoc(id: string, name: string, body: string, keywords: string[]): ReferenceDoc {
  return { id, name, source: 'dataset', chunks: [{ text: body }], chars: body.length, keywords }
}

export function buildDatasetReferenceDocs(dataset: Dataset, confirmedRoles: ConfirmedRoles = {}, labels: Record<string, string> = {}): ReferenceDoc[] {
  const profiles = profileDataset(dataset)
  const quality = inspectQuality(dataset)
  const qualityByField = new Map(quality.fields.map(f => [f.field, f]))
  const rowCount = dataset.rows.length
  const fieldCount = dataset.headers.length
  const totalCells = rowCount * fieldCount
  const missingCells = profiles.reduce((sum, p) => sum + p.missing, 0)
  const displayName = (key: string) => {
    const label = labels[key]
    return label && label !== key ? `${label}（${key}）` : key
  }
  const roleText = (key: string) => {
    const confirmed = confirmedRoles[key]
    return confirmed ? `已确认角色：${CONFIRMED_LABEL[confirmed]}` : '角色尚未经用户确认'
  }
  const boundary = '口径边界：以上是本地体检计数摘要，仅供口径核对与提问参考，不能替代 SQL 计算结果，也不是最终结论数字。'
  const card = (id: string, name: string, body: string, keywords: string[]) => makeDoc(id, name, body, keywords)

  // 1. Missingness & completeness card.
  const missingFields = profiles.filter(p => p.missing > 0).sort((a, b) => b.missing - a.missing || a.key.localeCompare(b.key))
  const completeFields = profiles.filter(p => p.missing === 0).map(p => displayName(p.key))
  const missingItems = missingFields.map(p => `字段 ${displayName(p.key)}：缺失 ${p.missing} 个、非空 ${p.nonempty} 个、可解析数值 ${p.numeric} 个（${TYPE_LABEL[p.kind] ?? p.kind}；${roleText(p.key)}）。`)
  if (completeFields.length) missingItems.push(`无缺失字段（缺失 0 个，共 ${completeFields.length} 列）：${completeFields.join('、')}。`)
  const qualityBody = packLines(
    `本表共 ${rowCount} 行、${fieldCount} 列，总单元格 ${totalCells} 个；缺失单元格合计 ${missingCells} 个（空字符串或空值计为缺失）。有缺失的字段 ${missingFields.length} 列，完全无缺失的字段 ${completeFields.length} 列。`,
    missingItems,
    boundary + '缺失值在均值、求和与占比分母中的处理需按具体指标口径确认，不能把空值默认当成 0。',
  )

  // 2. Field type & measure candidate card.
  const roleItems = profiles.map(p => {
    const q = qualityByField.get(p.key)
    const uniqueText = q ? `、不同取值 ${q.unique} 个` : ''
    return `字段 ${displayName(p.key)}：${TYPE_LABEL[p.kind] ?? p.kind}，非空 ${p.nonempty}、缺失 ${p.missing}、可解析数值 ${p.numeric}${uniqueText}；${roleText(p.key)}。`
  })
  const roleBody = packLines(
    `本表字段类型与角色候选清单（${fieldCount} 列，行数 ${rowCount}）。typeCandidate 只是本地解析类型候选，不等于业务含义确认；confirmedRole 只在用户明确纠正并确认后出现。`,
    roleItems,
    boundary + 'sum/average/median 等只用于可解析为数值且业务上可加总的指标；count 是记录条数，不自动等于人数或订单数；distinct 是非空原值去重数。',
  )

  // 3. Time fields & granularity card (no raw dates, no min/max date strings).
  const timeProfiles = profiles.filter(p => p.kind === '时间候选' || confirmedRoles[p.key] === 'time')
  const timeItems = timeProfiles.map(p =>
    `时间相关字段 ${displayName(p.key)}：非空 ${p.nonempty}、缺失 ${p.missing}、可解析数值 ${p.numeric}（${TYPE_LABEL[p.kind] ?? p.kind}；${roleText(p.key)}）。`,
  )
  const timeBody = packLines(
    timeProfiles.length
      ? `本表识别到 ${timeProfiles.length} 个时间候选字段（行数 ${rowCount}）。按最小隐私原则，本卡只写时间字段名与非空/缺失计数，不写具体日期原值、起止日期或时间跨度数值。`
      : `本表未从解析类型中识别到时间候选字段（行数 ${rowCount}）。如果某列文本实为日期，请用户确认其角色与格式后再做时间分桶。`,
    timeItems,
    boundary + '粒度与完整性核对项：按月或按年汇总前需确认一行代表的时间粒度；若问期末余额、库存、现金等时点存量，不能跨期相加，应按期间分组展示；若算日均或月总量，需注意首末月是否完整及当月日历天数。',
  )

  // 4. Duplicate & outlier risk card (counts only).
  const outlierFields = quality.fields.filter(f => f.outliers > 0).sort((a, b) => b.outliers - a.outliers || a.field.localeCompare(b.field))
  const riskItems = outlierFields.map(f => {
    const p = profiles.find(item => item.key === f.field)
    const name = p ? displayName(p.key) : f.field
    return `字段 ${name}：四分位距规则筛出极端值候选 ${f.outliers} 个（可解析数值共 ${f.numeric} 个${p ? `、缺失 ${p.missing} 个` : ''}）。`
  })
  if (!outlierFields.length) riskItems.push('按四分位距 1.5 倍规则初筛，数值列中未发现极端值候选（这不代表数据完全没有业务异常，也不排除未做数值解析的文本格式问题）。')
  const riskBody = packLines(
    `本表重复与异常风险摘要：按全部 ${fieldCount} 列原值逐行比对，完全重复行 ${quality.duplicateRows} 行（行数 ${rowCount}）；数值极端值候选按 1.5 倍四分位距规则本地初筛。`,
    riskItems,
    boundary + '完全重复行可能是重复录入，也可能是业务允许的多次同值记录，系统不会自动删行；极端值候选不等于错误值，是否剔除或保留必须说明口径并保持透明。',
  )

  return [
    card('dataset-completeness', '本表缺失与完整度档案', qualityBody, ['本表缺失', '哪些列有空值', '完整度', '空值数量', '漏填', '没填', '缺失多少', '空值占比', '补零']),
    card('dataset-roles', '本表字段类型与指标候选档案', roleBody, ['字段类型', '字段角色', '指标候选', '哪些列能求和', '可求和', '数值字段', '分类维度', '记录数还是人数', '去重人数']),
    card('dataset-time', '本表时间字段与粒度档案', timeBody, ['本表时间字段', '日期列', '按月汇总', '按年汇总', '时间粒度', '月度趋势', '年度趋势', '跨期余额', '时点指标']),
    card('dataset-risk', '本表重复与异常风险档案', riskBody, ['本表重复', '完全重复行', '重复记录数', '重复数据', '本表异常值', '极端值候选', '离群点', '脏数据', '主键重复']),
  ].map(doc => ({ ...doc, fields: [...dataset.headers] }))
}
