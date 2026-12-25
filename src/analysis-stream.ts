export type AnalysisEvent =
  | { kind: 'phase' | 'tool' | 'reset' | 'draft'; text: string }
  | { kind: 'finding'; text: string; ids: string[] }

/** Thrown only when the network closes the stream before a result/error frame
 * arrives, so callers can distinguish a dropped transport from a model rejection. */
export class StreamInterruptedError extends Error {
  constructor(message = '分析响应中断，预览已撤回。请重试。') {
    super(message)
    this.name = 'StreamInterruptedError'
  }
}

export async function readAnalysisStream<T>(response: Response, progress: (event: AnalysisEvent) => void): Promise<T> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('未收到分析响应，请重试。')
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, {stream: !done})
      if (done) buffer += '\n'
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const event = JSON.parse(line.slice(5))
        if (event.kind === 'error') throw new Error(event.error || '分析未完成。')
        if (event.kind === 'done' && event.result) return event.result as T
        if (['phase','tool','reset','draft','finding'].includes(event.kind)) progress(event)
      }
      if (done) throw new StreamInterruptedError()
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
