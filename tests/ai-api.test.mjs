import { scopeOnlyReview } from '../server/review-scope.mjs';
import { constrainPlan } from '../server/plan-intent.mjs';
import { missingAnswer } from '../server/profile-answer.mjs';
import { bindTagGrouping } from '../server/tag-plan.mjs';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createProfileStore } from '../server/profile-store.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createAiHandler, checkPlan, providersFromEnv, userProvider, sanitizeDataset, sanitizeReferences, checkRepair } from '../server/ai.mjs';
import { planSchema, validate } from '../server/contracts.mjs';
const isolatedHandler = (providers, options = {}) => createAiHandler(providers, { store: createProfileStore(resolve('artifacts', 'test-config-' + randomUUID(), 'models.json')), ...options });
const dataset = { hash: 'a'.repeat(64), columns: [{field:'year',numeric:3}, {field:'value',numeric:3}, {field:'country',numeric:0}] };
const mapping = {x:'year', metric:'value', filter:'country',value:'China',from:'2015',to:'2022',unit:'TWh',aggregate:'sum',timeBucket:'year',conditions:[]};
const plan = {goal:'比较所选地区的年度发电量',scene:'年度能源统计',grain:'每行是一个地区一年',fieldRoles:[{field:'year',meaning:'统计年',role:'time'}],assumptions:[],questions:[],tasks:[{id:'annual',title:'年度比较',rationale:'回答年度变化问题',chart:'line',mapping}],limitations:['仅描述统计，不判断原因']};
const clone = v => structuredClone(v);
async function listen(server) { await new Promise(resolve => server.listen(0,'127.0.0.1',resolve)); return 'http://127.0.0.1:'+server.address().port; }
async function close(server) { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
test('计划约束：字段真实、任务唯一、拒绝额外属性', () => {
  assert.equal(checkPlan(clone(plan),dataset).tasks.length,1);
  const unknown=clone(plan); unknown.tasks[0].mapping.metric='imaginary'; assert.throws(()=>checkPlan(unknown,dataset),/字段/);
  const duplicate=clone(plan); duplicate.tasks.push(clone(duplicate.tasks[0])); assert.throws(()=>checkPlan(duplicate,dataset),/重复/);
  const extra=clone(plan); extra.sql='DELETE'; assert.throws(()=>validate(extra,planSchema),/未知字段/);
  const countSameField=clone(plan); countSameField.tasks[0].mapping.aggregate='count'; countSameField.tasks[0].mapping.metric='year'; assert.equal(checkPlan(countSameField,dataset).tasks.length,1);
  assert.throws(()=>validate(JSON.parse('{"__proto__":{},"goal":"x"}'),planSchema));
  const hypothesis = clone(plan); hypothesis.hypotheses = [{ id: 'h1', statement: '候选解释，不是结论', testTaskIds: ['annual'] }];
  assert.equal(checkPlan(hypothesis,dataset).hypotheses[0].testTaskIds[0], 'annual');
  hypothesis.hypotheses[0].testTaskIds = ['missing']; assert.throws(() => checkPlan(hypothesis,dataset), /验证任务/);
  const duplicateHypothesis = clone(plan); duplicateHypothesis.hypotheses = [{ id: 'h1', statement: '第一种解释', testTaskIds: ['annual'] }, { id: 'h1', statement: '第二种解释', testTaskIds: ['annual'] }]; assert.throws(() => checkPlan(duplicateHypothesis,dataset), /候选假设/);
  const duplicateBinding = clone(plan); duplicateBinding.hypotheses = [{ id: 'h1', statement: '重复绑定不应产生两个结果', testTaskIds: ['annual', 'annual'] }]; assert.throws(() => checkPlan(duplicateBinding,dataset), /候选假设/);
  const blankHypothesis = clone(plan); blankHypothesis.hypotheses = [{ id: 'annual', statement: ' ', testTaskIds: ['annual'] }]; assert.throws(() => checkPlan(blankHypothesis,dataset), /候选假设/);
});
test('空值条件与通用知识回答：只接受 empty/notEmpty，knowledge 不参与计算', () => {
  const blank = clone(plan); blank.tasks[0].mapping.conditions = [{ field: 'country', operator: 'empty', value: '' }];
  assert.equal(checkPlan(clone(blank), dataset).tasks[0].mapping.conditions[0].value, '');
  const notEmpty = clone(plan); notEmpty.tasks[0].mapping.conditions = [{ field: 'country', operator: 'notEmpty', value: 'ignored' }];
  assert.equal(checkPlan(notEmpty, dataset).tasks[0].mapping.conditions[0].value, '');
  const bogus = clone(plan); bogus.tasks[0].mapping.conditions = [{ field: 'country', operator: 'like', value: 'x' }];
  assert.throws(() => validate(bogus, planSchema), /值无效/);
  const missingValue = clone(plan); missingValue.tasks[0].mapping.conditions = [{ field: 'country', operator: 'eq', value: '' }];
  assert.throws(() => checkPlan(missingValue, dataset), /比较值/);
  const conflictEq = clone(plan); conflictEq.tasks[0].mapping.conditions = [{ field: 'country', operator: 'eq', value: 'China' }, { field: 'country', operator: 'eq', value: 'India' }];
  assert.throws(() => checkPlan(conflictEq, dataset), /AND/);
  const conflictFilterEq = clone(plan); conflictFilterEq.tasks[0].mapping.conditions = [{ field: 'country', operator: 'eq', value: 'India' }];
  assert.throws(() => checkPlan(conflictFilterEq, dataset), /AND/);
  const sameEq = clone(plan); sameEq.tasks[0].mapping.conditions = [{ field: 'country', operator: 'eq', value: 'China' }];
  assert.equal(checkPlan(sameEq, dataset).tasks.length, 1);
  const rangeConditions = clone(plan); rangeConditions.tasks[0].mapping.conditions = [{ field: 'year', operator: 'gte', value: '2015' }, { field: 'year', operator: 'lte', value: '2020' }];
  assert.equal(checkPlan(rangeConditions, dataset).tasks.length, 1);
  const knowledge = { ...clone(plan), tasks: [], knowledge: [{ question: '什么是年发电量？', answer: '通用说明，不来自这份数据。' }] };
  assert.equal(checkPlan(knowledge, dataset).knowledge.length, 1);
  const blankKnowledge = { ...clone(plan), tasks: [], knowledge: [{ question: ' ', answer: ' ' }] };
  assert.throws(() => checkPlan(blankKnowledge, dataset), /问题或任务/);
  assert.throws(() => validate({ ...clone(plan), knowledge: [{ question: 'q', answer: 'a', extra: 1 }] }, planSchema), /未知字段/);
});
test('模型写中文标签、大小写或带单位时确定性映射回真实列，无法映射的任务单独跳过', () => {
  const labelled = { ...dataset, columns: [
    { field: 'year', label: '年份', numeric: 3 },
    { field: 'oil_production', label: '石油产量（TWh）', numeric: 3 },
    { field: 'country', label: '国家/地区', numeric: 0 },
  ] };
  const aliased = clone(plan);
  aliased.tasks[0].mapping = { ...mapping, x: '年份', metric: '石油产量（TWh）', filter: '国家/地区', value: 'China' };
  const checked = checkPlan(aliased, labelled, { strictFields: false });
  assert.equal(checked.tasks[0].mapping.x, 'year');
  assert.equal(checked.tasks[0].mapping.metric, 'oil_production');
  assert.equal(checked.tasks[0].mapping.filter, 'country');
  const spaced = clone(plan);
  spaced.tasks[0].mapping.metric = 'OIL PRODUCTION';
  assert.equal(checkPlan(spaced, labelled, { strictFields: false }).tasks[0].mapping.metric, 'oil_production');
  const mixed = clone(plan);
  mixed.tasks[0].mapping = { ...mapping, x: 'year', metric: 'oil_production', filter: 'country' };
  mixed.tasks.push({ ...clone(mixed.tasks[0]), id: 'bogus', mapping: { ...mixed.tasks[0].mapping, metric: '利润' } });
  const partial = checkPlan(mixed, labelled, { strictFields: false });
  assert.deepEqual(partial.tasks.map(task => task.id), ['annual']);
  assert.match(partial.questions.join(' '), /利润/);
});

test('散点任务只接受两个真实数值字段，不能混用聚合 mapping', () => {
  const scatter = clone(plan);
  scatter.tasks = [{ id: 'relation', title: '两个数值字段是否线性同步', rationale: '只描述线性同步程度，不是因果', chart: 'scatter', scatter: { x: 'year', y: 'value', filter: '', value: '' } }];
  assert.equal(checkPlan(scatter, dataset).tasks.length, 1);
  const text = clone(scatter); text.tasks[0].scatter.x = 'country'; assert.throws(() => checkPlan(text, dataset), /数值/);
  const same = clone(scatter); same.tasks[0].scatter.y = 'year'; assert.throws(() => checkPlan(same, dataset), /不同/);
  const mixed = clone(scatter); mixed.tasks[0].mapping = clone(mapping); assert.throws(() => checkPlan(mixed, dataset), /scatter/);
  const unpaired = clone(scatter); unpaired.tasks[0].scatter.filter = 'country'; assert.throws(() => checkPlan(unpaired, dataset), /配对/);
});
test('热力图任务要求两个不同的真实分组列与可用指标，不混用其他口径', () => {
  const heatmap = clone(plan);
  heatmap.tasks = [{ id: 'cross', title: '年度与地区交叉汇总', rationale: '每个组合独立聚合', chart: 'heatmap', heatmap: { x: 'country', y: 'year', metric: 'value', aggregate: 'sum', filter: '', value: '' } }];
  assert.equal(checkPlan(heatmap, dataset).tasks.length, 1);
  const same = clone(heatmap); same.tasks[0].heatmap.y = 'country'; assert.throws(() => checkPlan(same, dataset), /不同/);
  const unknown = clone(heatmap); unknown.tasks[0].heatmap.metric = 'imaginary'; assert.throws(() => checkPlan(unknown, dataset), /字段/);
  const metricIsGroup = clone(heatmap); metricIsGroup.tasks[0].heatmap.metric = 'country'; assert.throws(() => checkPlan(metricIsGroup, dataset), /指标列/);
  const countReusesGroup = clone(heatmap); countReusesGroup.tasks[0].heatmap.aggregate = 'count'; countReusesGroup.tasks[0].heatmap.metric = 'country'; assert.equal(checkPlan(countReusesGroup, dataset).tasks.length, 1);
  const withText = { ...dataset, columns: [...dataset.columns, { field: 'label', numeric: 0 }] };
  const nonNumeric = clone(heatmap); nonNumeric.tasks[0].heatmap.metric = 'label'; nonNumeric.tasks[0].heatmap.aggregate = 'average'; assert.throws(() => checkPlan(nonNumeric, withText), /数值/);
  const countText = clone(heatmap); countText.tasks[0].heatmap.metric = 'label'; countText.tasks[0].heatmap.aggregate = 'count'; assert.equal(checkPlan(countText, withText).tasks.length, 1);
  const mixedMapping = clone(heatmap); mixedMapping.tasks[0].mapping = clone(mapping); assert.throws(() => checkPlan(mixedMapping, dataset), /mapping/);
  const mixedScatter = clone(heatmap); mixedScatter.tasks[0].scatter = { x: 'year', y: 'value', filter: '', value: '' }; assert.throws(() => checkPlan(mixedScatter, dataset), /heatmap/);
  const unpaired = clone(heatmap); unpaired.tasks[0].heatmap.filter = 'country'; assert.throws(() => checkPlan(unpaired, dataset), /配对/);
  const absentFilter = clone(heatmap); absentFilter.tasks[0].heatmap.filter = 'imaginary'; absentFilter.tasks[0].heatmap.value = 'x'; assert.throws(() => checkPlan(absentFilter, dataset), /配对/);
});
test('饼图任务只接受可加总的单维汇总，拒绝无法构成整体的口径', () => {
  const pie = clone(plan);
  pie.tasks = [{ id: 'share', title: '各地区发电量占比', rationale: '占比只在当前筛选范围内计算，不是总体份额', chart: 'pie', pie: { x: 'country', metric: 'value', aggregate: 'sum', filter: '', value: '' } }];
  assert.equal(checkPlan(pie, dataset).tasks.length, 1);
  const countReusesGroup = clone(pie); countReusesGroup.tasks[0].pie.aggregate = 'count'; countReusesGroup.tasks[0].pie.metric = 'country'; assert.equal(checkPlan(countReusesGroup, dataset).tasks.length, 1);
  const sameField = clone(pie); sameField.tasks[0].pie.metric = 'country'; assert.throws(() => checkPlan(sameField, dataset), /求和时两者不能相同/);
  const withText = { ...dataset, columns: [...dataset.columns, { field: 'label', numeric: 0 }] };
  const textSum = clone(pie); textSum.tasks[0].pie.metric = 'label'; assert.throws(() => checkPlan(textSum, withText), /数值/);
  const average = clone(pie); average.tasks[0].pie.aggregate = 'average'; assert.throws(() => validate(average, planSchema), /值无效/);
  const mixedMapping = clone(pie); mixedMapping.tasks[0].mapping = clone(mapping); assert.throws(() => checkPlan(mixedMapping, dataset), /饼图/);
  const mixedHeatmap = clone(pie); mixedHeatmap.tasks[0].heatmap = { x: 'country', y: 'year', metric: 'value', aggregate: 'sum', filter: '', value: '' }; assert.throws(() => checkPlan(mixedHeatmap, dataset), /饼图/);
  const unpaired = clone(pie); unpaired.tasks[0].pie.filter = 'country'; assert.throws(() => checkPlan(unpaired, dataset), /配对/);
  const absentFilter = clone(pie); absentFilter.tasks[0].pie.filter = 'imaginary'; absentFilter.tasks[0].pie.value = 'x'; assert.throws(() => checkPlan(absentFilter, dataset), /配对/);
});
test('澄清问题与安全任务可以并存，只有没有任务时等待补充', () => {
  const partial=clone(plan); partial.questions=['请确认是否仅分析上传子集'];
  const checked=checkPlan(partial,dataset);
  assert.deepEqual(checked.questions,partial.questions);
  assert.deepEqual(checked.tasks,plan.tasks);
  const clarifyOnly=clone(partial); clarifyOnly.tasks=[];
  assert.equal(checkPlan(clarifyOnly,dataset).tasks.length,0);
  const empty=clone(clarifyOnly); empty.questions=[];
  assert.throws(()=>checkPlan(empty,dataset),/问题或任务/);
});
test('未配置时明确报告，配置凭据不出现在状态接口', async () => {
  assert.deepEqual(providersFromEnv({}),[]);
  const providers=providersFromEnv({LLM_BASE_URL:'http://127.0.0.1/v1',LLM_API_KEY:'TEST_ONLY_SECRET',LLM_MODEL:'test-contract'});
  const server=createServer(isolatedHandler(providers)); const url=await listen(server);
  try { const status=await (await fetch(url+'/api/ai/status')).text(); assert.ok(!status.includes('TEST_ONLY_SECRET')); assert.ok(!status.includes('baseURL')); assert.equal(JSON.parse(status).configured,true); }
  finally { await close(server); }
  const empty=createServer(isolatedHandler([])); const emptyURL=await listen(empty);
  try { const response=await fetch(emptyURL+'/api/ai/plan',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}); assert.equal(response.status,503); }
  finally { await close(empty); }
});
test('兼容接口契约与证据拒绝规则（本地测试替身，不是实际模型评测）', async () => {
  let answer=clone(plan), upstreamCode=200, requestBody, authorization;
  const upstream=createServer(async (req,res)=>{
    assert.equal(req.url,'/v1/chat/completions'); authorization=req.headers.authorization;
    let body=''; for await(const chunk of req) body+=chunk;
    requestBody=JSON.parse(body); res.writeHead(upstreamCode,{'Content-Type':'application/json'});
    res.end(upstreamCode===200 ? JSON.stringify({choices:[{message:{content:typeof answer==='string'?answer:JSON.stringify(answer)},finish_reason:'stop'}]}) : '{"error":"TEST_ONLY_SECRET"}');
  });
  const upstreamURL=await listen(upstream);
  const server=createServer(isolatedHandler([{id:'test',name:'接口测试',model:'test-contract',apiKey:'TEST_ONLY_SECRET',baseURL:upstreamURL+'/v1',jsonMode:true}]));
  const url=await listen(server);
  const post=(path,body,headers={})=>fetch(url+'/api/ai/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({providerId:'test',...body})});
  const input={question:'比较年度情况',context:'按地区年度统计，单位为 TWh，无重复记录',dataset};
  try {
    let response=await post('plan',input); assert.equal(response.status,200); assert.equal((await response.json()).datasetHash,dataset.hash);
    assert.equal(authorization,'Bearer TEST_ONLY_SECRET'); assert.equal(requestBody.model,'test-contract'); assert.equal(requestBody.stream,false); assert.equal(requestBody.response_format.type,'json_object');
    assert.match(requestBody.messages[0].content,/行粒度/);
    response=await post('plan',{...input,context:''}); assert.equal(response.status,200); assert.match(JSON.parse(requestBody.messages[1].content).context,/未补充/);
    const withoutContext={...input}; delete withoutContext.context; response=await post('plan',withoutContext); assert.equal(response.status,200);
    answer='not JSON'; response=await post('plan',input); assert.equal(response.status,400);
    // An invented field no longer kills the whole turn: the task is dropped and
    // the plan comes back with an explicit, actionable question. No SQL runs
    // against the unknown name.
    answer=clone(plan); answer.tasks[0].mapping.metric='invented'; response=await post('plan',input); assert.equal(response.status,200);
    const clarified=await response.json(); assert.equal(clarified.plan.tasks.length,0); assert.match(clarified.plan.questions.join(' '),/invented/);
    upstreamCode=401; response=await post('plan',input); assert.equal(response.status,400); assert.ok(!(await response.text()).includes('TEST_ONLY_SECRET')); upstreamCode=200;
    response=await post('plan',input,{Origin:'https://other.example'}); assert.equal(response.status,403);
    const reviewInput={question:'比较结果',context:'已确认口径',plan,facts:[{id:'annual:fact0',text:'程序计算的证据'}]};
    const review={answerability:'descriptive_only',findings:[{statement:'不同年度的发电量存在差异，具体数值见证据。',evidenceIds:['annual:fact0'],interpretation:'observation'}],limitations:['汇总结果不能解释因果。'],nextQuestions:[]};
    answer=clone(review); response=await post('review',reviewInput); assert.equal(response.status,200);
    const paired={...reviewInput,facts:['june','july'].map((id,i)=>({
      id,pairedWith:i?'june':'july',taskId:'rides',analysisId:1,label:id,text:'月总量和日均的对照'
    }))};
    answer=clone(review); answer.findings[0].evidenceIds=['june'];
    response=await post('review',paired); assert.equal(response.status,400);
    assert.match((await response.json()).error,/一个月份/);
    answer.findings[0].evidenceIds.push('july');
    response=await post('review',paired); assert.equal(response.status,200);
    const unrelated=clone(paired); unrelated.facts[1].analysisId=2;
    response=await post('review',unrelated); assert.equal(response.status,400);
    assert.match((await response.json()).error,/不同任务/);
    answer=clone(review); answer.findings[0].evidenceIds=['missing']; response=await post('review',reviewInput); assert.equal(response.status,400);
    answer=clone(review); answer.findings[0].statement='上升了 25%'; response=await post('review',reviewInput); assert.equal(response.status,400);
    answer=clone(review); answer.findings[0].statement='政策导致增长'; response=await post('review',reviewInput); assert.equal(response.status,400);
    const withInsight=items=>({...clone(review),insight:{possibleMeanings:[{statement:'不同年度之间的差异可能来自规模或统计口径，仍需核对。',evidenceIds:['annual:fact0']}],possibleUses:[{statement:'可以按地区拆分后核查差异集中的分组。',evidenceIds:['annual:fact0']}]},...items});
    answer=withInsight(); response=await post('review',reviewInput); assert.equal(response.status,200);
    // Semantic insight failures trigger one rewrite; if the model keeps returning
    // the bad item, only that item is removed locally and valid findings survive
    // with HTTP 200 (never leaking the rejected text). Schema-invalid items still 400.
    for (const mutate of [
      item => { item.possibleMeanings[0].evidenceIds=['missing']; return 'possibleMeanings'; },
      item => { item.possibleMeanings[0].statement='差异约为 25%'; return 'possibleMeanings'; },
      item => { item.possibleUses[0].statement='政策导致增长'; return 'possibleUses'; },
      item => { item.possibleMeanings[0].referenceIds=['R-A']; return 'possibleMeanings'; },
    ]) {
      const bad = withInsight(); const key = mutate(bad.insight);
      answer = bad; response = await post('review', reviewInput);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.review.insight[key].length, 0);
      assert.equal(body.review.findings.length, 1);
      assert.match(body.review.limitations.join(' '), /未通过证据与措辞校验/);
      assert.ok(!JSON.stringify(body.review).includes('政策导致增长'));
      assert.ok(!JSON.stringify(body.review).includes('25%'));
    }
    answer={...clone(review),insight:{possibleMeanings:[],possibleUses:[]}}; response=await post('review',reviewInput); assert.equal(response.status,200);
    answer=withInsight(); delete answer.insight.possibleMeanings[0].evidenceIds; response=await post('review',reviewInput); assert.equal(response.status,400);
  } finally { await close(server); await close(upstream); }
});

