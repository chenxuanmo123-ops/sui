// Resolve the complete request against the uploaded schema. Never parse
// counts from the model's prose or answer a filtered question with global data.
export function missingAnswer(question, dataset) {
  const names = new Map();
  for (const column of dataset.columns) {
    for (const alias of [column.field, column.label]) {
      if (!alias?.trim()) continue;
      const key = alias.trim().toLowerCase();
      names.set(key, names.has(key) && names.get(key) !== column ? null : column);
    }
  }
  const picked = new Set();
  const pattern = [...names.keys()].sort((a,b)=>b.length-a.length)
    .map(name=>name.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&')).join('|');
  if (!pattern) return;
  let ambiguous = false;
  const rest = question.toLowerCase().replace(new RegExp('(?<![a-z0-9_])(?:'+pattern+')(?![a-z0-9_])','gu'), name=>{
    const col = names.get(name);
    if (!col) ambiguous = true;
    else picked.add(col);
    return ' ';
  });
  if (ambiguous || !/空值|缺失|为空|空白|有空的|未填|漏填|是否完整|missing|null/.test(rest)) return;
  if (/哪些(?:行|记录|问题)|(?:行|记录|问题)(?:有)?哪些|(?:和|与|同时|都|均|一起)为空/.test(rest)) return;
  const extra = rest.replace(/请问|告诉我|帮我|看看|核对|统计|检查|分别|字段|这[一二两三四五六七八九十几]列|这一列|这列|有空的|哪些|所有|各个|每个|这张表|这份表|当前表|这份数据|数据|全表|表格|本表|是否完整|有没有|有多少|几个|几条|几行|是否|存在|多少|空值|缺失值|缺失|为空|空白|未填|漏填|总数|数量|个数|条数|行数|记录|单元格|how many|values?|missing|nulls?|count|and|in|[和或与及有的个条行列各几吗呢请]|[\s，、？。,?！!：:“”"'（）()]/gu,'');
  if (extra || /(?:同时|都|一起|合计|总共)|哪些(?:列|字段).*(?:行|记录)/.test(rest)) return;
  if (!picked.size && !/全表|表格|本表|哪些|所有|每|各|数据|这张表|这份表|当前表/.test(rest)) return;
  const selected = picked.size ? [...picked] : dataset.columns;
  if (!selected.every(c=>Number.isSafeInteger(c.missing) && c.missing>=0 &&
    (dataset.rowCount === undefined || c.missing<=dataset.rowCount))) return;
  return selected.map(({field, missing})=>({field, missing}));
}

export function profilePlan(question, dataset) {
  const counts = missingAnswer(question, dataset);
  if (!counts) return;
  const plan = { goal:'核对全表空值数量', scene:'数据体检', grain:'每个字段分别统计空值',
    fieldRoles:[], assumptions:[], questions:[], tasks:[], limitations:['全表统计，空值不计为零。'] };
  return { plan, counts, datasetHash:dataset.hash, model:'字段体检', providerName:'本地统计',
    generatedAt:new Date().toISOString() };
}
