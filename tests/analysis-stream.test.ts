import { afterEach, describe, expect, it, vi } from 'vitest'
import { readAnalysisStream, type AnalysisEvent } from '../src/analysis-stream'
import { aiRequest } from '../src/ai'

function stream(...events:unknown[]) {
  const bytes=new TextEncoder().encode(events.map(e=>'data: '+JSON.stringify(e)).join('\r\n\r\n'))
  return new Response(new ReadableStream({
    start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close()}
  }))
}

describe('流式分析响应',()=>{
  it('跨字节拼接中文，只有结束帧提交结果',async()=>{
    const draft={kind:'draft',text:'按月核对'}
    const live:AnalysisEvent[]=[]
    expect(await readAnalysisStream(stream(draft,{kind:'done',result:{ok:true}}),e=>live.push(e))).toEqual({ok:true})
    expect(live).toEqual([draft])
  })
  it('断线不会把临时草稿交给执行器',async()=>{
    await expect(readAnalysisStream(stream({kind:'draft',text:'计划'}),()=>{})).rejects.toThrow('中断')
  })
  it('错误事件撤回预览',async()=>{
    await expect(readAnalysisStream(stream({kind:'error',error:'校验失败'}),()=>{})).rejects.toThrow('校验失败')
  })
})

function sseResponse(...events: unknown[]) {
  return new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(events.map(e => 'data: ' + JSON.stringify(e)).join('\n\n'))); c.close() },
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
}

describe('aiRequest 弱网自动重连', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('流中途断线自动重连同一 requestId 并拿到完整结果', async () => {
    const bodies: { requestId?: string; stream?: boolean }[] = []
    const events: AnalysisEvent[] = []
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      calls++
      bodies.push(JSON.parse(String(init.body)))
      if (calls === 1) return sseResponse({ kind: 'draft', text: '未完成草稿' })
      return sseResponse({ kind: 'done', result: { ok: true, plan: 1 } })
    }))
    const result = await aiRequest<{ ok: boolean }>('plan', { question: '测试' }, new AbortController().signal, e => events.push(e))
    expect(result).toEqual({ ok: true, plan: 1 })
    expect(calls).toBe(2)
    expect(bodies[0].requestId).toBeTruthy()
    expect(bodies[1].requestId).toBe(bodies[0].requestId)
    expect(bodies[0].stream).toBe(true)
    expect(events.some(e => e.kind === 'phase' && e.text.includes('自动重连'))).toBe(true)
  }, 15000)

  it('fetch 网络层 TypeError 自动重连后成功', async () => {
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls++
      if (calls === 1) throw new TypeError('fetch failed')
      return sseResponse({ kind: 'done', result: { ok: true } })
    }))
    const result = await aiRequest<{ ok: boolean }>('review', { question: '测试' }, new AbortController().signal, () => {})
    expect(result).toEqual({ ok: true })
    expect(calls).toBe(2)
  }, 15000)

  it('服务端业务错误与用户取消均不触发自动重试', async () => {
    const httpFetch = vi.fn(async () => new Response(JSON.stringify({ error: '计划校验未通过' }), { status: 400, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', httpFetch)
    await expect(aiRequest('plan', { question: '测试' }, new AbortController().signal)).rejects.toThrow('计划校验未通过')
    expect(httpFetch).toHaveBeenCalledTimes(1)

    const ac = new AbortController()
    ac.abort()
    const abortFetch = vi.fn(async () => { throw new DOMException('Aborted', 'AbortError') })
    vi.stubGlobal('fetch', abortFetch)
    await expect(aiRequest('plan', { question: '测试' }, ac.signal)).rejects.toThrow('请求已取消')
    expect(abortFetch).toHaveBeenCalledTimes(1)
  })
})