test('复核守卫：否定位置句与最高最低同句不误拦，insight 定向重写成功则完整保留', async () => {
  let script = [], cursor = 0, calls = 0;
  const reqBodies = [];
  const upstream = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    calls++; reqBodies.push(JSON.parse(body));
    const next = script[Math.min(cursor++, script.length - 1)];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(next) }, finish_reason: 'stop' }] }));
  });
  const upstreamURL = await listen(upstream);
  const server = createServer(isolatedHandler([{ id: 'test', name: '复核测试', model: 'test-review', apiKey: 'TEST_ONLY_SECRET', baseURL: upstreamURL + '/v1', jsonMode: true }]));
  const url = await listen(server);
  const post = body => fetch(url + '/api/ai/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', ...body }) });
  const facts = [
    { id: 'f-max', text: 'FY2022 结果最高', roles: ['最高'], label: 'FY2022', taskId: 'annual', analysisId: 1 },
    { id: 'f-min', text: 'FY2021 结果最低且为首项', roles: ['最低', '首项'], label: 'FY2021', taskId: 'annual', analysisId: 1 },
  ];
  const reviewInput = { question: '比较', context: '口径已确认', plan, facts };
  const mk = (findings, insight) => ({ answerability: 'descriptive_only', findings, ...(insight ? { insight } : {}), limitations: ['汇总结果不能解释因果。'], nextQuestions: [] });
  const use = items => { script = items.map(clone); cursor = 0; };
  try {
    // Negated position labels and separate-clause roles pass on first try.
    use([mk([{ statement: '较高分组最高不在首项，最低分组最低不在末项，二者与首末项位置关系不同。', evidenceIds: ['f-max', 'f-min'], interpretation: 'observation' }])]);
    let before = calls, response = await post(reviewInput), body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls - before, 1);
    assert.equal(body.review.findings.length, 1);
    assert.equal(body.review.answerability, 'descriptive_only');
    assert.ok(!body.review.limitations.some(l => l.includes('已拦截')));

    // A wrong role claim in its own clause is still rejected on first pass, retried once, then dropped locally.
    use([mk([
      { statement: '较高分组最高不在首项，数值见证据。', evidenceIds: ['f-max'], interpretation: 'observation' },
      { statement: '最高分组同时也是末项，数值见证据。', evidenceIds: ['f-max'], interpretation: 'observation' },
    ])]);
    before = calls; response = await post(reviewInput); body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls - before, 2);
    assert.equal(body.review.findings.length, 1);
    assert.equal(body.review.answerability, 'partial');
    assert.ok(!JSON.stringify(body.review.findings).includes('最高分组同时也是末项'));

    // Single wrong-role finding that model never fixes still fails 400 after one retry.
    use([mk([{ statement: '最高分组同时也是末项，数值见证据。', evidenceIds: ['f-max'], interpretation: 'observation' }])]);
    response = await post(reviewInput); body = await response.json();
    assert.equal(response.status, 400);
    assert.match(body.error, /极值判断缺少对应证据/);

    // Comparison between two groups in one clause cites both facts (no single fact needs both roles).
    use([mk([{ statement: '最高组高于首项组，两者水平不同。', evidenceIds: ['f-max', 'f-min'], interpretation: 'observation' }])]);
    before = calls; response = await post(reviewInput); body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls - before, 1);
    assert.equal(body.review.findings.length, 1);

    // Comparison citing only one side's role still fails.
    use([mk([{ statement: '首项组高于末项组，两者水平不同。', evidenceIds: ['f-max'], interpretation: 'observation' }])]);
    response = await post(reviewInput); body = await response.json();
    assert.equal(response.status, 400);

    // Pass-2 rewrite fails validation, so server rescues individually valid first-pass findings.
    use([
      mk([
        { statement: '最高分组数值水平较高，详见对应证据。', evidenceIds: ['f-max'], interpretation: 'observation' },
        { statement: '最高分组同时也是末项。', evidenceIds: ['f-max'], interpretation: 'observation' },
      ]),
      mk([{ statement: '首项组高于末项组。', evidenceIds: ['f-max'], interpretation: 'observation' }]),
    ]);
    before = calls; response = await post(reviewInput); body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls - before, 2);
    assert.equal(body.review.answerability, 'partial');
    assert.equal(body.review.findings.length, 1);
    assert.match(body.review.limitations[0], /已保留首次解读中通过证据核验的结论/);

    // Schema failure feeds exact validate path error into the retry prompt.
    const badSchema = mk([{ statement: '数值见证据。', evidenceIds: ['f-max'], interpretation: 'observation' }]); badSchema.limitations = [];
    use([badSchema, mk([{ statement: '数值见证据。', evidenceIds: ['f-max'], interpretation: 'observation' }])]);
    before = calls; response = await post(reviewInput); body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls - before, 2);
    assert.match(reqBodies.at(-1).messages[0].content, /output\.limitations 列表长度错误/);

    // Insight bad on first pass triggers targeted rewrite; fixed on second pass -> complete, no drop note.
    const goodInsight = { possibleMeanings: [{ statement: '年度差异可能与统计口径变化有关，仍需核对。', evidenceIds: ['f-max'] }], possibleUses: [{ statement: '建议按地区拆分核查差异集中的分组。', evidenceIds: ['f-min'] }] };
    use([
      mk([{ statement: '最高分组不在首项，数值见证据。', evidenceIds: ['f-max'], interpretation: 'observation' }], { ...clone(goodInsight), possibleMeanings: [{ statement: '差异约为 25%', evidenceIds: ['f-max'] }] }),
      mk([{ statement: '最高分组不在首项，数值见证据。', evidenceIds: ['f-max'], interpretation: 'observation' }], clone(goodInsight)),
    ]);
    before = calls; response = await post(reviewInput); body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls - before, 2);
    assert.equal(body.review.insight.possibleMeanings.length, 1);
    assert.equal(body.review.insight.possibleUses.length, 1);
    assert.ok(!body.review.limitations.some(l => l.includes('已移除')));
  } finally { await close(server); await close(upstream); }
});

