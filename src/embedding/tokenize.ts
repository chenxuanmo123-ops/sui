// WordPiece for the pinned cased Chinese BERT vocabulary.
export function wordPieces(vocab:string){
  const ids=new Map(vocab.split(/\r?\n/).map((token,i)=>[token,i]))
  const [cls,sep,unk]=['[CLS]','[SEP]','[UNK]'].map(t=>ids.get(t)!)
  if([cls,sep,unk].some(n=>n===undefined))throw new Error('词表未正确加载')
  return (input:string,limit=510)=>{
    const out=[cls]
    const words=input.match(/\p{Script=Han}|[\p{P}\p{S}]|[^\s\p{Script=Han}\p{P}\p{S}\p{C}]+/gu)??[]
    for(const word of words){
      const parts:number[]=[]
      let start=0
      while(start<word.length){
        let end=word.length, id:number|undefined
        if(word.length<=100)for(;end>start;end--){
          id=ids.get((start?'##':'')+word.slice(start,end))
          if(id!==undefined)break
        }
        if(id===undefined){parts.splice(0,parts.length,unk);break}
        parts.push(id)
        start=end
      }
      out.push(...parts)
      if(out.length>=limit+1)break
    }
    return [...out.slice(0,limit+1),sep]
  }
}
