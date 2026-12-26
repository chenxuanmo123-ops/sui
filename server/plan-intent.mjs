export const intentPrompt = [
  '先判断用户是否需要计算。明确只问能否判断、只要解释或不要计算时，tasks 为空，在 limitations 直接回答理由，通用解释放 knowledge。',
  '缺少目标指标或必要分母时，不用名称相近的字段代替，不为凑图表计算其他指标。提出具体的补充问题。',
  '一个明确的统计要求只生成一个直接回答它的任务，不擅自添加均值、排名、分位数、核查或不同分组。多个明确要求才分别生成任务。',
  '日期限定与类别字典无关。要求某个自然年按月统计时，x 选日期，timeBucket=month，from 和 to 分别填该年 YYYY-01 与 YYYY-12，作用于分桶后的月份。不要用等值条件匹配年份编码，也不要改算全表。',
].join('\n');

const explainOnly = /(?:不要|不用|无需|不需要|不做)(?:进行|做|任何)?计算(?!机)|只(?:需|要)?(?:回答|说明|解释)(?:能否|是否|原因|理由|代表性|局限|原理|为什么)|只(?:需|要)?(?:解释|说明)[^。！？]{0,15}(?:因果|代表性)/;
const lacksMeasure = /(?:表中|本表|该表|当前数据|这份数据|数据集|数据中|数据里|表里|文件中|数据内)[^。；]{0,12}(?:不存在|未提供|没有|缺少|不包含)[^。；]{0,42}(?:对应字段|指标|字段|分母|列)|(?:没有|缺少|缺乏|未提供)[^。；]{0,24}(?:字段|分母)[^。；]{0,24}(?:无法|不能)(?:直接|精确)?(?:计算|得出|推算)/;

function standaloneYear(question) {
  // A single, complete calendar year only. Do not infer bounds for partial
  // periods, fiscal years, comparisons, ranges or open-ended requests.
  question = question.replace(/\s+/gu,'');
  if (!/按月|逐月|每月|各月|月度|自然月|每个月/.test(question)) return;
  if (/财年|财务年度|季度|半年|年中|年初|年末|年前|年后|春季|夏季|秋季|冬季|同期|同比|去年|次年|上年|前一年|以后|之前|之后|以来|截至|截止|排除|除去|除了|不含|[一二三四五六七八九十\d]+个?月|从\d{4}年|年(?:起|至|到|以外|之外)|\d{4}[-/]/.test(question)) return;
  const years = question.match(/(?<!\d)\d{4}(?!\d)/g) ?? [];
  if (years.length === 1 && new RegExp(years[0]+'\\s*年').test(question)) return years[0];
}

export function constrainPlan(plan, question) {
  const multiple = /同时|另外|以及|另请|分别(?:计算|统计).+和|如果没有.+(?:则|就|改用|换成)/.test(question);
  const missing = !multiple && plan.limitations.some(s=>
    lacksMeasure.test(s) && /不能|无法|不足以|不可|缺乏|不宜|不能够|难以/.test(s) &&
    !/(?:未提供|缺少|没有)[^。；]{0,15}(?:字段单位|字段的单位|类别字典|类别原值|原始样本|字段释义)/.test(s));
  if (explainOnly.test(question) || missing) {
    plan.tasks = [];
    delete plan.hypotheses;
    if (!plan.questions.length && !plan.knowledge?.some(k=>k.answer.trim() && k.question.trim())) {
      plan.questions = [missing ? '请补充目标指标所需的字段或说明对应口径。' : '如需进一步分析，请说明希望核对的计算口径。'];
    }
    return;
  }

  const year = standaloneYear(question);
  if (!year) return;
  for (const {mapping:m} of plan.tasks) {
    if (m?.timeBucket !== 'month') continue;
    const from = year+'-01', to = year+'-12';
    if (plan.tasks.length>1 && (m.from || m.to)) continue;
    if ((m.from && m.from!==from) || (m.to && m.to!==to) || m.filter===m.x ||
        m.conditions.some(c=>c.field===m.x && c.operator==='eq')) {
      throw new Error('按整年汇总自然月请使用 from='+from+'、to='+to+'，不要对完整日期作年份等值筛选。');
    }
    m.from = from;
    m.to = to;
    const conflict = s=>s.includes(year) && /未提供|无法|未设置|不能|未确认|可能包含|未授权/.test(s) && /年份|年在|年.*筛选|日期.*筛选|精确筛选|非.*年.*月/.test(s);
    for (const k of ['questions','assumptions','limitations']) plan[k] = plan[k].filter(s=>!conflict(s));
  }
}
