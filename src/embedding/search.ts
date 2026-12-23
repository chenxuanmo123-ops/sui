import { embeddingTexts, retrieveReferences, type ReferenceDoc } from '../references'

// Each workbench owns its cache. Never retain document embeddings across files.
export function createSearch(){
  let worker:Worker|undefined
  let stop:(()=>void)|undefined
  let seq=0
  const clear=()=>{worker?.terminate();worker=undefined}
  const ensure=()=>{
    if(!worker)worker=new Worker(new URL('./semantic.worker.ts',import.meta.url),{type:'module'})
    return worker
  }
  // Opening the assistant starts the model download and WASM compile ahead of
  // the first question, so the first search does not wait for ~35 MB of files.
  function warm(){
    if(worker)return
    try{ensure().postMessage({id:0,query:'',texts:[]})}catch{/* fall back to keyword retrieval */}
  }
  async function search(files:ReferenceDoc[],query:string,signal:AbortSignal){
    if(signal.aborted)throw new Error('检索已取消')
    stop?.()
    const id=++seq
    const texts=embeddingTexts(files)
    const scores=await new Promise<number[]|undefined>((resolve,reject)=>{
      const timer=setTimeout(()=>finish(),15000)
      function finish(result?:number[]){
        clearTimeout(timer)
        signal.removeEventListener('abort',cancel)
        stop=undefined
        if(!result)clear()
        if(signal.aborted)reject(new Error('检索已取消'))
        else resolve(result)
      }
      const cancel=()=>finish()
      stop=cancel
      signal.addEventListener('abort',cancel,{once:true})
      try{
        const w=ensure()
        w.onmessage=e=>{if(e.data?.id===id)finish(e.data.scores?.length===texts.length?e.data.scores:undefined)}
        w.onerror=e=>{e.preventDefault();finish()}
        w.onmessageerror=cancel
        w.postMessage({id,query,texts})
      }catch{finish()}
    })
    return {hits:retrieveReferences(files,query,4,scores),count:scores?.length??0}
  }
  return {search,warm,dispose(){stop?.();clear()}}
}
