import { openPDF } from './importers'
import { KNOWLEDGE_BASE } from './knowledge'

// Reference material is retrieved locally in the browser. Only the excerpts
// listed in `retrieveReferences` are sent with a model request, never a whole
// uploaded document. The built-in notes are original method reminders, not
// data, and never contribute a statistic.
export type ReferenceSource = 'file' | 'method' | 'dataset'
export type ReferenceChunk = { page?: number; text: string }
export type ReferenceDoc = { id: string; name: string; source: ReferenceSource; chunks: ReferenceChunk[]; chars: number; keywords?: string[]; fields?: string[] }
// Only fields the server accepts are kept in an excerpt. The BM25 score is an
// internal ranking detail; sending it made /api/ai/plan reject every request
// that carried a retrieved reference.
export type ReferenceExcerpt = { id: string; title: string; source: ReferenceSource; page?: number; text: string }

export const REFERENCE_LIMITS = {
  files: 5,
  fileBytes: 2 * 1024 * 1024,
  chars: 300_000,
  chunks: 120,
  chunk: 700,
  overlap: 100,
  retrieved: 4,
  sentChars: 6000,
} as const

// The assistant's own knowledge base lives in knowledge.ts. Retrieval is the
// same hybrid ranking used for uploaded files; only matched excerpts travel.
const domainTerms = new Map<ReferenceDoc, string[]>()
const methodDocs: ReferenceDoc[] = KNOWLEDGE_BASE.entries.map((note, index) => {
  const chunks = chunkText(note.body, 500, 0)
  const doc = { id: 'knowledge-' + note.key + '-' + index, name: note.title, source: 'method' as const, chunks: chunks.map(text => ({ text })), chars: note.body.length, ...(note.keywords ? { keywords: note.keywords } : {}) }
  if (note.domainTerms) domainTerms.set(doc, note.domainTerms)
  return doc
})


const STOP = new Set(['数据', '分析', '如何', '什么', '怎么', '是否', '可以', '一个', '这个', '哪些', '有多', '多少', '地方', '当成', '能当', '成零', '的地', '的是', '的影', '问题', '情况', '一起', '在一', '看看', '哪个', '一下', '出来', '帮我', '分别', 'the', 'and', 'for', 'with', 'that', 'this', 'are', 'was', 'from'])

export function chunkText(input: string, max: number = REFERENCE_LIMITS.chunk, overlap: number = REFERENCE_LIMITS.overlap): string[] {
  const text = input.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  if (!text) return []
  if (text.length <= max) return [text]
  const chunks: string[] = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(text.length, start + max)
    if (end < text.length) {
      const window = text.slice(start, end)
      const cut = Math.max(window.lastIndexOf('。'), window.lastIndexOf('\n'), window.lastIndexOf('；'), window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '))
      if (cut >= Math.floor(max * 0.45)) end = start + cut + 1
    }
    const slice = text.slice(start, end).trim()
    if (slice) chunks.push(slice)
    if (end >= text.length) break
    start = Math.max(start + 1, end - overlap)
  }
  return chunks
}

export function referenceTokens(input: string): string[] {
  const text = input.normalize('NFKC').toLowerCase()
  const tokens: string[] = []
  for (const match of text.matchAll(/[a-z0-9]+/g)) {
    const token = match[0]
    if (token.length > 1 || /\d/.test(token)) tokens.push(token)
  }
  for (const match of text.matchAll(/[㐀-鿿]+/g)) {
    const run = match[0]
    if (run.length === 1) tokens.push(run)
    else for (let i = 0; i < run.length - 1; i++) tokens.push(run.slice(i, i + 2))
  }
  return tokens
}

