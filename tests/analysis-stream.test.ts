import { describe, expect, it } from 'vitest'
import { readAnalysisStream, type AnalysisEvent } from '../src/analysis-stream'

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
