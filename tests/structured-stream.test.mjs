import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { previewReader, structuredStream } from '../server/structured-stream.mjs';
import { createAiService } from '../server/ai.mjs';

test('拆分的 JSON 只预览计划目标和标题，不展示推理和 SQL',()=>{
  const frames=[];
  const read=previewReader(e=>frames.push(e));
  const content=JSON.stringify({reasoning:'不可发出',goal:'查看“单车”月均',tasks:[{title:'求和',sql:'不可发出'}]},null,2);
  for(const char of content)read(char);
  assert.ok(frames.some(e=>e.text==='查看“单车”月均'));
  assert.equal(frames.at(-1).text,'求和');
  assert.ok(!JSON.stringify(frames).includes('不可'));
});

test('取消流时向模型传递中止并且只释放一次并发额度',async()=>{
  let released=0;
  let upstream;
  const stream=structuredStream(async signal=>{
    upstream=signal;
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    return {status:200,payload:{}};
  },new AbortController().signal,()=>released++);
  await stream.cancel();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(upstream.aborted,true);
  assert.equal(released,1);
});

async function reviewRequest(reply){
  const calls=[];
  const server=createServer(async(req,res)=>{
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);
    calls.push(body.stream);
    reply(res,body);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const service=createAiService([{id:'test',name:'test',model:'test',apiKey:'test',baseURL:'http://127.0.0.1:'+server.address().port}],{
      store:{read:async()=>({profiles:[]}),update:()=>assert.fail('只读测试')}
    });
    const result=await service({
      method:'POST',path:'/api/ai/review',remoteAddress:'local',signal:new AbortController().signal,
      readBody:async()=>({providerId:'test',question:'变化方向',facts:[{id:'a',text:'出现下降'}],stream:true})
    });
    assert.equal(result.stream,true);
    const raw=await new Response(result.payload).text();
    return {calls,events:raw.trim().split('\n\n').map(line=>JSON.parse(line.slice(6)))};
  } finally {server.closeAllConnections();server.close()}
}

const finding=(statement,id='a')=>({statement,evidenceIds:[id],interpretation:'observation'});
const valid=finding('出现下降');
const review=findings=>JSON.stringify({answerability:'descriptive_only',findings,limitations:['仅限描述'],nextQuestions:[]});

test('证据错引、因果与无绑定数字不会进入预览，重试仍保留合格解读',async()=>{
  const {events,calls}=await reviewRequest(res=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const content=review([finding('无效引用','missing'),finding('出现下降3次'),finding('证明了因果'),valid]);
    for(let i=0;i<content.length;i+=7)res.write('data: '+JSON.stringify({choices:[{delta:{content:content.slice(i,i+7)}}]})+'\n\n');
    res.end('data: [DONE]');
  });
  assert.deepEqual(calls,[true,true]);
  assert.equal(events.filter(e=>e.kind==='reset').length,1);
  assert.deepEqual(events.filter(e=>e.kind==='finding').map(e=>e.text),[valid.statement,valid.statement]);
  assert.deepEqual(events.at(-1).result.review.findings,[valid]);
});

test('模型拒绝流式请求时按完整 JSON 兼容，仍须通过校验',async()=>{
  const {calls,events}=await reviewRequest((res,body)=>{
    if(body.stream){res.writeHead(415);res.end();return}
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:review([valid])}}]}));
  });
  assert.deepEqual(calls,[true,false]);
  assert.deepEqual(events.at(-1).result.review.findings,[valid]);
});