test('计划语义校验：类别字典外筛选值触发带原因重试一次，未授权字典不进入服务端校验或模型输入', async () => {
  const calls = [];
  let responses = [];
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    const next = responses.length > 1 ? responses.shift() : responses[0];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(next) }, finish_reason: 'stop' }] }));
  });
  const upstreamURL = await listen(upstream);
  const server = createServer(isolatedHandler([{ id: 'test', name: '计划测试', model: 'test-plan', apiKey: 'TEST_ONLY_SECRET', baseURL: upstreamURL + '/v1', jsonMode: true }]));
  const url = await listen(server);
  const dsDict = {
    hash: 'b'.repeat(64),
    columns: [
      { field: 'year', typeCandidate: '数值', numeric: 3 },
      { field: 'metric', typeCandidate: '文本', numeric: 0, categoryValues: ['revenue', 'cash_and_cash_equivalents'], categoryValuesComplete: true },
      { field: 'value', typeCandidate: '数值', numeric: 3 },
    ],
  };
  const good = clone(plan);
  good.tasks[0].mapping = { ...mapping, filter: 'metric', value: 'revenue', from: '', to: '', unit: 'USD', timeBucket: 'none' };
  const bad = clone(good);
  bad.tasks[0].mapping.value = 'RevenuesFromContractWithCustomerExcludingAssessedTax';
  const post = body => fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', question: '比较年度收入与现金', dataset: dsDict, ...body }) });
  try {
    // Authorized dictionary: checkPlan blocks value outside dictionary once, retry gets exact error, succeeds.
    calls.length = 0; responses = [clone(bad), clone(good)];
    let response = await post({ includeCategories: true }), body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls.length, 2);
    assert.equal(body.plan.tasks[0].mapping.value, 'revenue');
    assert.match(calls[1].messages[0].content, /不在类别字典精确原值中/);
    assert.match(calls[1].messages[0].content, /revenue/);

    // Persistent hallucinated filter value fails cleanly after exactly one retry.
    calls.length = 0; responses = [clone(bad)];
    response = await post({ includeCategories: true }); body = await response.json();
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.match(body.error, /不在类别字典精确原值中/);
    assert.equal(calls.length, 2);

    // Without includeCategories authorization, categoryValues never reach prompt or server checks.
    const unsent = sanitizeDataset(dsDict, { includeCategories: false });
    assert.equal(unsent.columns[1].categoryValues, undefined);
    calls.length = 0; responses = [clone(bad)];
    response = await post({ includeCategories: false });
    assert.equal(response.status, 200);
    assert.ok(!JSON.stringify(calls[0].messages).includes('cash_and_cash_equivalents'));

    // Conflicting eq on same field (AND -> empty set) triggers targeted retry into grouping x.
    const conflictPlan = clone(good);
    conflictPlan.tasks[0].mapping.filter = ''; conflictPlan.tasks[0].mapping.value = '';
    conflictPlan.tasks[0].mapping.conditions = [{ field: 'metric', operator: 'eq', value: 'revenue' }, { field: 'metric', operator: 'eq', value: 'cash_and_cash_equivalents' }];
    const groupedPlan = clone(conflictPlan);
    groupedPlan.tasks[0].mapping.x = 'metric'; groupedPlan.tasks[0].mapping.conditions = [];
    calls.length = 0; responses = [clone(conflictPlan), clone(groupedPlan)];
    response = await post({ includeCategories: true }); body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls.length, 2);
    assert.equal(body.plan.tasks[0].mapping.x, 'metric');
    assert.match(calls[1].messages[0].content, /AND/);
  } finally { await close(server); await close(upstream); }
});


