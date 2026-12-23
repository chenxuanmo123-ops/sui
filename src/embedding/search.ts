import { embeddingTexts, retrieveReferences, type ReferenceDoc } from '../references'

// Each workbench owns its cache. Never retain document embeddings across files.
export function createSearch(){
  let worker:Worker|undefined
  let stop:(()=>void)|undefined
  const clear=()=>{worker?.terminate();worker=undefined}
  async function search(files:ReferenceDoc[],query:string,signal:AbortSignal){
    if(signal.aborted)throw new Error('检索已取消')
    stop?.()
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
        worker??=new Worker(new URL('./semantic.worker.ts',import.meta.url),{type:'module'})
        worker.onmessage=e=>finish(e.data.scores?.length===texts.length?e.data.scores:undefined)
        worker.onerror=e=>{e.preventDefault();finish()}
        worker.onmessageerror=cancel
        worker.postMessage({query,texts})
      }catch{finish()}
    })
    return {hits:retrieveReferences(files,query,4,scores),count:scores?.length??0}
  }
  return {search,dispose(){stop?.();clear()}}
}