// Domain phrases indexed as whole terms alongside character bigrams, so
// multi-character terms like 求和 / 中位数 / 环比 do not depend on two adjacent
// characters happening to align with the user's phrasing.
const DOMAIN_PHRASES = [
  '求和', '总和', '合计', '汇总', '总量', '加总', '累计', '均值', '平均', '平均值', '中位数', '分位数', '去重',
  '缺失', '空值', '缺失值', '补零', '零值', '完整度', '重复行', '重复记录', '主键', '粒度', '行粒度',
  '日均', '月总量', '自然月', '月份', '闰年', '二月', '天数', '日历天数', '周期', '环比', '同比', '趋势', '走势',
  '占比', '比例', '比率', '分母', '分子', '百分点', '百分比', '转化率', '份额', '倍数',
  '余额', '期末', '库存', '时点', '流量', '存量', '现金', '快照', '跨年', '跨期',
  '异常值', '极端值', '离群', '长尾', '偏态', '小样本', '样本量', '样本', '代表性', '辛普森',
  '单位', '币种', '汇率', '万元', 'twh', 'kwh', '因果', '相关', '导致', '归因', '口径',
  '发电', '发电量', '装机', '装机容量', '电力', '可再生能源', '太阳能', '风能', '能源', '石油', '消费',
  '营收', '营业收入', '收入', '利润', '订单', '退款', '对账', '核对', '连接', '关联', 'join', 'joins', '汇总行', '合计行',
  '截图', '转录', '千分位', '小数点', '负数', '精度', '四舍五入', '并列', '标签', '映射', '别名',
  'chart', 'revenue', 'electricity', 'renewables_electricity', 'period_label', 'filing_fy', 'median', 'count',
]

// Synonym groups bridge different wording for the same statistical concept.
// Literal query terms carry weight 1; expanded group members carry weight 0.45
// so paraphrases help recall without drowning exact wording.
const SYNONYM_GROUPS: string[][] = [
  ['求和', '总和', '合计', '加总', '加起来', '加在一起', '一共', '总共', '总量', '汇总', 'sum'],
  ['整体怎么样', '整体表现', '表现如何', '整体情况', '表现怎么样'],
  ['均值', '平均', '平均值', '平均水平', '平均数', '日均', '每日平均', '平均每天', 'daily mean', 'daily average', 'average', 'mean'],
  ['中位数', '中间值', '典型水平', 'median', 'p50', '第50百分位'],
  ['空值', '缺失', '缺失值', '空着', '空的', '有空', '未填', '没填', '漏填', '空白', '补零', '当成零', '当成0', '按0算', '按0条', 'missing value', 'missing values', 'missing', 'null'],
  ['占比', '比例', '比率', '比重', '份额', '饼图'],
  ['转化率', '转化比例', 'conversion rate'],
  ['去重', '独立用户', '去重人数', '人数', '唯一值', '非空去重'],
  ['余额', '期末', '时点', '库存', '快照', '年末现金', '期末数', '存量'],
  ['趋势', '走势', '变化趋势', '整体走势', '上升', '下降'],
  ['环比', '比上月', '相邻月份', '上期', 'month over month'],
  ['同比', '去年同期', '比上年', 'year over year'],
  ['异常值', '极端值', '离群', '离群点', '极值', '偏态', '长尾', 'outlier', 'outliers'],
  ['重复', '重复记录', '重复行', '主键重复'],
  ['单位', '币种', '汇率', '换算', '量级'],
  ['因果', '导致', '引起', '归因', '为什么下降', '是不是因为'],
  ['小样本', '样本太少', '只有几条', '样本量小', '每组多少条', '样本数少'],
  ['装机容量', '装机', '规模'],
  ['营业收入', '营收', '收入', '销售收入', 'revenue'],
  ['汇总行', '合计行', '总计行', '小计'],
  ['排名', '名次', '第几', '最火', '最高', '最低'],
  ['分母', '基数', '除数', 'denominator'],
  ['辛普森', '辛普森悖论', '分层反转', 'simpson'],
  ['租车量', '骑行量', '租赁次数', 'bike rentals', 'cnt'],
]

