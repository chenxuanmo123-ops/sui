import { useEffect, useRef, useState } from 'react'
import { download } from './data'
import type { WorkbookJob } from './table-workbook'

const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** One export per active calculation. Changing its inputs invalidates any late download. */
export function useWorkbookExport(snapshot:unknown){
  const active=useRef<{worker?:Worker}|null>(null)
  const [exporting,setExporting]=useState(false)
  const [exportError,setError]=useState('')
  useEffect(()=>{
    setExporting(false)
    setError('')
    return ()=>{
      active.current?.worker?.terminate()
      active.current=null
    }
  },[snapshot])

  function save(build:()=>WorkbookJob){
    if(active.current)return
    const task:{worker?:Worker}={}
    active.current=task
    setExporting(true)
    setError('')
    function finish(error?:unknown){
      if(active.current!==task)return
      task.worker?.terminate()
      active.current=null
      setExporting(false)
      if(error)setError(error instanceof Error?error.message:String(error))
    }
    function receive(name:string,buffer:ArrayBuffer){
      if(active.current!==task)return
      try{download(buffer,mime,name);finish()}catch(e){finish(e)}
    }
    try{
      const {name,sheets}=build()
      async function fallback(){
        if(active.current!==task)return
        task.worker?.terminate()
        try{
          const {writeWorkbook}=await import('./write-workbook')
          if(active.current===task)receive(name,writeWorkbook(sheets))
        }catch(e){finish(e)}
      }
      try{
        const worker=task.worker=new Worker(new URL('./workbook.worker.ts',import.meta.url),{type:'module'})
        worker.onmessage=({data})=>data.buffer?receive(name,data.buffer):finish(data.error||'导出未完成，请重试')
        worker.onerror=event=>{event.preventDefault();void fallback()}
        worker.onmessageerror=()=>finish('工作簿传输中断，请重试')
        worker.postMessage(sheets)
      }catch{void fallback()}
    }catch(e){finish(e)}
  }
  return {save,exporting,exportError}
}
