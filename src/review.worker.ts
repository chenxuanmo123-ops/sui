import { inspectMetric, reconcile } from './reconcile'
import type { ReviewRequest } from './useReview'

self.onmessage = ({data}: MessageEvent<ReviewRequest>) => {
  try {
    const value=data.kind==='audit' ? inspectMetric(...data.args) : reconcile(...data.args)
    self.postMessage({value})
  } catch (reason) {
    self.postMessage({error:reason instanceof Error?reason.message:String(reason)})
  }
}