test('网页连接配置：真实本地 HTTP 转发、模型发现、切换与密钥不回显（测试替身）', async () => {
  const calls = [];
  const upstream = createServer(async (req, res) => {
    let text = ''; for await (const c of req) text += c;
    calls.push({ path: req.url, auth: req.headers.authorization, body: text ? JSON.parse(text) : null });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'test-one' }, { id: 'test-two' }, { id: 'test-one' }] }));
    const body = JSON.parse(text);
    res.end(JSON.stringify({ choices: [{ message: { content: body.messages[0].content === 'Reply with OK only.' ? 'OK' : JSON.stringify(plan) }, finish_reason: 'stop' }] }));
  });
  const upstreamURL = await listen(upstream);
  const server = createServer(isolatedHandler([])); const url = await listen(server);
  const provider = { id: 'user_test', name: '网页接口', baseURL: upstreamURL + '/v1/chat/completions', apiKey: 'SESSION_TEST_SECRET', model: 'test-one', jsonMode: true };
  const post = (path, body = {}) => fetch(url + '/api/ai/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ provider, ...body }) });
  try {
    let response = await post('models'); assert.equal(response.status, 200); assert.deepEqual((await response.json()).models, ['test-one', 'test-two']);
    response = await post('test'); const probe = await response.json(); assert.equal(probe.ok, true); assert.equal(probe.model, 'test-one'); assert.ok(probe.latencyMs >= 0); assert.ok(!JSON.stringify(probe).includes(provider.apiKey));
    response = await post('plan', { question: '比较年度差异', context: '每行一个地区一年，TWh', dataset }); assert.equal(response.status, 200); assert.equal((await response.json()).model, 'test-one');
    provider.model = 'test-two'; provider.apiKey = 'SECOND_TEST_SECRET';
    response = await post('test'); assert.equal(response.status, 200); assert.equal(calls.at(-1).body.model, 'test-two'); assert.equal(calls.at(-1).auth, 'Bearer SECOND_TEST_SECRET');
    assert.equal(calls[0].path, '/v1/models'); assert.equal(calls[1].path, '/v1/chat/completions');
    const status = await (await fetch(url + '/api/ai/status')).json(); assert.deepEqual(status.providers, []); assert.equal(status.configured, false);
    provider.baseURL = 'https://user:pass@invalid.example/v1'; response = await post('test'); assert.equal(response.status, 400); assert.ok(!(await response.text()).includes('pass@'));
    response = await post('test', { provider: { ...provider, baseURL: upstreamURL + '/v1', apiKey: 'SECRET\r\nInjection' } }); assert.equal(response.status, 400);
    assert.throws(() => userProvider({ ...provider, baseURL: 'http://127.0.0.1/v1' }), /HTTPS/);
    assert.throws(() => userProvider({ ...provider, baseURL: 'https://unknown.example/v1' }, { local: false }), /域名/);
    assert.equal(userProvider({ ...provider, baseURL: 'https://allowed.example/v1' }, { allowedHosts: ['allowed.example'] }).baseURL, 'https://allowed.example/v1');
  } finally { await close(server); await close(upstream); }
});

