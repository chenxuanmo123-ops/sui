import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createProfileStore } from '../server/profile-store.mjs';
import { inspectField, createAiService } from '../server/ai.mjs';

const listen = server => new Promise(done => server.listen(0, '127.0.0.1', () => done('http://127.0.0.1:' + server.address().port)));
const close = server => new Promise(done => { server.close(done); server.closeAllConnections(); });

const dataset = { hash: 'a'.repeat(64), columns: [{ field: 'year', numeric: 3 }, { field: 'value', numeric: 3 }, { field: 'country', numeric: 0 }] };
const mapping = { x: 'year', metric: 'value', filter: 'country', value: 'China', from: '2015', to: '2022', unit: 'TWh', aggregate: 'sum', timeBucket: 'year', conditions: [] };
const plan = { goal: '比较所选地区的年度发电量', scene: '年度能源统计', grain: '每行是一个地区一年', fieldRoles: [{ field: 'year', meaning: '统计年', role: 'time' }], assumptions: [], questions: [], tasks: [{ id: 'annual', title: '年度比较', rationale: '回答年度变化问题', chart: 'line', mapping }], limitations: ['仅描述统计，不判断原因'] };
const store = () => createProfileStore(resolve('artifacts', 'test-tools-' + randomUUID(), 'models.json'));

test('工具调用：模型先查术语，资料只作为背景进入规划，不改变计划校验', async () => {
  const bodies = [];
  const upstream = createServer((req, res) => {
    let raw = '';
    req.on('data', part => { raw += part; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      bodies.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (body.tools) {
        const already = body.messages.some(m => m.role === 'tool');
        if (!already) {
          res.end(JSON.stringify({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'lookup_term', arguments: '{"term":"转化率"}' } }] } }] }));
        } else {
          res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'DONE' } }] }));
        }
        return;
      }
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(plan) } }] }));
    });
  });
  const url = await listen(upstream);
  let looked = [];
  const service = createAiService([{ id: 'tools', name: '工具测试', model: 'test-tools', apiKey: 'TEST_ONLY_SECRET', baseURL: url + '/v1', jsonMode: true }], {
    store: store(),
    lookup: async term => { looked.push(term); return { source: '测试百科', results: [{ title: '转化率', extract: '转化率的常见含义是完成目标动作的比例。', url: 'https://example.test/wiki' }] }; },
  });
  try {
    const result = await service({
      method: 'POST', path: '/api/ai/plan', origin: undefined, host: '127.0.0.1', isLocal: false,
      remoteAddress: '127.0.0.1', signal: new AbortController().signal,
      readBody: async () => ({ providerId: 'tools', question: '按年份看转化率的变化', dataset, allowTools: true }),
    });
    assert.equal(result.status, 200, JSON.stringify(result.payload));
    assert.equal(looked.length, 1);
    assert.equal(looked[0], '转化率');
    assert.equal(result.payload.tools[0].term, '转化率');
    assert.equal(result.payload.tools[0].source, '测试百科');
    assert.equal(result.payload.plan.tasks.length, 1);

    // The planning call (the one without tools) must carry the excerpt as
    // background, and the excerpt must be labelled as not-evidence.
    const planning = bodies.find(body => !body.tools);
    const prompt = planning.messages[0].content;
    assert.match(prompt, /公开百科资料/);
    assert.match(prompt, /不是数据证据/);
    assert.match(prompt, /转化率/);
    assert.ok(!JSON.stringify(planning.messages).includes('TEST_ONLY_SECRET'));
  } finally { await close(upstream); }
});

