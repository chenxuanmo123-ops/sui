import { tagDelimiter, tagNote } from './tag-groups';
import { readAnalysisStream, StreamInterruptedError, type AnalysisEvent } from './analysis-stream';
import { auditMonths, wantsMedian } from './monthly-audit';
import { analyze, profileDataset, formatNumber } from './data';
import type { Dataset, Mapping, Analysis, AnalysisScope } from './data';
import { exploreDataset } from './engine';
import type { ExploreResult, ExploreSpec } from './analytics';
import { validateScope } from './follow-up';
import type { ReferenceExcerpt } from './references';
export type Provider = { id: string; name: string; model: string };
/** A two-field scatter task. It carries no aggregate: the pair values are
 * plotted as recorded and Pearson r is computed over every valid pair. */
export type ScatterSpec = { x: string; y: string; filter: string; value: string };
/** A two-dimension heatmap task: each cell is a real aggregate over the rows
 * that share that pair of dimension values. Missing pairs stay blank. */
export type HeatmapSpec = { x: string; y: string; metric: string; aggregate: Mapping['aggregate']; filter: string; value: string };
/** A share-of-total pie over one dimension. Only additive aggregates are
 * allowed, because averages or percentiles cannot be summed into a total. */
export type PieSpec = { x: string; metric: string; aggregate: 'sum' | 'count'; filter: string; value: string };
export type AggregateTask = { id: string; title: string; rationale: string; chart: 'line' | 'bar'; mapping: Mapping };
export type ScatterTask = { id: string; title: string; rationale: string; chart: 'scatter'; scatter: ScatterSpec };
export type HeatmapTask = { id: string; title: string; rationale: string; chart: 'heatmap'; heatmap: HeatmapSpec };
export type PieTask = { id: string; title: string; rationale: string; chart: 'pie'; pie: PieSpec };
export type Task = AggregateTask | ScatterTask | HeatmapTask | PieTask;
export const isScatterTask = (task: Task): task is ScatterTask => task.chart === 'scatter';
export const isHeatmapTask = (task: Task): task is HeatmapTask => task.chart === 'heatmap';
export const isPieTask = (task: Task): task is PieTask => task.chart === 'pie';
/** Explore tasks render in the Explore view instead of producing aggregate
 * facts, so review must not cite them. */
export const isExploreTask = (task: Task): task is ScatterTask | HeatmapTask | PieTask => task.chart === 'scatter' || task.chart === 'heatmap' || task.chart === 'pie';
export type Hypothesis = { id: string; statement: string; testTaskIds: string[] };
/** 通用知识回答：不来自数据，界面单独标注，不与 SQL 结果混排。 */
export type KnowledgeAnswer = { question: string; answer: string };
export type Plan = { goal: string; scene: string; grain: string; fieldRoles: { field: string; meaning: string; role: string }[]; assumptions: string[]; questions: string[]; knowledge?: KnowledgeAnswer[]; hypotheses?: Hypothesis[]; tasks: Task[]; limitations: string[] };
export type TaskProgress = { taskId: string; title: string; index: number; total: number; status: 'running' | 'completed' | 'failed' | 'cancelled'; error?: string };
export type ExecutionOptions = { signal?: AbortSignal; onProgress?: (event: TaskProgress) => void };
export type ExploreExecution = { taskId: string; title: string; result: ExploreResult };
export type PlanExecution = { results: Analysis[]; explores: ExploreExecution[]; failures: { taskId: string; title: string; error: string }[]; cancelled?: boolean; pendingTaskIds?: string[] };
export type PlanResponse = { counts?: {field:string; missing:number}[]; scope?: AnalysisScope; plan: Plan; datasetHash: string; model: string; providerName: string; generatedAt: string; references?: ReferenceExcerpt[]; tools?: { round?: number; term: string; title: string; source: string; url: string; error?: string }[]; toolNote?: string };
export type Fact = { value?: number; roles?: string[]; comparison?: 'median' | 'total'; pairedWith?: string; id: string; text: string; taskId: string; analysisId: number; label?: string };
/** A completed turn sent back for continuity. It carries no raw rows and is
 * explicitly not evidence for later plans; every new number is recomputed. */
