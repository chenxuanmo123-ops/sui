import { writeWorkbook } from './write-workbook'
import type { Sheet } from './table-workbook'

self.onmessage=({data}:MessageEvent<Sheet[]>)=>{
  try{
    const buffer=writeWorkbook(data)
    self.postMessage({buffer},{transfer:[buffer]})
  }catch(e){
    self.postMessage({error:e instanceof Error?e.message:String(e)})
  }
}