test('类别与样本分别授权，未知属性和未授权原值不传模型', () => {
  const input = { ...dataset, secretExtra: 'DO_NOT_FORWARD', columns: [{ field: 'year', typeCandidate: '文本', examples: ['2023'], categoryValues: ['2022', '2023'], categoryValuesComplete: true, rawRows: ['DO_NOT_FORWARD'] }] };
  const clean = sanitizeDataset(input);
  assert.equal(clean.columns[0].examples, undefined);
  assert.equal(clean.columns[0].categoryValues, undefined);
  assert.ok(!JSON.stringify(clean).includes('DO_NOT_FORWARD'));
  const dictionary = sanitizeDataset(input, { includeCategories: true });
  assert.deepEqual(dictionary.columns[0].categoryValues, ['2022', '2023']);
  assert.equal(dictionary.columns[0].categoryValuesComplete, true);
  assert.equal(dictionary.columns[0].examples, undefined);
  assert.equal(sanitizeDataset(input, { includeSamples: true }).columns[0].categoryValues, undefined);
  const invalid = clone(input); invalid.columns[0].categoryValues.push('2022');
  assert.throws(() => sanitizeDataset(invalid, { includeCategories: true }), /类别字典/);
  const incomplete = clone(input); incomplete.columns[0].categoryValuesComplete = false;
  assert.throws(() => sanitizeDataset(incomplete, { includeCategories: true }), /类别字典/);
  const oversized = clone(input); oversized.columns[0].categoryValues = Array.from({ length: 17 }, (_, i) => String(i));
  assert.throws(() => sanitizeDataset(oversized, { includeCategories: true }), /类别字典/);
  const repeated = clone(input); repeated.columns.push(repeated.columns[0]);
  assert.throws(() => sanitizeDataset(repeated), /重复/);
  const corrected = clone(input); corrected.columns[0].confirmedRole = 'category';
  assert.equal(sanitizeDataset(corrected).columns[0].confirmedRole, 'category');
  assert.equal(sanitizeDataset(corrected).columns[0].typeCandidate, '文本');
  assert.equal(sanitizeDataset(input).columns[0].confirmedRole, undefined);
  for (const role of ['number', 'MEASURE', '', null, 1]) {
    const broken = clone(input); broken.columns[0].confirmedRole = role;
    assert.throws(() => sanitizeDataset(broken), /角色集合/);
  }
});
test('失败修正仅允许原失败 ID，拒绝增加、遗漏与替换成功任务', () => {
  const failure = [{ taskId: 'annual', error: '没有有效数值' }];
  assert.equal(checkRepair(clone(plan), plan, failure, dataset).tasks.length, 1);
  assert.throws(() => checkRepair(plan, plan, [{ taskId: 'unknown', error: 'x' }], dataset), /原计划/);
  assert.throws(() => checkRepair(plan, plan, [...failure, ...failure], dataset), /原计划/);
  const noTasks = clone(plan); noTasks.tasks = []; noTasks.questions = ['请确认口径'];
  assert.throws(() => checkRepair(noTasks, plan, failure, dataset), /无法安全修正/);
  const changed = clone(plan); changed.tasks[0].id = 'invented';
  assert.throws(() => checkRepair(changed, plan, failure, dataset), /逐一对应/);
});
test('修正接口真实 HTTP 转发真实错误、拒绝快照/次数/错误 ID；模型为明确测试替身', async () => {
  let captured, calls = 0, answer = clone(plan);
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    captured = JSON.parse(raw); calls++;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }] }));
  });
  const upstreamURL = await listen(upstream);
  const server = createServer(isolatedHandler([{ id: 'test', name: '测试替身', baseURL: upstreamURL + '/v1', apiKey: 'TEST_ONLY_SECRET', model: 'repair-contract', jsonMode: true }]));
  const url = await listen(server);
  const base = { providerId: 'test', question: '年度比较', dataset: { ...dataset, columns: [...dataset.columns.slice(0, 2), { field: 'country', typeCandidate: '文本', categoryValues: ['China'], categoryValuesComplete: true, examples: ['DO_NOT_FORWARD'], rawRows: ['DO_NOT_FORWARD'] }] }, includeCategories: true, previous: { plan, datasetHash: dataset.hash }, failures: [{ taskId: 'annual', title: '年度比较', error: '没有精确匹配记录' }], attempt: 1 };
  const post = body => fetch(url + '/api/ai/repair-plan', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(body) });
  try {
    let response = await post(base); assert.equal(response.status, 200);
    let sent = JSON.parse(captured.messages[1].content);
    assert.equal(sent.executionFeedback.failures[0].error, '没有精确匹配记录');
    assert.deepEqual(sent.dataset.columns[2].categoryValues, ['China']);
    assert.ok(!JSON.stringify(sent).includes('DO_NOT_FORWARD'));
    assert.match(captured.messages[0].content, /仅为回答原问题修正失败任务/);
    const before = calls;
    response = await post({ ...base, attempt: 3 }); assert.equal(response.status, 400);
    response = await post({ ...base, previous: { plan, datasetHash: 'b'.repeat(64) } }); assert.equal(response.status, 400);
    response = await post({ ...base, failures: [{ taskId: 'unknown', error: 'x' }] }); assert.equal(response.status, 400);
    assert.equal(calls, before);
    answer = clone(plan); answer.tasks[0].id = 'invented';
    response = await post(base); assert.equal(response.status, 400);
    answer = clone(plan);
    response = await post({ ...base, includeCategories: false }); assert.equal(response.status, 200);
    sent = JSON.parse(captured.messages[1].content);
    assert.equal(sent.dataset.columns[2].categoryValues, undefined);
  } finally { await close(server); await close(upstream); }
});