export type HistoryTurn = { question: string; goal: string; tasks: string[]; scopeLabel?: string; facts: { label: string; text: string }[] };
export const HISTORY_LIMITS = { turns: 4, tasks: 6, facts: 3, question: 800, goal: 400, task: 160, factLabel: 120, factText: 240, scope: 200 } as const;
export function buildHistoryTurn(question: string, goal: string, tasks: string[], facts: { label: string; text: string }[], scopeLabel?: string): HistoryTurn {
  return {
    question: question.trim().slice(0, HISTORY_LIMITS.question),
    goal: goal.trim().slice(0, HISTORY_LIMITS.goal),
    tasks: tasks.filter(title => title.trim()).slice(0, HISTORY_LIMITS.tasks).map(title => title.trim().slice(0, HISTORY_LIMITS.task)),
    ...(scopeLabel?.trim() ? { scopeLabel: scopeLabel.trim().slice(0, HISTORY_LIMITS.scope) } : {}),
    facts: facts.filter(fact => fact.label.trim() && fact.text.trim()).slice(0, HISTORY_LIMITS.facts).map(fact => ({ label: fact.label.trim().slice(0, HISTORY_LIMITS.factLabel), text: fact.text.trim().slice(0, HISTORY_LIMITS.factText) })),
  };
}
export function appendHistory(history: HistoryTurn[], turn: HistoryTurn): HistoryTurn[] {
  return [...history, turn].slice(-HISTORY_LIMITS.turns);
}
export type ReviewInsightItem = { statement: string; evidenceIds: string[]; referenceIds?: string[] };
export type Review = { answerability: 'partial' | 'descriptive_only' | 'insufficient'; findings: { statement: string; evidenceIds: string[]; interpretation: 'observation' | 'hypothesis'; referenceIds?: string[] }[]; insight?: { possibleMeanings: ReviewInsightItem[]; possibleUses: ReviewInsightItem[] }; limitations: string[]; nextQuestions: string[] };
export type ReviewResponse = { review: Review; references?: ReferenceExcerpt[] };
export const CATEGORY_LIMITS = { columns: 12, values: 16, valueLength: 120, totalChars: 8000 } as const;
export type ConfirmedRoles = Record<string, 'time' | 'measure' | 'category' | 'binary' | 'identifier' | 'text'>;
export function datasetContext(dataset: Dataset, samples: boolean, categories = false, confirmedRoles: ConfirmedRoles = {}, labels?: Record<string, string>) {
  let dictionaryColumns = 0, dictionaryChars = 0;
  return { name: dataset.title, hash: dataset.fingerprint, rowCount: dataset.rows.length, provenance: dataset.isPublic ? dataset.sourceUrl : '用户上传文件，代表性待用户确认', samplePolicy: samples ? '每列最先遇到的非空唯一值，最多三个，不代表整体分布' : '不发送原始单元格样本', categoryPolicy: categories ? '仅发送有界低基数文本列的完整取值集合，无频次；不代表业务定义或总体分布' : '不发送类别取值字典', columns: profileDataset(dataset).map(p => {
    const values: string[] = [];
    if (samples) for (const row of dataset.rows) { const raw = row[p.key]; if (raw !== null && !values.includes(raw.slice(0, 120))) values.push(raw.slice(0, 120)); if (values.length === 3) break; }
    let categoryValues: string[] | undefined;
    if (categories && p.kind === '文本' && dictionaryColumns < CATEGORY_LIMITS.columns) {
      const unique = new Set<string>();
      let eligible = true;
      for (const row of dataset.rows) {
        const value = row[p.key];
        if (value === null || !value.trim()) continue;
        if (value.length > CATEGORY_LIMITS.valueLength) { eligible = false; break; }
        unique.add(value);
        if (unique.size > CATEGORY_LIMITS.values) { eligible = false; break; }
      }
      const chars = [...unique].reduce((n, value) => n + value.length, 0);
      if (eligible && unique.size && dictionaryChars + chars <= CATEGORY_LIMITS.totalChars) {
        categoryValues = [...unique]; dictionaryColumns++; dictionaryChars += chars;
      }
    }
    const confirmedRole = confirmedRoles[p.key];
    const label = labels?.[p.key];
    const tagSeparator = tagDelimiter(dataset,p.key);
    return { field: p.key, ...(tagSeparator ? {tagSeparator} : {}), ...(label && label !== p.key ? { label } : {}), typeCandidate: p.kind, missing: p.missing, nonempty: p.nonempty, numeric: p.numeric, ...(samples ? { examples: values } : {}), ...(categoryValues ? { categoryValues, categoryValuesComplete: true } : {}), ...(confirmedRole ? { confirmedRole } : {}) };
  }) };
}
const IDEMPOTENT_RETRY_PATHS = new Set(['plan', 'repair-plan', 'review']);

function newAiRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(new Error('aborted')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function aiRequest<T>(path: string, body: unknown, signal: AbortSignal, progress?: (event: AnalysisEvent) => void): Promise<T> {
  // One 195s budget is shared by the initial attempt and up to two automatic
  // reconnects, so retries can never stretch a request past the UI timeout.
  // requestId is generated once per aiRequest call: transport reconnects of the
  // same logical request reuse it (server resumes/caches the shared run), while
  // a new click on "重新规划" starts a new aiRequest with a fresh UUID.
  const budgetSignal = AbortSignal.any([signal, AbortSignal.timeout(195000)]);
  const requestId = IDEMPOTENT_RETRY_PATHS.has(path) ? newAiRequestId() : undefined;
  const payload = JSON.stringify({ ...(body as object), ...(requestId ? { requestId } : {}), ...(progress ? { stream: true } : {}) });
  const isTransportDrop = (error: unknown) => error instanceof TypeError || error instanceof StreamInterruptedError;

  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch('/api/ai/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: budgetSignal });
      if (progress && response.ok && response.headers.get('content-type')?.includes('text/event-stream')) return await readAnalysisStream<T>(response, progress);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'AI 服务请求失败（HTTP ' + response.status + '）');
      return result as T;
    } catch (error) {
      if (signal.aborted) throw new Error('请求已取消。');
      if (budgetSignal.aborted || (error instanceof DOMException && error.name === 'TimeoutError')) throw new Error('模型等待超时，请重试或切换更快的模型。');
      const transportDrop = isTransportDrop(error);
      if (transportDrop && attempt < 2) {
        progress?.({ kind: 'phase', text: attempt === 0 ? '网络连接波动，正在自动重连同一分析任务（不重复计算）…' : '连接再次中断，正在进行第 2 次自动恢复…' });
        try { await sleepAbortable(attempt === 0 ? 1500 : 3000, budgetSignal); }
        catch {
          if (signal.aborted) throw new Error('请求已取消。');
          throw new Error('模型等待超时，请重试或切换更快的模型。');
        }
        continue;
      }
      if (transportDrop) throw new Error('AI 分析服务连接中断，请检查网络或联系部署者检查服务状态。本地数据处理、统计和图表仍可使用。');
      if (error instanceof SyntaxError) throw new Error('AI 分析接口未返回有效响应，请联系部署者检查服务端接口配置。本地数据处理、统计和图表仍可使用。');
      throw error;
    }
  }
}
/** Streamed concept answer. It never receives the dataset and is labelled in the
 * UI as general knowledge, so it cannot be mistaken for a computed result. */
