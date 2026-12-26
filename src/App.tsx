import { tagDefaults, tagDelimiter } from './tag-groups'
import { createFollowUpScope } from './follow-up'
import { bundleKey, readWorkspace, saveWorkspace, clearWorkspace } from './workspace'
import type { WorkspaceState, WorkspaceView } from './workspace'
import type { AssistantSeed } from './follow-up'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { AlertCircle, ArrowDownToLine, ArrowUpRight, BarChart3, Check, ChevronRight, CircleHelp, Database, FileSpreadsheet, GitBranch, Layers3, ListChecks, LoaderCircle, MessageSquareText, Pencil, Plus, RefreshCcw, Search, Settings2, ShieldCheck, Table2, Trash2, Upload, X, Languages } from 'lucide-react'
import { BRANCH_TITLE_LIMIT, normalizeBranchTitle, planBranchRemoval, removeBranches, renameBranch } from './branches'
import { chartPNG } from './chart-image'
import { ExportMenu } from './ExportMenu'
import { exportResultWorkbook, readableTime, resultCSV } from './export-workbook'
import { SourceSummary, SourceDetails, SourceEditor } from './DatasetSource'
import { sourceHTML, sourceInfo } from './provenance'
import { fileHash } from './importers'
import type { AnalysisBundle } from './AnalysisResults'
import { CopyChip } from './ui/CopyChip'
import type { ExploreSession } from './ExploreView'
import type { ExtraTable } from './sql-console'
import type { CompareSession } from './CompareView'
import AssistantWindow from './AssistantWindow'
const AnalysisStart = lazy(() => import('./AnalysisStart'))
const FieldShelf = lazy(() => import('./FieldShelf'))
const InitialAnalysis = lazy(() => import('./InitialAnalysis'))
const ModelManager = lazy(() => import('./ModelManager'))
const FieldRoles = lazy(() => import('./FieldRoles'))
const GuidedTour = lazy(() => import('./GuidedTour'))
const AnalysisResults = lazy(() => import('./AnalysisResults').then(m=>({default:m.AnalysisResults})))
const ResultSheet = lazy(() => import('./ResultSheet').then(m=>({default:m.ResultSheet})))
const ReviewLab = lazy(() => import('./ReviewLab'))
const ImportDialog = lazy(() => import('./ImportDialog'))
import WorkspaceWelcome from './WorkspaceWelcome'
import { useModelProfiles } from './models'
import { executePlan, isExploreTask } from './ai'
import type { ExecutionOptions, PlanExecution } from './ai'
import type { PlanResponse } from './ai'
import { aggregateNames, analyze, decodeTextBytes, defaultMapping, detectDelimiter, download, escapeHTML, fingerprint, formatNumber, initialQuestion, normalizeUnit, parseCSV, parsePublicQuestion, profileDataset, PUBLIC_DATA_BYTES, PUBLIC_DATA_COMMIT, PUBLIC_DATA_MIRRORS, PUBLIC_SOURCE_URL, withDeclaredUnit } from './data'
import { bikeLabels, countryLabels, identityLabels, LabelContext, publicLabels, withUnit } from './labels'
import type { Labels } from './labels'
import { isOwidHeaders } from './owid-labels'
import { downloadPublicDataset } from './publicData'
import type { PublicDownloadProgress } from './publicData'
import { SAMPLE_DATA_PATH, SAMPLE_DATA_SHA256, SAMPLE_SOURCE_URL, SAMPLE_TITLE } from './sampleData'
import type { Analysis, Dataset, Mapping } from './data'
import { queryResultRows, sortResultRows } from './result-rows'
import type { ResultSort } from './result-rows'
import { exploreDataset } from './engine'
import type { CheckupOverrides, CheckupQuestion } from './checkup'
import { useCheckup } from './useCheckup'
import CommandPalette from './CommandPalette'
import type { CommandAction } from './CommandPalette'
import EmptyStage from './EmptyStage'
import { prefetchMotion, riseIn } from './rise'

const ExploreView = lazy(() => import('./ExploreView'))
const PreparationView = lazy(() => import('./PreparationView'))
const SqlConsole = lazy(() => import('./SqlConsole'))
const CompareView = lazy(() => import('./CompareView'))
const AiWorkbench = lazy(() => import('./AiWorkbench'))
type View = WorkspaceView

import DeckNav from './DeckNav'

const VIEW_META: Record<View, { group: string; title: string; hint: string; description: string }> = {
  workspace: { group: '分析', title: '分析工作台', hint: '体检、提问、计算与证据', description: '体检、提问、计算与证据。' },
  prepare: { group: '数据', title: '数据处理', hint: '清理记录与撤销', description: '在保留原值的前提下处理空行、重复与格式，每一步都可撤销。' },
  explore: { group: '分析', title: '探索分析', hint: '多维度图表与相关性', description: '选择维度与指标，查看真实 SQL、图表与来源记录。' },
  compare: { group: '分析', title: '对比诊断', hint: '同口径换维度对照', description: '固定同一口径，比较两个期间的差额与分组贡献。' },
  query: { group: '分析', title: 'SQL 查询', hint: '只读 SQLite 控制台', description: '在本地 SQLite 上运行只读查询，SQL 与结果都可回查。' },
  source: { group: '数据', title: '数据与来源', hint: '出处、快照与解析记录', description: '核对出处、数据快照与解析记录，再决定是否用于分析。' },
  branches: { group: '记录', title: '分析分支', hint: '每次计算都可回查', description: '每次计算保存独立结果，切换分支即可对照原来的口径。' },
}
type Chat = { text: string; answer: string; run?: number }
type ReplaceRequest = { kind: 'file'; file: File } | { kind: 'public' } | { kind: 'sample' } | { kind: 'dataset'; dataset: Dataset }
const blankMapping: Mapping = { x: '', metric: '', filter: '', value: '', from: '', to: '', unit: '', aggregate: 'sum' }

function PDFSourcePage({ image, onClose }: { image: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])
  return <dialog ref={ref} className="page-overlay" aria-label="PDF 原始页" onCancel={onClose} onClose={onClose}><button className="secondary" autoFocus onClick={onClose}><X size={17} />关闭原页</button><img src={image} alt="当前分析数据的 PDF 来源原页" /></dialog>
}

// A lazy result can mount after the calculation has finished. Scroll or start
// the tour only when its DOM has actually been committed.
function ResultReady({onReady}:{onReady:()=>void}){
  const first=useRef(onReady)
  useEffect(()=>first.current(),[])
  return null
}

