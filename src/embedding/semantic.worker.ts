// BAAI/bge-small-zh-v1.5, MIT. ONNX and vocabulary from
// https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781
import * as ort from 'onnxruntime-web/wasm'
import wasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import mjs from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import weights from './bge-small-zh-v1.5.onnx?url'
import vocab from './vocab.txt?raw'
import {wordPieces} from './tokenize'

ort.env.wasm.numThreads=1
ort.env.wasm.wasmPaths={wasm,mjs}
const tokenize=wordPieces(vocab)
const engine=ort.InferenceSession.create(weights,{executionProviders:['wasm']})
const cache=new Map<string,Float32Array>()
async function encode(text:string){
  const known=cache.get(text)
  if(known)return known
  const model=await engine
  const tokens=tokenize(text)
  const tensor=(values:number[])=>new ort.Tensor('int64',BigInt64Array.from(values,BigInt),[1,values.length])
  const result=await model.run({
    input_ids:tensor(tokens),attention_mask:tensor(tokens.map(()=>1)),token_type_ids:tensor(tokens.map(()=>0))
  })
  const hidden=result.last_hidden_state
  const vector=(hidden.data as Float32Array).slice(0,hidden.dims[2])
  hidden.dispose()
  const norm=Math.hypot(...vector)
  if(!norm)throw new Error('空向量')
  for(let i=0;i<vector.length;i++)vector[i]/=norm
  if(cache.size>=650)cache.delete(cache.keys().next().value!)
  cache.set(text,vector)
  return vector
}
self.onmessage=async({data}:{data:{id?:number;query:string;texts:string[]}})=>{
  try{
    const query=await encode('为这个句子生成表示以用于检索相关文章：'+data.query)
    const scores:number[]=[]
    for(const text of data.texts){
      const doc=await encode(text)
      scores.push(query.reduce((s,n,i)=>s+n*doc[i],0))
    }
    self.postMessage({id:data.id,scores})
  }catch{self.postMessage({id:data.id,error:true})}
}
