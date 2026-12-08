#!/usr/bin/env node
// Keeps src/flat.css honest. The flattening layer was produced by scanning the
// source stylesheets for large radii, so editing a stylesheet can leave a new
// rounded rule with no matching entry. This script rescans and reports the gap.
//
// Deliberately rounded elements stay excluded: the brand mark, the scrollbar
// thumb and two result plates keep their own shape.
//
// Usage: npm run flat:audit     (exit 1 when a new radius is not covered)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');
const SKIP = new Set(['tokens.css', 'deck.css', 'flat.css']);
const ALLOW = new Set([
  '.brand-mark', // logo tile: a square behind the wordmark reads as a bug
  '.app-shell *::-webkit-scrollbar-thumb', // native scrollbar chrome
  '.bundle-review', // result plate: one square corner would unbalance the pair
  '.finding', // bottom-corner strip inside the result plate
]);

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Every declaration block, including blocks nested in @media.
function blocks(css) {
  const found = [];
  let i = 0;
  let start = 0;
  while (i < css.length) {
    if (css[i] !== '{') { i++; continue; }
    const selector = css.slice(start, i).trim();
    let depth = 1;
    let j = i + 1;
    while (j < css.length && depth) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    if (depth) break;
    const body = css.slice(i + 1, j - 1);
    if (selector.startsWith('@')) found.push(...blocks(body));
    else found.push({ selector, body });
    i = j;
    start = j;
  }
  return found;
}

function radiusPx(body) {
  const out = [];
  const pattern = /(?:^|[;{\s])border-radius\s*:\s*([^;}]+)/g;
  let match;
  while ((match = pattern.exec(body))) {
    const value = match[1].trim();
    if (value.includes('%')) continue;
    const numbers = [...value.matchAll(/(\d+(?:\.\d+)?)px/g)].map(m => Number(m[1]));
    if (numbers.length && Math.max(...numbers) >= 8) out.push(value);
  }
  return out;
}

const source = new Map();
for (const file of readdirSync(SRC).filter(name => name.endsWith('.css') && !SKIP.has(name))) {
  const css = stripComments(readFileSync(join(SRC, file), 'utf8'));
  for (const { selector, body } of blocks(css)) {
    if (!radiusPx(body).length) continue;
    for (const part of selector.split(',')) {
      const key = part.trim();
      if (!key) continue;
      if (!source.has(key)) source.set(key, new Set());
      source.get(key).add(file);
    }
  }
}

const flat = stripComments(readFileSync(join(SRC, 'flat.css'), 'utf8'));
const covered = new Set();
for (const { selector, body } of blocks(flat)) {
  if (!/border-radius/.test(body)) continue;
  for (const part of selector.split(',')) covered.add(part.trim());
}

const missing = [...source.keys()].filter(key => !covered.has(key) && !ALLOW.has(key)).sort();
const extra = [...covered].filter(key => !source.has(key) && !ALLOW.has(key)).sort();

for (const key of missing) {
  const files = [...source.get(key)].join(', ');
  console.error(`未压平：${key}（${files}）`);
}
if (extra.length) {
  console.warn(`flat.css 有 ${extra.length} 条源文件里已找不到对应规则，可清理：`);
  for (const key of extra.slice(0, 8)) console.warn(`  ${key}`);
}

if (missing.length) {
  console.error(`\n${missing.length} 条圆角规则没有进 flat.css。补进 flat.css 后再提交。`);
  process.exit(1);
}
console.log(`flat.css 覆盖 ${covered.size} 条圆角规则，源文件新增规则 0 条。`);