export default function App() {
  const models = useModelProfiles()
  const [workspaceReady,setWorkspaceReady]=useState(false)
  const [allowAutoInspection,setAllowAutoInspection]=useState(true)
  const [saveRetry,setSaveRetry]=useState(0)
  const [storageBlocked,setStorageBlocked]=useState(false)
  const [storageError,setStorageError]=useState('')
  const [saveState,setSaveState]=useState<'empty'|'pending'|'saving'|'saved'|'error'>('empty')
  const [savedAt,setSavedAt]=useState('')
  const [showClear,setShowClear]=useState(false)
  const [clearing,setClearing]=useState(false)
  const clearRef=useRef<HTMLDialogElement>(null)
  const clearInProgress=useRef(false)
  const saveRevision=useRef(0)
  const cancelPendingSave=useRef<()=>void>(()=>{})
  const [exploreSession,setExploreSession]=useState<ExploreSession|null>(null)
  const [compareSession,setCompareSession]=useState<CompareSession|null>(null)
  // Session-only JOIN table for the SQL console; deliberately not persisted.
  const [consoleTable,setConsoleTable]=useState<ExtraTable|null>(null)
  const [showModels, setShowModels] = useState(false)
  const [labHash,setLabHash] = useState('')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [showPage, setShowPage] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantVisited, setAssistantVisited] = useState(false)
  useEffect(() => { if (assistantOpen) setAssistantVisited(true) }, [assistantOpen])
  const [assistantSeed, setAssistantSeed] = useState<AssistantSeed>()
  const [preparationHistory, setPreparationHistory] = useState<Dataset[]>([])
  const [fieldRoles, setFieldRoles] = useState<CheckupOverrides>({})
  const [rolesOpen, setRolesOpen] = useState(false)
  const [runningQuestion, setRunningQuestion] = useState<string | null>(null)
  const [questionError, setQuestionError] = useState<{ id: string; message: string } | null>(null)
  const [pendingReplace, setPendingReplace] = useState<ReplaceRequest | null>(null)
  const replaceRef = useRef<HTMLDialogElement>(null)
  const datasetRef = useRef<Dataset | null>(null)
  const [computing, setComputing] = useState(false)
  const computeLock = useRef(false)
  const [dataset, setDataset] = useState<Dataset | null>(null)
  const [loading, setLoading] = useState(false)
  // A small CSV finishes before a full-screen frame could even paint. Wait a
  // beat before showing the ingest overlay so fast reads do not flash, while
  // slow ones (PDF, Excel, web download) get the real progress frame.
  const [showIngest, setShowIngest] = useState(false)
  // Non-null while the built-in OWID file is being fetched, so the overlay can
  // show how much of it has arrived instead of an indefinite spinner.
  const [publicProgress, setPublicProgress] = useState<PublicDownloadProgress | null>(null)
  // Public data ships English column keys; show Chinese names unless the reader
  // wants the exact upstream keys (SQL, source records, bug reports).
  const [zhNames, setZhNames] = useState(true)
  const [error, setError] = useState('')
  const [errorLink, setErrorLink] = useState<{ label: string; url: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [mapping, setMapping] = useState<Mapping>(blankMapping)
  const [question, setQuestion] = useState(initialQuestion)
  const [inspectorOpen,setInspectorOpen]=useState(false)
  const [bundle,setBundle]=useState<AnalysisBundle|null>(null)
  const [bundleHistory,setBundleHistory]=useState<AnalysisBundle[]>([])
  const bundleRegistry=useRef(new Map<string,AnalysisBundle>())
  const [history, setHistory] = useState<Analysis[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [branchDialog, setBranchDialog] = useState<{ kind: 'rename' | 'delete'; id: number; title: string } | null>(null)
  const [branchTitle, setBranchTitle] = useState('')
  const branchDialogRef = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<View>(() => {
    // Deep link for review passes: /?view=explore jumps straight to a view so
    // every screen can be opened, screenshotted and checked without clicking.
    const requested = new URLSearchParams(window.location.search).get('view')
    const reachable = ['workspace', 'prepare', 'explore', 'compare', 'query', 'source', 'branches']
    return requested && reachable.includes(requested) ? requested as View : 'workspace'
  })
  const [workspaceSection, setWorkspaceSection] = useState<'analysis' | 'data' | 'evidence'>('analysis')
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const [analysisDraft, setAnalysisDraft] = useState('')
  const [dataTab, setDataTab] = useState<'fields' | 'raw' | 'result'>('fields')
  const [evidenceTab, setEvidenceTab] = useState<'method' | 'rows'>('method')
  const [selectedPoint, setSelectedPoint] = useState('')
  const [chartKind, setChartKind] = useState<'line' | 'bar'>('line')
  const [fieldSearch, setFieldSearch] = useState('')
  const [resultQuery, setResultQuery] = useState('')
  const [resultSort, setResultSort] = useState<ResultSort>('original')
  const [chatInput, setChatInput] = useState('')
  const [chat, setChat] = useState<Chat[]>([])
  const [showHelp, setShowHelp] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const helpRef = useRef<HTMLDialogElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const abort = useRef<AbortController | null>(null)
  const profiles = useMemo(() => dataset ? profileDataset(dataset) : [], [dataset])
  // Display-only names: the dataset keeps its upstream keys, so SQL, snapshots
  // and exports still refer to the pinned file while the reader sees Chinese.
  // The pinned snapshot can also arrive as a manual import (the built-in
  // download sometimes fails on a slow network), so identify it by its column
  // signature instead of only by how it was loaded.
  // Defined before the checkup: the checkup writes reader-facing sentences
  // ("按年份看人均一次能源消费量怎么变化") and must follow the same toggle.
  const owidLike = useMemo(() => Boolean(dataset && (dataset.isPublic || isOwidHeaders(dataset.headers))), [dataset])
  const labels = useMemo<Labels>(() => {
    if (dataset?.originalFileHash === SAMPLE_DATA_SHA256 || dataset?.fingerprint === SAMPLE_DATA_SHA256) return bikeLabels
    if (!dataset || !owidLike || !zhNames) return identityLabels
    return publicLabels(countryLabels(dataset.rows))
  }, [dataset, owidLike, zhNames])
  const { checkup, error: checkupError } = useCheckup(dataset, fieldRoles, labels.field)
  // Only roles the checkup actually accepted and the user explicitly corrected
  // are sent as confirmed metadata; automatic guesses stay type candidates.
  const confirmedRoles = useMemo(() => Object.fromEntries((checkup?.all ?? []).filter(field => field.overridden).map(field => [field.key, field.role])), [checkup])
  const numericFields = useMemo(() => profiles.filter(p => p.kind === '数值' || (p.nonempty > 0 && p.numeric / p.nonempty >= .9)), [profiles])
  const active = history.find(h => h.id === activeId) ?? null
  const branchRemoval = useMemo(() => branchDialog?.kind === 'delete'
    ? planBranchRemoval(history, bundleHistory.map(item => ({ key: bundleKey(item), results: item.results })), branchDialog.id)
    : null, [branchDialog, history, bundleHistory])
  const delimiter = useMemo(()=>dataset ? tagDelimiter(dataset,mapping.x) : undefined,[dataset,mapping.x])
  function chooseGrouping(x:string) {
    if (!dataset) return
    const defaults = tagDefaults(dataset,x)
    setMapping(m=>defaults.tagSeparator
      ? {...m,...defaults,x,rate:undefined,unit:defaults.aggregate==='distinct'?'个问题':'条',timeBucket:'none',from:'',to:''}
      : {...m,x,tagSeparator:undefined})
  }
  const filterValues = useMemo(() => dataset && mapping.filter ? [...new Set(dataset.rows.map(r => r[mapping.filter]).filter((v): v is string => v !== null))].sort((a, b) => a.localeCompare(b, 'zh-CN')).slice(0, 5000) : [], [dataset, mapping.filter])
  const resultRows = useMemo(() => active ? sortResultRows(queryResultRows(active.points, resultQuery), resultSort) : [], [active, resultQuery, resultSort])
  const scopedRowIds = active?.points.find(p => p.label === selectedPoint)?.rowIds ?? active?.points.flatMap(p => p.rowIds) ?? []
  const displayMetric =active ? (active.ai ? active.ai.taskTitle : owidLike ? labels.field(active.mapping.metric) : active.mapping.rate ? '按「'+active.mapping.x+'」分组的 '+active.mapping.metric+' = '+active.mapping.rate.successValue+' 比例' : active.mapping.aggregate==='count' ? '按「'+active.mapping.x+'」分组的记录数' : '「'+active.mapping.metric+'」按「'+active.mapping.x+'」'+aggregateNames[active.mapping.aggregate]) : '等待生成分析结果'
  const pending = Boolean(active && JSON.stringify(active.mapping) !== JSON.stringify(mapping))

  useEffect(() => {
    let cancelled=false
    readWorkspace().then(snapshot=>{
      if(cancelled)return
      if(snapshot){
        const s=snapshot.state
        setAllowAutoInspection(false)
        datasetRef.current=s.dataset;setDataset(s.dataset);setAssistantOpen(false);setPreparationHistory(s.preparationHistory);setFieldRoles(s.fieldRoles??{})
        setHistory(s.history);setActiveId(s.activeId);setMapping(s.mapping);setQuestion(s.question)
        setBundleHistory(s.bundles);bundleRegistry.current=new Map(s.bundles.map(item=>[bundleKey(item),item]))
        setBundle(s.bundles.find(item=>bundleKey(item)===s.currentBundleKey)||null)
        setChartKind(s.chartKind);if(!new URLSearchParams(window.location.search).get('view'))setView(s.view);setDataTab(s.dataTab);setInspectorOpen(s.inspectorOpen)
        setExploreSession(s.exploreSession);setCompareSession(s.compareSession)
        setSavedAt(snapshot.savedAt);setSaveState('saved')
        setNotice('已恢复本机数据与 '+s.history.length+' 项计算；未重新调用 AI。未提交的助手草稿和运行中任务不恢复。')
      }
    }).catch(e=>{if(!cancelled){setStorageError(e instanceof Error?e.message:'本机工作区恢复失败。');setStorageBlocked(true);setSaveState('error')}}).finally(()=>{if(!cancelled)setWorkspaceReady(true)})
    return()=>{cancelled=true}
  },[])
  const workspaceState=useMemo<WorkspaceState|null>(()=>dataset?({dataset,preparationHistory,fieldRoles,history,bundles:bundleHistory,currentBundleKey:bundle?bundleKey(bundle):null,activeId,mapping,question,chartKind,view,dataTab,inspectorOpen,exploreSession,compareSession}):null,[dataset,preparationHistory,fieldRoles,history,bundleHistory,bundle,activeId,mapping,question,chartKind,view,dataTab,inspectorOpen,exploreSession,compareSession])
  useEffect(()=>{
    if(!workspaceReady||storageBlocked||!workspaceState)return
    const version=++saveRevision.current
    let started=false
    setSaveState('pending')
    const persist=()=>{
      if(started||clearInProgress.current)return
      started=true;clearTimeout(timer);setSaveState('saving')
      saveWorkspace(workspaceState).then(time=>{if(version===saveRevision.current){setSavedAt(time);setSaveState('saved');setStorageError('')}}).catch(e=>{if(version===saveRevision.current){setSaveState('error');setStorageError(e instanceof Error?e.message:'本机保存失败，请先导出报告。')}})
    }
    const timer=setTimeout(persist,400)
    const hidden=()=>{if(document.visibilityState==='hidden')persist()}
    cancelPendingSave.current=()=>{started=true;clearTimeout(timer)}
    window.addEventListener('pagehide',persist);document.addEventListener('visibilitychange',hidden)
    return()=>{clearTimeout(timer);window.removeEventListener('pagehide',persist);document.removeEventListener('visibilitychange',hidden)}
  },[workspaceReady,storageBlocked,workspaceState,saveRetry])
  useEffect(()=>{if(showClear)clearRef.current?.showModal();else clearRef.current?.close()},[showClear])
  useEffect(()=>{if(pendingReplace)replaceRef.current?.showModal();else replaceRef.current?.close()},[pendingReplace])
  useEffect(()=>{if(branchDialog)branchDialogRef.current?.showModal();else branchDialogRef.current?.close()},[branchDialog])
  useEffect(()=>{setRolesOpen(false)},[dataset])
  // Warm the lazily loaded motion chunk during idle time. The chunk is fetched
  // asynchronously, so animating the very first paint would show the page once,
  // hide it when the tween starts, then fade it back in. Only transitions that
  // happen after mount are animated.
  const firstView=useRef(true), firstSection=useRef(true)
  useEffect(()=>{prefetchMotion()},[])
  // Tab switches under the workbench only toggle `hidden`, so replay the
  // entrance on the section that just became visible.
  useEffect(()=>{
    if(firstSection.current){firstSection.current=false;return}
    const frame=requestAnimationFrame(()=>{
      const section=document.getElementById('workspace-'+workspaceSection)
      if(section&&!section.hidden)riseIn(section)
    })
    return()=>cancelAnimationFrame(frame)
  },[workspaceSection])
  // Navigating between work areas mounts a new view; stagger its top-level
  // blocks so the area reads as a list falling into place, not a hard cut.
  useEffect(()=>{
    if(firstView.current){firstView.current=false;return}
    const frame=requestAnimationFrame(()=>{
      const content=document.querySelector('.content')
      const shown=content?.querySelector('.workspace-welcome, .workbench, .sql-stage, .empty-stage, .core-workspace, .page-heading.is-ledger')
      if(shown)riseIn(shown,{stagger:26})
    })
    return()=>cancelAnimationFrame(frame)
  },[view])
  async function discardWorkspace(){
    if(clearInProgress.current||computing||loading)return
    clearInProgress.current=true;setClearing(true);cancelPendingSave.current();saveRevision.current++
    try{
      await clearWorkspace()
      request.current++;abort.current?.abort();datasetRef.current=null
      setDataset(null);setHistory([]);setBundle(null);setBundleHistory([]);bundleRegistry.current.clear()
      setPreparationHistory([]);setFieldRoles({});setRolesOpen(false);setQuestionError(null);setRunningQuestion(null);setPendingReplace(null);setExploreSession(null);setCompareSession(null);setConsoleTable(null);setActiveId(null)
      setMapping(blankMapping);setQuestion(initialQuestion);setChat([]);setChatInput('');setSelectedPoint('');setAssistantSeed(undefined)
      setInspectorOpen(false);setAssistantOpen(false);setImportFile(null);setShowPage(false);setView('workspace');setDataTab('fields')
      setAllowAutoInspection(true);setSavedAt('');setSaveState('empty');setStorageError('');setStorageBlocked(false);setShowClear(false);setError('')
      setNotice('本机工作区已清除，模型连接配置保留。可以重新导入真实数据。')
    }catch(e){setStorageError(e instanceof Error?e.message:'清除失败，原工作区保持可用。');setSaveState('error')}
    finally{clearInProgress.current=false;setClearing(false)}
  }

  function installDataset(next: Dataset) {
    setAssistantSeed(undefined)
    setLabHash('')
    setAllowAutoInspection(true)
    next = { ...next, originalFileHash: next.originalFileHash || next.origin?.fileHash || (!next.preparation ? next.fingerprint : undefined), originalFileName: next.originalFileName || next.title }
    setWorkspaceSection('analysis'); setAnalysisDraft(''); setAssistantOpen(false); setFieldsOpen(false); datasetRef.current = next; setBundle(null); setBundleHistory([]); bundleRegistry.current.clear(); setInspectorOpen(false); setExploreSession(null); setCompareSession(null); setConsoleTable(null); setPreparationHistory([]); setFieldRoles({}); setRolesOpen(false); setQuestionError(null); setRunningQuestion(null); setPendingReplace(null); setShowPage(false); setDataset(next); setMapping(defaultMapping(next, profileDataset(next))); setHistory([]); setActiveId(null)
    setQuestion(next.isPublic ? initialQuestion : ''); setChat([]); setChatInput(''); setSelectedPoint('')
    setFieldSearch(''); setResultQuery(''); setResultSort('original'); setDataTab('fields'); setEvidenceTab('method'); if(!new URLSearchParams(window.location.search).get('view')) setView('workspace'); setNotice('数据已读取。请先说明分析目标、业务背景与字段口径。')
  }
  function loadPublicDataset() {
    if (dataset) { setPendingReplace({ kind: 'public' }); return }
    void fetchPublicDataset()
  }
  async function fetchPublicDataset() {
    const version = ++request.current
    abort.current?.abort(); const controller = new AbortController(); abort.current = controller
    setLoading(true); setError(''); setErrorLink(null); setNotice('')
    setPublicProgress({ loaded: 0, total: PUBLIC_DATA_BYTES, source: '' })
    try {
      const { bytes, source } = await downloadPublicDataset({
        signal: controller.signal,
        onProgress: progress => { if (version === request.current) setPublicProgress(progress) },
      })
      if (version !== request.current) return
      const { text } = decodeTextBytes(bytes)
      const parsed = parseCSV(text), hash = await fingerprint(text)
      if (version !== request.current) return
      installDataset({ title: 'OWID Energy Data', sourceUrl: PUBLIC_SOURCE_URL, originalFileHash: hash, originalFileName: 'owid-energy-data.csv', ...parsed, loadedAt: new Date().toISOString(), fingerprint: hash, isPublic: true })
      setNotice(`公开数据已通过 ${source} 下载，SHA-256 与固定提交 ${PUBLIC_DATA_COMMIT.slice(0, 7)} 一致。请先说明分析目标、业务背景与字段口径。`)
    } catch (e) {
      if (version !== request.current || (e instanceof DOMException && e.name === 'AbortError')) return
      setError(`公开数据加载失败：${e instanceof Error ? e.message : '网络异常'}。可重试，或手动下载 CSV 后导入，或导入自己的 CSV、Excel、PDF。`)
      setErrorLink({ label: '手动下载 owid-energy-data.csv', url: PUBLIC_DATA_MIRRORS[0]!.url })
    } finally { if (version === request.current) { setLoading(false); setPublicProgress(null) } }
  }
  function loadSampleDataset() {
    if (dataset) { setPendingReplace({ kind: 'sample' }); return }
    void fetchSampleDataset()
  }
  async function fetchSampleDataset(welcomeQuestion?: string) {
    const version = ++request.current
    abort.current?.abort(); const controller = new AbortController(); abort.current = controller
    setLoading(true); setError(''); setErrorLink(null); setNotice('')
    try {
      // Same-origin copy shipped with the app: no network dependency beyond this
      // site, but still hashed against the pinned digest before anything loads.
      const response = await fetch(import.meta.env.BASE_URL + SAMPLE_DATA_PATH, { signal: controller.signal })
      if (!response.ok) throw new Error('内置示例文件读取失败（HTTP ' + response.status + '）')
      const bytes = await response.arrayBuffer()
      if (version !== request.current) return
      const originalFileHash = await fileHash(bytes)
      if (originalFileHash !== SAMPLE_DATA_SHA256) throw new Error('内置示例 SHA-256 与固定值不一致，已拒绝载入')
      const { text } = decodeTextBytes(new Uint8Array(bytes))
      const parsed = parseCSV(text), hash = await fingerprint(text)
      if (version !== request.current) return
      // Not `isPublic`: that flag drives the OWID rule tools and Chinese column
      // aliases. The provenance entry is chosen by the file digest instead.
      installDataset({ title: SAMPLE_TITLE, sourceUrl: SAMPLE_SOURCE_URL, originalFileHash, originalFileName: 'day.csv', ...parsed, loadedAt: new Date().toISOString(), fingerprint: hash, isPublic: false })
      if (welcomeQuestion) {
        setAssistantSeed({question:welcomeQuestion, context:'', nonce:Date.now(), auto:true})
        setAssistantOpen(true)
      }
      setNotice('已载入随应用附带的 UCI 公开示例 day.csv（731 天），SHA-256 校验一致。数据在浏览器本地解析与计算；请先说明分析目标与字段口径。')
    } catch (e) {
      if (version !== request.current || (e instanceof DOMException && e.name === 'AbortError')) return
      demoPending.current = tourPending.current = false
      setError(`内置示例加载失败：${e instanceof Error ? e.message : '读取异常'}。仍可导入自己的 CSV、Excel、PDF，或从网页载入公开数据。`)
    } finally { if (version === request.current) setLoading(false) }
  }
  useEffect(() => {
    if (!loading) { setShowIngest(false); return }
    const timer = window.setTimeout(() => setShowIngest(true), 160)
    return () => window.clearTimeout(timer)
  }, [loading])
  useEffect(() => () => { request.current++; abort.current?.abort() }, [])
  // Deep link for demos and screenshots: /?demo=1 loads the bundled sample once
  // the workspace restore has settled, so a reviewer never has to hunt for a file.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('demo') !== '1') return
    const timer = window.setTimeout(() => { if (!datasetRef.current) void fetchSampleDataset() }, 1600)
    return () => window.clearTimeout(timer)
  }, [])
  useEffect(() => { if (showHelp) helpRef.current?.showModal(); else helpRef.current?.close() }, [showHelp])
  // /?demo=1&run=1 keeps going: it executes the first aggregate question so the
  // result board is one link away during a live demo or a screenshot pass.
  const autoRan = useRef(false)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('demo') !== '1' || params.get('run') !== '1' || autoRan.current) return
    if (!dataset || bundle || active || computing) return
    const question = checkup?.questions.find(item => item.execution.kind === 'aggregate')
    if (!question) return
    autoRan.current = true
    void runCheckupQuestion(question)
  }, [dataset, bundle, active, checkup, computing])
  function pickFile(accept = '.csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp') {
    if (!uploadRef.current || loading) return
    uploadRef.current.accept = accept
    uploadRef.current.click()
  }
  async function importSelectedFile(file: File) {
    if (!/\.(csv|xlsx|xls|pdf|png|jpe?g|webp)$/i.test(file.name)) { setError('支持 CSV、Excel（.xlsx / .xls）、PDF，以及 PNG / JPG / WebP 表格截图。'); return }
    if (file.size > 30 * 1024 * 1024) { setError('文件超过 30 MB，请拆分后重试。'); return }
    if (!/\.csv$/i.test(file.name)) { setImportFile(file); return }
    if (dataset) { setPendingReplace({ kind: 'file', file }); return }
    await loadCSVFile(file)
  }
  async function loadCSVFile(file: File) {
    const version = ++request.current; abort.current?.abort(); setError(''); setLoading(false)
    setLoading(true)
    try {
      const bytes = await file.arrayBuffer(), raw = new Uint8Array(bytes), decoded = decodeTextBytes(raw), text = decoded.text
      let parsed
      try { parsed = parseCSV(text) }
      catch (e) {
        if (version !== request.current) return
        // A standard CSV imports in one step. When the first record cannot be a
        // header (preamble rows, ragged columns, duplicate names), offer the same
        // header/range preview as Excel instead of guessing or rejecting outright.
        setNotice(`CSV 首行不能直接作为表头（${e instanceof Error ? e.message : '格式不符合标准 CSV'}）。已打开导入预览：请选择表头所在行与数据截止行，确认后再导入。`)
        setImportFile(file)
        return
      }
      const separator = detectDelimiter(text), [hash, originalFileHash] = await Promise.all([fingerprint(text), fileHash(bytes)])
      if (version !== request.current) return
      installDataset({ title: file.name, sourceUrl: '', originalFileHash, originalFileName: file.name, ...parsed, fingerprint: hash, loadedAt: new Date().toISOString(), isPublic: false })
      const hasBom = raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf
      // A UTF-8 CSV without a BOM opens as mojibake in Excel on Chinese
      // Windows. The app itself decoded it correctly, so say exactly that
      // instead of silently editing the file.
      const excelNote = decoded.encoding === 'utf-8' && !hasBom && /[㐀-鿿]/.test(text.slice(0, 12000))
        ? '原文件没有 UTF-8 BOM：用 Excel 直接打开时中文可能显示乱码；本应用已按 UTF-8 正确解码。'
        : ''
      const notes = [decoded.warning, excelNote, separator === ',' ? '' : '已识别为' + (separator === '\t' ? '制表符' : '分号') + '分隔的 CSV。'].filter(Boolean)
      if (notes.length) setNotice('数据已读取。' + notes.join(' ') + ' 请先说明分析目标、业务背景与字段口径。')
    } catch (e) { if (version === request.current) setError(`导入失败：${e instanceof Error ? e.message : '无法读取文件'}。请检查文件编码与分隔符，或将文件另存为标准 CSV。`) }
    finally { if (version === request.current) setLoading(false) }
  }
  function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = ''; if (file) void importSelectedFile(file)
  }
  function confirmReplace() {
    const action = pendingReplace
    setPendingReplace(null)
    if (!action) return
    if (action.kind === 'file') void loadCSVFile(action.file)
    else if (action.kind === 'public') void fetchPublicDataset()
    else if (action.kind === 'sample') void fetchSampleDataset()
    else installDataset(action.dataset)
  }
  async function run(nextMapping: Mapping, text: string) {
    if (!dataset || loading || computeLock.current) throw new Error('请等待当前数据或计算就绪。')
    computeLock.current = true; setComputing(true)
    const snapshot = dataset
    let result: Analysis
    try { result = await analyze(dataset, nextMapping, text || '按已确认字段口径分析', (history.at(-1)?.id ?? 0) + 1, active?.scope) } finally { computeLock.current = false; setComputing(false) }
    if (datasetRef.current !== snapshot) throw new Error('数据已变化，旧计算结果已丢弃。')
    setMapping(nextMapping); setHistory(h => [...h, result]); setActiveId(result.id); setInspectorOpen(true); setSelectedPoint('')
    document.querySelector('.manual-mapping')?.removeAttribute('open'); document.querySelector('.workbench')?.scrollTo({top:0});
    setError(''); setNotice(`分析 #${result.id} 完成：${result.usedRows} 条有效来源记录，${result.points.length} 个分组。`); setView('workspace')
    return result
  }
  async function executeAi(response: PlanResponse, goal: string, options?: ExecutionOptions): Promise<PlanExecution> {
    if (!dataset || loading || computeLock.current) throw new Error('请等待有效数据和当前计算。')
    computeLock.current = true; setComputing(true); const snapshot = dataset
    let execution: PlanExecution
    try { execution = await executePlan(dataset, response, goal, (history.at(-1)?.id ?? 0) + 1, options) } finally { computeLock.current = false; setComputing(false) }
    if (datasetRef.current !== snapshot) throw new Error('数据已变化，旧计划计算结果已丢弃。')
    const results = execution.results
    const first = results[0]
    const explore = execution.explores.at(-1)
    if (explore) setExploreSession({ datasetHash: dataset.fingerprint, spec: explore.result.spec, result: explore.result, selected: null })
    if (!first) {
      if (explore) {
        setView('explore'); setError('')
        const { spec, correlation, rows, truncated } = explore.result
        const description = spec.kind === 'scatter'
          ? spec.x + ' × ' + spec.y + (correlation ? '，全部有效配对 Pearson r = ' + correlation.r.toFixed(4) + '（n=' + correlation.n + '）' : '')
          : spec.kind === 'pie'
            ? spec.x + '，' + rows.length + ' 个分组占比' + (truncated ? '（已达展示上限，占比只针对已展示分组）' : '')
            : spec.x + ' × ' + spec.y + '，' + rows.length + ' 个真实聚合单元格' + (truncated ? '（已达展示上限，图下已标注）' : '')
        setNotice('已完成 ' + execution.explores.length + ' 个可视化探索任务：' + description + '。图表、SQL 与来源记录在探索分析中。' + (execution.failures.length ? ' ' + execution.failures.length + ' 个任务失败，详情见 AI 助手。' : ''))
        return execution
      }
      setNotice(execution.cancelled ? '计算已停止，未完成的任务没有生成结果。可在 AI 助手中继续。' : '本轮任务未得到可计算结果，请在 AI 助手中查看错误并修正计划。'); return execution
    }
    setHistory(h => [...h, ...results]); setActiveId(first.id); setMapping(first.mapping); setQuestion(goal)
    const planTask = response.plan.tasks.find(task => task.id === first.ai?.taskId)
    setChartKind(planTask && !isExploreTask(planTask) ? planTask.chart : 'bar'); setSelectedPoint(''); setDataTab('result'); setError('')
    setNotice((execution.cancelled ? '计算已停止，保留 ' : '已完成 ') + results.length + ' 个 AI 计划任务的真实计算。' + (explore ? '另有 ' + execution.explores.length + ' 个可视化探索任务已计算，结果在“探索分析”中。' : '') + (execution.failures.length ? execution.failures.length + ' 个任务失败，详情见 AI 助手。' : '') + '点击任务查看相应图表与来源。')
    return execution
  }
  async function runCheckupQuestion(question: CheckupQuestion) {
    if (question.execution.kind !== 'aggregate' || computing) return
    setRunningQuestion(question.id); setQuestionError(null)
    try { await run(question.execution.mapping, question.question); setChartKind(question.chart) }
    catch (e) {
      const message = e instanceof Error ? e.message : '计算失败'
      setError(message); setQuestionError({ id: question.id, message })
    }
    finally { setRunningQuestion(null) }
  }
  async function exploreCheckupQuestion(question: CheckupQuestion) {
    if (!dataset || question.execution.kind !== 'explore' || computeLock.current) return
    computeLock.current = true; setComputing(true); setRunningQuestion(question.id); setQuestionError(null)
    const snapshot = dataset
    try {
      const next = await exploreDataset(dataset, question.execution.spec)
      if (datasetRef.current !== snapshot) throw new Error('数据已变化，旧探索结果已丢弃。')
      setExploreSession({ datasetHash: dataset.fingerprint, spec: question.execution.spec, result: next, selected: null })
      setView('explore'); setError(''); setNotice(`已执行“${question.title}”的真实探索计算。`)
    } catch (e) {
      const message = e instanceof Error ? e.message : '探索计算失败'
      setError(message); setQuestionError({ id: question.id, message })
    }
    finally { computeLock.current = false; setComputing(false); setRunningQuestion(null) }
  }
  function askFromCheckup(question: string) {
    setAssistantSeed({ question, context: '来自数据体检。字段角色与问题由本地规则判断；业务含义、单位与统计范围仍需你确认。', nonce: Date.now(), auto: true })
    setAssistantOpen(true)
  }
  const scrollToBundle=useRef(false)
  function receiveBundle(next: AnalysisBundle) {
    if(datasetRef.current?.fingerprint!==next.response.datasetHash)return
    const key=next.id||next.response.generatedAt
    const isNew=!bundleRegistry.current.has(key)
    if(isNew){
      setView('workspace');setWorkspaceSection('analysis')
      scrollToBundle.current=true
    }
    bundleRegistry.current.set(key,next)
    setBundleHistory([...bundleRegistry.current.values()])
    setBundle(current=>isNew || (current?.id||current?.response.generatedAt)===key ? next : current)
  }
  function declareUnit(id: number, unit: string) {
    const next = normalizeUnit(unit)
    const apply = (items: Analysis[]) => items.map(item => item.id === id ? withDeclaredUnit(item, next) : item)
    const applyBundle = (item: AnalysisBundle): AnalysisBundle => {
      const results = apply(item.results)
      const declared = results.find(result => result.id === id)
      const scope = declared?.scope && item.response.scope
        ? { ...item.response.scope, baseline: { ...item.response.scope.baseline, unit: declared.mapping.unit } }
        : item.response.scope
      return { ...item, results, response: scope ? { ...item.response, scope } : item.response }
    }
    setHistory(apply)
    setBundleHistory(items => items.map(applyBundle))
    setBundle(current => current ? applyBundle(current) : current)
    bundleRegistry.current = new Map([...bundleRegistry.current].map(([key, item]) => [key, applyBundle(item)]))
    if (activeId === id) setMapping(current => ({ ...current, unit: next }))
    setNotice(next ? `已记录指标单位“${next}”：由你声明，计算值与来源没有改变；图表、结论和导出会使用该标注。` : '已撤回指标单位声明：图表与导出只显示数值；计算值与来源没有改变。')
  }
  function showBundle(next: AnalysisBundle) {
    setBundle(next); setInspectorOpen(false); setWorkspaceSection('analysis'); setView('workspace'); setSelectedPoint('')
    const first=next.results[0]
    if(first){setActiveId(first.id);setMapping(first.mapping);setQuestion(first.question)}
    requestAnimationFrame(()=>document.querySelector('.analysis-bundle')?.scrollIntoView({behavior:'smooth',block:'start'}))
  }
  function showParent(id:number) {
    const parent=[...bundleRegistry.current.values()].find(item=>item.results.some(r=>r.id===id))
    if (parent) { showBundle(parent); return }
    const manual = history.find(item=>item.id===id)
    if (manual) {
      setBundle(null)
      restore(manual)
      requestAnimationFrame(()=>document.querySelector('.result-workspace')?.scrollIntoView({block:'start'}))
    }
  }
  function askSelected(result:Analysis,label:string) {
    if(!dataset)return
    try {
      const scope=createFollowUpScope(dataset,result,label)
      setAssistantSeed({question:'请在选定分组内，进一步比较其他合适维度的表现，并说明数据能支持的观察与限制。',context:'原问题：'+(bundle?.response.plan.goal||result.question).slice(0,800)+'\n已确认的来源口径：'+JSON.stringify(result.mapping).slice(0,1500)+'\n原分析假设：'+JSON.stringify(bundle?.response.plan.assumptions||[]).slice(0,900),scope,nonce:Date.now(),auto:false})
      setAssistantOpen(true)
    }catch(error){setError(error instanceof Error?error.message:'无法创建追问')}
  }
  function openAiEvidence(id: number, label?: string) {
    setInspectorOpen(true)
    const item = history.find(h => h.id === id); if (!item) return
    restore(item); setWorkspaceSection('evidence'); setDataTab('result'); setEvidenceTab(label ? 'rows' : 'method'); setSelectedPoint(label ?? '')
    requestAnimationFrame(() => document.getElementById('workspace-evidence')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  function askFromWelcome(q: string) {
    if (!dataset) { void fetchSampleDataset(q); return }
    setAssistantSeed({ question: q, context: '', nonce: Date.now(), auto: true })
    setAssistantOpen(true)
  }
  const demoPending = useRef(false)
  const showDemoResult = useRef(false)
  async function runDemo() {
    const demoMapping: Mapping = { x: 'dteday', metric: 'cnt', aggregate: 'sum', filter: '', value: '', from: '', to: '', unit: '次', timeBucket: 'month', conditions: [] }
    if (!dataset) { demoPending.current = true; await loadSampleDataset(); return }
    showDemoResult.current = !tourPending.current
    try { await run(demoMapping, '示例：月租车总量更高，日均也更高吗？') }
    catch (e) { showDemoResult.current = tourPending.current = false; setError(e instanceof Error ? e.message : '示例计算失败') }
  }
  const tourPending = useRef(false)
  const [tourOpen, setTourOpen] = useState(false)
  function startTour() { tourPending.current = true; void runDemo() }
  function onManualReady(){
    if (showDemoResult.current) {
      showDemoResult.current = false
      if (window.matchMedia('(max-width: 860px)').matches) {
        document.querySelector('.manual-bundle .result-sheet-head')?.scrollIntoView({block:'start',behavior:'instant'})
      }
    }
    if (!tourPending.current) return
    tourPending.current = false
    setTourOpen(true)
  }
  function onBundleReady(){
    if(!scrollToBundle.current)return
    scrollToBundle.current=false
    document.querySelector('.analysis-bundle:not(.manual-bundle)')?.scrollIntoView({
      block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
    })
  }
  useEffect(() => {
    if (!demoPending.current || !dataset) return
    demoPending.current = false
    if (dataset.originalFileHash !== SAMPLE_DATA_SHA256) { tourPending.current = false; return }
    void runDemo()
  }, [dataset])
  async function executeManual() {
    try { await run(mapping, question ? `用户备注：${question}（本次按字段口径执行）` : '按已确认字段口径分析') }
    catch (e) { setError(e instanceof Error ? e.message : '计算失败') }
  }
  async function submitQuestion(e: FormEvent) {
    e.preventDefault()
    if (!dataset || !question.trim()) return
    try {
      if (!dataset.isPublic) throw new Error('此处是公开能源规则工具。上传数据请打开右下角 AI 助手，或在手动区确认口径后分析。')
      await run(parsePublicQuestion(question, active?.mapping ?? mapping), question)
    } catch (e) { setError(e instanceof Error ? e.message : '问题未识别') }
  }
  async function followUp(e: FormEvent) {
    e.preventDefault(); const text = chatInput.trim(); if (!text || !active || !dataset) return
    try {
      if (!dataset.isPublic) throw new Error('这里是公开能源数据的规则工具。上传文件请在右下角 AI 助手中更新目标与背景后重新规划，或调整手动口径。')
      const result = await run(parsePublicQuestion(text, active.mapping), text)
      setChat(c => [...c, { text, answer: result!.finding, run: result!.id }]); setChatInput('')
    } catch (e) { const answer = e instanceof Error ? e.message : '未能执行'; setChat(c => [...c, { text, answer }]); setChatInput('') }
  }
  function restore(item: Analysis) { setWorkspaceSection('analysis'); setInspectorOpen(true); setActiveId(item.id); setMapping(item.mapping); setQuestion(item.question); setSelectedPoint(''); setView('workspace'); setNotice(`已切换至分析 #${item.id} 的结果快照。`) }
  function openRenameBranch(item: Analysis) { setBranchTitle(item.question); setBranchDialog({ kind: 'rename', id: item.id, title: item.question }) }
  function openDeleteBranch(item: Analysis) { setBranchTitle(item.question); setBranchDialog({ kind: 'delete', id: item.id, title: item.question }) }
  function submitRenameBranch(event: FormEvent) {
    event.preventDefault()
    if (!branchDialog) return
    try {
      const next = normalizeBranchTitle(branchTitle)
      setHistory(items => renameBranch(items, branchDialog.id, next))
      const applyBundle = (item: AnalysisBundle): AnalysisBundle => ({ ...item, results: item.results.map(result => result.id === branchDialog.id ? { ...result, question: next } : result) })
      setBundleHistory(items => items.map(applyBundle))
      setBundle(current => current ? applyBundle(current) : current)
      bundleRegistry.current = new Map([...bundleRegistry.current].map(([key, item]) => [key, applyBundle(item)]))
      if (activeId === branchDialog.id) setQuestion(next)
      setBranchDialog(null); setError('')
      setNotice('分支已重命名为「' + next + '」；口径、数值与证据没有改变。')
    } catch (error) { setError(error instanceof Error ? error.message : '重命名失败') }
  }
  function confirmDeleteBranch() {
    if (!branchDialog) return
    const plan = planBranchRemoval(history, bundleHistory.map(item => ({ key: bundleKey(item), results: item.results })), branchDialog.id)
    const removed = history.filter(item => plan.ids.has(item.id)).length
    setHistory(items => removeBranches(items, plan.ids))
    const kept = bundleHistory.filter(item => !plan.keys.has(bundleKey(item)))
    setBundleHistory(kept)
    bundleRegistry.current = new Map(kept.map(item => [bundleKey(item), item]))
    if (bundle && plan.keys.has(bundleKey(bundle))) setBundle(null)
    if (activeId !== null && plan.ids.has(activeId)) { setActiveId(null); setSelectedPoint(''); setInspectorOpen(false) }
    setBranchDialog(null); setError('')
    setNotice('已删除 ' + removed + ' 个分析分支' + (plan.keys.size ? '和 ' + plan.keys.size + ' 项包含它们的 AI 分析' : '') + '；数据、字段纠正和已导出文件不受影响。')
  }
  function backToCheckup() {
    if (!dataset) return
    setBundle(null); setActiveId(null); setWorkspaceSection('analysis'); setInspectorOpen(false); setSelectedPoint(''); setView('workspace'); setQuestionError(null)
    setNotice('已回到数据体检；已有结果仍保留在“分析分支”，可随时切回。')
    requestAnimationFrame(() => document.getElementById('workspace-analysis')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }))
  }
  function newAnalysis() { setWorkspaceSection('analysis'); setAnalysisDraft(''); setBundle(null); setInspectorOpen(false); if (dataset) { setAssistantSeed({ question: '', context: '', nonce: Date.now() }); setAssistantOpen(true); } else pickFile(); setActiveId(null); setQuestion(''); setSelectedPoint(''); setError(''); setNotice('已创建空白分析，现有分支保留。'); setView('workspace') }
  function showRows(label: string) { setWorkspaceSection('evidence'); setSelectedPoint(label); setEvidenceTab('rows'); requestAnimationFrame(()=>document.getElementById('evidence')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'nearest' })) }
  function chartSVG() { const svg = document.querySelector('.chart-panel svg.data-chart') ?? document.querySelector('.bundle-result:not([hidden]) svg.data-chart') ?? document.querySelector('.analysis-bundle svg.data-chart'); return svg?.outerHTML.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ') ?? '' }
  // Bundle results carry their own chart id; manual analysis uses the chart panel.
  function chartNode() { return (document.getElementById('bundle-chart-' + active?.id) ?? document.querySelector('.chart-panel svg.data-chart')) as SVGSVGElement | null }
  function chartFrame() {
    if (!active) return {}
    return {
      title: active.ai?.taskTitle || active.question,
      subtitle: [displayMetric, active.points.length + ' 个分组', active.usedRows.toLocaleString('zh-CN') + ' 条有效记录', dataset ? '数据：' + dataset.title : '', '快照 ' + active.datasetHash.slice(0, 16)].filter(Boolean).join(' · '),
      footnote: '数值来自本地 SQL 计算，未经 AI 生成 · ' + readableTime(active.createdAt),
    }
  }
  async function exportResultExcel() {
    if (!active) return
    try {
      const node = chartNode()
      const chart = node ? await chartPNG(node, 2, chartFrame()) : null
      await exportResultWorkbook(active, { fieldLabel: labels.field, valueLabel: labels.value, dataset: dataset ?? undefined }, chart)
      setNotice(chart
        ? '结果 Excel 已导出：分组表、口径与来源、来源记录三个工作表，首表下方附图表图片；数值与计算结果一致。'
        : '结果 Excel 已导出：分组表、口径与来源、来源记录三个工作表；图表尚未渲染，本次未嵌入图片。')
    } catch (e) { setNotice(e instanceof Error ? e.message : '结果 Excel 导出失败') }
  }
  function exportResultCSV() {
    if (!active) return
    // Same columns as the Excel sheet, so the two files describe one result.
    download(resultCSV(active, { fieldLabel: labels.field, valueLabel: labels.value }), 'text/csv;charset=utf-8', `数鉴-分析${active.id}-结果.csv`)
    setNotice('结果 CSV 已导出：与结果表同列同值；来源记录见 Excel 的「来源记录」工作表。')
  }
  // Same snapshot, Chinese header row. Numbers are copied exactly as stored;
  // only the column names (and the country label, whose ISO code stays in its
  // own column) are translated. The upstream SHA-256 remains the source of truth.
  function exportPublicCSV() {
    if (!dataset) return
    // Always Chinese here, even while the reader is looking at raw keys.
    const csvLabels = owidLike ? publicLabels(countryLabels(dataset.rows)) : labels
    const used = new Map<string, number>()
    const header = dataset.headers.map(key => {
      const base = csvLabels.field(key)
      const seen = used.get(base) ?? 0
      used.set(base, seen + 1)
      return seen ? `${base}（${seen + 1}）` : base
    })
    const quoteCSV = (v: string) => `"${v.replace(/"/g, '""')}"`
    const lines = [header.map(quoteCSV).join(',')]
    for (const row of dataset.rows) lines.push(dataset.headers.map(c => quoteCSV(csvLabels.value(c, row[c]))).join(','))
    download('﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8', '数鉴-owid-energy-data-中文列名.csv')
    setNotice(`已导出中文列名 CSV：${dataset.rows.length.toLocaleString()} 行 × ${dataset.headers.length} 列。数值与原件逐字节相同；国家/地区名译为中文，iso_code 列保留，可随时对应回原始列名与来源快照。`)
  }
  async function exportReproBundle() {
    if (!active || !dataset) return
    if (!active.sql) { setNotice('当前结果没有可执行的 SQL，无法导出复现包。'); return }
    try {
      const {buildBundle,workspaceReproResult}=await import('./reproducible')
      if (datasetRef.current !== dataset) return
      const bundle = buildBundle(dataset, {
        kind: 'workspace',
        title: `${active.question} · 分析 #${active.id}`,
        question: active.question,
        spec: active.mapping,
        sql: active.sql,
        parameters: (active.parameters ?? []) as (string | number | null)[],
        ...workspaceReproResult(active),
      })
      download(bundle.zip, 'application/zip', bundle.name)
      setNotice('可复现 SQL 包已导出：含清洗后 CSV、schema.sql、analysis.sql、expected.json 与本地复跑脚本。')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '复现包生成失败')
    }
  }
  function exportReport() {
    if (!active || !dataset) return
    const h = escapeHTML, ids = active.points.flatMap(p => p.rowIds), columns = [...new Set([active.mapping.x, active.mapping.filter, active.mapping.metric, ...(active.mapping.conditions ?? []).map(c => c.field)].filter(Boolean))]
    const report = `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>数鉴分析报告</title><style>body{font:15px/1.7 system-ui,sans-serif;color:#14213d;max-width:1000px;margin:auto;padding:40px}h1{font-size:30px}h2{margin-top:32px}small{color:#52627a}svg{width:100%;max-height:400px}table{width:100%;border-collapse:collapse;margin:20px 0;display:block;overflow:auto}th,td{text-align:left;padding:8px 12px;border:1px solid #dce3ed;white-space:nowrap}pre{background:#f4f7fb;padding:16px;white-space:pre-wrap;word-break:break-all}a{color:#2563eb}.chart-hit{display:none}@media print{body{padding:0}}</style><h1>数鉴 · 数据分析报告</h1><small>${active.ai ? `AI 辅助规划（${h(active.ai.model)}）· 程序计算结果` : '手动 / 规则计算 · 未调用大模型'} · 分析 #${active.id}</small>${active.ai ? `<h2>已确认的分析方向</h2><p>${h(active.ai.goal)}</p><p>任务：${h(active.ai.taskTitle)}；规划时间：${h(active.ai.plannedAt)}</p><p>本报告导出当前任务的程序计算与证据；AI 定性解读请在工作台核对，未包含在本报告中。</p>` : ''}${active.scope ? `<h2>分组追问范围</h2><p>来源分析 #${active.scope.parentAnalysisId}；分组 ${h(active.scope.label)}；锁定 ${active.scope.rowIds.length} 条匹配记录。原分组结果 ${h(String(active.scope.baseline.value))}${h(active.scope.baseline.unit)}。</p><details><summary>完整快照记录索引</summary><pre>${h(active.scope.rowIds.join(', '))}</pre></details>` : ''}<h2>分析问题与口径</h2><p>${h(active.question)}</p><pre>${h(JSON.stringify(active.mapping, null, 2))}</pre><h2>计算结论</h2><p>${h(active.finding)}</p><p>有效来源 ${active.usedRows} 条；跳过空分组或非数值 ${active.skipped} 条。指标单位${active.mapping.rate ? '：%（条件比例定义）' : active.mapping.unit ? `：${h(active.mapping.unit)}（${active.unitSource === 'user' ? '由你声明' : '来自当前分析口径，未独立核验'}，不参与计算）` : '未声明'}。</p><h2>可视化</h2>${chartSVG()}<h2>实际执行 SQL</h2><pre>${h(active.sql ?? '')}</pre><pre>参数：${h(JSON.stringify(active.parameters ?? []))}</pre><h2>数据处理记录</h2><pre>${h(JSON.stringify(dataset.preparation ?? {steps: []}, null, 2))}</pre><h2>执行方法</h2><pre>${h(active.operations.join('\n'))}</pre><p>计算引擎：SQLite / sql.js，独立线程执行参数化只读 SQL。</p><h2>结果与来源记录号</h2><table><thead><tr><th>分组</th><th>结果${active.mapping.unit ? `（${h(active.mapping.unit)}）` : ''}</th>${active.mapping.rate ? '<th>分子</th><th>分母</th><th>排除</th>' : ''}<th>来源记录号</th></tr></thead><tbody>${active.points.map(p => `<tr><td>${h(p.label)}</td><td>${h(String(p.value))}</td>${p.rate ? `<td>${p.rate.numerator}</td><td>${p.rate.denominator}</td><td>${p.rate.excluded}</td>` : ''}<td>${p.rowIds.map(id => dataset.sourceRecords?.[id - 2] ?? id).join(', ')}</td></tr>`).join('')}</tbody></table><h2>当前快照证据（前 1,000 条有效记录）</h2><p>来源记录号保留处理前映射，从 2 开始计数；来源位置以原文件工作表 / PDF 页码标记，CSV 按非空记录计数。完整数据请以原文件为准。</p><table><thead><tr><th>记录号</th>${columns.map(c => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${ids.slice(0, 1000).map(id => `<tr><td>${dataset.sourceRecords?.[id - 2] ?? id}${dataset.origin ? ` · ${h(dataset.origin.locations[id - 2] || '')}` : ''}</td>${columns.map(c => `<td>${h(dataset.rows[id - 2][c] ?? '（空值）')}</td>`).join('')}</tr>`).join('')}</tbody></table>${sourceHTML(dataset)}<h2>文件解析与快照</h2><p>${h(dataset.title)}</p>${dataset.origin ? `<p>格式：${h(dataset.origin.format)}；方式：${h(dataset.origin.method)}；表头原行：${dataset.origin.headerRow}</p><pre>原文件 SHA-256: ${h(dataset.origin.fileHash)}</pre><ul>${dataset.origin.warnings.map(w => `<li>${h(w)}</li>`).join('')}</ul>${dataset.origin.pageImage ? `<h2>${dataset.origin.format === 'IMAGE' ? '原始图片' : '选中 PDF 原始页面'}</h2><img alt="来源原页" style="max-width:100%" src="${dataset.origin.pageImage}">` : ''}` : ''}<p>载入：${h(dataset.loadedAt)}<br>计算：${h(active.createdAt)}</p><pre>SHA-256: ${h(active.datasetHash)}</pre><p>报告反映当前已加载数据与所选汇总口径。缺失数据不作为 0；端点差异不代表连续增长，不构成因果证明。</p></html>`
    download(report, 'text/html;charset=utf-8', `数鉴-分析${active.id}-证据报告.html`); setNotice('单文件 HTML 报告已导出，图表和证据内嵌，打开报告无需联网。')
  }


  useEffect(() => { setFieldsOpen(false); if (view !== 'workspace') setAssistantOpen(false) }, [view])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !helpRef.current?.open) {
        event.preventDefault()
        setCommandOpen(open => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const studio = view === 'workspace' && !!dataset
  const commandActions: CommandAction[] = [
    { id: 'new-analysis', group: '分析', label: '新建分析', hint: dataset ? '保留现有分支，开启一份空白分析' : '选择文件开始', icon: <Plus size={16} />, run: newAnalysis },
    { id: 'import', group: '分析', label: '导入文件', hint: 'CSV / Excel / PDF，原文件在本地读取', icon: <Upload size={16} />, run: () => pickFile(), disabled: loading, disabledReason: '正在读取文件' },
    { id: 'checkup', group: '分析', label: '回到数据体检', hint: '重新查看字段质量与可执行问题', icon: <ListChecks size={16} />, run: backToCheckup, disabled: !dataset || (!active && !bundle), disabledReason: dataset ? '当前没有可返回的计算结果' : '先导入数据' },
    { id: 'fields', group: '数据', label: '字段与质量', hint: '打开字段抽屉，核对类型与空值', icon: <Table2 size={16} />, run: () => setFieldsOpen(true), disabled: !dataset, disabledReason: '先导入数据' },
    { id: 'source', group: '数据', label: '数据与来源', hint: '出处、快照与解析记录', icon: <ShieldCheck size={16} />, run: () => setView('source'), disabled: !dataset, disabledReason: '先导入数据' },
    { id: 'branches', group: '记录', label: '分析分支', hint: '恢复、重命名或删除已保存的计算', icon: <GitBranch size={16} />, run: () => setView('branches') },
    { id: 'export', group: '记录', label: '导出证据报告', hint: '单文件 HTML，内嵌 SVG 与来源记录', icon: <ArrowDownToLine size={16} />, run: exportReport, disabled: !active, disabledReason: '执行一次计算后才能导出' },
    { id: 'help', group: '本机', label: '使用说明', hint: '格式、限制与计算口径', icon: <CircleHelp size={16} />, run: () => setShowHelp(true) },
    { id: 'clear', group: '本机', label: '清除本机工作区', hint: '删除此浏览器保存的数据与结果', icon: <Trash2 size={16} />, run: () => setShowClear(true), disabled: !dataset, disabledReason: '本机没有已载入的工作区' },
  ]
  if(!workspaceReady)return <main className="workspace-restoring" aria-busy="true"><LoaderCircle className="spin" size={28}/><h1>正在恢复本机工作区</h1><p>检查已保存的数据、分析结果与来源关联…</p></main>
  // has-ai-dock used to be gated on studio, so leaving the workbench (探索分析,
  // SQL 查询…) dropped the reserved column while the window still rendered
  // docked — it then sat on top of the page instead of beside it. The dock
  // reserves space wherever the assistant is open.
  return <LabelContext.Provider value={labels}><div className={"app-shell"+(studio?" is-studio":"")+(assistantOpen?" has-ai-dock":"")}>
    <a className="skip-link" href="#main">跳转到分析内容</a>
    <input ref={uploadRef} id="file-upload" className="sr-only" aria-label="导入 CSV、Excel、PDF 或表格截图" type="file" accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp" onChange={e => void handleFile(e)} />
    <div className="app-body">
        <header className="app-deck">
      <a className="deck-brand" href="#main" onClick={() => setView('workspace')}>
        <span className="deck-mark"><Layers3 size={18}/></span>
        <span className="deck-brand-text"><strong>数鉴</strong><small>有据可查</small></span>
      </a>
      <button className="deck-new" onClick={newAnalysis}><Plus size={15}/><span>新建分析</span></button>
      <DeckNav view={view} onSelect={setView} branchCount={history.length} />
      <div className="deck-tail">
        {dataset && <button className="deck-dataset" onClick={()=>setView('workspace')} title={dataset.title}>
          <FileSpreadsheet size={14}/><span>{dataset.title}</span><small>{dataset.rows.length.toLocaleString()} 行</small>
        </button>}
        {dataset && <details className={'deck-save state-'+saveState}>
          <summary>{saveState==='saved'?<ShieldCheck size={13}/>:saveState==='saving'||saveState==='pending'?<LoaderCircle size={13} className="spin"/>:<Database size={13}/>}<span>{saveState==='saved'?'已存本机':saveState==='saving'?'保存中':saveState==='pending'?'待保存':saveState==='error'?'保存异常':'本机'}</span></summary>
          <div className="deck-save-body">
            <p>数据、来源备注与计算记录保存在此浏览器；刷新可恢复，不会因保存而上传。</p>
            {savedAt && <p className="deck-save-time">最近保存 {new Date(savedAt).toLocaleTimeString('zh-CN',{hour12:false})}</p>}
            {storageError && <p role="alert">{storageError}</p>}
            {saveState==='error'&&!storageBlocked&&<button onClick={()=>setSaveRetry(value=>value+1)} disabled={clearing}>重试</button>}
            <button onClick={()=>setShowClear(true)} disabled={computing||loading||clearing}>清除本机工作区</button>
          </div>
        </details>}
        <button className="deck-pill" onClick={()=>setCommandOpen(true)} aria-label="打开命令面板"><Search size={14}/><span>命令</span><kbd>Ctrl K</kbd></button>
        <button className={'deck-pill'+(assistantOpen?' is-on':'')} aria-label={assistantOpen?'收起 AI 分析助手':'打开 AI 分析助手'} aria-expanded={assistantOpen} aria-controls="ai-assistant-window" onClick={()=>setAssistantOpen(!assistantOpen)}><MessageSquareText size={15}/><span>AI 助手</span></button>
        <button className={'deck-model'+(models.ready?' connected':'')} onClick={()=>setShowModels(true)}><span className="connection-dot"/><span>{models.selected?.name||'连接 AI'}</span><Settings2 size={13}/></button>
        <button className="deck-icon" aria-label="使用说明" onClick={()=>setShowHelp(true)}><CircleHelp size={16}/></button>
      </div>
    </header>
    <main id="main" className="main" tabIndex={-1}>
      {dataset && <header className="topbar dataset-ribbon"><div className="dataset-ribbon-name"><FileSpreadsheet size={20}/><div className="dataset-name"><strong title={dataset.title}>{dataset.title}</strong><span>{dataset.rows.length.toLocaleString()} 行 · {dataset.headers.length} 个字段</span></div><span className="specimen-state">就绪</span><span className="specimen-fingerprint" title={`数据快照指纹（SHA-256 前 12 位）：${dataset.fingerprint}`}>指纹 {dataset.fingerprint.slice(0, 12)}</span></div><div className="top-actions">{owidLike && <button className="text-button name-toggle" aria-pressed={zhNames} title={zhNames ? '当前显示中文列名；点击切换为原始列名（SQL 与来源快照始终使用原始列名）' : '当前显示原始列名；点击切换为中文列名'} onClick={()=>setZhNames(v=>!v)}><Languages size={16}/>{zhNames ? '中文列名' : '原始列名'}</button>}<button className="text-button" aria-expanded={fieldsOpen} aria-controls="dataset-field-drawer" onClick={()=>setFieldsOpen(!fieldsOpen)}><Table2 size={16}/>字段与质量</button><button className="text-button" onClick={()=>setView('source')}><ShieldCheck size={16}/>来源</button><button className="secondary top-import" onClick={()=>pickFile()} disabled={loading}><Upload size={16}/>更换文件</button><button className="text-button top-public" onClick={()=>void loadPublicDataset()} disabled={loading}>公开数据</button></div></header>}
      <div className={'content' + (view === 'workspace' && !dataset ? ' is-welcome' : '')}>
        {((view === 'source' && !!dataset) || (view === 'branches' && history.length > 0)) && <div className="page-heading is-ledger"><div><span className="page-eyebrow">{VIEW_META[view].group} / {VIEW_META[view].hint}</span><h1>{VIEW_META[view].title}</h1><p>{VIEW_META[view].description}</p></div><div className="heading-actions"><button className="secondary" onClick={() => pickFile()} disabled={loading}><Upload size={17} />导入文件</button><button className="text-button" onClick={() => void loadPublicDataset()} disabled={loading}><RefreshCcw size={16} className={loading ? 'spin' : ''} />{loading ? '加载数据中' : '从网页载入'}</button></div></div>}

        {error && <div className="banner error" role="alert"><AlertCircle size={19} /><span>{error}{errorLink && <> <a href={errorLink.url} target="_blank" rel="noopener noreferrer">{errorLink.label} ↗</a></>}</span><button aria-label="关闭错误提示" className="icon-button" onClick={() => { setError(''); setErrorLink(null) }}><X size={17} /></button></div>}
        <div className="status-message" role="status" aria-live="polite">{notice && <><Check size={15} /><span>{notice}</span></>}</div>

        {fieldsOpen && dataset && <div className="drawer-scrim" aria-hidden="true" onClick={()=>setFieldsOpen(false)} />}
        {fieldsOpen && dataset && <div className="field-drawer" id="dataset-field-drawer"><header><strong>核对字段与质量</strong><button className="icon-button" aria-label="关闭字段面板" onClick={()=>setFieldsOpen(false)}><X size={18}/></button></header><Suspense fallback={<p role="status">正在加载字段…</p>}><FieldShelf dataset={dataset} profiles={profiles} checkup={checkup} search={fieldSearch} onSearch={setFieldSearch} onData={field=>{setView('workspace');setWorkspaceSection('data');setDataTab('fields');if(field)setFieldSearch(field);setFieldsOpen(false)}} onPrepare={()=>setView('prepare')} onSource={()=>setView('source')} onRoles={()=>setRolesOpen(true)} onCheckup={active||bundle?()=>{setFieldsOpen(false);backToCheckup()}:undefined}/></Suspense></div>}

        {dataset && view !== 'source' && view !== 'workspace' && <SourceSummary dataset={dataset} onOpen={() => setView('source')} />}
        {(view === 'prepare' || view === 'explore' || view === 'compare') && !dataset && <EmptyStage view={view} onImport={() => pickFile()} onPublic={() => void loadPublicDataset()} onSample={() => loadSampleDataset()} onWorkspace={() => setView('workspace')} loading={loading} />}
        <Suspense fallback={<p role="status">正在加载分析工具…</p>}>
        {view === 'prepare' && dataset && <PreparationView key={dataset.fingerprint} dataset={dataset} canUndo={preparationHistory.length > 0} onCommit={next => { const previous = dataset; const past = preparationHistory; installDataset(next); setPreparationHistory([...past, previous]); setView('prepare'); setNotice('处理已应用，旧分析已清空，可撤销本次处理。') }} onUndo={() => { const past = preparationHistory; const previous = past.at(-1); if (previous) { installDataset(previous); setPreparationHistory(past.slice(0,-1)); setView('prepare'); setNotice('已恢复上一份数据快照，分析需重新执行。') } }} onExplore={() => setView('explore')} />}
        {view === 'compare' && dataset && <CompareView key={dataset.fingerprint} session={compareSession} onSessionChange={setCompareSession} dataset={dataset} onAsk={(question, context) => { setAssistantSeed({question,context,nonce:Date.now(),auto:true}); setAssistantOpen(true) }} />}
        {view === 'explore' && dataset && <ExploreView checkup={checkup} key={dataset.fingerprint} session={exploreSession} onSessionChange={setExploreSession} dataset={dataset} onAsk={(question, context) => { setAssistantSeed({question,context,nonce:Date.now(),auto:true}); setAssistantOpen(true) }} />}
        {view === 'query' && dataset && <SqlConsole key={dataset.fingerprint} dataset={dataset} table={consoleTable} onTable={setConsoleTable} onImport={() => pickFile()} onPublic={() => void loadPublicDataset()} />}
        </Suspense>
        {view === 'query' && !dataset && <EmptyStage view="query" onImport={() => pickFile()} onPublic={() => void loadPublicDataset()} onSample={() => loadSampleDataset()} onWorkspace={() => setView('workspace')} loading={loading} />}

        {view === 'workspace' && !dataset && <WorkspaceWelcome onPick={pickFile} onFile={file => void importSelectedFile(file)} busy={loading} configured={!!models.defaultProfile} onConfigure={() => setShowModels(true)} onPublic={()=>void loadPublicDataset()} onSample={()=>loadSampleDataset()} onDemo={()=>void runDemo()} onAsk={askFromWelcome} onTour={startTour} />}
        <div className="workbench" hidden={view !== 'workspace' || !dataset}>
          <div className="workbench-toolbar">
            <div className="workbench-sections" role="group" aria-label="工作台功能分区">
              {([{key:'analysis',label:'分析与图表',icon:BarChart3},{key:'data',label:'数据预览',icon:Table2},{key:'evidence',label:'证据与报告',icon:ShieldCheck}] as const).map(({key,label,icon:Icon})=><button key={key} aria-pressed={workspaceSection===key} aria-controls={'workspace-'+key} className={workspaceSection===key?'active':''} onClick={()=>setWorkspaceSection(key)}><Icon size={17}/>{label}</button>)}
            </div>
            <button className="text-button" onClick={()=>setView('explore')}><Layers3 size={16}/>自由探索<ArrowUpRight size={14}/></button>
          </div>
          <section id="workspace-analysis" className="workspace-section" aria-label="分析与图表" hidden={workspaceSection!=='analysis'}>
            {dataset && checkup && <details key={dataset.fingerprint} className="review-lab" onToggle={event=>{if(event.currentTarget.open)setLabHash(dataset.fingerprint)}}>
              <summary>复核数据 <span>极值、分层与双表核对</span></summary>
              {labHash===dataset.fingerprint && <Suspense fallback={<p>正在检查数据…</p>}><ReviewLab key={dataset.fingerprint} data={dataset} checkup={checkup} models={models} configure={()=>setShowModels(true)} ask={askFromCheckup}/></Suspense>}
            </details>}
            {dataset && !bundle && !active && <Suspense fallback={<p role="status">正在读取体检结果…</p>}><AnalysisStart dataset={dataset} profiles={profiles} checkup={checkup} error={checkupError} computing={computing} runningQuestion={runningQuestion} questionError={questionError} onPrepare={()=>setView('prepare')} onExplore={()=>setView('explore')} onManual={()=>{setInspectorOpen(true);setTimeout(()=>document.querySelector('.manual-mapping')?.scrollIntoView({block:'center',behavior:'smooth'}),80)}} onData={()=>{setWorkspaceSection('data');setDataTab('raw')}} onField={field=>{setFieldSearch(field);setWorkspaceSection('data');setDataTab('fields')}} onRoles={()=>setRolesOpen(true)} onRunQuestion={question=>void runCheckupQuestion(question)} onRunExploreQuestion={question=>void exploreCheckupQuestion(question)} onAsk={askFromCheckup} /></Suspense>}

          {dataset && (bundleHistory.length>1 || (!bundle && bundleHistory.length>0)) && <nav className="analysis-thread" aria-label="分析路径"><div><strong>分析路径</strong><small>保留每次计算，可切换对照</small></div><div className="analysis-thread-items">{bundleHistory.map((item,index)=><button key={item.id||item.response.generatedAt} aria-current={bundle?.id===item.id?'step':undefined} className={bundle?.id===item.id?'is-current':''} onClick={()=>showBundle(item)}><span>{String(index+1).padStart(2,'0')}</span><div><strong>{item.response.scope?'追问 · '+item.response.scope.label:'起始分析'}</strong><small>{item.response.scope?'来源 #'+item.response.scope.parentAnalysisId+' · ':''}{item.results.length} 项计算</small></div></button>)}</div></nav>}
          {dataset && bundle && <Suspense fallback={<p role="status">正在加载分析结果…</p>}><AnalysisResults key={bundle.id||bundle.response.generatedAt} bundle={bundle} dataset={dataset} overrides={fieldRoles} onEvidence={openAiEvidence} onFollowUp={askSelected} onParent={showParent} onBackToCheckup={backToCheckup} onRoles={()=>setRolesOpen(true)} onUnit={declareUnit}/><ResultReady key={'ready-'+(bundle.id||bundle.response.generatedAt)} onReady={onBundleReady}/></Suspense>}
          {!bundle && !!dataset && <div className="studio-layout" hidden={!active && !inspectorOpen}><div className="canvas-column">
              <details className="dataset-orientation" hidden={!!active} open={bundle ? inspectorOpen : undefined}><summary><Database size={17}/><span>AI 数据定位与授权</span><small>理解字段 · 确认分析边界</small><ChevronRight size={16}/></summary>
            <Suspense fallback={<p role="status">正在加载分析工具…</p>}><InitialAnalysis key={JSON.stringify([dataset?.fingerprint,dataset?.loadedAt])} allowAutomatic={allowAutoInspection} dataset={dataset} profile={models.defaultProfile} confirmedRoles={confirmedRoles} loading={loading} onConfigure={() => setShowModels(true)} onQuestion={(question, context) => { setAssistantSeed({ question, context, nonce: Date.now(), auto: true }); setAssistantOpen(true); }} /></Suspense>
              </details>
              <div hidden={(!active && !inspectorOpen) || (!!bundle && !inspectorOpen)}>
            <div className="canvas-title" hidden={!!active}><span><BarChart3 size={17} />分析画布</span><span className="canvas-state">{dataset ? '数据已就绪 · 等待分析' : '等待导入数据'}</span></div>
          <details className="manual-rules" hidden={!dataset?.isPublic}><summary>公开能源数据的规则工具（手动辅助）</summary><form className="question-panel" onSubmit={submitQuestion}><label htmlFor="question"><MessageSquareText size={17} />你想了解什么？</label><div className="question-row"><input id="question" value={question} onChange={e => setQuestion(e.target.value)} placeholder={dataset?.isPublic ? '例如：2018—2022 年中国太阳能发电量如何变化？' : '记录你的分析问题，然后在下方确认字段口径'} /><button className="primary" type="submit" disabled={!dataset?.isPublic || !question.trim() || loading}><ArrowUpRight size={17} />解析并分析</button></div><p>当前使用规则解析器，公开能源数据支持地区、年份和三类发电指标。上传数据请通过字段口径分析；此处不调用 LLM。</p>{dataset?.isPublic && <div className="suggestions">{['2015—2022 年中国可再生能源发电量如何变化？', '2018—2022 年中国太阳能发电量如何变化？'].map((text, i) => <button type="button" key={text} onClick={() => setQuestion(text)}>{i === 0 ? '可再生能源趋势' : '切换太阳能指标'}<ChevronRight size={13} /></button>)}</div>}</form></details>
          <div className="workspace">
            <div className="results-column">
              <details className="manual-mapping"><summary><Table2 size={16} />手动计算 / 查看执行口径<ChevronRight size={15} /></summary><section className="panel mapping-panel"><div className="section-heading"><div><h2>手动计算 / 查看执行口径</h2><p>可手动计算；AI 任务执行后也会在这里显示所选口径。</p></div><span className={`tag ${pending ? 'amber' : ''}`}>{pending ? '口径已修改' : '人工可确认'}</span></div>
                {mapping.rate && <p className="bundle-formula">比例口径：{mapping.metric} = {JSON.stringify(mapping.rate.successValue)} 的记录数 ÷ {JSON.stringify(mapping.rate.eligibleValues)} 的记录数 × 100。<button className="text-button" onClick={()=>setMapping(m=>({...m,rate:undefined,unit:'条'}))}>改为普通汇总</button></p>}<div className="mapping-grid"><div className="mapping-field"><label htmlFor="group-field">分组 / 时间字段</label><select id="group-field" value={mapping.x} onChange={e => chooseGrouping(e.target.value)} disabled={!dataset}>{dataset?.headers.map(c => <option key={c} value={c}>{labels.field(c)}</option>)}</select></div>{delimiter && <div className="mapping-field"><label htmlFor="manual-tags">标签分组方式</label><select id="manual-tags" value={mapping.tagSeparator ?? ''} onChange={e=>e.target.value ? chooseGrouping(mapping.x) : setMapping(m=>({...m,tagSeparator:undefined}))}><option value={delimiter}>按单个标签拆分（{delimiter}）</option><option value="">保留原始组合</option></select></div>}<div className="mapping-field"><label htmlFor="metric-field">{delimiter?'统计字段':'数值指标'}</label><select id="metric-field" value={mapping.metric} onChange={e => setMapping(m => ({ ...m, metric: e.target.value, rate:undefined, unit:m.tagSeparator && m.aggregate==='distinct'?'':m.unit }))} disabled={!dataset}><option value="">请选择数值列</option>{(['count','distinct'].includes(mapping.aggregate) ? profiles : numericFields).map(p => <option key={p.key} value={p.key}>{labels.field(p.key)}</option>)}</select></div><div className="mapping-field"><label htmlFor="aggregate-method">汇总方式</label><select id="aggregate-method" value={mapping.aggregate} onChange={e => setMapping(m => ({ ...m, aggregate: e.target.value as Mapping['aggregate'], rate:undefined, unit:m.tagSeparator && e.target.value!==m.aggregate ? (e.target.value==='count'?'条':'') : m.unit, tagSeparator:['count','distinct'].includes(e.target.value)?m.tagSeparator:undefined }))}>{Object.entries(aggregateNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></div><div className="mapping-field"><label htmlFor="filter-field">筛选字段</label><select id="filter-field" value={mapping.filter} onChange={e => setMapping(m => ({ ...m, filter: e.target.value, value: '' }))} disabled={!dataset}><option value="">不筛选</option>{dataset?.headers.map(c => <option key={c} value={c}>{labels.field(c)}</option>)}</select></div><div className="mapping-field"><label htmlFor="filter-value">精确筛选值</label><select id="filter-value" value={mapping.value} onChange={e => setMapping(m => ({ ...m, value: e.target.value }))} disabled={!mapping.filter}><option value="">请选择</option>{filterValues.map(v => <option key={v} value={v}>{labels.value(mapping.filter, v)}</option>)}</select></div><div className="mapping-field"><label htmlFor="metric-unit">指标单位</label><input id="metric-unit" value={mapping.unit} onChange={e => setMapping(m => ({ ...m, unit: e.target.value }))} placeholder="未声明" maxLength={40} /></div><div className="mapping-field"><label htmlFor="range-from">分组起点</label><input id="range-from" value={mapping.from} onChange={e => setMapping(m => ({ ...m, from: e.target.value }))} placeholder="不限，例如 2015" /></div><div className="mapping-field"><label htmlFor="range-to">分组终点</label><input id="range-to" value={mapping.to} onChange={e => setMapping(m => ({ ...m, to: e.target.value }))} placeholder="不限，例如 2022" /></div></div>
                <div className="mapping-extras"><label htmlFor="time-bucket">时间分桶</label><select id="time-bucket" disabled={!!mapping.tagSeparator} value={mapping.timeBucket ?? 'none'} onChange={e => setMapping(m => ({ ...m, timeBucket: e.target.value as Mapping['timeBucket'] }))}><option value="none">保持原始分组</option><option value="month">按月（需要标准日期）</option><option value="year">按年（需要标准日期）</option></select>{!!mapping.conditions?.length && <div><p>附加条件：{mapping.conditions.map(c => `${c.field} ${({ eq: '=', gte: '≥', lte: '≤', empty: '为空', notEmpty: '非空' } as const)[c.operator] ?? c.operator}${c.operator === 'empty' || c.operator === 'notEmpty' ? '' : ' ' + JSON.stringify(c.value)}`).join('；')}</p><button type="button" className="text-button" onClick={() => setMapping(m => ({ ...m, conditions: [] }))}>清除附加条件</button></div>}</div>
                <div className="mapping-bottom"><span>空值不当作 0 · 单位不自动猜测</span><button className="primary" onClick={executeManual} disabled={!dataset || !mapping.metric || loading}><BarChart3 size={16} />按确认口径分析</button></div>
              </section></details>
              {active && <div className="result-checkup-links"><button className="text-button" onClick={backToCheckup}><ListChecks size={15}/>回到数据体检</button><button className="text-button" onClick={()=>setRolesOpen(true)}>纠正字段类型</button><span>结果保留在“分析分支”，切换不会丢失。</span></div>}
              {active && dataset ? <section className="analysis-bundle manual-bundle" aria-label="本次分析结果">
                <div className="result-workspace"><div className="bundle-grid single-result"><Suspense fallback={<p role="status">正在绘制分析结果…</p>}><ResultSheet key={active.id} result={active} dataset={dataset} overrides={fieldRoles} onEvidence={openAiEvidence} onFollowUp={askSelected} onUnit={declareUnit} /><ResultReady key={'ready-'+active.id} onReady={onManualReady}/></Suspense></div></div>
              </section> : <div className="result-stage"><div className="result-stage-main"><section className="panel chart-panel is-empty"><div className="chart-empty"><div className="canvas-emblem"><FileSpreadsheet size={36} strokeWidth={1.3} /><span><Settings2 size={16} /></span></div><span className="empty-kicker">你的数据，你的分析方向</span><h3>{dataset ? (models.ready ? '数据已就绪，先问一个好问题。' : '数据已就绪，可以从字段开始。') : '让一份数据，回答一个真实问题。'}</h3><p>{dataset ? (models.ready ? '在 AI 助手中说明你想解决的问题与业务口径。确认计划后，计算结果将显示在这里。' : '当前站点尚未配置 AI 模型。先选分组与指标做一次真实计算，图表、来源与报告同样可用；配置模型后再让 AI 规划。') : '导入 CSV，告诉 AI 你关心什么。从理解数据到图表与证据，在同一个工作台完成。'}</p><div className="empty-actions">{dataset && !models.ready ? <><button className="primary" onClick={() => setInspectorOpen(true)}><Table2 size={17} />手动选择字段与计算</button><button className="text-button" onClick={() => models.profiles.length ? setAssistantOpen(true) : setShowModels(true)}>{models.profiles.length ? '改用 AI 规划' : '配置分析模型'}<ArrowUpRight size={15} /></button></> : <><button className="primary" onClick={() => dataset ? setAssistantOpen(true) : pickFile()}>{dataset ? <MessageSquareText size={17} /> : <Upload size={17} />}{dataset ? '开始 AI 分析' : '导入我的数据'}</button><button className="text-button" disabled={loading} onClick={() => dataset ? setShowModels(true) : void loadPublicDataset()}>{dataset ? '配置分析模型' : '使用可验证的公开数据'}<ArrowUpRight size={15} /></button></>}</div><div className="canvas-principles"><span><Database size={15} />原始记录保留</span><span><Check size={15} />确认口径后计算</span><span><ShieldCheck size={15} />结论有据可查</span></div></div></section></div></div>}
              </div></div></div></div></div>}
          </section>
          <section id="workspace-data" className="workspace-section" aria-label="数据预览" hidden={workspaceSection!=='data'}>
            <div className="workspace-section-heading"><div><h2>检查数据，确认分析口径</h2><p>字段类型是候选判断；原始值与来源位置保持可回查。</p></div><div className="heading-actions">{checkup&&<button className="text-button" onClick={()=>setRolesOpen(true)}><ListChecks size={16}/>纠正字段类型</button>}{(active||bundle)&&<button className="text-button" onClick={backToCheckup}>回到数据体检</button>}<button className="secondary" onClick={()=>setView('prepare')}><Settings2 size={16}/>清理与处理</button></div></div>
              <section className="panel data-panel"><div className="data-toolbar"><div className="tabs" aria-label="数据查看方式">{([{ key: 'fields', label: '字段质量' }, { key: 'raw', label: '原始记录' }, { key: 'result', label: '计算结果' }] as const).map(t => <button key={t.key} aria-pressed={dataTab === t.key} className={dataTab === t.key ? 'active' : ''} onClick={() => setDataTab(t.key)}>{t.label}</button>)}</div>{dataTab === 'fields' ? <input aria-label="搜索字段" className="search-input" value={fieldSearch} onChange={e => setFieldSearch(e.target.value)} placeholder="搜索字段" /> : dataTab === 'result' && <div className="result-table-controls"><label className="result-table-search"><Search size={14} /><span className="sr-only">搜索计算结果分组</span><input aria-label="搜索计算结果分组" value={resultQuery} onChange={e => setResultQuery(e.target.value)} placeholder="搜索分组" /></label><label>排序<select aria-label="计算结果排序" value={resultSort} onChange={e => setResultSort(e.target.value as ResultSort)}><option value="original">计算顺序</option><option value="desc">数值从高到低</option><option value="asc">数值从低到高</option><option value="label">分组名排序</option></select></label>{active && <span>{resultQuery.trim() ? `显示 ${resultRows.length} / ${active.points.length} 个分组` : `共 ${active.points.length} 个分组`}</span>}<ExportMenu label="导出结果" title="当前计算结果" summary={active ? active.points.length + ' 个分组 · ' + active.usedRows.toLocaleString('zh-CN') + ' 条有效记录' : '先执行一次分析'} items={[{ format: 'XLSX', label: '结果 Excel', hint: '带标题、口径、来源记录与图表图片', run: () => exportResultExcel(), disabled: !active, disabledHint: '先执行一次分析' }, { format: 'CSV', label: '结果 CSV', hint: '纯数据表，无标题行，便于导入其他工具', run: exportResultCSV, disabled: !active, disabledHint: '先执行一次分析' }]} onError={setNotice} /></div>}</div>
                <div className="table-scroll">{dataTab === 'fields' ? <table><thead><tr><th>字段名</th><th>类型候选</th><th>判断依据</th><th>非空记录</th><th>空值率</th></tr></thead><tbody>{(checkup ? checkup.all.map(f => ({ key: f.key, role: f.roleLabel, nonempty: f.nonempty, missing: f.missing, overridden: !!f.overridden, autoLabel: f.autoRoleLabel, detail: f.detail, numeric: f.role === 'measure' })) : profiles.map(p => ({ key: p.key, role: p.kind, nonempty: p.nonempty, missing: p.missing, overridden: false, autoLabel: undefined, detail: '按原始取值分布自动判断', numeric: p.kind === '数值' }))).filter(f => f.key.toLowerCase().includes(fieldSearch.toLowerCase()) || labels.field(f.key).includes(fieldSearch)).slice(0, 500).map(f => <tr key={f.key}><td className="mono" title={f.key}>{labels.field(f.key)}</td><td><span className={`type-label ${f.numeric ? 'numeric' : ''}`}>{f.role}</span>{f.overridden && <em className="field-role-corrected" title={'自动判断为 ' + (f.autoLabel ?? '其他')}>已纠正</em>}</td><td className="field-cell-detail">{f.detail}</td><td>{formatNumber(f.nonempty, 0)}</td><td>{formatNumber(f.missing / dataset!.rows.length * 100, 1)}%</td></tr>)}</tbody></table> : dataTab === 'raw' ? <table><thead><tr><th>记录号</th>{dataset?.headers.slice(0, 30).map(c => <th key={c} title={c} style={{ whiteSpace: 'nowrap' }}>{labels.field(c)}</th>)}</tr></thead><tbody>{dataset?.rows.slice(0, 100).map((r, i) => <tr key={i}><td>{i + 2}</td>{dataset.headers.slice(0, 30).map(c => <td key={c}>{r[c] ? labels.value(c, r[c]) : <span className="null-value">空值</span>}</td>)}</tr>)}</tbody></table> : active ? <table><thead><tr><th>{labels.field(active.mapping.x)}</th><th>{withUnit(labels.field(active.mapping.metric), active.mapping.unit)}</th><th>来源记录</th></tr></thead><tbody>{resultRows.map(p => <tr key={p.label}><td>{labels.value(active.mapping.x, p.label)}</td><td>{formatNumber(p.value)}</td><td><button className="table-link" onClick={() => showRows(p.label)}>{p.rowIds.length} 条 <ArrowUpRight size={13} /></button></td></tr>)}{resultRows.length === 0 && <tr><td colSpan={3} className="result-table-empty">没有匹配的分组，请换一个关键词。</td></tr>}</tbody></table> : <div className="small-empty">尚未执行分析，没有计算结果。</div>}</div><p className="table-note">{dataTab === 'raw' ? '预览前 100 条记录和前 30 列；来源位置可在证据检查器与报告中查看。' : dataTab === 'fields' ? '数值候选：非空值中至少 90% 可解析为数值。标识符仍保留原文，请人工确认；“已纠正”只影响体检建议与后续分组候选，不改原值，也不改写已算出的结果。' : '完整分组结果；缺失和非数值不会作为 0 参与计算。'}</p>
              </section>
          </section>
          <section id="workspace-evidence" className="workspace-section" aria-label="证据与报告" hidden={workspaceSection!=='evidence'}>
            <div className="workspace-section-heading"><div><h2>每个结果，都有计算依据</h2><p>核对执行口径、SQL 与原始记录，再导出证据报告。</p></div><button className="text-button" onClick={()=>setView('source')}><Database size={16}/>数据出处<ChevronRight size={14}/></button></div>
            <aside className="evidence-column" aria-label="分析过程与证据">
              <section className="panel process-panel"><div className="section-heading"><h2>分析执行记录</h2><span className="tag">{active ? `#${active.id}` : '待执行'}</span></div><ol className="process-list">{[{ title: '检查数据', detail: dataset ? `${dataset.rows.length} 行，${dataset.headers.length} 列，保留原始值` : '等待导入', done: !!dataset }, { title: '确认字段口径', detail: active ? `${labels.field(active.mapping.x)} → ${labels.field(active.mapping.metric)}` : '等待选择并执行', done: !!active }, { title: '执行本地计算', detail: active ? `${active.usedRows} 条有效记录 → ${active.points.length} 个分组` : '尚未执行', done: !!active }, { title: '绑定图表与证据', detail: active ? '图表、结论与来源记录共用结果' : '等待真实结果', done: !!active }].map((s, i) => <li key={s.title}><span className={`step-icon ${s.done ? 'done' : ''}`}>{s.done ? <Check size={13} /> : i + 1}</span><div><strong>{s.title}</strong><p>{s.detail}</p></div></li>)}</ol><p className="process-note">此处记录当前计算结果；AI 请求状态与澄清问题见右下角 AI 助手。</p></section>
              <section id="evidence" className="panel evidence-panel"><div className="section-heading"><h2>证据检查器</h2><ShieldCheck size={18} /></div><div className="tabs" aria-label="证据类型"><button aria-pressed={evidenceTab === 'method'} className={evidenceTab === 'method' ? 'active' : ''} onClick={() => setEvidenceTab('method')}>计算方法</button><button aria-pressed={evidenceTab === 'rows'} className={evidenceTab === 'rows' ? 'active' : ''} onClick={() => setEvidenceTab('rows')}>来源记录</button></div>{active ? <div className="evidence-body">{evidenceTab === 'method' ? <><div className="engine-label"><span>SQLite / sql.js 执行 · 参数化只读 SQL</span><CopyChip text={active.sql ?? ''} label="复制 SQL" /></div><pre className="sql-code">{active.sql}</pre><pre className="sql-code">参数：{JSON.stringify(active.parameters)}</pre><ol className="method-list">{active.operations.map((op, i) => <li key={i}>{op}</li>)}</ol><div className="snapshot"><span>数据 SHA-256</span><code title={active.datasetHash}>{active.datasetHash.slice(0, 16)}…</code><CopyChip text={active.datasetHash} label="复制哈希" /><span>计算于 {new Date(active.createdAt).toLocaleTimeString('zh-CN', { hour12: false })}</span></div></> : <><label className="evidence-filter">分组<select value={selectedPoint} onChange={e => setSelectedPoint(e.target.value)}><option value="">全部有效来源</option>{active.points.map(p => <option key={p.label} value={p.label}>{labels.value(active.mapping.x, p.label)}</option>)}</select></label><p className="subtle">共 {scopedRowIds.length} 条，预览前 8 条</p><div className="source-list">{scopedRowIds.slice(0, 8).map(id => <div key={id}><span>{dataset?.origin?.locations[id - 2] || `来源记录 #${dataset?.sourceRecords?.[id - 2] ?? id}`}</span><strong>{labels.value(active.mapping.x, dataset!.rows[id - 2][active.mapping.x])} · {dataset!.rows[id - 2][active.mapping.metric]} {active.mapping.unit}</strong>{active.mapping.filter && <small>{labels.field(active.mapping.filter)} = {labels.value(active.mapping.filter, dataset!.rows[id - 2][active.mapping.filter])}</small>}</div>)}</div><p className="subtle">来源位置随导入方式保留。完整绑定信息可导出报告查看。</p></>}</div> : <div className="small-empty"><ShieldCheck size={23} /><p>执行分析后，检查每个结果的计算方法与来源记录。</p></div>}</section>
              <section className="panel followup-panel" hidden={!dataset?.isPublic}><div className="section-heading"><h2>公开数据规则追问</h2><GitBranch size={18} /></div><div className="chat-thread" aria-live="polite">{!chat.length && <p className="subtle">公开数据可追问“改看风能”或“2018—2020 年呢”，继承上一口径并真实重算。</p>}{chat.map((item, i) => <div className="chat-pair" key={i}><p className="user-message">{item.text}</p><p className="agent-message"><span>{item.run ? `规则分析 · #${item.run}` : '未执行计算'}</span>{item.answer}</p></div>)}</div><form className="followup-input" onSubmit={followUp}><label className="sr-only" htmlFor="followup">输入追问</label><input id="followup" value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder={active ? '改看风能' : '先完成一次分析'} disabled={!active} /><button className="primary icon-only" type="submit" aria-label="发送追问" disabled={!active || !chatInput.trim() || loading}><ArrowUpRight size={18} /></button></form></section>
              <ExportMenu variant="panel" label="导出" title="这份分析与证据" summary="报告可独立打开；SQL 包可在本机复跑并核对数字。" items={[{ format: 'HTML', label: '导出证据报告', hint: '单文件，内嵌图表与来源记录，离线可看', run: exportReport, disabled: !active, disabledHint: '先执行一次分析' }, { format: 'ZIP', label: '导出可复现 SQL 包', hint: '清洗后数据、SQL、预期结果与本地复跑脚本', run: exportReproBundle, disabled: !active, disabledHint: '先执行一次分析' }]} onError={setNotice} />
            </aside>
          </section>
        </div>
        {view === 'branches' && <section className="panel branch-panel"><div className="section-heading"><h2>已保存的计算分支</h2><span className="tag">{history.length} 个</span></div>{history.length ? <div className="branch-list">{[...history].reverse().map(item => <article key={item.id} className={'branch-row' + (activeId === item.id ? ' current' : '')}><button className="branch-main" onClick={() => restore(item)}><span className="branch-number">#{item.id}</span><div><strong>{item.question}</strong><p>{labels.field(item.mapping.metric)} · {item.mapping.from || '不限'} → {item.mapping.to || '不限'} · {item.points.length} 个分组</p><small>{new Date(item.createdAt).toLocaleString('zh-CN')} · {item.usedRows} 条有效来源</small></div><ArrowUpRight size={18} /></button><div className="branch-actions"><button className="text-button" onClick={() => openRenameBranch(item)} aria-label={'重命名分析分支 #' + item.id}><Pencil size={14} />重命名</button><button className="text-button danger" onClick={() => openDeleteBranch(item)} aria-label={'删除分析分支 #' + item.id}><Trash2 size={14} />删除</button></div></article>)}</div> : <EmptyStage view="branches" compact hasData={!!dataset} onImport={() => pickFile()} onPublic={() => void loadPublicDataset()} onSample={() => loadSampleDataset()} onWorkspace={() => setView('workspace')} loading={loading} />}<p className="table-note">当前工作区会保存到此浏览器，显示“已保存到本机”后刷新可恢复。重命名只改变分支名称；删除会同时移除该分支的追问结果和包含它们的 AI 分析，不可撤销。更换数据集会替换当前工作区；请先导出需要保留的报告。</p></section>}
        {view === 'source' && !dataset && <EmptyStage view="source" onImport={() => pickFile()} onPublic={() => void loadPublicDataset()} onSample={() => loadSampleDataset()} onWorkspace={() => setView('workspace')} loading={loading} />}
        {view === 'source' && dataset && <section className="panel provenance-panel"><div className="section-heading"><h2>来源与数据快照</h2><span className="tag">{dataset ? (sourceInfo(dataset).status.includes('已核验公开') ? '公开文件匹配' : dataset.sourceNotes ? '上传者备注' : dataset.isPublic ? '公开来源' : '上传文件') : '未载入'}</span></div>{dataset ? <><SourceDetails dataset={dataset}/><SourceEditor key={dataset.fingerprint} dataset={dataset} onSave={sourceNotes => { const next = {...dataset, sourceNotes}; datasetRef.current = next; setDataset(next); setPreparationHistory(past => past.map(d => ({...d, sourceNotes}))); setNotice('出处备注已更新，分析结果与数据快照保持绑定。') }}/><p className="source-handling">文件在浏览器内读取与计算；PDF / 图片的视觉识别需另外授权发送当前页图像。AI 的字段摘要、样本与类别字典按独立授权发送。来源备注不会自动发送给模型；数据与备注自动保存于此浏览器，可通过“清除本机工作区”删除。</p>{dataset.origin && <section className="import-origin"><h3>文件解析与核对记录</h3><p>{dataset.origin.format} · {dataset.origin.method} · 表头原行 {dataset.origin.headerRow}</p><code>原文件 SHA-256: {dataset.origin.fileHash}</code><ul>{dataset.origin.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>{dataset.origin.pageImage && <button className="secondary" onClick={() => setShowPage(true)}>{dataset.origin.format === 'IMAGE' ? '查看原始图片' : '查看 PDF 原始页'}</button>}</section>}<div className="source-limit"><AlertCircle size={18} /><p>类型扫描只提供候选，不保证识别财务口径、统计范围或单位。数值字段可能是编号，汇总前需要人工确认；Excel 可选择工作表与表头；PDF 文字与视觉提取均需核对。暂不支持跨表联结与因果推断。</p></div>{owidLike && <button className="secondary" onClick={exportPublicCSV}><ArrowDownToLine size={16} />导出中文列名 CSV</button>}<button className="secondary" onClick={() => { setDataTab('fields'); setWorkspaceSection('data'); setView('workspace') }}><Table2 size={16} />检查字段质量</button></> : <div className="small-empty">尚未载入数据，可导入 CSV、Excel、PDF 或重试公开来源。</div>}</section>}
        {studio && workspaceSection==='analysis' && <form className="investigation-composer" aria-label="分析问题" onSubmit={e=>{e.preventDefault();setAssistantSeed({question:analysisDraft.trim(),context:'',nonce:Date.now(),auto:true});setAssistantOpen(true)}}><div className="composer-label"><button type="button" className="icon-button composer-open" aria-label={assistantOpen?'收起 AI 分析助手':'打开 AI 分析助手'} onClick={()=>setAssistantOpen(!assistantOpen)}><MessageSquareText size={18}/></button><label htmlFor="analysis-draft">{bundle||active?'沿着发现，继续追问':'从这份数据中，你想了解什么？'}</label><span>{models.ready ? '理解 → 确认口径 → 真实计算' : '未配置模型 · 本地手动计算仍可用'}</span></div><div className="composer-entry"><textarea id="analysis-draft" value={analysisDraft} onChange={e=>setAnalysisDraft(e.target.value)} maxLength={4000} rows={1} placeholder={bundle||active?'提出新问题，或点选图表分组限定追问范围…':'输入分析问题；也可以留空，让 AI 先帮你理解数据…'}/><button className="primary" type="submit">与 AI 一起分析<ArrowUpRight size={17}/></button></div></form>}
        <footer><span>数鉴 · 本地工作台 0.7</span><span>真实数据 · 明确口径 · 可回查证据</span></footer>
      </div>
    </main>
    </div>
    {tourOpen && active && <Suspense fallback={<p role="status">正在打开导览…</p>}><GuidedTour onClose={() => setTourOpen(false)} /></Suspense>}
    <AssistantWindow docked open={assistantOpen} onClose={() => setAssistantOpen(false)}>{(assistantOpen || assistantVisited) && <Suspense fallback={<p role="status">正在加载助手…</p>}><AiWorkbench key={JSON.stringify([dataset?.fingerprint,dataset?.loadedAt])} seed={assistantSeed} dataset={dataset} confirmedRoles={confirmedRoles} loading={loading || computing} onExecute={executeAi} onBundle={receiveBundle} onEvidence={(id, label) => { openAiEvidence(id, label); }} profiles={models.profiles} selected={models.selected} onSelect={models.setSelectedId} onConfigure={() => setShowModels(true)} status={models.status} ready={models.ready} /></Suspense>}</AssistantWindow>
    {importFile && <Suspense fallback={<p role="status">正在打开文件…</p>}><ImportDialog key={importFile.name + importFile.lastModified} file={importFile} models={models.profiles} selected={models.selected} onSelect={models.setSelectedId} onConfigure={() => setShowModels(true)} onClose={() => setImportFile(null)} onImport={next => { setImportFile(null); if (dataset) setPendingReplace({ kind: 'dataset', dataset: next }); else installDataset(next) }} /></Suspense>}
    {dataset && checkup && rolesOpen && <Suspense fallback={<p role="status">正在加载字段类型…</p>}><FieldRoles dataset={dataset} fields={checkup.all} overrides={fieldRoles} onChange={setFieldRoles} onClose={() => setRolesOpen(false)} /></Suspense>}
    {branchDialog && <dialog ref={branchDialogRef} className="workspace-clear-dialog branch-dialog" aria-labelledby="branch-dialog-title" onCancel={event=>{event.preventDefault();setBranchDialog(null)}}>
      {branchDialog.kind === 'rename'
        ? <form onSubmit={submitRenameBranch}>
          <h2 id="branch-dialog-title">重命名分析分支</h2>
          <p>只改变分支的显示名称；分组、指标、筛选、SQL、数值与来源证据都不变。</p>
          <label htmlFor="branch-title">分支名称</label>
          <input id="branch-title" value={branchTitle} maxLength={BRANCH_TITLE_LIMIT} autoComplete="off" autoFocus onChange={event => setBranchTitle(event.target.value)} />
          <div><button type="button" className="secondary" onClick={() => setBranchDialog(null)}>取消</button><button className="primary" type="submit" disabled={!normalizeBranchTitle(branchTitle)}>保存名称</button></div>
        </form>
        : <div>
          <h2 id="branch-dialog-title">删除分析分支？</h2>
          <p>将删除「{branchTitle}」{branchRemoval && branchRemoval.ids.size > 1 ? '及其 ' + (branchRemoval.ids.size - 1) + ' 个追问或同组结果' : ''}{branchRemoval && branchRemoval.keys.size ? '，并移除 ' + branchRemoval.keys.size + ' 项包含这些结果的 AI 分析（含解读与引用）' : ''}。</p>
          <p>数据、字段纠正和已导出的文件不受影响；此操作不可撤销。</p>
          <div><button className="secondary" autoFocus onClick={() => setBranchDialog(null)}>保留分支</button><button className="primary" onClick={confirmDeleteBranch}>确认删除</button></div>
        </div>}
    </dialog>}
    {pendingReplace && <dialog ref={replaceRef} className="workspace-clear-dialog" aria-labelledby="replace-workspace-title" onCancel={event=>{event.preventDefault();setPendingReplace(null)}}>
      <h2 id="replace-workspace-title">替换当前工作区？</h2>
      <p>将用「{pendingReplace.kind === 'file' ? pendingReplace.file.name : pendingReplace.kind === 'public' ? 'OWID 公开能源数据' : pendingReplace.kind === 'sample' ? 'UCI 骑行日数据（内置示例）' : pendingReplace.dataset.title}」替换当前数据。当前数据、{history.length} 个计算分支、{bundleHistory.length} 项 AI 分析{bundleHistory.length ? '' : '（暂无）'}、{Object.keys(fieldRoles).length} 项字段纠正与 {preparationHistory.length} 步处理记录会从本机工作区清除。</p>
      <p>原文件与已导出的报告不受影响。如仍需当前结果，请先取消并导出报告。</p>
      <div><button className="secondary" autoFocus onClick={()=>setPendingReplace(null)}>保留当前工作区</button><button className="primary" onClick={confirmReplace}>替换并导入</button></div>
    </dialog>}
    {showClear&&<dialog ref={clearRef} className="workspace-clear-dialog" aria-labelledby="clear-workspace-title" onCancel={event=>{event.preventDefault();if(!clearing)setShowClear(false)}}><h2 id="clear-workspace-title">清除本机工作区？</h2><p>将删除此浏览器保存的当前数据、来源备注、处理撤销记录、分析路径和计算结果。请先导出需要保留的报告。</p><p>原文件、已导出的报告和 AI 模型连接配置不受影响。</p><div><button className="secondary" autoFocus disabled={clearing} onClick={()=>setShowClear(false)}>保留工作区</button><button className="primary" disabled={clearing} onClick={()=>void discardWorkspace()}>{clearing?'正在清除…':'确认清除工作区'}</button></div></dialog>}
    {showPage && dataset?.origin?.pageImage && <PDFSourcePage image={dataset.origin.pageImage} onClose={() => setShowPage(false)} />}
    {showModels && <Suspense fallback={<p role="status">正在加载模型连接…</p>}><ModelManager open={showModels} onClose={() => setShowModels(false)} profiles={models.profiles} selectedId={models.selectedId} onSelect={models.setSelectedId} onSave={models.save} onRemove={models.remove} defaultId={models.defaultId} canManage={models.canManage} onDefault={models.setDefault} /></Suspense>}
    {loading && <div className="loading-indicator" role="status"><LoaderCircle size={18} className="spin" />正在读取真实数据</div>}
    {showIngest && <div className="ingest-screen" role="status" aria-live="polite" aria-label={publicProgress ? '正在下载并校验公开数据' : '正在本地读取并体检数据'}>
      <div className="ingest-card">
        <div className="ingest-visual" aria-hidden="true">
          <span className="ingest-ring ingest-ring-a" />
          <span className="ingest-ring ingest-ring-b" />
          <span className="ingest-sweep" />
          <span className="ingest-core"><Database size={26} strokeWidth={1.6} /></span>
        </div>
        <div className="ingest-copy">
          {publicProgress ? <>
            <span className="ingest-kicker"><i />公开数据 · 浏览器直接下载</span>
            <h2>正在下载并校验公开数据</h2>
            <p>已收到 {(publicProgress.loaded / 1e6).toFixed(1)} MB / {(publicProgress.total / 1e6).toFixed(1)} MB{publicProgress.source ? ` · 当前来源 ${publicProgress.source}` : ''}。下载完成后先比对固定提交的 SHA-256，再解析字段；校验不通过不会载入。</p>
            <ol className="ingest-steps" aria-hidden="true">
              <li className="is-active"><span />下载原始文件</li>
              <li><span />校验 SHA-256</li>
              <li><span />识别字段</li>
            </ol>
            <div className="ingest-track is-real" aria-hidden="true"><span style={{ width: `${Math.min(100, (publicProgress.loaded / publicProgress.total) * 100)}%` }} /></div>
            <button className="text-button ingest-cancel" type="button" onClick={() => abort.current?.abort()}>取消下载</button>
          </> : <>
            <span className="ingest-kicker"><i />本地解析 · 文件不上传</span>
            <h2>正在读取并体检这份数据</h2>
            <p>识别编码、分隔符与字段类型，完成后进入工作台。这一步只在本机完成。</p>
            <ol className="ingest-steps" aria-hidden="true">
              <li className="is-active"><span />读取文件</li>
              <li><span />识别字段</li>
              <li><span />检查质量</li>
            </ol>
            <div className="ingest-track" aria-hidden="true"><span /></div>
          </>}
        </div>
      </div>
    </div>}
    <dialog ref={helpRef} className="help-dialog" aria-labelledby="help-title" onCancel={() => setShowHelp(false)} onClose={() => setShowHelp(false)}><div className="section-heading"><h2 id="help-title">工作台使用指南</h2><button type="button" className="escape-button" aria-label="关闭使用说明" aria-keyshortcuts="Escape" onClick={() => setShowHelp(false)}>Esc<X size={15} aria-hidden="true" /></button></div><ol><li>导入 CSV、Excel（XLSX / XLS）、PDF；也可读取 OWID 真实公开数据。</li><li>检查字段质量，确认分组、指标、筛选和单位。</li><li>执行求和、均值、计数、去重数或极值；探索页支持折线、柱状、散点、热力与结果表。</li><li>点选图表或结果表中的分组，查看来源记录。</li><li>使用公开数据的有限中文规则追问，保存计算分支。</li><li>导出 SVG、结果 CSV 或单文件 HTML 证据报告。</li></ol><p>AI 辅助分析可在网页“模型连接”中填写接口地址、API Key 和模型 ID，先理解目标与背景，存在歧义时先澄清，确认计划后真实计算并生成带引用解读。计算已接入 SQLite / sql.js 独立线程；SQL 与参数可查看，MCP 暂未接入。Excel 选择工作表、表头与范围后确认；PDF 支持文字提取和需授权的视觉转录，当前每次导入一页中的一张表，必须核对。当前限制：30 MB、100,000 行、200 列、200 个结果分组；筛选值展示前 500 个不同值。CSV 自动识别 UTF-8 / UTF-16 / GBK(GB18030) 编码与逗号、分号、制表符分隔；原始值保留，类型候选不是准确性承诺。</p><button className="primary" onClick={() => setShowHelp(false)}>返回工作台</button></dialog>
    <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} actions={commandActions} />
  </div></LabelContext.Provider>
}
