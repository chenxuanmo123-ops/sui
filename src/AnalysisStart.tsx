import type { CSSProperties } from 'react'
import { AlertCircle, ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesColumn, Clock3, Hash, Layers3, ToggleLeft, LoaderCircle, ShieldCheck, Settings2, Sparkles, Table2 } from 'lucide-react'
import { formatNumber } from './data'
import type { Dataset } from './data'
import type { Checkup, CheckupQuestion } from './checkup'
import { useLabels } from './labels'

type Profile = { key: string; kind: string; missing: number; nonempty: number }
type Props = {
  dataset: Dataset
  profiles: Profile[]
  checkup: Checkup | null
  error: string
  computing: boolean
  runningQuestion: string | null
  questionError: { id: string; message: string } | null
  onPrepare: () => void
  onExplore: () => void
  onManual: () => void
  onData: () => void
  onField: (key: string) => void
  onRoles: () => void
  onRunQuestion: (question: CheckupQuestion) => void
  onRunExploreQuestion: (question: CheckupQuestion) => void
  onAsk: (question: string) => void
}

const KIND_LABELS: Record<CheckupQuestion['kind'], string> = {
  trend: '时间趋势',
  rate: '比例比较',
  rank: '分组排名',
  count: '分布计数',
  top: '前 20 名',
  correlation: '两列关系',
}