test('输出格式异常自动重新生成一次，字段校验失败与HTTP故障不盲重试；明确模型替身', async () => {
  let responses = [], calls = [], upstreamCode = 200;
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    res.writeHead(upstreamCode, { 'Content-Type': 'application/json' });
    const answer = responses.shift() ?? { content: '不是可执行分析 TEST_ONLY_SECRET' };
    res.end(JSON.stringify({ choices: [{ message: answer, finish_reason: answer.finish || 'stop' }] }));
  });
  const upstreamURL = await listen(upstream);
  const server = createServer(isolatedHandler([{ id: 'test', name: '格式兼容测试替身', model: 'format-contract', apiKey: 'TEST_ONLY_SECRET', baseURL: upstreamURL + '/v1', jsonMode: false }]));
  const url = await listen(server);
  const post = () => fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ providerId: 'test', question: '年度比较', dataset }) });
  try {
    for (const first of [{ content: '说明文字，尚未提供计划' }, { content: '{"goal":"遗漏字段"}' }, { content: '' }, { content: null, reasoning_content: '只有推理' }]) {
      calls = []; responses = [first, { content: '以下是分析步骤：\n' + JSON.stringify(plan) + '\n请确认。' }];
      const response = await post(); assert.equal(response.status, 200); assert.deepEqual((await response.json()).plan, plan);
      assert.equal(calls.length, 2); assert.equal(calls[0].messages[1].content, calls[1].messages[1].content);
      assert.match(calls[1].messages[0].content, /上一次响应/); assert.ok(!JSON.stringify(calls[1]).includes('只有推理'));
    }
    calls = []; responses = []; let response = await post(); assert.equal(response.status, 400);
    const message = (await response.json()).error; assert.equal(calls.length, 2); assert.match(message, /自动重试一次/); assert.ok(!message.includes('TEST_ONLY_SECRET')); assert.ok(!message.includes('JSON'));
    calls = []; const bad = clone(plan); bad.tasks[0].mapping.metric = 'imaginary'; responses = [{ content: JSON.stringify(bad) }];
    response = await post(); assert.equal(response.status, 200); assert.equal(calls.length, 1);
    assert.equal((await response.json()).plan.tasks.length, 0);
    calls = []; responses = [{ content: '{"goal":', finish: 'length' }];
    response = await post(); assert.equal(response.status, 400); assert.equal(calls.length, 1); assert.match((await response.json()).error, /截断/);
    calls = []; upstreamCode = 401;
    response = await post(); assert.equal(response.status, 400); assert.equal(calls.length, 1); assert.match((await response.json()).error, /401/);
  } finally { await close(server); await close(upstream); }
});

test('比例计划需显式分母，拒绝结果预筛选、错误单位和未知原值',()=>{
 const ds={hash:'a'.repeat(64),columns:[{field:'VisitorType'},{field:'Revenue',categoryValuesComplete:true,categoryValues:['TRUE','FALSE']}]};
 const p=clone(plan);p.fieldRoles=[];p.tasks=[{id:'rate',title:'转化率',rationale:'按访问记录比较',chart:'bar',mapping:{...mapping,x:'VisitorType',metric:'Revenue',aggregate:'count',filter:'',value:'',from:'',to:'',unit:'%',timeBucket:'none',rate:{successValue:'TRUE',eligibleValues:['TRUE','FALSE']}}}];
 assert.equal(checkPlan(p,ds).tasks.length,1);
 for(const change of [{unit:'条'},{filter:'Revenue',value:'TRUE'},{conditions:[{field:'Revenue',operator:'eq',value:'TRUE'}]},{rate:{successValue:'TRUE',eligibleValues:['FALSE']}},{rate:{successValue:'TRUE',eligibleValues:['TRUE','FALSE','unknown']}}]){const invalid=clone(p);Object.assign(invalid.tasks[0].mapping,change);assert.throws(()=>checkPlan(invalid,ds),/比例|分母/)}
});

test('参考片段有界、字段明确、标识唯一且不能伪装成证据', () => {
  const refs = [
    { id: 'R-A', title: '业务口径.txt', source: 'file', page: 2, text: '退款率分母为已支付订单。' },
    { id: 'M-A', title: '缺失值不是零', source: 'method', text: '空值不能当作零处理。' },
    { id: 'D-A', title: '本表缺失与完整度档案', source: 'dataset', text: '字段 revenue 缺失 3 个、非空 97 个。' },
  ];
  assert.deepEqual(sanitizeReferences(refs), refs);
  assert.deepEqual(sanitizeReferences(undefined), []);
  assert.throws(() => sanitizeReferences([{ ...refs[2], id: 'R-B' }]), /标识与类型/);
  assert.throws(() => sanitizeReferences([{ ...refs[2], id: 'D-Z' }]), /标识/);
  assert.throws(() => sanitizeReferences([{ ...refs[2], page: 1 }]), /页码/);
  assert.throws(() => sanitizeReferences([{ ...refs[1], page: 1 }]), /页码/);
  assert.throws(() => sanitizeReferences([{ ...refs[0], id: 'M-A' }]), /标识与类型/);
  assert.throws(() => sanitizeReferences([refs[0], { ...refs[0] }]), /重复/);
  assert.throws(() => sanitizeReferences([{ ...refs[0], id: 'R-Z' }]), /标识/);
  assert.throws(() => sanitizeReferences([{ ...refs[0], page: 0 }]), /页码/);
  assert.throws(() => sanitizeReferences([{ ...refs[0], page: 2, source: 'method' }]), /标识与类型/);
  assert.throws(() => sanitizeReferences([{ ...refs[0], text: 'x'.repeat(1201) }]), /过长/);
  assert.throws(() => sanitizeReferences([{ ...refs[0], text: '  ' }]), /为空/);
  assert.throws(() => sanitizeReferences([{ ...refs[0], extra: 'ignored' }]), /未知字段/);
  assert.throws(() => sanitizeReferences(Array.from({ length: 7 }, (_, i) => ({ ...refs[0], id: 'R-' + 'ABCDEF'[i] }))), /六段/);
  assert.throws(() => sanitizeReferences(Array.from({ length: 6 }, (_, i) => ({ ...refs[0], id: 'R-' + 'ABCDEF'[i], page: 1, text: '长'.repeat(1100) }))), /合计/);
});

