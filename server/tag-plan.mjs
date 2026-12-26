export const separators = ['|', ',', '，', ';', '；', '、'];
export const tagPrompt = '带 tagSeparator 的字段每行可有多个标签。按单标签统计问题数量请生成一个 bar 任务，x 为标签列，metric 为已有的问题编号，aggregate 用 distinct。没有问题编号时用 count 统计记录数。浏览器按本表分隔符拆分并对每行标签去重，标签之间有重叠，禁止相加算总数或绘制饼图。明确要求标签组合或不拆分时按整串分组。';

// Derive the separator from the browser's schema summary, not from model text.
export function bindTagGrouping(plan, dataset, question) {
  const combos = /标签组合|组合标签|整串|不拆|原始组合|按原值|tag combinations?/i.test(question);
  const id = dataset.columns.find(c=>/^(?:question[_ -]?id|问题(?:编号|id))$/i.test(c.field));
  const wantsQuestions = /问题数|多少(?:个|条)?问题|提问数|问题量|question count|how many questions/i.test(question);
  const tags = new Map(dataset.columns.filter(c=>c.tagSeparator).map(c=>[c.field,c.tagSeparator]));
  for (const task of plan.tasks) if (task.mapping) delete task.mapping.tagSeparator;
  if (combos || !tags.size) return;

  // A standalone question-count request can produce several redundant charts.
  // Collapse only matching unfiltered scopes; preserve distinct filters and hypotheses.
  const key = plan.tasks[0]?.mapping?.x ?? plan.tasks[0]?.pie?.x;
  const singleCount = wantsQuestions && tags.has(key) && !plan.hypotheses?.length &&
    !/记录数|行数|占比|比例|分别|同时|对比|以及|还有|并且/.test(question) &&
    plan.tasks.every(t=>{
      const m = t.mapping ?? t.pie;
      return m?.x===key && ['count','distinct'].includes(m.aggregate) &&
        !m.filter && !m.value && !m.from && !m.to && !m.conditions?.length && !m.rate &&
        (!m.timeBucket || m.timeBucket==='none') &&
        (m.aggregate==='count' || m.metric===id?.field || m.metric===key);
    });
  if (singleCount) {
    const first = plan.tasks[0];
    const title = id ? '按单个标签统计去重问题数' : '按单个标签统计记录数';
    const rationale = id ? '每个标签内按 '+id.field+' 去重，空编号不计入。' : '未识别到问题编号，同一行的重复标签只计一次。';
    const mapping = {x:key,metric:id?.field ?? key,aggregate:id?'distinct':'count',tagSeparator:tags.get(key),
      unit:id?'个问题':'条',timeBucket:'none',filter:'',value:'',from:'',to:'',conditions:[]};
    plan.tasks = [{id:first.id,title,rationale,chart:'bar',mapping}];
    plan.goal = title;
    plan.grain = rationale;
    plan.assumptions = ['按“'+tags.get(key)+'”拆分 '+key+'，空标签不参与统计。'];
    plan.limitations = ['一个问题可有多个标签，数量不能相加或当作总体份额。只比较当前数据中的出现次数。'];
    plan.questions = plan.questions.filter(q=>!/标签|tags?|整串|拆分/i.test(q));
    return;
  }
  for (const task of plan.tasks) {
    if (task.pie && tags.has(task.pie.x)) throw new Error('单标签之间有重叠，请用柱状图展示每个标签的数量，不能绘制饼图。');
    const m = task.mapping;
    if (!m || !tags.has(m.x) || m.rate || !['count','distinct'].includes(m.aggregate)) continue;
    m.tagSeparator = tags.get(m.x);
    if (wantsQuestions && id && m.aggregate==='count' && !/记录数|行数/.test(question)) {
      m.metric = id.field;
      m.aggregate = 'distinct';
      m.unit = '个问题';
      task.title = '按单个标签统计去重问题数';
      task.rationale = '用问题编号去重，同一问题可属于多个标签。';
    }
  }
}