// Match a group form against the whitespace-stripped query. ASCII forms must
// not match inside a longer English word (e.g. "mean" inside "meaning").
function hasGroupForm(form: string, compactQuery: string): boolean {
  const f = form.normalize('NFKC').toLowerCase().trim()
  const c = f.replace(/\s+/g, '')
  if (/^[a-z0-9 ]+$/.test(f)) return new RegExp(`(?<![a-z0-9])${c}(?![a-z0-9])`).test(compactQuery)
  return compactQuery.includes(c)
}

function phraseTokens(text: string): string[] {
  const lower = text.normalize('NFKC').toLowerCase()
  const found: string[] = []
  for (const phrase of DOMAIN_PHRASES) if (lower.includes(phrase)) found.push(phrase)
  return found
}

function indexTokens(text: string): string[] {
  return [...referenceTokens(text), ...phraseTokens(text)]
}

export function conceptSimilarity(a:number[],b:number[]){
  const norm=Math.hypot(...a)*Math.hypot(...b)
  return norm ? a.reduce((s,n,i)=>s+n*b[i],0)/norm : 0
}

export function embeddingTexts(files:ReferenceDoc[]){
  return [...methodDocs,...files].flatMap(doc=>doc.chunks.map(chunk=>doc.name+'\n'+chunk.text))
}

