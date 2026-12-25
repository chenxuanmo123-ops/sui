import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createProfileStore } from '../server/profile-store.mjs';
import { createAiHandler } from '../server/ai.mjs';

const dataset = { hash: 'b'.repeat(64), columns: [{ field: 'year', numeric: 3 }, { field: 'value', numeric: 3 }, { field: 'country', numeric: 0 }] };
const mapping = { x: 'year', metric: 'value', filter: 'country', value: 'China', from: '2015', to: '2022', unit: 'TWh', aggregate: 'sum', timeBucket: 'year', conditions: [] };
const plan = { goal: '比较所选地区的年度发电量', scene: '年度能源统计', grain: '每行是一个地区一年', fieldRoles: [{ field: 'year', meaning: '统计年', role: 'time' }], assumptions: [], questions: [], tasks: [{ id: 'annual', title: '年度比较', rationale: '回答年度变化问题', chart: 'line', mapping }], limitations: ['仅描述统计，不判断原因'] };
const clone = v => structuredClone(v);

async function listen(server) { await new Promise(r => server.listen(0, '127.0.0.1', r)); return 'http://127.0.0.1:' + server.address().port; }
async function close(server) { await new Promise(r => { server.close(r); server.closeAllConnections(); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function readSSE(response) {
  const events = [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('data:')) events.push(JSON.parse(line.slice(5)));
  }
  return events;
}

function okPlan(res) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(clone(plan)), finish_reason: 'stop' } }] }));
}

test('幂等 requestId：并发流式与非流式请求共享同一次模型调用', async () => {
  let calls = 0;
  const upstream = createServer(async (req, res) => { calls++; await sleep(220); okPlan(res); });
  const upstreamBase = await listen(upstream);
  const handler = createAiHandler([{ id: 'test', name: '测试模型', model: 'test-idem', apiKey: 'TEST_ONLY_SECRET', baseURL: upstreamBase + '/v1', jsonMode: true }], {
    store: createProfileStore(resolve('artifacts', 'test-idem-' + randomUUID(), 'models.json')),
  });
  const server = createServer(handler);
  const url = await listen(server);
  const rid = 'req_' + randomUUID().replace(/-/g, '');
  const post = (stream) => fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', question: '比较年度情况', dataset, requestId: rid, ...(stream ? { stream: true } : {}) }) });
  try {
    const [r1, r2] = await Promise.all([post(false), post(true)]);
    assert.equal(r1.status, 200);
    const j1 = await r1.json();
    assert.equal(r2.status, 200);
    const events = await readSSE(r2);
    const done = events.find(e => e.kind === 'done');
    assert.ok(done, 'stream response contains done event');
    assert.equal(j1.plan.goal, plan.goal);
    assert.equal(done.result.plan.goal, plan.goal);
    assert.equal(calls, 1, 'model called only once for concurrent same requestId');
  } finally { await close(upstream); await close(server); }
});

