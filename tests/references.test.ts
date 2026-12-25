import { describe, expect, it } from 'vitest'
import { embeddingTexts, REFERENCE_LIMITS, chunkText, referenceKey, referenceQuery, referenceTokens, retrieveReferences, reviewReferencesFor } from '../src/references'
import type { ReferenceDoc } from '../src/references'
import { KNOWLEDGE_BASE } from '../src/knowledge'

const doc = (overrides: Partial<ReferenceDoc> = {}): ReferenceDoc => ({
  id: 'file-1',
  name: '业务口径说明.txt',
  source: 'file',
  chunks: [{ text: '本季度退款率按订单数计算，分母为已支付订单，未支付订单不计入。' }],
  chars: 31,
  ...overrides,
})

describe('检索排序', () => {
  it('整句命中与多词覆盖排在前面，仍只做词法匹配', () => {
    const exact = doc({ id: 'file-exact', name: '比例口径.txt', chunks: [{ text: '分母为零时比例无法计算，应显示无法计算，而不是按零处理。' }] })
    const scattered = doc({ id: 'file-scatter', name: '杂项笔记.txt', chunks: [{ text: '这里先讲分母，再讨论比例，最后提到计算，但三段意思并不相同。' }] })
    const hits = retrieveReferences([exact, scattered], '分母为零 比例 无法计算')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0].text).toContain('分母为零时比例无法计算')
  })
})

describe('内置知识库', () => {
  it('条目结构有界、键唯一，正文只写方法与口径，不写数据结论', () => {
    const keys = KNOWLEDGE_BASE.entries.map(entry => entry.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(KNOWLEDGE_BASE.entries.length).toBeGreaterThanOrEqual(20)
    for (const entry of KNOWLEDGE_BASE.entries) {
      expect(entry.title.trim().length).toBeGreaterThan(4)
      expect(entry.title.length).toBeLessThan(60)
      expect(entry.body.trim().length).toBeGreaterThan(60)
      expect(entry.body.length).toBeLessThan(700)
      expect(['工作规范', '统计口径', '数据质量', '表达边界', '场景提示']).toContain(entry.topic)
    }
  })

  it('农业与能源问题各自召回对应场景口径', () => {
    const farm = retrieveReferences([], '这份农业数据里产量和亩、公顷的面积口径混在一起，单产怎么算')
    expect(farm.some(hit => hit.title.includes('农业'))).toBe(true)
    const power = retrieveReferences([], '石油产量和消费量怎么比较，装机容量能不能一起加')
    expect(power.some(hit => hit.title.includes('能源'))).toBe(true)
  })

  it('开放问题召回“能回答什么”的工作规范，而不是拒绝执行', () => {
    const hits = retrieveReferences([], '先帮我整体看看这份数据，能看出什么情况')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every(hit => hit.source === 'method')).toBe(true)
  })
})