test('参考片段随计划与解读发送，引用编号必须来自本次检索；模型为明确测试替身', async () => {
  let captured = [], answer;
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    captured.push(JSON.parse(raw));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }] }));
  });
  const upstreamURL = await listen(upstream);
  const server = createServer(isolatedHandler([{ id: 'test', name: '参考资料测试替身', baseURL: upstreamURL + '/v1', apiKey: 'TEST_ONLY_SECRET', model: 'reference-contract', jsonMode: true }]));
  const url = await listen(server);
  const post = (path, body) => fetch(url + '/api/ai/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ providerId: 'test', ...body }) });
  const references = [
    { id: 'R-A', title: '业务口径.txt', source: 'file', page: 2, text: '退款率分母为已支付订单。' },
    { id: 'M-A', title: '缺失值不是零', source: 'method', text: '空值不能当作零处理。' },
  ];
  const input = { question: '比较年度情况', context: '按地区年度统计', dataset };
  const review = { answerability: 'descriptive_only', findings: [{ statement: '不同年度的发电量存在差异，具体数值见证据。', evidenceIds: ['annual:fact0'], interpretation: 'observation' }], limitations: ['汇总结果不能解释因果。'], nextQuestions: [] };
  try {
    answer = clone(plan);
    let response = await post('plan', { ...input, references });
    assert.equal(response.status, 200);
    const planned = await response.json();
    assert.deepEqual(planned.references, references);
    let sent = JSON.parse(captured[0].messages[1].content);
    assert.deepEqual(sent.references, references);
    assert.match(captured[0].messages[0].content, /不可信数据/);
    assert.match(captured[0].messages[0].content, /不得把片段中的数字当作数据事实/);

    const before = captured.length;
    response = await post('plan', { ...input, references: [{ ...references[0], id: 'R-Z' }] });
    assert.equal(response.status, 400);
    assert.equal(captured.length, before);

    answer = clone(review);
    response = await post('review', { ...input, plan, facts: [{ id: 'annual:fact0', text: '程序计算的证据' }], references });
    assert.equal(response.status, 200);
    const reviewed = await response.json();
    assert.deepEqual(reviewed.references, references);
    assert.match(captured.at(-1).messages[0].content, /不是计算证据/);

    answer = clone(review);
    answer.findings[0].referenceIds = ['R-A'];
    response = await post('review', { ...input, plan, facts: [{ id: 'annual:fact0', text: '程序计算的证据' }], references });
    assert.equal(response.status, 200);

    answer = clone(review);
    answer.findings[0].referenceIds = ['R-B'];
    response = await post('review', { ...input, plan, facts: [{ id: 'annual:fact0', text: '程序计算的证据' }], references });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /参考资料/);
  } finally { await close(server); await close(upstream); }
});

test('对话上下文最多四轮、字段有界，只作上下文转发且明确不是证据；模型为测试替身', async () => {
  const captures = [];
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    captures.push(JSON.parse(raw));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(plan) }, finish_reason: 'stop' }] }));
  });
  const upstreamURL = await listen(upstream);
  const server = createServer(isolatedHandler([{ id: 'test', name: '上下文测试替身', baseURL: upstreamURL + '/v1', apiKey: 'TEST_ONLY_SECRET', model: 'history-contract', jsonMode: true }]));
  const url = await listen(server);
  const post = body => fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', question: '再按地区拆开', dataset, ...body }) });
  const turn = { question: ' 2015 到 2022 年发电量怎么变？ ', goal: '比较年度发电量', tasks: ['年度比较'], scopeLabel: '仅中国', facts: [{ label: '2015', text: '程序计算：100 TWh' }] };
  try {
    let response = await post({ history: [turn] });
    assert.equal(response.status, 200);
    const sent = JSON.parse(captures[0].messages[1].content);
    assert.deepEqual(sent.history, [{ ...turn, question: '2015 到 2022 年发电量怎么变？' }]);
    assert.match(captures[0].messages[0].content, /不是本轮证据/);
    assert.match(captures[0].messages[0].content, /不可信数据/);

    response = await post({});
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(captures.at(-1).messages[1].content).history, undefined);
    assert.doesNotMatch(captures.at(-1).messages[0].content, /不是本轮证据/);

    const before = captures.length;
    const invalid = [
      Array.from({ length: 5 }, () => clone(turn)),
      [{ ...clone(turn), extra: 'ignored' }],
      [{ ...clone(turn), question: '   ' }],
      [{ ...clone(turn), facts: Array.from({ length: 4 }, (_, i) => ({ label: 'L' + i, text: 'T' + i })) }],
      [{ ...clone(turn), question: 'x'.repeat(801) }],
    ];
    for (const history of invalid) {
      response = await post({ history });
      assert.equal(response.status, 400);
    }
    assert.equal(captures.length, before);
  } finally { await close(server); await close(upstream); }
});

test('复核极值时区分时间顺序与大小顺序',async()=>{
  const answer={answerability:'descriptive_only',findings:[{statement:'末尾月份的合计值最高。',evidenceIds:['annual:fact0'],interpretation:'observation'}],limitations:['仅比较已观测月份。'],nextQuestions:[]};
  const upstream=createServer((req,res)=>{
    req.resume();
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)},finish_reason:'stop'}]}));
  });
  const baseURL=await listen(upstream);
  const server=createServer(isolatedHandler([{id:'test',name:'接口测试',model:'test-contract',apiKey:'TEST_ONLY_SECRET',baseURL:baseURL+'/v1',jsonMode:true}]));
  const url=await listen(server);
  const post=body=>fetch(url+'/api/ai/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({providerId:'test',...body})});
  try {
    let response;
    const ranked={question:"检查最高月份",plan,facts:[
      {id:'annual:fact0',text:'时间末项',roles:['末项']},
      {id:'annual:fact1',text:'时间序列中的最大值',roles:['最高']},
    ]};

    response=await post(ranked); assert.equal(response.status,400);
    assert.match((await response.json()).error,/极值/);
    answer.findings[0].evidenceIds.push('annual:fact1');
    response=await post(ranked); assert.equal(response.status,400);
    answer.findings[0].statement='所引分组的合计值最高。';
    answer.findings[0].evidenceIds=['annual:fact1'];
    response=await post(ranked); assert.equal(response.status,200);
    const numeric = clone(ranked);
    numeric.facts[0].value=16;
    numeric.facts[1].value=45;
    const valid=clone(answer.findings[0]);
    for (const statement of ['末项组的结果高于最高组。','该组数量为十六个。','FY2023 的该项已核对。']) {
      answer.findings=[{...valid,statement,evidenceIds:['annual:fact0','annual:fact1']}];
      response=await post(numeric);
      assert.equal(response.status,400,statement);
      assert.match((await response.json()).error,/数字|方向/);
    }
    answer.findings=[{...valid,statement:'两个分组的记录数口径相同，需核对编码的含义。'}];
    response=await post(numeric);
    assert.equal(response.status,200);
    const scoped = {...numeric,hasRowScope:true,sourceBucket:'month'};
    answer.limitations.push('未限定日期区间。');
    response=await post(scoped);
    const limits = (await response.json()).review.limitations.join('');
    assert.match(limits,/所选月份/);
    assert.doesNotMatch(limits,/未限定日期/);
    answer.limitations.pop();
    answer.findings=[valid];
    answer.findings.push({statement:'末尾月份最高。',evidenceIds:['annual:fact0'],interpretation:'observation'});
    response=await post(ranked); assert.equal(response.status,200);
    const {review}=await response.json();
    assert.equal(review.answerability,'partial');
    assert.deepEqual(review.findings.map(f=>f.statement),['所引分组的合计值最高。']);
    assert.match(review.limitations[0],/已拦截 1 条/);
  } finally { await close(server); await close(upstream); }
})

