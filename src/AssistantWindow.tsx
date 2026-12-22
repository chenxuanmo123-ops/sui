import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BrainCircuit, PanelRight, Maximize2, Minimize2, Minus } from 'lucide-react';
type Props = { docked?: boolean; open: boolean; onClose: () => void; children: ReactNode };
const minDock = 380
const maxDock = () => Math.min(620, Math.max(minDock, window.innerWidth - 800))
const clampDock = (n: number) => Math.min(maxDock(), Math.max(minDock, n))

function DockResize({panel}: {panel: React.RefObject<HTMLDivElement | null>}) {
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('sui:assistantWidth'))
      if (saved > 0) return clampDock(saved)
    } catch { /* storage disabled */ }
    return clampDock(Math.round(window.innerWidth * .31))
  })
  const start = useRef<{x:number; width:number} | null>(null)
  const [limit, setLimit] = useState(maxDock)
  const actual = Math.min(width, limit)
  const save = (px:number) => {
    try { localStorage.setItem('sui:assistantWidth',String(px)) } catch { /* session only */ }
  }
  useEffect(() => {
    const resize = () => setLimit(maxDock())
    window.addEventListener('resize',resize)
    return () => window.removeEventListener('resize',resize)
  },[])
  useEffect(() => {
    const shell = panel.current?.closest<HTMLElement>('.app-shell')
    shell?.style.setProperty('--agent-dock', actual+'px')
    return () => { shell?.style.removeProperty('--agent-dock') }
  },[actual,panel])
  const resizeTo = (px:number) => {
    const next = clampDock(px)
    setWidth(next)
    save(next)
  }
  return <>
    <div className="dock-divider" role="separator" aria-label="调整助手宽度" aria-orientation="vertical"
      aria-valuenow={actual} aria-valuemin={minDock} aria-valuemax={limit} aria-controls="ai-assistant-window"
      tabIndex={0} title="拖动或按左右键调整宽度"
      onKeyDown={e=>{
        const target = {ArrowLeft:actual+20,ArrowRight:actual-20,Home:minDock,End:limit}[e.key]
        if (target!==undefined) {e.preventDefault();resizeTo(target)}
      }}
      onPointerDown={e=>{
        if (!e.isPrimary || e.button!==0) return
        start.current={x:e.clientX,width:actual}
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e=>{
        if(start.current && e.currentTarget.hasPointerCapture(e.pointerId))
          setWidth(clampDock(Math.round(start.current.width+start.current.x-e.clientX)))
      }}
      onLostPointerCapture={()=>{start.current=null;save(actual)}}
    />
    <button className="icon-button dock-preset" aria-label="切换助手宽度" title="切换助手宽度"
      onClick={()=>resizeTo(actual===limit?minDock:actual===minDock?Math.round((minDock+limit)/2):limit)}>
      <PanelRight size={17}/>
    </button>
  </>
}

export default function AssistantWindow({ docked = false, open, onClose, children }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  useEffect(() => {
    const resize = () => setPosition(null);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (open) { returnFocus.current = document.activeElement as HTMLElement; ref.current?.focus(); }
    else if (returnFocus.current?.isConnected) returnFocus.current.focus();
  }, [open]);
  return <div ref={ref} id="ai-assistant-window" className={'assistant-window' + (expanded ? ' expanded' : '') + (docked ? ' is-docked' : '')} hidden={!open} role="dialog" aria-modal="false" aria-labelledby="assistant-window-title" tabIndex={-1} style={!docked && !expanded && position ? { left: position.left, top: position.top, right: 'auto', bottom: 'auto' } : undefined} onKeyDown={e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.stopPropagation(); onClose(); } }}>
    <header className="assistant-window-bar" onPointerDown={e => {
      if (docked || expanded || window.innerWidth < 761 || (e.target as HTMLElement).closest('button')) return;
      const rect = ref.current!.getBoundingClientRect(); drag.current = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top }; e.currentTarget.setPointerCapture(e.pointerId);
    }} onPointerMove={e => {
      if (!drag.current || !ref.current) return;
      const rect = ref.current.getBoundingClientRect(), d = drag.current;
      setPosition({ left: Math.max(8, Math.min(window.innerWidth - rect.width - 8, d.left + e.clientX - d.x)), top: Math.max(8, Math.min(window.innerHeight - rect.height - 8, d.top + e.clientY - d.y)) });
    }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <div><BrainCircuit size={18} /><strong id="assistant-window-title">数鉴 AI 助手</strong><span>分析与核验</span></div><div className="assistant-window-actions">{docked && !expanded && <DockResize panel={ref}/>}<button className="icon-button" title={expanded ? '还原窗口' : '放大窗口'} aria-label={expanded ? '还原助手窗口' : '展开助手窗口'} onClick={() => { setExpanded(!expanded); setPosition(null); }}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button><button className="icon-button" title="收起助手，保留当前分析" aria-label="收起 AI 助手" onClick={onClose}><Minus size={19} /></button></div>
    </header><div className="assistant-window-content">{children}</div>
  </div>;
}