test('幂等结果跨 createAiService 实例缓存（模拟 Cloudflare 每请求新建 service）', async () => {
  let calls = 0;
  const upstream = createServer(async (req, res) => { calls++; await sleep(40); okPlan(res); });
  const upstreamBase = await listen(upstream);
  const providers = [{ id: 'test', name: '测试模型', model: 'test-idem', apiKey: 'TEST_ONLY_SECRET', baseURL: upstreamBase + '/v1', jsonMode: true }];
  const s1 = createServer(createAiHandler(providers, { store: createProfileStore(resolve('artifacts', 'test-idem-' + randomUUID(), 'models.json')) }));
  const s2 = createServer(createAiHandler(providers, { store: createProfileStore(resolve('artifacts', 'test-idem-' + randomUUID(), 'models.json')) }));
  const u1 = await listen(s1), u2 = await listen(s2);
  const rid = 'req_' + randomUUID().replace(/-/g, '');
  const body = { providerId: 'test', question: '比较年度情况', dataset, requestId: rid };
  const post = (base, b) => fetch(base + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  try {
    const r1 = await post(u1, body);
    const j1 = await r1.json();
    // Second request hits a brand new service instance and a stream flag change: must reuse cached result.
    const r2 = await post(u2, { ...body, stream: true });
    const events = await readSSE(r2);
    const done = events.find(e => e.kind === 'done');
    assert.ok(done, 'cached stream replay emits done');
    assert.equal(done.result.generatedAt, j1.generatedAt, 'identical generatedAt proves cached result was reused');
    assert.equal(calls, 1, 'upstream called once across service instances');

    // Different requestId -> fresh model run even for identical prompt body.
    await post(u1, { ...body, requestId: 'req_' + randomUUID().replace(/-/g, '') });
    assert.equal(calls, 2, 'new requestId triggers a fresh model call');
  } finally { await close(upstream); await close(s1); await close(s2); }
});

test('同一 requestId 不同请求体不串缓存；失败结果不缓存', async () => {
  let failNext = true, calls = 0;
  const upstream = createServer(async (req, res) => {
    calls++;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: failNext ? 'not JSON' : JSON.stringify(clone(plan)), finish_reason: 'stop' } }] }));
  });
  const u = await listen(upstream);
  const server = createServer(createAiHandler([{ id: 'test', name: '测试模型', model: 'test-idem', apiKey: 'TEST_ONLY_SECRET', baseURL: u + '/v1', jsonMode: true }], {
    store: createProfileStore(resolve('artifacts', 'test-idem-' + randomUUID(), 'models.json')),
  }));
  const url = await listen(server);
  const rid = 'req_' + randomUUID().replace(/-/g, '');
  const post = b => fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', ...b }) });
  try {
    const r1 = await post({ question: '比较年度情况', dataset, requestId: rid });
    assert.equal(r1.status, 400, 'invalid model JSON fails request');
    failNext = false;
    const r2 = await post({ question: '比较年度情况', dataset, requestId: rid });
    assert.equal(r2.status, 200, 'failure was not cached; retry executes model again and succeeds');
    // Same requestId reused for a different body must not replay rid's cached plan blindly without model check:
    // canonical body digest differs -> distinct cache key -> model runs again.
    const before = calls;
    const r3 = await post({ question: '另一个完全不同的分析目标', dataset, requestId: rid });
    assert.equal(r3.status, 200);
    assert.ok(calls > before, 'different body with same requestId runs fresh model');
  } finally { await close(upstream); await close(server); }
});

test('流式客户端中途断网不中止底层模型；重连同一 requestId 拿到完整结果且不重复调模型', async () => {
  let calls = 0;
  const upstream = createServer(async (req, res) => { calls++; await sleep(350); okPlan(res); });
  const u = await listen(upstream);
  const server = createServer(createAiHandler([{ id: 'test', name: '测试模型', model: 'test-idem', apiKey: 'TEST_ONLY_SECRET', baseURL: u + '/v1', jsonMode: true }], {
    store: createProfileStore(resolve('artifacts', 'test-idem-' + randomUUID(), 'models.json')),
  }));
  const url = await listen(server);
  const rid = 'req_' + randomUUID().replace(/-/g, '');
  try {
    const c1 = new AbortController();
    const r1 = await fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', question: '比较年度情况', dataset, requestId: rid, stream: true }), signal: c1.signal });
    assert.equal(r1.status, 200);
    // Let upstream receive the call and start generating, then drop client connection abruptly.
    await sleep(60);
    c1.abort();
    await sleep(80);
    assert.equal(calls, 1, 'first model call started');

    // Reconnect with the same requestId while the first run is still in flight.
    const r2 = await fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', question: '比较年度情况', dataset, requestId: rid, stream: true }) });
    assert.equal(r2.status, 200);
    const events = await readSSE(r2);
    const done = events.find(e => e.kind === 'done');
    assert.ok(done, 'reconnected stream receives final done result');
    assert.equal(done.result.plan.goal, plan.goal);
    assert.equal(calls, 1, 'reconnect reused in-flight model run instead of re-calling model');

    // A third request after completion replays the cached result without any model call.
    const r3 = await fetch(url + '/api/ai/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId: 'test', question: '比较年度情况', dataset, requestId: rid, stream: true }) });
    const ev3 = await readSSE(r3);
    assert.ok(ev3.some(e => e.kind === 'done'), 'post-completion replay returns done');
    assert.equal(calls, 1, 'cached success still avoids model calls');
  } finally { await close(upstream); await close(server); }
});
