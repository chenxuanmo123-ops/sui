import { utils, write } from 'xlsx'
import type { Sheet } from './table-workbook'

export function writeWorkbook(sheets:Sheet[]):ArrayBuffer{
  const book=utils.book_new()
  for(const {name,rows} of sheets){
    const sheet=utils.aoa_to_sheet(rows)
    utils.book_append_sheet(book,sheet,name)
  }
  return write(book,{bookType:'xlsx',type:'array',compression:true})
}