export function retrieveReferences(files: ReferenceDoc[], query: string, limit = REFERENCE_LIMITS.retrieved, similarities?:number[]): ReferenceExcerpt[] {
  const normalized = query.normalize('NFKC').toLowerCase()
  const compactQuery = normalized.replace(/\s+/g, '')
  const literal = [...new Set(referenceTokens(query).filter(token => !STOP.has(token)))]
  const literalPhrases = phraseTokens(query).filter(token => !STOP.has(token))
  const literalAll = [...new Set([...literal, ...literalPhrases])]
  if (!literalAll.length) return []

  // Query weights: literal bigram/word tokens at 1, whole domain phrases at 1.25,
  // synonym-group expansions at 0.45.
  const queryWeights = new Map<string, number>()
  for (const term of literal) queryWeights.set(term, 1)
  for (const term of literalPhrases) queryWeights.set(term, 1.25)
  let matchedGroups = 0
  const expansionForms = new Set<string>()
  for (const group of SYNONYM_GROUPS) {
    if (!group.some(form => hasGroupForm(form, compactQuery))) continue
    matchedGroups++
    for (const form of group) {
      if (hasGroupForm(form, compactQuery)) continue
      expansionForms.add(form.normalize('NFKC').toLowerCase().trim())
      for (const token of indexTokens(form)) {
        if (STOP.has(token)) continue
        if (!queryWeights.has(token)) queryWeights.set(token, 0.45)
      }
    }
  }
  const exactForms = [...expansionForms].filter(form => {
    const c = form.replace(/\s+/g, '')
    return /^[a-z0-9 ]+$/.test(form) ? c.length >= 3 : c.length >= 2
  })

  // Dataset profile cards answer questions about THIS table (its headers,
  // missing counts, duplicate rows). On pure method questions ("can nulls be
  // zero", "28-day February") they should not crowd out method rules.
  const tableCues = ['本表', '这张表', '这份表', '当前表', '此表', '表里', '表内', '表中', '哪些列', '哪几列', '哪些字段', '哪几个字段', '各列', '缺了多少', '缺失多少', '空值多少', '重复多少', '多少重复']
  const hasTableDocs = files.some(doc => doc.source === 'dataset')
  const tableCueHit = tableCues.some(cue => compactQuery.includes(cue))
  const tableHeaders = hasTableDocs ? [...new Set(files.filter(doc => doc.source === 'dataset').flatMap(doc => doc.fields ?? []))] : []
  const headerHit = tableHeaders.some(header => {
    const h = header.normalize('NFKC').toLowerCase().trim()
    if (h.length < 2) return false
    if (/^[\x00-\x7f]+$/.test(h)) return new RegExp(`(?<![a-z0-9_])${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9_])`).test(compactQuery)
    return compactQuery.includes(h)
  })
  const tableDirected = tableCueHit || headerHit

  // Keep the full document list in the exact same order as embeddingTexts so
  // similarity indices always align 1:1 with worker-computed BGE scores. Domain
  // gating sets a per-entry flag used later during candidate selection.
  const docs = [...methodDocs, ...files]
  const entries = docs.flatMap(doc => {
    const cues = domainTerms.get(doc)
    const domainMatch = !cues || cues.some(cue => normalized.includes(cue.toLowerCase()))
    const titleTokens = indexTokens(doc.name)
    const keywordsLower = (doc.keywords ?? []).map(kw => kw.normalize('NFKC').toLowerCase())
    const keywordTokens = indexTokens(keywordsLower.join(' '))
    const titleSet = new Set(titleTokens)
    return doc.chunks.map((chunk, chunkIndex) => {
      const freq = new Map<string, number>()
      const add = (token: string, w: number) => freq.set(token, (freq.get(token) ?? 0) + w)
      for (const token of indexTokens(chunk.text)) add(token, 1)
      for (const token of titleTokens) add(token, 2.0)
      for (const token of keywordTokens) add(token, 1.35)
      const textLower = chunk.text.normalize('NFKC').toLowerCase()
      return { doc, chunk, chunkIndex, freq, keywordsLower, titleSet, domainMatch, textLower, length: [...freq.values()].reduce((s, n) => s + n, 0) }
    })
  })
  if (!entries.length) return []

  const lengths = entries.map(entry => entry.length)
  const average = lengths.reduce((sum, value) => sum + value, 0) / lengths.length || 1
  const qTerms = [...queryWeights.keys()]
  const documentFrequency = new Map<string, number>()
  for (const term of qTerms) {
    documentFrequency.set(term, entries.reduce((n, entry) => n + ((entry.freq.get(term) ?? 0) > 0 ? 1 : 0), 0))
  }

  const k1 = 1.2, b = 0.75
  let totalQWeight = 0
  for (const w of queryWeights.values()) totalQWeight += w

  const scored = entries.map((entry, index) => {
    const wholeKeywordHits = entry.keywordsLower.filter(kw => {
      const c = kw.replace(/\s+/g, '')
      return c.length >= 2 && compactQuery.includes(c)
    }).length
    const titleHits = [...entry.titleSet].filter(term => queryWeights.has(term) && queryWeights.get(term)! >= 1).length
    // Non-overlapping query spans actually matched inside this document, so a
    // single shared trigram like 好看的 (bigrams 好看 + 看的) is one span, while
    // separate terms like 退款 and 分母 are two independent evidence points.
    const spans: [number, number][] = []
    for (const term of literalAll) {
      if ((entry.freq.get(term) ?? 0) <= 0) continue
      let pos = compactQuery.indexOf(term)
      while (pos !== -1) {
        spans.push([pos, pos + term.length])
        pos = compactQuery.indexOf(term, pos + 1)
      }
    }
    spans.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const merged: [number, number][] = []
    for (const sp of spans) {
      const last = merged[merged.length - 1]
      if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1])
      else merged.push([sp[0], sp[1]])
    }
    const distinctSpans = merged.length
    const substantialSpan = merged.some(([s, e]) => e - s >= 4)
    let raw = 0, matchedQ = 0, matchedLiteral = 0, strongExpansionHits = 0
    for (const [term, qw] of queryWeights) {
      const tf = entry.freq.get(term) ?? 0
      if (!tf) continue
      matchedQ += qw
      if (qw >= 1) matchedLiteral++
      else if (/^[a-z0-9]{3,}$/.test(term) || /^[㐀-鿿]{3,}$/.test(term)) strongExpansionHits++
      const df = documentFrequency.get(term) ?? 0
      const idf = Math.log(1 + (entries.length - df + 0.5) / (df + 0.5))
      raw += qw * idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * lengths[index] / average))
    }
    const coverage = totalQWeight ? matchedQ / totalQWeight : 0
    const trimmedText = entry.textLower.trim()
    // The strong exact-form bonus is for glossary-like short entries (e.g. a
    // term card saying just "outlier" or "median = 中位数"), not a passing
    // mention buried inside a long paragraph.
    const exactFormHits = exactForms.filter(form => {
      if (!trimmedText.includes(form)) return false
      const compactLen = form.replace(/\s+/g, '').length
      return trimmedText.length <= Math.max(compactLen * 2 + 8, 32)
    }).length
    let lexScore = raw * (0.65 + 0.5 * coverage) + Math.min(titleHits, 3) * 0.55 + Math.min(wholeKeywordHits, 4) * 1.6 + Math.min(exactFormHits, 2) * 5
    if (query.trim().length >= 2 && entry.chunk.text.toLowerCase().includes(normalized.trim())) lexScore += 1.4
    // User-provided references take priority over generic method reminders once
    // they clear the relevance gate.
    const sourceBoost = entry.doc.source === 'file' ? 1.35 : entry.doc.source === 'dataset' ? (tableDirected ? 1.12 : 0.75) : 1
    lexScore *= sourceBoost

    // A whole-word cross-language / synonym bridge (e.g. 中间值 -> median,
    // 分母 -> denominator) is a real concept match even when the query shares
    // zero Chinese bigrams with a short English excerpt. Require it to come from
    // a synonym group matched in the query so stray common English words do not
    // bypass the gate on their own.
    const synonymBridge = matchedGroups >= 1 && strongExpansionHits >= 1 && wholeKeywordHits === 0
    const weakLexical = matchedLiteral <= 1 && wholeKeywordHits === 0 && titleHits === 0 && !synonymBridge
    if (weakLexical) lexScore *= 0.35
    const multiSpan = distinctSpans >= 2 || (substantialSpan && matchedLiteral >= 2)
    // Uploaded files and dataset profile cards are larger/structured docs: admit
    // genuine multi-term matches at a lower BM25 floor so user material is not
    // crowded out by generic method notes.
    const lexicalPass = entry.doc.source === 'method'
      ? ((lexScore >= 2.4 && multiSpan) || (wholeKeywordHits >= 1 && lexScore >= 2.2) || (lexScore >= 3.4 && matchedGroups >= 1) || (synonymBridge && lexScore >= 2.2))
      : ((lexScore >= 1.5 && multiSpan) || (wholeKeywordHits >= 1 && lexScore >= 1.8) || (synonymBridge && lexScore >= 1.5))
    return { ...entry, index, lexScore, lexicalPass }
  })

  const lexSorted = scored.filter(entry => entry.lexicalPass && entry.domainMatch).sort((a, b) => b.lexScore - a.lexScore || a.index - b.index)

  const cosines = similarities?.length === entries.length ? similarities : undefined
  const useVector = cosines && cosines.some(n => Number.isFinite(n) && n > 0)
  let ordered: typeof scored
  if (!useVector || !cosines) {
    ordered = lexSorted
  } else {
    // Reciprocal Rank Fusion (RRF) combines lexical and BGE vector ranks on a
    // common rank scale instead of adding raw BM25 points to cosine values.
    // Vector-only candidates must clear a stronger floor so moderate semantic
    // similarity never drags unrelated method notes into the top slots.
    const vecPool = scored.filter(entry => {
      if (!entry.domainMatch) return false
      const cosine = cosines[entry.index]
      if (!Number.isFinite(cosine)) return false
      // Lexically matched candidates may be re-ranked with moderate cosine;
      // candidates without lexical support must clear a high semantic floor.
      const floor = entry.lexicalPass ? (entry.doc.source === 'method' ? 0.42 : 0.50) : (entry.doc.source === 'method' ? 0.55 : 0.54)
      return cosine >= floor
    }).sort((a, b) => cosines[b.index] - cosines[a.index])
    if (!vecPool.length) {
      ordered = lexSorted
    } else {
      const lexRank = new Map<number, number>()
      lexSorted.forEach((entry, rank) => lexRank.set(entry.index, rank))
      const vecRank = new Map<number, number>()
      vecPool.forEach((entry, rank) => vecRank.set(entry.index, rank))
      const pool = new Set([...lexSorted.slice(0, limit * 4).map(e => e.index), ...vecPool.slice(0, limit).map(e => e.index)])
      const kRrf = 12
      ordered = scored.filter(entry => pool.has(entry.index)).map(entry => {
        const lr = lexRank.get(entry.index)
        const vr = vecRank.get(entry.index)
        // Lexical rank is the primary signal (weight 1); BGE vector rank refines
        // ties and adds high-confidence paraphrase matches.
        // Short curated method notes have dense overlapping vocabulary where
        // BGE cosine scores bunch together; keep lexical order primary there
        // (tiny vector tiebreak weight 0.1).
        // Dataset profile cards use uniform modest RRF weights (lexical 0.7,
        // vector 0.2) regardless of tableDirected: table-directed boost is already
        // applied once in lexScore, so repeating 1.12 here double-counted it and let
        // two metadata cards crowd domain rule cards out of the top slots. Vector
        // weight 0.2 keeps them supporting context rather than displacing rules.
        // Uploaded user files keep fuller lexical+vector RRF (1.35 / 0.55).
        const vecWeight = entry.doc.source === 'method' ? 0.1 : entry.doc.source === 'dataset' ? 0.2 : 0.55
        const lexWeight = entry.doc.source === 'file' ? 1.35 : entry.doc.source === 'dataset' ? 0.7 : 1
        const rrf = (lr !== undefined ? lexWeight / (kRrf + lr + 1) : 0) + (vr !== undefined ? vecWeight / (kRrf + vr + 1) : 0)
        return { ...entry, rrf }
      }).sort((a, b) => (b as typeof b & { rrf: number }).rrf - (a as typeof a & { rrf: number }).rrf || b.lexScore - a.lexScore || a.index - b.index)
    }
  }

  const picked: typeof ordered = []
  const perDoc = new Map<string, number>()
  const perSource = { file: 0, method: 0, dataset: 0 }
  for (const candidate of ordered) {
    if (picked.length >= limit) break
    const source = candidate.doc.source
    // Method notes and dataset profile cards: one excerpt per title so the top
    // slots carry distinct ideas. Uploaded files may contribute 2 chunks.
    const docCap = source === 'file' ? 2 : 1
    if ((perDoc.get(candidate.doc.id) ?? 0) >= docCap) continue
    if (source === 'file' && perSource.file >= 3) continue
    if (source === 'dataset' && perSource.dataset >= (tableDirected ? 2 : 1)) continue
    picked.push(candidate)
    perDoc.set(candidate.doc.id, (perDoc.get(candidate.doc.id) ?? 0) + 1)
    perSource[source]++
  }

  const counters = { file: 0, method: 0, dataset: 0 }
  const prefix = { file: 'R-', method: 'M-', dataset: 'D-' }
  return picked.map(candidate => ({
    id: prefix[candidate.doc.source] + String.fromCharCode(65 + counters[candidate.doc.source]++),
    title: candidate.doc.name,
    source: candidate.doc.source,
    ...(candidate.chunk.page ? { page: candidate.chunk.page } : {}),
    text: candidate.chunk.text,
  }))
}

