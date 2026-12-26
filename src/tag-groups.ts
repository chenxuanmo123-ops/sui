import type { Dataset, Mapping } from './data'

export const tagDelimiters = ['|', ',', '，', ';', '；', '、']

// Only suggest splitting fields named like tags. Never infer tags from
// punctuation in free text, prices or identifiers.
export function tagDelimiter(dataset: Dataset, field: string) {
  if (!/(?:^|[_\s-])tags?$|标签(?:列表|集合)?$/i.test(field)) return
  return tagDelimiters.find(delimiter => dataset.rows.some(row =>
    row[field]?.includes(delimiter) && row[field]!.split(delimiter).filter(part=>part.trim()).length > 1))
}

export function tagDefaults(dataset: Dataset, field: string) {
  const tagSeparator = tagDelimiter(dataset, field)
  if (!tagSeparator) return { tagSeparator: undefined }
  const id = dataset.headers.find(key => /^(?:question[_ -]?id|问题(?:编号|id))$/i.test(key))
  return {
    tagSeparator, metric: id ?? field,
    aggregate: (id ? 'distinct' : 'count') as Mapping['aggregate'],
  }
}

export function tagNote(separator: string) {
  return '按“' + separator + '”拆分单个标签，同一行的重复标签只计一次。一条记录可属于多个标签，各组数量不能相加当作总数。'
}

// SQLite JSON quoting keeps quotes and backslashes inside labels intact.
// The delimiter is a bound parameter from a fixed set of punctuation marks.
// DISTINCT removes repeated tags within one row but retains every source id.
export function tagScope(separator: string, field: string, metric: string, where: string) {
  if (!tagDelimiters.includes(separator)) throw new Error('请选择可用的标签分隔符。')
  return "WITH filtered AS (SELECT _record, " + field + " AS raw_label, " + metric + " AS raw_value FROM data" + where +
    "), scoped AS (SELECT DISTINCT _record, raw_label, raw_value, NULLIF(TRIM(part.value, char(9,10,13,32,12288)), '') AS label " +
    "FROM filtered JOIN json_each('[' || REPLACE(json_quote(COALESCE(raw_label,'')), ?, '\",\"') || ']') AS part)"
}