export async function askStream(question: string, context: string, provider: Record<string, unknown>, signal: AbortSignal, onDelta: (text: string) => void): Promise<{ model?: string; providerName?: string }> {
  let response: Response;
  try {
    response = await fetch('/api/ai/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
      body: JSON.stringify({ ...provider, question, context }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(195000)]),
    });
  } catch (error) {
    if (signal.aborted) throw new Error('请求已取消。');
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new Error('模型等待超时，请重试或切换更快的模型。');
    throw new Error('AI 分析服务连接中断，请检查网络或联系部署者检查服务状态。本地数据处理、统计和图表仍可使用。');
  }
  if (!response.ok) {
    let message = 'AI 服务请求失败（HTTP ' + response.status + '）';
    try { const body = await response.json(); if (body?.error) message = body.error; } catch { /* keep the status message */ }
    throw new Error(message);
  }
  if (!response.body) throw new Error('AI 分析接口没有返回可读取的内容。');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', failure = '', meta: { model?: string; providerName?: string } = {};
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        let event: { delta?: string; error?: string; done?: boolean; model?: string; providerName?: string };
        try { event = JSON.parse(data); } catch { continue; }
        if (event.error) failure = event.error;
        else if (typeof event.delta === 'string') onDelta(event.delta);
        else if (event.done) meta = { model: event.model, providerName: event.providerName };
      }
    }
  } catch (error) {
    if (signal.aborted) throw new Error('请求已取消。');
    throw error instanceof Error ? error : new Error('流式响应中断。');
  } finally { try { reader.releaseLock(); } catch { /* already released */ } }
  if (failure) throw new Error(failure);
  return meta;
}

/** Public background lookup: Wikipedia excerpts only, requested by the user,
 * attributed, and explicitly not evidence about this dataset. */
