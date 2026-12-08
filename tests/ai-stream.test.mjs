import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createProfileStore } from '../server/profile-store.mjs';
import { createAiHandler, createAiService } from '../server/ai.mjs';

const isolatedHandler = (providers, options = {}) => createAiHandler(providers, { store: createProfileStore(resolve('artifacts', 'test-stream-' + randomUUID(), 'models.json')), ...options });
const listen = server => new Promise(done => server.listen(0, '127.0.0.1', () => done('http://127.0.0.1:' + server.address().port)));
const close = server => new Promise(done => { server.close(done); server.closeAllConnections(); });

function sseUpstream(chunks, status = 200) {
  return createServer((req, res) => {
    let body = '';
    req.on('data', part => { body += part; });
    req.on('end', () => {
      if (status !== 200) { res.writeHead(status, { 'Content-Type': 'application/json' }); return res.end('{"error":"upstream down"}'); }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const part of chunks) res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: part } }] }) + '\n\n');
      res.end('data: [DONE]\n\n');
    });
    req.on('error', () => {});
  });
}

const providerFor = url => ({ id: 'stream', name: '流式测试', model: 'test-stream', apiKey: 'TEST_ONLY_SECRET', baseURL: url + '/v1', jsonMode: false });

async function readStream(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (true) { const { done, value } = await reader.read(); if (done) break; text += decoder.decode(value, { stream: true }); }
  return text;
}

test('概念问答：逐段输出，且不发送任何数据集字段', async () => {
  let payload = '';
  const upstream = createServer((req, res) => {
    req.on('data', part => { payload += part; });
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: {"choices":[{"delta":{"content":"相关只描述"}}]}\n\n');
      res.write('data: {"choices":[{"delta":{"content":"线性同步，不是因果。"}}]}\n\n');
      res.end('data: [DONE]\n\n');
    });
  });
  const url = await listen(upstream);
  const service = createAiService([providerFor(url)], { store: createProfileStore(resolve('artifacts', 'test-stream-' + randomUUID(), 'models.json')) });
  try {
    const result = await service({
      method: 'POST', path: '/api/ai/ask', origin: undefined, host: '127.0.0.1', isLocal: false,
      remoteAddress: '127.0.0.1', signal: new AbortController().signal,
      readBody: async () => ({ providerId: 'stream', question: '相关和因果有什么区别？' }),
    });
    assert.equal(result.status, 200);
    assert.equal(result.stream, true);
    const text = await readStream(result.payload);
    assert.match(text, /"delta":"相关只描述"/);
    assert.match(text, /"delta":"线性同步，不是因果。"/);
    assert.match(text, /"done":true/);

    const sent = JSON.parse(payload);
    assert.equal(sent.stream, true);
    assert.match(sent.messages[0].content, /通用知识助手/);
    assert.match(sent.messages[0].content, /不得给出任何数字/);
    assert.equal(sent.messages[1].content, '相关和因果有什么区别？');
    assert.ok(!payload.includes('columns') && !payload.includes('dataset'));
  } finally { await close(upstream); }
});

test('概念问答：上游失败以流内错误返回，不产生假答案', async () => {
  const upstream = sseUpstream([], 500);
  const url = await listen(upstream);
  const service = createAiService([providerFor(url)], { store: createProfileStore(resolve('artifacts', 'test-stream-' + randomUUID(), 'models.json')) });
  try {
    const result = await service({
      method: 'POST', path: '/api/ai/ask', origin: undefined, host: '127.0.0.1', isLocal: false,
      remoteAddress: '127.0.0.1', signal: new AbortController().signal,
      readBody: async () => ({ providerId: 'stream', question: '什么是中位数？' }),
    });
    const text = await readStream(result.payload);
    assert.match(text, /"error":/);
    assert.ok(!text.includes('"delta"'));
  } finally { await close(upstream); }
});

test('Node 适配器把 /api/ai/ask 作为 text/event-stream 输出', async () => {
  const upstream = sseUpstream(['第一句。', '第二句。']);
  const url = await listen(upstream);
  const server = createServer(isolatedHandler([providerFor(url)]));
  const base = await listen(server);
  try {
    const response = await fetch(base + '/api/ai/ask', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'stream', question: '什么是百分位数？' }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const text = await response.text();
    assert.match(text, /第一句/);
    assert.match(text, /第二句/);
    assert.match(text, /"done":true/);
  } finally { await close(server); await close(upstream); }
});