describe('参考资料切分与检索', () => {
  it('长文本按窗口切分，保留重叠且不产生空段', () => {
    const text = ('第一季度收入按已确认订单计算。' + '口径说明需要与财务确认。').repeat(80)
    const chunks = chunkText(text, 200, 40)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every(chunk => chunk.length > 0 && chunk.length <= 200)).toBe(true)
    expect(chunks.slice(1).every((chunk, index) => chunk.startsWith(chunks[index].slice(-40)))).toBe(true)
    expect(chunkText('短文本', 200, 40)).toEqual(['短文本'])
  })

  it('中文按二元词组、英文按单词切词，保留数字', () => {
    const tokens = referenceTokens('缺失值 CSV missing 2024')
    expect(tokens).toContain('缺失')
    expect(tokens).toContain('失值')
    expect(tokens).toContain('missing')
    expect(tokens).toContain('2024')
    expect(tokens).not.toContain('缺')
  })

  it('与缺失值相关的问题优先召回缺失说明', () => {
    const hits = retrieveReferences([], '这些空值缺失值该怎么处理，会影响比例吗')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0].title).toContain('缺失')
    expect(hits.every(hit => hit.source === 'method' && /^M-[A-F]$/.test(hit.id))).toBe(true)
  })

  it('因果问题召回相关与因果的边界说明', () => {
    const hits = retrieveReferences([], '为什么销量下降，是政策导致的吗')
    expect(hits.map(hit => hit.title).join(' ')).toContain('因果')
  })

  it('上传资料与问题直接匹配时排在方法提示之前', () => {
    const hits = retrieveReferences([doc()], '退款率的分母到底怎么算，未支付订单算吗')
    expect(hits[0].source).toBe('file')
    expect(hits[0].id).toBe('R-A')
    expect(hits[0].title).toBe('业务口径说明.txt')
  })

  it('没有匹配词时返回空数组，不拿低相关段落凑数', () => {
    expect(retrieveReferences([], '')).toEqual([])
    expect(retrieveReferences([], '量子色动力学的胶子禁闭')).toEqual([])
  })

  it('限制条数、上传附件每篇最多两段且方法标题不重复、编号稳定且不重复', () => {
    const long: ReferenceDoc = {
      ...doc({ id: 'file-long', name: '长文.txt', chars: 4000 }),
      chunks: Array.from({ length: 6 }, (_, index) => ({ page: index + 1, text: '退款率按订单数计算，分母为已支付订单。' + index })),
    }
    const hits = retrieveReferences([long, doc()], '退款率的分母怎么算')
    expect(hits.length).toBeLessThanOrEqual(REFERENCE_LIMITS.retrieved)
    expect(hits.filter(hit => hit.source === 'file').length).toBeLessThanOrEqual(3)
    const methods = hits.filter(hit => hit.source === 'method')
    expect(methods.length).toBeLessThanOrEqual(REFERENCE_LIMITS.retrieved)
    expect(new Set(methods.map(hit => hit.title)).size).toBe(methods.length)
    expect(new Set(hits.map(hit => hit.id)).size).toBe(hits.length)
    for (const hit of hits) expect(hit.id).toMatch(/^[RMD]-[A-F]$/)
    expect(hits.find(hit => hit.source === 'file')?.page).toBe(1)
  })

  it('检索结果只含服务端白名单字段，内部排序分不随请求发送', () => {
    const hits = retrieveReferences([doc()], '退款率的分母怎么算，未支付订单算吗')
    expect(hits.length).toBeGreaterThan(0)
    for (const hit of hits) {
      for (const key of Object.keys(hit)) expect(['id', 'title', 'source', 'page', 'text']).toContain(key)
      expect(hit).not.toHaveProperty('score')
    }
  })

  it('参考资料与检索问题变化会改变计划指纹', () => {
    const base = doc()
    const other = doc({ id: 'file-2', name: '另一份.txt' })
    expect(referenceKey([base])).not.toBe(referenceKey([base, other]))
    expect(referenceKey([base])).toBe(referenceKey([{ ...base }]))
    const query = referenceQuery('销量下降', '业务背景', { goal: '找原因', scene: '月度复盘', tasks: [{ title: '按地区分组' }] })
    expect(query).toContain('销量下降')
    expect(query).toContain('按地区分组')
  })
})

describe('计算后补查口径', () => {
  it('问题不提日均时，按核验结果加入方法依据，保持原引用编号', () => {
    const original = retrieveReferences([], '旺季是哪月')
    expect(original.some(r=>r.title.includes('日均排名'))).toBe(false)
    expect(reviewReferencesFor([],[{pairedWith:'other',comparison:'median'}],[]).map(r=>r.title)).toEqual(['日均与每日中位数排名反转'])
    const refs = reviewReferencesFor(original,[{pairedWith:'other'}],[{skipped:0}])
    expect(refs.slice(0, original.length)).toEqual(original)
    expect(refs.at(-1)?.title).toBe('月总量与日均排名反转')
    expect(refs.at(-1)?.source).toBe('method')
    expect(reviewReferencesFor(refs,[{pairedWith:'other'}],[])).toEqual(refs)
  })
  it('每轮最多补两条方法，不追加用户附件', () => {
    const initial = retrieveReferences([doc()], '分母与分子')
    const refs = reviewReferencesFor(initial,[{pairedWith:'other'}],[{skipped:4,trend:{}}])
    expect(refs.slice(initial.length).map(r=>r.title)).toEqual(['月总量与日均排名反转','缺失值不是零'])
    expect(refs.filter(r=>r.source==='file')).toEqual(initial.filter(r=>r.source==='file'))
    expect(new Set(refs.map(r=>r.id)).size).toBe(refs.length)
  })
  it('不凭空添加结论，遵守整体字数限制',()=>{
    expect(reviewReferencesFor([],[],[{skipped:0}])).toEqual([])
    const full = [...'ABCDE'].map(key=>({id:'R-'+key,source:'file' as const,title:key,text:'文'.repeat(1200)}))
    expect(reviewReferencesFor(full,[{pairedWith:'other'}],[])).toEqual(full)
  })
})