export type WebLookupSource = { title: string; extract: string; url: string; pageId: number };
export type WebLookupResponse = { query: string; source: string; language: 'zh' | 'en'; fetchedAt: string; results: WebLookupSource[]; note: string };
export async function webLookupRequest(query: string, signal: AbortSignal): Promise<WebLookupResponse> {
  let response: Response;
  try {
    response = await fetch('/api/ai/web-lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }), signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '联网查询失败（HTTP ' + response.status + '）');
    return result as WebLookupResponse;
  } catch (error) {
    if (signal.aborted) throw new Error('请求已取消。');
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new Error('联网查询超时，没有使用任何网页内容。');
    if (error instanceof SyntaxError) throw new Error('联网查询接口未返回有效响应。');
    if (error instanceof TypeError) throw new Error('联网查询服务连接中断，请检查网络。');
    throw error;
  }
}
export async function executePlan(dataset: Dataset, response: PlanResponse, question: string, startId: number, options: ExecutionOptions = {}): Promise<PlanExecution> {
  if (response.datasetHash !== dataset.fingerprint) throw new Error('数据已变化，请基于新数据重新规划。');
  if (response.scope) validateScope(dataset, response.scope);
  const p = response.plan;
  if (!p.tasks.length || p.tasks.length > 6) throw new Error('当前计划没有可安全执行的任务，请补充口径后重新规划。');
  const ids = new Set<string>();
  for (const task of p.tasks) {
    if (!task.id?.trim() || ids.has(task.id)) throw new Error('任务标识缺失或重复');
    ids.add(task.id);
  }
  const results: Analysis[] = [];
  const explores: ExploreExecution[] = [];
  const failures: PlanExecution['failures'] = [];
  const progress = (index: number, status: TaskProgress['status'], error?: string) => options.onProgress?.({ taskId: p.tasks[index].id, title: p.tasks[index].title, index, total: p.tasks.length, status, ...(error ? { error } : {}) });
  const stopped = (index: number): PlanExecution => {
    for (let i = index; i < p.tasks.length; i++) progress(i, 'cancelled');
    return { results, explores, failures, cancelled: true, pendingTaskIds: p.tasks.slice(index).map(task => task.id) };
  };
  for (const [i, task] of p.tasks.entries()) {
    if (options.signal?.aborted) return stopped(i);
    progress(i, 'running');
    try {
      if (isScatterTask(task)) {
        // A scatter task is capped per group by the same 1000-point display
        // limit the Explore view uses; Pearson r still covers every valid pair.
        if (response.scope) throw new Error('散点任务不支持分组追问范围，请回到全表重新规划。');
        const spec: ExploreSpec = { kind: 'scatter', x: task.scatter.x, y: task.scatter.y, metric: task.scatter.x, aggregate: 'sum', filter: task.scatter.filter, value: task.scatter.value, bucket: 'none', sort: 'label', limit: 1000 };
        explores.push({ taskId: task.id, title: task.title, result: await exploreDataset(dataset, spec, options.signal) });
      } else if (isHeatmapTask(task)) {
        // Every cell is a real aggregate over its row group; the cap bounds how
        // many cells are displayed and the result marks any truncation.
        if (response.scope) throw new Error('热力图任务不支持分组追问范围，请回到全表重新规划。');
        const spec: ExploreSpec = { kind: 'heatmap', x: task.heatmap.x, y: task.heatmap.y, metric: task.heatmap.metric, aggregate: task.heatmap.aggregate, filter: task.heatmap.filter, value: task.heatmap.value, bucket: 'none', sort: 'label', limit: 200 };
        explores.push({ taskId: task.id, title: task.title, result: await exploreDataset(dataset, spec, options.signal) });
      } else if (isPieTask(task)) {
        // Only additive aggregates reach this branch; the rendered shares are
        // computed from the group values actually returned.
        if (response.scope) throw new Error('饼图任务不支持分组追问范围，请回到全表重新规划。');
        const spec: ExploreSpec = { kind: 'pie', x: task.pie.x, y: task.pie.x, metric: task.pie.metric, aggregate: task.pie.aggregate, filter: task.pie.filter, value: task.pie.value, bucket: 'none', sort: 'desc', limit: 200 };
        explores.push({ taskId: task.id, title: task.title, result: await exploreDataset(dataset, spec, options.signal) });
      } else {
        const result = await analyze(dataset, task.mapping, question, startId + i, response.scope, options.signal);
        results.push({ ...result, ai: { goal: p.goal, taskId: task.id, taskTitle: task.title, model: response.model, plannedAt: response.generatedAt } });
      }
      progress(i, 'completed');
    } catch (error) {
      if (options.signal?.aborted) return stopped(i);
      const message = error instanceof Error ? error.message : '任务执行失败';
      failures.push({ taskId: task.id, title: task.title, error: message });
      progress(i, 'failed', message);
    }
  }
  if (options.signal?.aborted) return stopped(p.tasks.length);
  return { results, explores, failures };
}
export type PlanWarning = { taskId: string; title: string; message: string };
export function inspectPlanFilters(dataset: Dataset, plan: Plan): PlanWarning[] {
  return plan.tasks.flatMap(task => {
    let conditions: { field: string; value: string }[] = [];
    let missing: string[] = [];
    if (isScatterTask(task)) conditions = task.scatter.filter ? [{ field: task.scatter.filter, value: task.scatter.value }] : [];
    else if (isHeatmapTask(task)) conditions = task.heatmap.filter ? [{ field: task.heatmap.filter, value: task.heatmap.value }] : [];
    else if (isPieTask(task)) conditions = task.pie.filter ? [{ field: task.pie.filter, value: task.pie.value }] : [];
    else {
      conditions = [
        ...(task.mapping.filter ? [{ field: task.mapping.filter, value: task.mapping.value }] : []),
        ...(task.mapping.conditions ?? []).filter(condition => condition.operator === 'eq'),
      ];
      // 空值条件单独核对：载入时空单元格是 null，不能按等值口径判断。
      missing = (task.mapping.conditions ?? []).filter(condition => condition.operator === 'empty').map(condition => condition.field);
    }
    const parts: string[] = [];
    conditions = conditions.filter(condition => dataset.headers.includes(condition.field));
    missing = [...new Set(missing.filter(field => dataset.headers.includes(field)))];
    const absent = conditions.filter(condition => !dataset.rows.some(row => row[condition.field] === condition.value));
    if (absent.length) {
      const empty = absent.filter(condition => !condition.value);
      const rest = absent.filter(condition => condition.value);
      if (empty.length) parts.push(empty.map(condition => condition.field).join('、') + '：空单元格在载入的数据里按空值（NULL）保存，用 = "" 等值筛选匹配不到任何记录；本任务不会读出空值分布。要统计缺失记录，请改用空值条件（empty），或到「数据处理 → 字段画像」核对缺失统计。');
      if (rest.length) parts.push(rest.map(condition => condition.field + ' = ' + JSON.stringify(condition.value)).join('、') + '：当前数据没有精确匹配记录。请核对原始值后重新规划。');
    } else {
      const conflicting = [...new Set(conditions.map(condition => condition.field))]
        .filter(field => new Set(conditions.filter(condition => condition.field === field).map(condition => condition.value)).size > 1);
      if (conflicting.length) parts.push(conflicting.join('、') + ' 同时被要求等于多个不同值：同一字段的等值条件按 AND 组合，只会得到空结果，不会筛选出两个期间或类别。要比较多个期间或类别，请把该字段作为分组列。');
      else if (conditions.length && !dataset.rows.some(row => conditions.every(condition => row[condition.field] === condition.value))) parts.push('这些等值筛选组合当前没有匹配记录，请核对筛选口径后重新规划。');
    }
    const noEmpty = missing.filter(field => !dataset.rows.some(row => row[field] === null || String(row[field]).trim() === ''));
    if (noEmpty.length) parts.push(noEmpty.join('、') + '：当前数据里这些字段没有空值记录，按空值筛选会得到 0 条。请核对是否问的是另一份数据，或改用按该字段分组查看分布。');
    return parts.length ? [{ taskId: task.id, title: task.title, message: parts.join(' ') }] : [];
  });
}
/** Review may only cite computed aggregate facts, so explore tasks (scatter and
 * heatmap) are removed from the plan sent for review; otherwise the model could
 * cite evidence ids that do not exist and the server would reject the whole review. */
export function planForReview(plan: Plan): Plan {
  if (!plan.tasks.some(isExploreTask)) return plan;
  const exploreIds = new Set(plan.tasks.filter(isExploreTask).map(task => task.id));
  return { ...plan, tasks: plan.tasks.filter(task => !isExploreTask(task)), hypotheses: (plan.hypotheses ?? []).filter(hypothesis => hypothesis.testTaskIds.every(id => !exploreIds.has(id))) };
}
export function evidenceFacts(plan: Plan, results: Analysis[], dataset?: Dataset): Fact[] {
  const taskIds = new Set(plan.tasks.map(task => task.id));
  if (taskIds.size !== plan.tasks.length) throw new Error('计划存在重复任务标识，无法绑定证据。');
  const seen = new Set<string>();
  return results.flatMap(r => {
    const task = plan.tasks.find(candidate => candidate.id === r.ai?.taskId);
    if (!task || seen.has(task.id)) throw new Error('计算结果缺少唯一的计划任务绑定，已拒绝生成证据。');
    seen.add(task.id);
    const points = r.points;
    if (!points.length) throw new Error('计算结果为空，无法生成证据。');
    const extrema = [...points].sort((a, b) => a.value - b.value);
    const selected = [...new Map([points[0], points.at(-1)!, extrema[0], extrema.at(-1)!].map(p => [p.label, p])).values()];
    // Keep both sides of a detected reversal even when neither is an extremum.
    const audit = dataset ? auditMonths(r, dataset) : null;
    const median = wantsMedian(audit,[plan.goal,task.title,r.question].join(' '));
    const pair = median ? audit?.medianReversed[0] : audit?.reversed[0];
    for (const month of pair ?? []) {
      const match = points.find(p => p.label === month.label);
      if (match && !selected.includes(match)) selected.push(match);
    }
    const checkedFacts = (label: string) => {
      const current = pair?.find(m => m.label === label);
      const other = pair?.find(m => m.label !== label);
      if (!current || !other) return null;
      const index = selected.findIndex(p => p.label === other.label);
      return {
        pairedWith: task.id + ':fact' + index,
        detail: '；完整月核验=' + (median ? '日均与每日中位数' : '月总量与日均') + '排序相反；自然日数=' + current.days + '；日均=' + current.daily + '；每日中位数=' + current.median,
      };
    };
    return selected.map((p,j) => {
      const check = checkedFacts(p.label);
      const roles = [
        ...(p === points[0] ? ['首项'] : []),
        ...(p === points.at(-1) ? ['末项'] : []),
        ...(p.value === extrema[0].value ? ['最低'] : []),
        ...(p.value === extrema.at(-1)!.value ? ['最高'] : []),
      ];
      const text = task.title + (r.mapping.tagSeparator ? '；'+tagNote(r.mapping.tagSeparator) : '') + '；口径=' + JSON.stringify(r.mapping) + '；分组=' + p.label + '；结果=' + formatNumber(p.value, 8) + (r.mapping.unit ? ' ' + r.mapping.unit : '（单位未确认）') + (p.rate ? '；分子=' + p.rate.numerator + '；分母=' + p.rate.denominator + '；排除未知或缺失结果=' + p.rate.excluded : '') + '；来源记录数=' + p.rowIds.length + (r.scope ? '；追问范围=' + JSON.stringify(r.scope.label) + '；锁定来源分析=' + r.scope.parentAnalysisId + '；锁定匹配行数=' + r.scope.rowIds.length : '') + '；数据快照=' + r.datasetHash;
      return {
        id: task.id + ':fact' + j, value: p.value, roles, taskId: task.id, analysisId: r.id, label: p.label,
        ...(check ? { pairedWith: check.pairedWith, comparison: median ? 'median' as const : 'total' as const } : {}),
        text: text + (check?.detail ?? ''),
      };
    });
  });
}

export function mergeRepairPlan(previous: PlanResponse, repaired: PlanResponse, failures: PlanExecution['failures']): PlanResponse {
  if (previous.datasetHash !== repaired.datasetHash) throw new Error('修正计划的数据快照不符。');
  const failed = new Set(failures.map(failure => failure.taskId));
  const previousIds = new Set(previous.plan.tasks.map(task => task.id));
  const tasks = new Map(repaired.plan.tasks.map(task => [task.id, task]));
  if (!failed.size || failed.size !== failures.length || [...failed].some(id => !previousIds.has(id)) || tasks.size !== failed.size || tasks.size !== repaired.plan.tasks.length || [...tasks.keys()].some(id => !failed.has(id))) throw new Error('修正计划必须逐一对应失败任务，不能替换成功任务或新增任务。');
  return { ...repaired, tools: previous.tools, toolNote: previous.toolNote, scope: previous.scope, plan: { ...previous.plan, questions: repaired.plan.questions, assumptions: [...new Set([...previous.plan.assumptions, ...repaired.plan.assumptions])], limitations: [...new Set([...previous.plan.limitations, ...repaired.plan.limitations])], tasks: previous.plan.tasks.map(task => tasks.get(task.id) ?? task) } };
}
export function mergeExecution(previous: Analysis[], current: PlanExecution, plan: PlanResponse): Analysis[] {
  const allowed = new Map(plan.plan.tasks.map(task => [task.id, task]));
  const combined = [...previous, ...current.results];
  const seen = new Set<string>();
  for (const result of combined) {
    const id = result.ai?.taskId;
    const task = id ? allowed.get(id) : undefined;
    if (!id || !task || isExploreTask(task) || seen.has(id) || result.datasetHash !== plan.datasetHash || JSON.stringify(result.scope) !== JSON.stringify(plan.scope) || JSON.stringify(result.mapping) !== JSON.stringify(task.mapping)) throw new Error('修正结果与计划、数据快照或已有任务绑定不符。');
    seen.add(id);
  }
  return combined;
}