test('工具调用：模型不支持 tools 时回落到普通规划，计划仍然可用', async () => {
  const upstream = createServer((req, res) => {
    let raw = '';
    req.on('data', part => { raw += part; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      if (body.tools) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end('{"error":"tools not supported"}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(plan) } }] }));
    });
  });
  const url = await listen(upstream);
  const service = createAiService([{ id: 'notools', name: '无工具模型', model: 'test-notools', apiKey: 'TEST_ONLY_SECRET', baseURL: url + '/v1', jsonMode: true }], { store: store() });
  try {
    const result = await service({
      method: 'POST', path: '/api/ai/plan', origin: undefined, host: '127.0.0.1', isLocal: false,
      remoteAddress: '127.0.0.1', signal: new AbortController().signal,
      readBody: async () => ({ providerId: 'notools', question: '按年份看发电量', dataset, allowTools: true }),
    });
    assert.equal(result.status, 200, JSON.stringify(result.payload));
    assert.equal(result.payload.plan.tasks.length, 1);
    assert.ok(!result.payload.tools);
    assert.match(result.payload.toolNote, /不支持工具调用|工具请求失败/);
  } finally { await close(upstream); }
});

test('字段工具只返回摘要，拒绝未知列并优先尊重用户纠正的标识符',()=>{
  const col={...dataset.columns[0],confirmedRole:'identifier',examples:['private'],categoryValues:['private']};
  assert.match(inspectField([col],'year').caution,/标识符/);
  assert.ok(!JSON.stringify(inspectField([col],'year')).includes('private'));
  assert.ok(inspectField([col],'missing').error);
  assert.match(inspectField([{field:'dteday',numeric:0}],'dteday').caution,/时间分组/);
  assert.match(inspectField(dataset.columns,'country').caution,/计数/);
  const dictCol={field:'metric',typeCandidate:'文本',numeric:0,categoryValues:['revenue','cash_and_cash_equivalents'],categoryValuesComplete:true,examples:['secret-raw-row']};
  const authorized=inspectField([dictCol],'metric');
  assert.deepEqual(authorized.categoryValues,['revenue','cash_and_cash_equivalents']);
  assert.equal(authorized.categoryValuesComplete,true);
  assert.ok(!JSON.stringify(authorized).includes('secret-raw-row'));
  const unauthorized=inspectField([{...dictCol,categoryValuesComplete:false}],'metric');
  assert.equal(unauthorized.categoryValues,undefined);
  assert.match(unauthorized.caution,/禁止猜测 eq 筛选值/);
});

test('连续核查使用上轮结果，未授权的网络工具不可用，重复调用结束', async () => {
  const calls = [];
  let network = 0;
  const upstream = createServer(async (req,res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push(body);
    res.writeHead(200, {'Content-Type':'application/json'});
    if (body.tools) {
      const first = calls.length === 1;
      const name = first ? 'inspect_field' : 'audit_mapping';
      const args = first ? {field:'year'} : {group:'year',metric:'value',aggregate:'sum'};
      const tool_calls = [{id:'step'+calls.length,type:'function',function:{name,arguments:JSON.stringify(args)}}];
      if(first) for(const field of ['value','country','other']){
        tool_calls.push({id:'extra-'+field,type:'function',function:{name,arguments:JSON.stringify({field})}});
      }
      res.end(JSON.stringify({choices:[{message:{tool_calls}}]}));
    } else res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(plan)}}]}));
  });
  const url = await listen(upstream);
  try {
    const service = createAiService([{id:'tools',name:'工具测试',model:'test-tools',apiKey:'test',baseURL:url}], {
      store:store(),lookup:async()=>{network++;throw new Error()}
    });
    const result = await service({
      method:'POST',path:'/api/ai/plan',remoteAddress:'local',signal:new AbortController().signal,
      readBody:async()=>({providerId:'tools',question:'年度比较',dataset,inspectFields:true,stream:true})
    });
    const events = (await new Response(result.payload).text()).trim().split('\n\n').map(line=>JSON.parse(line.slice(6)));
    assert.equal(events.at(-1).kind,'done');
    assert.equal(events.at(-1).result.plan.goal,plan.goal);
    assert.deepEqual(events.filter(e=>e.kind==='tool').map(e=>e.text.slice(0,5)),['第 1 轮','第 1 轮','第 2 轮']);
    assert.ok(events.some(e=>e.kind==='draft' && e.text===plan.goal));
    assert.equal(calls.length,4);
    assert.equal(network,0);
    assert.ok(calls[0].tools.every(t=>t.function.name!=='lookup_term'));
    const replies=calls[1].messages.filter(m=>m.role==='tool').map(m=>JSON.parse(m.content));
    assert.equal(replies.length,4);
    assert.deepEqual(replies.slice(0,2).map(r=>r.field),['year','value']);
    assert.ok(replies.slice(2).every(r=>r.error));
    assert.equal(JSON.parse(calls[2].messages.at(-1).content).metric,'value');
    assert.match(events.at(-1).result.toolNote,/重复/);
  } finally {await close(upstream)}
});