export function referenceKey(docs: ReferenceDoc[]) {
  return docs.map(doc => doc.id + ':' + doc.chars + ':' + doc.chunks.length).join('|')
}

export function referenceQuery(question: string, context: string, plan?: { goal: string; scene: string; tasks: { title: string }[] }) {
  return [question, context, plan?.goal, plan?.scene, ...(plan?.tasks ?? []).map(task => task.title)].filter(Boolean).join('\n')
}

export async function readReferenceFile(file: File): Promise<ReferenceDoc> {
  const name = file.name.replace(/[\r\n]+/g, ' ').trim().slice(0, 160) || '参考资料'
  if (file.size > REFERENCE_LIMITS.fileBytes) throw new Error('单份参考资料不能超过 2 MB。')
  const lower = name.toLowerCase()
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') return readPDFReference(name, file)
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown') || file.type.startsWith('text/')) {
    const text = (await file.text()).replace(/^﻿/, '')
    const chunks = limitChunks(chunkText(text).map(chunk => ({ text: chunk })))
    if (!chunks.length) throw new Error('参考资料没有可检索的文字。')
    return { id: crypto.randomUUID(), name, source: 'file', chunks, chars: text.length }
  }
  throw new Error('参考资料仅支持 PDF、TXT 或 Markdown。CSV 数据请从顶部导入。')
}

