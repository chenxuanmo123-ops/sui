import { describe, expect, it } from 'vitest'
import { buildDatasetReferenceDocs } from '../src/dataset-profile'
import { embeddingTexts, retrieveReferences } from '../src/references'
import type { Dataset } from '../src/data'

const dataset: Dataset = {
  title: '隐私边界测试表',
  sourceUrl: '',
  loadedAt: '2026-12-24T00:00:00Z',
  fingerprint: 'test-profile',
  isPublic: false,
  headers: ['period_label', 'revenue', 'customer_name', 'secret_date'],
  rows: [
    { period_label: '2023', revenue: '10', customer_name: '机密客户甲', secret_date: '2025-03-17' },
    { period_label: '2023', revenue: '12', customer_name: '机密客户乙', secret_date: '2025-03-18' },
    { period_label: '2023', revenue: '11', customer_name: '机密客户丙', secret_date: '2025-03-19' },
    { period_label: '2023', revenue: '13', customer_name: '机密客户丁', secret_date: '2025-03-20' },
    { period_label: '2023', revenue: '999999', customer_name: '机密客户戊', secret_date: '2025-03-21' },
    { period_label: '2023', revenue: '', customer_name: '机密客户己', secret_date: '' },
    { period_label: '2023', revenue: '10', customer_name: '机密客户甲', secret_date: '2025-03-17' },
  ],
}

describe('数据集口径档案（Dataset Profile RAG）', () => {
  it('生成 4 张来源为 dataset 的单段卡片，长度满足服务端上限', () => {
    const docs = buildDatasetReferenceDocs(dataset, { revenue: 'measure' }, { revenue: '营业收入' })
    expect(docs).toHaveLength(4)
    expect(new Set(docs.map(d => d.name)).size).toBe(4)
    for (const doc of docs) {
      expect(doc.source).toBe('dataset')
      expect(doc.chunks).toHaveLength(1)
      expect(doc.chars).toBe(doc.chunks[0].text.length)
      expect(doc.chunks[0].text.length).toBeGreaterThan(60)
      expect(doc.chunks[0].text.length).toBeLessThanOrEqual(1200)
      expect(doc.keywords?.length).toBeGreaterThan(3)
    }
  })

  it('严格遵守默认隐私边界：不含原始样本、类别值、日期原值或极端值原值', () => {
    const docs = buildDatasetReferenceDocs(dataset, {}, { revenue: '营业收入' })
    const all = docs.map(d => d.chunks[0].text).join('\n')
    for (const forbidden of ['机密客户', '2025-03', '999999', '10', '12']) {
      // Allow field count digits? Check exact forbidden value tokens with delimiters for small ints:
      if (forbidden.length <= 2) {
        expect(all).not.toMatch(new RegExp(`(?<![\\d.])${forbidden}(?![\\d.])`))
      } else {
        expect(all).not.toContain(forbidden)
      }
    }
    // Revenue has missing=1, nonempty=6, numeric=6 (999999 parses as a number).
    expect(all).toContain('缺失 1 个、非空 6 个')
  })

  it('接入本地混合检索后返回 D- 前缀编号，且向量下标与 embeddingTexts 严格对齐', () => {
    const docs = buildDatasetReferenceDocs(dataset, {}, { revenue: '营业收入' })
    const hits = retrieveReferences(docs, '本表哪些字段有缺失，缺失值和完整度怎么样')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.some(h => h.source === 'dataset')).toBe(true)
    expect(hits.filter(h => h.source === 'dataset').length).toBeLessThanOrEqual(2)
    for (const hit of hits) {
      if (hit.source === 'dataset') expect(hit.id).toMatch(/^D-[A-F]$/)
      else if (hit.source === 'method') expect(hit.id).toMatch(/^M-[A-F]$/)
    }

    // Force the last embedding text (dataset-risk card) to top cosine rank:
    // embeddingTexts = [...methodDocs, ...docs]; risk card is the last text.
    const texts = embeddingTexts(docs)
    expect(texts.length).toBeGreaterThan(60)
    const sims = texts.map(() => 0.01)
    // Give a matching lexical question plus a top vector score on the risk card.
    const riskIdx = texts.findIndex(t => t.startsWith('本表重复与异常风险档案\n'))
    expect(riskIdx).toBeGreaterThan(0)
    sims[riskIdx] = 0.95
    const hybrid = retrieveReferences(docs, '本表有重复数据吗，极端值候选多不多', 4, sims)
    expect(hybrid.some(h => h.title === '本表重复与异常风险档案' && h.source === 'dataset')).toBe(true)
  })

  it('纯通用方法问题最多占 1 席档案卡且不挤掉核心方法规则；点名本表字段时可占 2 席', () => {
    const docs = buildDatasetReferenceDocs(dataset, {}, {})
    const general = retrieveReferences(docs, '表格里有些格子空着，能不能直接当 0 算平均值')
    expect(general.slice(0, 2).some(h => h.title === '缺失值不是零')).toBe(true)
    expect(general.filter(h => h.source === 'dataset').length).toBeLessThanOrEqual(1)

    const directed = retrieveReferences(docs, '本表 revenue 列缺失多少，完整度怎么样，其他字段缺了多少')
    expect(directed[0].source).toBe('dataset')
    expect(directed.filter(h => h.source === 'dataset').length).toBeGreaterThanOrEqual(1)
  })

  it('无向量相似度数组长度不一致时自动回退词法，不错位使用向量分数', () => {
    const docs = buildDatasetReferenceDocs(dataset, {}, {})
    const wrongLength = retrieveReferences(docs, '本表缺失字段有哪些', 4, [0.99, 0.98])
    const pureLex = retrieveReferences(docs, '本表缺失字段有哪些', 4)
    expect(wrongLength.map(h => h.id)).toEqual(pureLex.map(h => h.id))
    expect(wrongLength.map(h => h.text)).toEqual(pureLex.map(h => h.text))
  })
})
