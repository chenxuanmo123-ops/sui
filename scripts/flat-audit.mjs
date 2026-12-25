#!/usr/bin/env node
// Unified corner-radius consistency audit.
// The early flatten layer forced border-radius: 0 !important onto cards, panels,
// inputs and buttons, which clashed with rounded controls from soft.css/refine.css.
// The unified scale lives in tokens.css (--radius-control 10px, --radius-panel 14px,
// --radius-dialog 18px, --radius-pill) and is applied by flat.css / soft.css.
// Allowed square exceptions: table grid cells and the left-border text citation strip.
// Fails on non-token radii in flat.css or non-table forced-square rules in flat.css/soft.css.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');
const ALLOWED_TOKENS = new Set([
  'var(--radius-control)', 'var(--radius-panel)', 'var(--radius-dialog)', 'var(--radius-pill)',
]);

function stripComments(css) { return css.replace(/\/\*[\s\S]*?\*\//g, ''); }

// Every declaration block, including blocks nested in @media.
function blocks(css) {
  const clean = stripComments(css);
  const found = [];
  let i = 0, start = 0;
  while (i < clean.length) {
    if (clean[i] !== '{') { i++; continue; }
    const selector = clean.slice(start, i).trim();
    let depth = 1, j = i + 1;
    while (j < clean.length && depth) {
      if (clean[j] === '{') depth++;
      else if (clean[j] === '}') depth--;
      j++;
    }
    if (depth) break;
    const body = clean.slice(i + 1, j - 1);
    if (selector.startsWith('@')) found.push(...blocks(body));
    else found.push({ selector, body });
    i = j; start = j;
  }
  return found;
}

const errors = [];
let coveredCount = 0;

for (const file of ['flat.css', 'soft.css']) {
  for (const { selector, body } of blocks(readFileSync(join(SRC, file), 'utf8'))) {
    const compactSel = selector.replace(/\s+/g, '');
    if (compactSel === 'table,tr,td,th' || selector === '.dataset-source-note') continue;
    const decls = [...body.matchAll(/(?:^|[;\s])border-radius\s*:\s*([^;]+)/g)].map(m => m[1].trim());
    for (const val of decls) {
      const important = /!important/.test(val);
      const cleanVal = val.replace(/\s*!important/, '').trim();
      if (cleanVal === '0' && important) {
        errors.push(`${file} 对非白名单元素强制直角：${selector} { border-radius: ${val} }`);
      }
      if (file === 'flat.css') {
        coveredCount++;
        if (!ALLOWED_TOKENS.has(cleanVal)) {
          errors.push(`flat.css 使用非标准圆角令牌：${selector} { border-radius: ${val} }`);
        }
      }
    }
  }
}

if (errors.length) {
  for (const e of errors.slice(0, 20)) console.error('未通过：' + e);
  console.error(`\n圆角一致性审计失败：共 ${errors.length} 条违规。`);
  process.exit(1);
}
console.log(`统一圆角审计通过：flat.css 的 ${coveredCount} 组圆角规则全部使用 4 档令牌（10/14/18/pill），非白名单元素 0 条强制直角覆盖。`);