async function readPDFReference(name: string, file: File): Promise<ReferenceDoc> {
  const document = await openPDF(file)
  const chunks: ReferenceChunk[] = []
  let chars = 0
  try {
    for (let pageNumber = 1; pageNumber <= document.pdf.numPages; pageNumber++) {
      const page = await document.pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      const lines: { y: number; height: number; items: { x: number; str: string }[] }[] = []
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const textItem = item as { str: string; transform: number[]; height: number }
        const y = textItem.transform[5]
        let line = lines.find(candidate => Math.abs(candidate.y - y) <= Math.max(2, Math.abs(textItem.height) * 0.25))
        if (!line) { line = { y, height: Math.abs(textItem.height), items: [] }; lines.push(line) }
        line.items.push({ x: textItem.transform[4], str: textItem.str.trim() })
      }
      const text = lines.sort((a, b) => b.y - a.y).map(line => line.items.sort((a, b) => a.x - b.x).map(item => item.str).join(' ').replace(/\s+([,.;:!?，。；：！？])/g, '$1')).join('\n').trim()
      if (!text) continue
      chars += text.length
      if (chars > REFERENCE_LIMITS.chars) throw new Error('PDF 文字超过 30 万字符，请缩小参考资料范围。')
      for (const chunk of chunkText(text)) chunks.push({ page: pageNumber, text: chunk })
      if (chunks.length > REFERENCE_LIMITS.chunks) throw new Error('参考资料切分后超过 120 段，请上传更短的文档。')
    }
  } finally {
    document.close()
  }
  if (!chunks.length) throw new Error('这份 PDF 没有可提取的文字层，无法用于检索。扫描件请先转为可复制文字的 PDF。')
  return { id: crypto.randomUUID(), name, source: 'file', chunks: limitChunks(chunks), chars }
}