export default function AnalysisStart({ dataset, profiles, checkup, error, computing, runningQuestion, questionError, onPrepare, onExplore, onManual, onData, onField, onRoles, onRunQuestion, onRunExploreQuestion, onAsk }: Props) {
  const labels = useLabels()
  const headers = dataset.headers.slice(0, 6)
  const missing = profiles.reduce((total, profile) => total + profile.missing, 0)

  const fields = checkup?.all ?? profiles.map(profile => ({ key: profile.key, roleLabel: profile.kind, missing: profile.missing, overridden: false, autoRoleLabel: undefined, role: undefined, unique: 0, nonempty: profile.nonempty }))
  // The quick view used to list the first ten columns in file order, which on
  // the OWID sheet is five indistinguishable "biofuel_…" measures. Show what
  // the sheet can actually do instead: the time field, up to four grouping
  // dimensions, then the most complete measures.
  // Dimensions rank by completeness first — a 26%-missing code column is a worse
  // place to start than the country column, even though it has fewer distinct
  // values. Cardinality only breaks ties.
  const isDimension = (field: typeof fields[number]) => field.role === 'binary' || field.role === 'category' || field.role === 'text'
  const quickFields = [
    ...fields.filter(field => field.role === 'time'),
    ...[...fields].filter(isDimension).sort((a, b) => ((b.nonempty ?? 0) - (a.nonempty ?? 0)) || ((a.unique ?? 0) - (b.unique ?? 0))).slice(0, 4),
    ...fields.filter(field => field.role === 'measure').sort((a, b) => (b.nonempty ?? 0) - (a.nonempty ?? 0)),
    ...fields.filter(field => field.role !== 'time' && field.role !== 'measure' && !isDimension(field)),
  ].slice(0, 10)
  const timeRange = checkup?.timeField?.time ? `${checkup.timeField.time.min}–${checkup.timeField.time.max}` : ''
  const questionCount = checkup?.questions.length ?? 0
  const groupable = checkup ? checkup.categories.length + checkup.highCardinality.length : 0

  const facts = <div className="review-facts">
    <span><strong>{dataset.rows.length.toLocaleString()}</strong> 条原始记录</span>
    <span><strong>{dataset.headers.length}</strong> 个字段</span>
    <span className={missing ? 'has-issues' : ''}><strong>{missing.toLocaleString()}</strong> 个空值单元格</span>
    {checkup && <span><strong>{formatNumber(checkup.completeness * 100, 0)}%</strong> 单元格完整度</span>}
    {timeRange && <span className="time-range"><strong>{timeRange}</strong> 时间范围</span>}
    <button className="text-button" onClick={onPrepare}><Settings2 size={15} />{missing ? '检查并处理空值' : '检查数据质量'}<ArrowRight size={14} /></button>
  </div>

  return <div className="data-review">
    <header className="review-intro">
      <div className="review-intro-copy">
        <span className="task-status"><ShieldCheck size={15} />文件已读取{checkup ? ' · 本地体检完成' : ''}</span>
        <h1>{checkup ? (questionCount ? <>先从这 <em>{questionCount}</em> 个问题开始</> : '先核对字段和统计方式') : '正在读这份数据…'}</h1>
        {checkup ? <>
          <div className="review-snapshot">
            <span><Table2 size={15}/>{dataset.rows.length.toLocaleString()} 行 · {dataset.headers.length} 个字段</span>
            {timeRange && <span><CalendarDays size={15}/>{timeRange}</span>}
          </div>
          <p>识别出 {checkup.measures.length} 个数值指标、{groupable} 个可分组维度。计算前请核对字段含义和单位。</p>
        </> : <p>正在检查字段、缺失和时间范围。</p>}
      </div>
      <div className="review-intro-actions">
        <button className="secondary" onClick={onExplore}><ChartNoAxesColumn size={17}/>直接创建图表</button>
        <button className="manual-start text-button" onClick={onManual}><Table2 size={15} />手动选择字段与计算<ArrowUpRight size={14} /></button>
        <button className="text-button" onClick={() => onAsk('请先帮我判断这份数据能回答什么问题，并指出需要补充的口径与限制。')}><Sparkles size={15} />让 AI 帮我判断<ArrowRight size={14} /></button>
      </div>
    </header>

    {error && <p className="checkup-error" role="alert"><AlertCircle size={15} />数据体检未能完成：{error}。仍可手动选择字段分析。</p>}

    <div className="review-bento">
      <div className="review-main">
        {checkup ? <section className="answerable-questions" aria-label="可直接执行的问题">
          <header>
            <div><h2>推荐分析</h2><p>点击即可计算，结果可回查原始记录。</p></div>
            <button className="text-button" onClick={() => onAsk('请根据这份数据体检结果，补充我可能没想到的分析角度，并说明哪些问题当前数据回答不了。')}><Sparkles size={15} />让 AI 再想几个<ArrowUpRight size={14} /></button>
          </header>
          <div className="question-grid">
            {checkup.questions.map((question, index) => <article className="question-card" key={question.id}>
              <div className="question-card-top">
                <span className="question-number">{String(index + 1).padStart(2, '0')}</span>
                <span className="question-kind">{KIND_LABELS[question.kind]}</span>
              </div>
              <h3>{question.title}</h3>
              <p>{question.why}</p>
              {questionError?.id === question.id && <p className="question-card-error" role="alert"><AlertCircle size={14} />{questionError.message}</p>}
              <div className="question-card-actions">
                <button className="primary" disabled={computing} onClick={() => question.execution.kind === 'aggregate' ? onRunQuestion(question) : onRunExploreQuestion(question)}>
                  {runningQuestion === question.id
                    ? <><LoaderCircle size={15} className="spin" />{question.execution.kind === 'aggregate' ? '正在计算…' : '正在读取…'}</>
                    : <>{question.execution.kind === 'aggregate' ? '直接算给我看' : '查看关系图'}<ArrowRight size={15} /></>}
                </button>
                <button className="text-button" onClick={() => onAsk(question.question + ' 请说明需要核对的口径、证据边界和不能得出的结论。')}>让 AI 深入</button>
              </div>
            </article>)}
            {!checkup.questions.length && <div className="question-empty">
              <Hash size={22} strokeWidth={1.5} />
              <h3>还没有可以自动生成的问题</h3>
              <p>先检查字段类型与缺失，或让 AI 根据字段摘要提出方向。手动选择字段也始终可用。</p>
              <div><button className="secondary" onClick={onPrepare}>检查数据质量</button><button className="text-button" onClick={() => onAsk('这份数据没有自动生成可执行问题，请帮我判断原因并给出下一步。')}>让 AI 帮我找问题<ArrowRight size={14} /></button></div>
            </div>}
          </div>
        </section> : <section className="answerable-questions"><div className="question-empty"><LoaderCircle className="spin" size={22} /><h3>正在生成可执行问题</h3><p>体检完成后，这里会列出能直接落到 SQL 的问题。</p></div></section>}

        <section className="checkup-warnings" aria-label="需要先确认的数据问题">
          <header><span className="section-kicker">体检提示</span><h2>先确认这些，不是“错误”</h2><p>系统只报告候选，不自动删改原始值。</p></header>
          {checkup ? <ul>{checkup.warnings.map((warning, index) => <li key={index} className={'tone-' + warning.tone}>
            <span className="warning-dot" aria-hidden="true" />
            <div><strong>{warning.title}</strong><p>{warning.detail}</p></div>
          </li>)}</ul> : <p className="review-pending-note">体检完成后显示需要核对的数据问题。</p>}
        </section>
      </div>

      <aside className="review-aside" aria-label="数据概况与字段">
        {checkup ? <section className={'checkup-verdict tone-' + (checkup.questions.length ? 'ready' : 'limited')} aria-label="数据体检结论">
          <div className="verdict-head">
            <div className="checkup-score" style={{ '--checkup-score': `${Math.max(0, Math.min(100, checkup.completeness * 100))}%` } as CSSProperties}>
              <strong>{formatNumber(checkup.completeness * 100, 0)}<small>%</small></strong>
              <span>完整度</span>
            </div>
            <div className="checkup-verdict-copy">
              <span className="checkup-kicker">数据体检 · 未调用模型</span>
              <h2>{questionCount ? `可以先从 ${questionCount} 个问题开始。` : '还需要先确认字段口径。'}</h2>
              <p>{questionCount
                ? '下面的问题都对应可执行的描述性计算：点一下就会生成真实 SQL、图表和来源记录。它们不代表已经知道业务原因。'
                : '没有找到稳定的时间字段、数值指标或可分组维度。可以先做字段清理，或者让 AI 帮你判断这份表适合问什么。'}</p>
            </div>
          </div>
          {facts}
          <div className="checkup-role-counts">
            <span><ChartNoAxesColumn aria-hidden="true"/><strong>{checkup.measures.length}</strong>数值指标</span>
            <span><Layers3 aria-hidden="true"/><strong>{groupable}</strong>可分组维度</span>
            <span><ToggleLeft aria-hidden="true"/><strong>{checkup.binaries.length}</strong>二值结果</span>
            <span><CalendarDays aria-hidden="true"/><strong>{checkup.timeField ? 1 : 0}</strong>时间字段</span>
          </div>
        </section> : facts}

        <div className="review-fields">
          <p className="review-fields-head"><strong>字段速览</strong>
            {checkup && <button className="text-button" onClick={onRoles}><Settings2 size={14} />类型不对？纠正</button>}
          </p>
          <p className="review-fields-hint">角色是候选；点击核对含义和质量</p>
          <div>{quickFields.map(field => <button key={field.key} onClick={() => onField(field.key)} title={labels.field(field.key) + ' · 原始列名 ' + field.key + ' · ' + field.roleLabel + (field.overridden ? '（手动纠正，自动判断为 ' + field.autoRoleLabel + '）' : '') + (field.missing ? ' · 空值 ' + field.missing : '')}>
            <span>{labels.field(field.key)}</span><small>{field.roleLabel}</small>{field.overridden && <em>已纠正</em>}{field.missing > 0 && <i />}
          </button>)}{fields.length > quickFields.length && <button className="remaining-fields" onClick={() => onField('')}>其余 {fields.length - quickFields.length} 个字段<ArrowUpRight size={13} /></button>}</div>
          {checkup && <p className="review-fields-note"><Clock3 size={13} />时间字段按真实取值验证，不只凭列名；单位仍需要你确认。</p>}
        </div>
      </aside>

      <section className="canvas-data-preview" aria-label="原始数据快速预览">
        <header><span><Table2 size={16} />原始记录</span><small>前 {Math.min(dataset.rows.length, 5)} 行 · 前 {headers.length} 列</small><button className="text-button" onClick={onData}>查看全部<ArrowUpRight size={13} /></button></header>
        <div className="canvas-preview-scroll"><table><thead><tr><th>记录号</th>{headers.map(header => <th key={header} title={labels.field(header) + ' · 原始列名 ' + header}>{labels.field(header)}</th>)}</tr></thead><tbody>{dataset.rows.slice(0, 5).map((row, index) => <tr key={index}><td>{dataset.sourceRecords?.[index] ?? index + 2}</td>{headers.map(header => <td key={header} title={String(row[header] ?? '')}>{row[header] ? labels.value(header, row[header]) : '—'}</td>)}</tr>)}</tbody></table></div>
      </section>
    </div>
  </div>
}