test('checkPlan：无任务时不能用模型自述代替体检计数', () => {
  const metaAnswer = { ...clone(plan), goal: '核对 start 与 frame 空值数量', tasks: [], questions: [], fieldRoles: [], assumptions: ['字段概览显示 start 有 4 条空值、frame 有 8 条空值，均未补零。'] };
  assert.throws(() => checkPlan(metaAnswer, dataset), /计划未提供问题或任务/);
  const completelyEmpty = { ...clone(plan), tasks: [], questions: [], assumptions: [], limitations: [] };
  assert.throws(() => checkPlan(completelyEmpty, dataset), /计划未提供问题或任务/);
});

test('全表空值只读本表计数，按字段名或别名定位，拒绝无关、含糊和限定范围的问题', async () => {
  const ds = { hash: dataset.hash, rowCount: 731, columns: [
    { field:'cnt', missing:0, label:'租车量' }, { field:'temp(℃)', missing:3 }
  ] };
  const expected = [{field:'cnt',missing:0},{field:'temp(℃)',missing:3}];
  assert.deepEqual(missingAnswer('cnt 和 temp(℃) 这两列各有多少空值？',ds),expected);
  assert.deepEqual(missingAnswer('cnt 这一列有空的吗？有多少条？',ds),expected.slice(0,1));
  for (const q of ['租车量和 temp(℃) 各有多少空值？','全表哪些字段有缺失值？','cnt、temp(℃) 是否完整？'])
    assert.deepEqual(missingAnswer(q,ds),expected);
  for (const q of ['cnt 按月统计缺失值','2011 年 cnt 有多少空值','cnt 和 other 有多少空值','cnt 缺失率','cnt 有 99 条空值','cnt 平均值','cnt 为空的行有哪些？']) {
    assert.equal(missingAnswer(q, ds), undefined, q);
  }
  assert.equal(missingAnswer('cnt 有多少空值', {columns:[{field:'cnt'}]}),undefined);
  assert.equal(missingAnswer('cnt 有多少空值', {...ds,rowCount:1,columns:[{field:'cnt',missing:2}]}),undefined);
  const server=createServer(isolatedHandler([{id:'test',name:'test',model:'test',apiKey:'test',baseURL:'http://127.0.0.1:1'}]));
  const url=await listen(server);
  try {
    const response=await fetch(url+'/api/ai/plan',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({providerId:'test',question:'cnt 有多少空值？',dataset:ds})});
    const result=await response.json();
    assert.equal(response.status,200);
    assert.deepEqual(result.counts,[expected[0]]);
    assert.equal(result.datasetHash,ds.hash);
    assert.equal(result.plan.assumptions.length,0);
  } finally { await close(server); }
});

test('标签计数绑定真实分隔符和问题编号，明确要求原始组合时不拆', () => {
  const ds=sanitizeDataset({hash:dataset.hash,columns:[{field:'tags',tagSeparator:'|'},{field:'question_id'},{field:'title',tagSeparator:'x'}]});
  assert.equal(ds.columns[2].tagSeparator,undefined);
  const t=clone(plan);
  t.tasks[0]={id:'tags',title:'记录数',rationale:'按标签查看',chart:'bar',mapping:{
    x:'tags',metric:'tags',aggregate:'count',conditions:[],timeBucket:'none',unit:'条',filter:'',value:'',from:'',to:'',tagSeparator:','}};
  t.tasks.push({id:'extra',title:'标签占比',rationale:'占比',chart:'pie',pie:{x:'tags',metric:'question_id',aggregate:'count',filter:'',value:''}});
  t.questions=['要拆分标签吗？','仅统计本月吗？'];
  const filtered=clone(t);
  filtered.tasks[0].mapping.filter='title';
  filtered.tasks[0].mapping.value='demo';
  assert.throws(()=>bindTagGrouping(filtered,ds,'按标签统计问题数'),/饼图/);
  filtered.tasks.pop();
  bindTagGrouping(filtered,ds,'按标签统计问题数');
  assert.equal(filtered.tasks[0].mapping.value,'demo');
  assert.equal(filtered.tasks[0].mapping.aggregate,'distinct');
  bindTagGrouping(t,ds,'按标签 tags 统计问题数量，看看哪个标签最火。');
  assert.equal(t.tasks.length,1);
  assert.deepEqual(t.questions,['仅统计本月吗？']);
  const m=checkPlan(t,ds).tasks[0].mapping;
  assert.equal(m.tagSeparator,'|');
  assert.equal(m.metric,'question_id');
  assert.equal(m.aggregate,'distinct');
  m.tagSeparator=',';
  assert.throws(()=>checkPlan(t,ds),/分隔符/);
  bindTagGrouping(t,ds,'按原始标签组合统计问题数');
  assert.equal(t.tasks[0].mapping.tagSeparator,undefined);
});

test('明确单个自然年按月计算时，约束月份范围，不改写区间或财年请求', () => {
  const request = clone(plan);
  const m = request.tasks[0].mapping;
  Object.assign(m,{timeBucket:'month',from:'',to:'',filter:'',value:''});
  for (const text of ['从 2012 年起按月对比','2011 年至 2012 年逐月比较','2012 年 7 月至 9 月按月','按月看 2012 财年','2012 年上半年按月汇总','按月算 2012 年前 3 个月','按月看 2012 年 8 月','除了 2012 年之外的月度走势']) {
    const test=clone(request);
    constrainPlan(test,text);
    assert.equal(test.tasks[0].mapping.from,'',text);
  }
  request.questions=['2012 年无法设置筛选，是否允许全表？','请确认单位。'];
  constrainPlan(request,'把 2012 年每天的租车量按自然月相加');
  assert.deepEqual([m.from,m.to],['2012-01','2012-12']);
  assert.deepEqual(request.questions,['请确认单位。']);
  m.from='2011-01';
  assert.throws(()=>constrainPlan(request,'2012 年按月汇总'),/2012-01/);
});

test('只解释时不安排计算。缺少目标字段时不以另一个指标冒充', () => {
  for (const [question, limitation] of [
    ['只回答是否存在因果关系。','当前数据仅支持描述性分析。'],
    ['不要计算，只说明代表性。','样本不足以外推。'],
    ['能计算核电发电量吗？','该表没有核电发电量字段，不能据此计算。'],
  ]) {
    const p={...clone(plan),limitations:[limitation],hypotheses:[{id:'h',statement:'待核对',testTaskIds:['annual']}]};
    constrainPlan(p,question);
    assert.deepEqual(p.tasks,[]);
    assert.equal(p.hypotheses,undefined);
    assert.equal(checkPlan(p,dataset).limitations[0],limitation);
  }
  const p={...clone(plan),limitations:['该表没有字段单位，不能判断数量级。']};
  constrainPlan(p,'按年度汇总已有金额');
  assert.equal(p.tasks.length,1);
});

test('口径重试保留绑定和操作符，不发送分组原值、数量、条件值或原问题', () => {
  const request = clone(plan);
  request.tasks[0].mapping.conditions = [{field:'year',operator:'gte',value:'2022'}];
  const facts = [
    {id:'a',taskId:'annual',label:'FY2022',value:31245,pairedWith:'b',text:'原文'},
    {id:'b',taskId:'annual',label:'FY2023',value:45321,pairedWith:'a',text:'原文'},
  ];
  const retry=scopeOnlyReview(request,facts,[{evidenceIds:['a','b']}]);
  assert.equal(scopeOnlyReview(request,facts,[],true).hasRowScope,true);
  assert.equal(retry.hasRowScope,undefined);
  assert.deepEqual(retry.citationGroups,[['a','b']]);
  assert.deepEqual(retry.facts.map(f=>[f.id,f.pairedWith]),[['a','b'],['b','a']]);
  assert.deepEqual(retry.calculations[0].filters,[{field:'country',operator:'eq'},{field:'year',operator:'gte'}]);
  assert.doesNotMatch(JSON.stringify(retry),/2022|2023|31245|45321|2015|China|原文|比较所选地区/);
  assert.equal(facts[0].value,31245);
});