function limitChunks(chunks: ReferenceChunk[]) {
  if (chunks.length > REFERENCE_LIMITS.chunks) throw new Error('参考资料切分后超过 120 段，请上传更短的文档。')
  return chunks
}

// A second retrieval pass can add method notes only. Newly discovered risks
// must never widen the set of excerpts authorized from the user's files.
export function reviewReferencesFor(
  initial: ReferenceExcerpt[],
  facts: {pairedWith?: string; comparison?: 'median' | 'total'}[],
  results: {skipped: number; trend?: unknown}[],
): ReferenceExcerpt[] {
  const queries = []
  if (facts.some(f=>f.pairedWith && f.comparison==='median')) queries.push('日均与每日中位数排名反转')
  if (facts.some(f=>f.pairedWith && f.comparison!=='median')) queries.push('月总量与日均排名反转')
  if (results.some(r=>r.skipped>0)) queries.push('缺失值不是零')
  if (results.some(r=>r.trend)) queries.push('时间比较要看完整序列')
  const merged = initial.slice()
  let chars = initial.reduce((n,r)=>n+r.text.length,0)
  for (const query of queries) {
    if (merged.length >= 6 || merged.length >= initial.length + 2) break
    const note = retrieveReferences([],query).find(r=>r.title===query)
    if (!note || merged.some(r=>r.text===note.text) || chars+note.text.length>REFERENCE_LIMITS.sentChars) continue
    const id = ['M-A','M-B','M-C','M-D','M-E','M-F'].find(id=>!merged.some(r=>r.id===id))
    if (!id) break
    merged.push({...note,id})
    chars += note.text.length
  }
  return merged
}
