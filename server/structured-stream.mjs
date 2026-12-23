import { validate, reviewSchema } from './contracts.mjs';

// Incrementally recognize complete values in the top-level JSON object.
// Only goal/title previews and checked findings can leave this module.
export function previewReader(emit, checkFinding) {
  let text='', quoted=false, escaped=false, start=0, array='', objectAt=-1, key='', last='';
  const stack=[];
  const announce=(value)=>{
    const preview=value.trim().slice(0,240);
    if(preview && preview!==last){last=preview;emit({kind:'draft',text:preview});}
  };
  return delta=>{
    const from=text.length;
    text+=delta;
    for(let i=from;i<text.length;i++){
      const c=text[i];
      if(quoted){
        if(escaped){escaped=false;continue;}
        if(c==='\\'){escaped=true;continue;}
        if(c!=='"')continue;
        quoted=false;
        if(!checkFinding&&((stack.length===1&&key==='goal')||(stack.length===3&&array==='tasks'&&key==='title'))){
          try{announce(JSON.parse(text.slice(start,i+1)));}catch{/* final validation owns malformed JSON */}
        }
        continue;
      }
      if(c==='"'){quoted=true;start=i;continue;}
      if(c===':'){key=text.slice(start+1,i-1).replace(/"\s*$/,'');continue;}
      if(c==='['||c==='{'){
        if(stack.length===1&&c==='[')array=key;
        if(stack.length===2&&array==='findings'&&c==='{')objectAt=i;
        stack.push(c);key='';continue;
      }
      if(c===']'||c==='}'){
        if(checkFinding&&array==='findings'&&stack.length===3&&objectAt>=0&&c==='}'){
          try{
            const finding=JSON.parse(text.slice(objectAt,i+1));
            validate(finding,reviewSchema.properties.findings.items);
            checkFinding(finding);
            emit({kind:'finding',text:finding.statement,ids:finding.evidenceIds});
          }catch{/* never stream an unchecked claim */}
          objectAt=-1;
        }
        stack.pop();
        if(stack.length<2)array='';
      }
      if(c===','||c==='}'||c===']')key='';
    }
    if(!checkFinding && quoted && !escaped && ((stack.length===1&&key==='goal')||(stack.length===3&&array==='tasks'&&key==='title'))){
      try{announce(JSON.parse(text.slice(start)+'"'));}catch{/* wait for a complete escape */}
    }
  };
}

export function structuredStream(run, signal, release){
  const local=new AbortController();
  const combined=AbortSignal.any([signal,local.signal]);
  const encoder=new TextEncoder();
  let cancelled=false;
  return new ReadableStream({
    async start(controller){
      const emit=event=>{
        if(!cancelled&&!combined.aborted)controller.enqueue(encoder.encode('data: '+JSON.stringify(event)+'\n\n'));
      };
      try{
        emit({kind:'phase',text:'正在核对请求'});
        const response=await run(combined,emit);
        if(response.status===200)emit({kind:'done',result:response.payload});
        else emit({kind:'error',error:response.payload.error||'请求未完成'});
      }catch(error){
        emit({kind:'error',error:error instanceof Error?error.message:'生成中断，请重试'});
      }finally{
        if(!cancelled)controller.close();
        release();
      }
    },
    cancel(){cancelled=true;local.abort();}
  });
}
