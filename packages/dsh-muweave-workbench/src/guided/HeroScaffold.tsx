import { useEffect, useState, type ReactNode } from 'react'
import type { MuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'
import { HeroStatusChip } from './HeroStatusChip'
import { GUIDED_STATE_EVENT, STORAGE_KEY } from './GuidedDock'

export interface HeroSessionWorkspace { startSession?: (workspaceId: string | undefined, options?: { agentPreset?: string; prompt?: string; whenDraftExists?: 'replace' }) => Promise<unknown> | unknown }
export interface HeroScaffoldProps { hero?: boolean; retainedBy?: { mainView?: number }; blank?: boolean; agentPreset?: string; guidedEligibility?: { bound?: boolean }; uiWorkspace?: HeroSessionWorkspace; workspaceId?: string; rpc?: MuweaveRpcClient; onToggleCollapsed?: () => void; children: ReactNode }
const PATHS = [{ id: 'new-series', title: '一句话开新剧' }, { id: 'novel-breakdown', title: '长文/小说拆集' }, { id: 'next-episode', title: '续拍下一集' }, { id: 'fix-blocker', title: '已有项目体检补洞' }] as const
function readCollapsed(): boolean { try { return typeof localStorage !== 'undefined' && JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')?.collapsed === true } catch { return false } }
export function MuweaveHeroFrame(props: HeroScaffoldProps) {
  const eligible = props.hero === true && (props.retainedBy?.mainView ?? 0) > 0 && props.blank === true && (props.agentPreset === 'muweave-creator' || props.guidedEligibility?.bound === true)
  if (!eligible) return <>{props.children}</>
  return <HeroScaffold {...props} />
}
export function HeroScaffold({ uiWorkspace, workspaceId, rpc, onToggleCollapsed, children }: HeroScaffoldProps) {
  const [novelText, setNovelText] = useState('')
  const [topic, setTopic] = useState('')
  const [episodes, setEpisodes] = useState('10')
  const [aspect, setAspect] = useState('9:16')
  const [duration, setDuration] = useState('60s')
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [checkup, setCheckup] = useState<{ top?: Array<{ rule?: string; count?: number }>; loading?: boolean }>({})
  useEffect(() => { const onState = () => setCollapsed(readCollapsed()); window.addEventListener(GUIDED_STATE_EVENT, onState); return () => window.removeEventListener(GUIDED_STATE_EVENT, onState) }, [])
  const start = (id: (typeof PATHS)[number]['id']) => {
    let prompt = ''
    if (id === 'new-series') prompt = 'guided.new-series.v1 | 题材：' + topic.slice(0, 80) + ' | 集数：' + (episodes || '10') + ' | 画幅：' + aspect + ' | 单集时长：' + (duration || '60s')
    if (id === 'novel-breakdown') prompt = 'guided.novel-breakdown.v1 | 原文草稿：' + novelText
    if (id === 'next-episode') prompt = 'guided.next-episode.v1 | 请根据当前项目状态规划并续拍下一集。'
    if (id === 'fix-blocker') prompt = 'guided.fix-blocker.v1 | 请检查当前项目阻塞项并生成修复草稿.'
    void uiWorkspace?.startSession?.(workspaceId, { agentPreset: 'muweave-creator', prompt, whenDraftExists: 'replace' })
  }
  const runCheckup = async () => { if (!rpc) return; setCheckup({ loading: true }); const result = await rpc.call<{ top?: Array<{ rule?: string; count?: number }> }>('guided.checkup', {}); setCheckup(result.ok ? { top: result.data.top?.slice(0, 3) } : {}) }
  return <>{children}<section className="mw-dsh-root mw-guided-hero" data-muweave-hero="true" data-collapsed={collapsed ? 'true' : 'false'}><div className="mw-guided-hero-head"><div><span className="mw-eyebrow">MuWeave Creator</span><h1>从一个方向开始做剧</h1></div><HeroStatusChip onClick={onToggleCollapsed ?? (() => setCollapsed((value) => { const next = !value; try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, collapsed: next })) } catch {} ; return next }))}>MuWeave · 已关联</HeroStatusChip></div><div className="mw-guided-path-grid">{PATHS.map((path) => <article className="mw-guided-path-card" key={path.id} data-path={path.id}><h2>{path.title}</h2>{path.id === 'new-series' ? <div className="mw-guided-fields"><input className="mw-input" aria-label="题材" maxLength={80} value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="题材（最多 80 字）" /><input className="mw-input" aria-label="集数" value={episodes} onChange={(event) => setEpisodes(event.target.value)} placeholder="集数" /><select className="mw-input" aria-label="画幅" value={aspect} onChange={(event) => setAspect(event.target.value)}><option>9:16</option><option>16:9</option><option>1:1</option></select><input className="mw-input" aria-label="单集时长" value={duration} onChange={(event) => setDuration(event.target.value)} placeholder="单集时长" /></div> : null}{path.id === 'novel-breakdown' ? <textarea value={novelText} onChange={(event) => setNovelText(event.target.value)} placeholder="粘贴原文，仅保留在当前页面内" rows={3} /> : null}{path.id === 'fix-blocker' && checkup.top ? <ul data-guided-checkup="true">{checkup.top.map((item, index) => <li key={index}>{item.rule ?? '阻塞项'} · {item.count ?? 0}</li>)}</ul> : null}<button type="button" className="mw-dsh-btn" data-variant="quiet" onClick={() => start(path.id)}>开始</button>{path.id === 'fix-blocker' ? <button type="button" className="mw-dsh-btn" data-guided-checkup-action="true" onClick={() => void runCheckup()}>{checkup.loading ? '检查中…' : '体检'}</button> : null}</article>)}</div></section></>
}
