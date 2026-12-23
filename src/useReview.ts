import { useEffect, useState } from 'react'
import { inspectMetric, reconcile } from './reconcile'
import type { Dataset } from './data'

type Audit={kind:'audit';args:Parameters<typeof inspectMetric>}
type Match={kind:'match';args:Parameters<typeof reconcile>}
export type ReviewRequest=Audit|Match
type Result<Q> = Q extends Audit ? ReturnType<typeof inspectMetric> : ReturnType<typeof reconcile>

// Send only the requested columns to the worker. Large or hidden unrelated columns
// should not be copied on each change of a grouping or comparison key.
function project(data:Dataset,columns:string[]){
  const headers=[...new Set(columns.filter(Boolean))]
  const rows=data.rows.map(row=>{
    const item:Dataset['rows'][number]=Object.create(null)
    for(const key of headers)item[key]=row[key]
    return item
  })
  return {headers,rows,sourceRecords:data.sourceRecords,title:data.title,sourceUrl:data.sourceUrl,
    fingerprint:data.fingerprint,loadedAt:data.loadedAt,isPublic:data.isPublic}
}

function requestForWorker(req:ReviewRequest):ReviewRequest{
  if(req.kind==='audit'){
    const [data,...keys]=req.args
    return {kind:'audit',args:[project(data,keys),...keys]}
  }
  const [left,right,x,y,a,b]=req.args
  return {kind:'match',args:[project(left,[x,a]),project(right,[y,b]),x,y,a,b]}
}

export function useReview<Q extends ReviewRequest>(request:Q){
  const [state,setState]=useState<{request:Q; value?:Result<Q>; error?:string}>()
  useEffect(()=>{
    let worker:Worker|undefined
    let disposed=false
    const finish=(value?:Result<Q>,error?:string)=>{
      if(!disposed)setState({request,value,error})
      worker?.terminate()
    }
    const local=()=>{
      try{
        const result=request.kind==='audit'?inspectMetric(...request.args):reconcile(...request.args)
        finish(result as Result<Q>)
      }catch(e){finish(undefined,String(e))}
    }
    const count=request.args[0].rows.length+(request.kind==='match'?request.args[1].rows.length:0)
    const timer=setTimeout(()=>{
      if(count<5000||typeof Worker==='undefined'){local();return}
      try{
        worker=new Worker(new URL('./review.worker.ts',import.meta.url),{type:'module'})
        worker.onmessage=e=>finish(e.data.value,e.data.error)
        worker.onerror=e=>{e.preventDefault(); if(!disposed)local()}
        worker.postMessage(requestForWorker(request))
      }catch{local()}
    },count<5000?0:100)
    return ()=>{disposed=true;clearTimeout(timer);worker?.terminate()}
  },[request])
  // Never show a completed result for a previous choice, even during debounce.
  return state?.request===request?state:{value:undefined,error:undefined}
}