describe('内置行业资料的相关性', () => {
  const industryTitles = new Set(KNOWLEDGE_BASE.entries.filter(n=>n.topic==='场景提示').map(n=>n.title))
  const industries = (query: string) => retrieveReferences([],query).filter(hit=>industryTitles.has(hit.title)).map(hit=>hit.title)
  it('骑行量复核保留日均口径，不因单位、汇总、排名召回其他行业', () => {
    const question = '请按日期字段 dteday 的自然月汇总租车量 cnt，每月求和，单位次。只做一个按月求和的折线图任务，检查月总量和日均排名是否相反。'
    expect(industries(question)).toEqual([])
    expect(retrieveReferences([],question).some(r=>r.title.includes('日均排名'))).toBe(true)
  })
  it.each([
    ['地区汇总后按单位排名',''],
    ['订单收入和退款金额应该如何统计','经营'],
    ['公顷与亩的播种面积如何换算','农业'],
    ['发电量与装机容量能相加吗','能源'],
  ])('场景校验 %s', (query, expected) => {
    expect(industries(query)).toEqual(expected ? [expect.stringContaining(expected)] : [])
  })
  it('允许用户提供的专用文档按原文命中', () => {
    const file = doc({name:'能源数据补充说明',chunks:[{text:'租车量按日期汇总后分地区排名，单位次。'}]})
    expect(retrieveReferences([file], '租车量按日期汇总后分地区排名').some(hit=>hit.source==='file')).toBe(true)
  })
})

describe('本地语义检索',()=>{
  it('没有词面交集时保留可靠的语义匹配，不发送向量',()=>{
    const docs=[doc()]
    const query='退货怎么算'
    const scores=embeddingTexts(docs).map(()=>0)
    scores[scores.length-1]=0.76
    expect(retrieveReferences(docs,query).some(r=>r.source==='file')).toBe(false)
    const matches=retrieveReferences(docs,query,4,scores)
    expect(matches.find(r=>r.source==='file')?.text).toBe(docs[0].chunks[0].text)
    expect(JSON.stringify(matches)).not.toContain('0.76')
  })
  it('低相似、无效或错位的向量不新增附件命中',()=>{
    const docs=[doc()]
    const query='火星离太阳有多远'
    for(const scores of [[1],embeddingTexts(docs).map(()=>NaN),embeddingTexts(docs).map(()=>0.36)]){
      expect(retrieveReferences(docs,query,4,scores)).toEqual(retrieveReferences(docs,query))
    }
  })
})

it('无关问题只有中等相似度时不召回通用方法说明',()=>{
  const texts = embeddingTexts([])
  const similarities = texts.map(text=>text.startsWith('列名只是候选') ? 0.484 : 0.38)
  expect(retrieveReferences([], 'Python 怎么安装？', 4, similarities)).toEqual([])
})

it('口语问法保留语义最接近的口径，并排除无关问题',()=>{
  const texts = embeddingTexts([])
  const similarities = texts.map(text=>text.startsWith('缺失值不是零') ? 0.57 : 0.38)
  const hits = retrieveReferences([], '表里空着的地方能当成零吗', 4, similarities)
  expect(hits[0].title).toBe('缺失值不是零')
  expect(retrieveReferences([], '表里空着的地方能当成零吗')[0].title).toBe('缺失值不是零')
  expect(retrieveReferences([], '火星离太阳有多远', 4, texts.map(()=>0.32))).toEqual([])
})
