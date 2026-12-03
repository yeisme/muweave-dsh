import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import {
  CompanionList,
  EmptyState,
  MediaPreview,
  RoomHero,
  SectionHead,
  StatusTag,
  WorkspaceShell,
  registerMuweaveCreatorPlugin,
  stageItemToFloatingAgent,
  type DshClientContextLike,
  type LinkedMediaRef,
  type MuweaveElementSummaryV1,
  type MuweaveElementV1,
  type MuweaveRpcClient,
  type MuweaveTranslator,
} from '@yeisme/dsh-muweave-core/client'
import { publishMuweaveDataChanged } from '@yeisme/dsh-muweave-core/client'
import { VAULT_CSS_CHUNK } from '@yeisme/dsh-muweave-core/client/styles/vault.css'
import { SPATIAL_CSS_CHUNK } from '@yeisme/dsh-muweave-core/client/styles/spatial.css'
import { isEditableTarget, keyBinding, matchKey } from '@yeisme/dsh-muweave-core/client'
import { buildProductionIndex, deriveCandidatePiles, deriveSubjectPockets, deriveTriageCounts, type ProductionIndex } from '@yeisme/dsh-muweave-core/projections'
import { BatchBar } from './vault/batch-bar'
import { EIKONA_DICT_EN, EIKONA_DICT_ZH, VaultGalleryPage } from './vault/eikona-gallery'
import { ReadinessBadge } from './vault/readiness'
import { TriageSlices } from './vault/triage'
import { VaultViewPopover } from './vault/view-popover'
import { readVaultPrefs, writeVaultPrefs, type VaultSubView, type VaultViewPrefsV1 } from './vault/state'
import { matchesPinyinInitials } from './vault/pinyin'
export { VaultGalleryPage as EikonaMainPage, VaultGalleryCompanionPane, VaultGalleryPage } from './vault/eikona-gallery'

export const name = '@yeisme/dsh-muweave-assets'
export const inject: readonly string[] = ['slots', 'locale', 'sidebarRightTabs']

export const ASSETS_PANEL_ID = 'muweave-assets'
export const ASSETS_COMPANION_ID = 'muweave-assets/companion'
export const ASSETS_LOCALE_NS = 'muweaveAssets'

const zh = {
  panelTitle: '幕织中央资产库 (Asset Vault)',
  roomTitle: '资产库',
  companionTitle: '资产引用动态',
  heroEyebrow: 'MuWeave · 资产库',
  heroLede: '跨领域角色、场景、道具、视觉与音频资产总览，双向追踪镜头引用与未挂载资产。',
  tabCatalog: '中央资产库',
  tabMasters: '母版资产',
  tabCandidates: '候选池',
  tabUsage: '跨集引用',
  statTotal: '总资产',
  statLinked: '已引用',
  statUnused: '未引用',
  catAll: '全部',
  catCharacter: '角色',
  catScene: '场景',
  catProp: '道具',
  catVisual: '视觉',
  catAudio: '音频',
  searchPlaceholder: '搜索资产名称、引用或类型…',
  bindShotBtn: '绑定到镜头',
  boundReceipt: '已绑定资产',
  stageAgentBtn: '@ 注入助手',
  shotLinks: '个镜头引用',
  unusedTag: '未引用',
  missingShotTitle: '缺媒体镜头提醒',
  noAssets: '当前筛选条件下暂无资产。',
  noMatrix: '暂无镜头或资产数据，请先同步 .muweave/。',
}

const en: Record<keyof typeof zh, string> = {
  panelTitle: 'MuWeave Asset Vault',
  roomTitle: 'Assets',
  companionTitle: 'Asset Usage Pulse',
  heroEyebrow: 'MuWeave · Asset Vault',
  heroLede: 'Unified cross-domain asset catalog with 4-axis readiness and bidirectional shot reference tracking.',
  tabCatalog: 'Asset Catalog',
  tabMasters: 'Masters',
  tabCandidates: 'Candidates',
  tabUsage: 'Cross-Episode Usage',
  statTotal: 'Assets',
  statLinked: 'Referenced',
  statUnused: 'Unreferenced',
  catAll: 'All',
  catCharacter: 'Character',
  catScene: 'Scene',
  catProp: 'Prop',
  catVisual: 'Visual',
  catAudio: 'Audio',
  searchPlaceholder: 'Search asset title, ref, or kind…',
  bindShotBtn: 'Bind to Shot',
  boundReceipt: 'Asset bound',
  stageAgentBtn: '@ Stage',
  shotLinks: 'shot links',
  unusedTag: 'Unused',
  missingShotTitle: 'Shots Missing Media',
  noAssets: 'No assets match the current filter.',
  noMatrix: 'No shots or assets yet; sync .muweave/ first.',
}

export function AssetsIcon({ size = 16, active = false }: { size?: number; active?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" data-active={active ? 'true' : 'false'}>
      <rect x="2" y="2.5" width="12" height="4" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="2" y="8.5" width="5.2" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="8.8" y="8.5" width="5.2" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  )
}

type AssetCategory = 'all' | 'character' | 'scene' | 'prop' | 'visual' | 'audio'

const segmentIds = ['masters', 'candidates', 'usage'] as const
const segmentKeys = { masters: 'tabMasters', candidates: 'tabCandidates', usage: 'tabUsage' } as const
const categoryKeys = {
  all: 'catAll', character: 'catCharacter', scene: 'catScene', prop: 'catProp', visual: 'catVisual', audio: 'catAudio',
} as const satisfies Record<AssetCategory, keyof typeof zh>
const kindLabelsZh: Record<string, string> = {
  'drama.asset_readiness': '四轴就绪',
  'drama.edit_timeline': '剪辑时间线',
  'eikona.master_binding': '母版绑定',
  'eikona.candidate_group': '候选图组',
  'auctra.scene_card': '场次卡',
  'script.scene_card': '场次卡',
  'drama.storyboard_table': '分镜摘要',
  'bible.character_anchor': '角色锚点',
}

interface VaultAsset {
  id: string
  title: string
  sourceRef: string
  category: Exclude<AssetCategory, 'all'>
  kind: string
  status: string
  sha256?: string
  axes?: { admission?: string; freeze?: string; acceptance?: string; usability?: string }
  referencedByShots: string[]
}

interface ShotRefSummary {
  shotRef: string
  sceneRef: string
  hasVisual: boolean
  hasAudio: boolean
  linkedSha256s: string[]
  linkedElementIds: string[]
}

function classifyCategory(el: MuweaveElementSummaryV1): Exclude<AssetCategory, 'all'> {
  const k = `${el.kind} ${el.sourceRef} ${el.title}`.toLowerCase()
  if (k.includes('character') || k.includes('角色') || k.includes('anchor')) return 'character'
  if (k.includes('scene') || k.includes('location') || k.includes('场景')) return 'scene'
  if (k.includes('prop') || k.includes('道具')) return 'prop'
  if (k.includes('audio') || k.includes('voice') || k.includes('sfx') || k.includes('music')) return 'audio'
  return 'visual'
}

const BIBLE_GET = 'project.bible.get' as string as Parameters<MuweaveRpcClient['call']>[0]

export function AssetsMainPage({
  rpc,
  t,
  coreT,
}: {
  rpc: MuweaveRpcClient
  t: (k: string) => string
  coreT: MuweaveTranslator
}) {
  const [elements, setElements] = useState<MuweaveElementSummaryV1[]>([])
  const [shots, setShots] = useState<ShotRefSummary[]>([])
  const [bibleAnchors, setBibleAnchors] = useState<Array<{ name: string; wardrobe: string; immutableTraits: string }>>([])
  const [category, setCategory] = useState<AssetCategory>('all')
  const [query, setQuery] = useState<string>('')
  const [selectedShotByAsset, setSelectedShotByAsset] = useState<Record<string, string>>({})
  const [receipt, setReceipt] = useState<string>('')
  const [segment, setSegment] = useState<VaultSubView>('masters')
  const [prefs, setPrefs] = useState<VaultViewPrefsV1>(() => readVaultPrefs('default'))
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [triageSlice, setTriageSlice] = useState<string | undefined>()
  const [undoToast, setUndoToast] = useState<{ batchId: string; revision: string; label: string } | null>(null)
  const lang = coreT('langCode') === 'en' ? 'en' : 'zh'
  const labels = lang === 'en' ? en : zh
  const kindLabel = (kind: string) => lang === 'zh' ? kindLabelsZh[kind] ?? kind : kind
  const galleryT = useCallback((key: string) => {
    const dict = (lang === 'en' ? EIKONA_DICT_EN : EIKONA_DICT_ZH) as Record<string, string>
    return dict[key] ?? key
  }, [lang])
  useEffect(() => {
    if (!undoToast) return
    const timer = setTimeout(() => setUndoToast(null), 5000)
    const onKeyDown = (ev: KeyboardEvent) => {
      const undoBinding = keyBinding('vault-undo')
      if (!undoBinding || ev.defaultPrevented || isEditableTarget(ev.target) || !matchKey(ev, undoBinding)) return
      ev.preventDefault()
      void rpc.call('vault.batch.undo', { batchId: undoToast.batchId, expectedRevision: undoToast.revision }).then(() => {
        setUndoToast(null)
        publishMuweaveDataChanged({ source: 'vault.batch.undo' })
        setReceipt('已撤销批量操作')
      })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKeyDown) }
  }, [rpc, undoToast])
  const productionIndex = useMemo<ProductionIndex>(() => buildProductionIndex({ bundle: { elements }, jobs: [] }), [elements])
  const triage = useMemo(() => deriveTriageCounts(productionIndex), [productionIndex])
  const pockets = useMemo(() => deriveSubjectPockets(productionIndex), [productionIndex])
  const piles = useMemo(() => deriveCandidatePiles(productionIndex), [productionIndex])
  const updatePrefs = (next: VaultViewPrefsV1) => { setPrefs(next); writeVaultPrefs('default', next) }

  const loadAll = useCallback(async () => {
    const [elRes, bibleRes] = await Promise.all([
      rpc.call<{ elements?: MuweaveElementSummaryV1[] }>('bundle.elements.list', {}),
      rpc.call<{ bible?: { characterAnchors?: Array<{ name?: string; wardrobe?: string; immutableTraits?: string }> } }>(BIBLE_GET, {}).catch(() => ({ ok: false as const })),
    ])

    const summaryEls = elRes.ok && Array.isArray(elRes.data?.elements) ? elRes.data.elements : []
    // Candidate piles and Vault triage need the candidate rows carried by the
    // detail payload. Keep the index request cheap, then hydrate only Eikona
    // candidate groups before deriving the shared ProductionIndex.
    const candidateDetails = await Promise.all(
      summaryEls
        .filter((element) => element.kind === 'eikona.candidate_group')
        .map(async (element) => {
          const detail = await rpc.call<{ element?: MuweaveElementV1 }>('bundle.element.get', { elementId: element.elementId })
          return detail.ok && detail.data?.element ? detail.data.element : undefined
        }),
    )
    const detailById = new Map(candidateDetails.filter((element): element is MuweaveElementV1 => Boolean(element)).map((element) => [element.elementId, element]))
    const allEls = summaryEls.map((element) => detailById.get(element.elementId) ?? element)
    setElements(allEls)

    if (bibleRes.ok && Array.isArray(bibleRes.data?.bible?.characterAnchors)) {
      setBibleAnchors(
        bibleRes.data.bible.characterAnchors.map((a) => ({
          name: String(a.name ?? ''),
          wardrobe: String(a.wardrobe ?? ''),
          immutableTraits: String(a.immutableTraits ?? ''),
        })),
      )
    }

    const boards = allEls.filter((e) => e.kind === 'drama.storyboard_table').slice(0, 6)
    const shotSummaries: ShotRefSummary[] = []
    const boardDetails = await Promise.all(
      boards.map(async (b) => {
        const d = await rpc.call<{ element?: MuweaveElementV1 }>('bundle.element.get', { elementId: b.elementId })
        return d.ok ? d.data?.element : undefined
      }),
    )
    for (const detail of boardDetails) {
      if (!detail) continue
      const rows = ((detail.payload ?? {}) as { rows?: Array<Record<string, unknown>> }).rows ?? []
      for (const r of rows) {
        const linked = Array.isArray(r.linkedMedia) ? (r.linkedMedia as LinkedMediaRef[]) : []
        shotSummaries.push({
          shotRef: String(r.shotRef ?? ''),
          sceneRef: String(r.sceneRef ?? ''),
          hasVisual: linked.some((m) => m.role === 'keyframe' || m.role === 'video' || m.role === 'reference'),
          hasAudio: linked.some((m) => m.role === 'voice' || m.role === 'music' || m.role === 'sfx'),
          linkedSha256s: linked.map((m) => m.sha256).filter((s): s is string => typeof s === 'string'),
          linkedElementIds: linked.map((m) => m.elementId).filter((s): s is string => typeof s === 'string'),
        })
      }
    }
    setShots(shotSummaries)
  }, [rpc])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const vaultAssets = useMemo<VaultAsset[]>(() => {
    const list: VaultAsset[] = []
    for (const el of elements) {
      if (el.kind === 'drama.storyboard_table') continue
      const mediaSha = el.mediaBlobs?.[0]?.blobDigest
      const refs = shots
        .filter(
          (s) =>
            s.linkedElementIds.includes(el.elementId) ||
            (mediaSha && s.linkedSha256s.includes(mediaSha)) ||
            (el.sceneRef && s.sceneRef === el.sceneRef),
        )
        .map((s) => s.shotRef)
      list.push({
        id: el.elementId,
        title: el.title,
        sourceRef: el.sourceRef,
        category: classifyCategory(el),
        kind: el.kind,
        status: el.stale ? 'stale' : el.status,
        sha256: mediaSha,
        referencedByShots: refs,
      })
    }
    for (const anchor of bibleAnchors) {
      if (!anchor.name) continue
      list.push({
        id: `bible:anchor:${anchor.name}`,
        title: anchor.name,
        sourceRef: anchor.wardrobe || anchor.immutableTraits || 'continuity-bible',
        category: 'character',
        kind: 'bible.character_anchor',
        status: 'ready',
        referencedByShots: [],
      })
    }
    return list
  }, [elements, shots, bibleAnchors])

  const filteredAssets = useMemo(() => {
    const q = query.trim().toLowerCase()
    return vaultAssets.filter((a) => {
      if (category !== 'all' && a.category !== category) return false
      if (!q) return true
      return matchesPinyinInitials(`${a.title} ${a.sourceRef} ${a.kind}`, q)
    })
  }, [vaultAssets, category, query])

  const linkedCount = useMemo(() => vaultAssets.filter((a) => a.referencedByShots.length > 0).length, [vaultAssets])
  const unusedCount = vaultAssets.length - linkedCount
  const missingMediaShots = useMemo(() => shots.filter((s) => !s.hasVisual || !s.hasAudio), [shots])

  const handleBindAsset = async (asset: VaultAsset) => {
    const targetShot = selectedShotByAsset[asset.id] ?? shots[0]?.shotRef ?? ''
    if (!targetShot) return
    const res = await rpc.call('eikona.asset.bind', {
      assetRef: asset.sourceRef,
      targetRef: targetShot,
      elementId: asset.id,
    })
    if (res?.ok) {
      setReceipt(`${t('boundReceipt')}: ${asset.title} → ${targetShot}`)
    }
  }

  return (
    <WorkspaceShell
      title={t('panelTitle')}
      rpc={rpc}
      t={coreT}
      onSyncRequested={loadAll}
      chrome="toolbar"
      activeTabId={segment}
      onTabChange={(id) => setSegment(id as typeof segment)}
      headerActions={
        <>
          <div className="mw-vault-segments" role="tablist" aria-label={t('roomTitle')} data-mw-segment={segment}>
            {segmentIds.map((id) => (
              <button key={id} type="button" role="tab" data-mw-vault-segment={id}
                aria-controls={`mw-tabpanel-${id}`} aria-selected={segment === id} onClick={() => setSegment(id)}>
                {labels[segmentKeys[id]]}
              </button>
            ))}
          </div>
          <VaultViewPopover value={prefs} onChange={updatePrefs} lang={lang} />
        </>
      }
      hero={
        <RoomHero
          eyebrow={t('heroEyebrow')}
          title={t('panelTitle')}
          lede={t('heroLede')}
          stats={[
            { icon: 'inbox', value: vaultAssets.length, label: t('statTotal') },
            { icon: 'check', value: linkedCount, label: t('statLinked') },
            { icon: 'warn', value: unusedCount, label: t('statUnused') },
          ]}
        />
      }
      stageTabs={[
        {
          id: 'masters',
          label: () => t(segmentKeys.masters),
          render: () => (
            <div className="mw-ast-shell mw-stack" data-gap="md" data-assets-catalog="true" data-mw-vault-segment="masters" style={{ '--mw-vault-gap': `${prefs.spacing / 16}rem`, '--mw-vault-card-size': `${prefs.size / 16}rem` } as CSSProperties}>
              <TriageSlices counts={triage} onSelect={setTriageSlice} activeSlice={triageSlice} lang={lang} />
              <div className="mw-vault-pockets" data-mw-pockets={prefs.pockets}>
                {pockets.map((pocket) => (
                  <button key={pocket.pocketId} type="button" data-mw-pocket={pocket.pocketId} onClick={() => setTriageSlice(pocket.pocketId)}>
                    <span>{pocket.label.replace(/^(?:eikona:)?\/\/collections\//, '')}</span>
                    <b>{pocket.count}</b><ReadinessBadge compact />
                  </button>
                ))}
              </div>
              <div className="mw-ast-filter mw-spread">
                <div className="mw-row" data-gap="xs" role="group">
                  {(Object.keys(categoryKeys) as AssetCategory[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      className="mw-dsh-btn"
                      data-size="sm"
                      data-variant={category === id ? 'primary' : 'quiet'}
                      aria-pressed={category === id}
                      data-assets-cat={id}
                      onClick={() => setCategory(id)}
                    >
                      {t(categoryKeys[id])}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  className="mw-input"
                  placeholder={t('searchPlaceholder')}
                  data-assets-search="true"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              {receipt ? (
                <span className="mw-status" role="status" data-tone="ok" data-assets-receipt="true">
                  <span className="mw-dot" />
                  {receipt}
                </span>
              ) : null}

              {filteredAssets.length === 0 ? (
                <EmptyState>{t('noAssets')}</EmptyState>
              ) : (
                <div className="mw-ast-grid">
                  {filteredAssets.map((asset) => (
                    <article key={asset.id} className="mw-ast-card mw-dsh-card mw-stack" data-flat="true" data-gap="xs" data-asset-card={asset.id}>
                      {asset.sha256 ? (
                        <MediaPreview
                          rpc={rpc}
                          sha256={asset.sha256}
                          alt={asset.title}
                          pendingLabel="..."
                          emptyLabel={kindLabel(asset.kind)}
                        />
                      ) : null}
                      <div className="mw-spread">
                        <span className="mw-title">{asset.title}</span>
                        <StatusTag status={asset.status} lang={lang} />
                      </div>
                      <div className="mw-row" data-gap="xs">
                        <span className="mw-chip">{labels[categoryKeys[asset.category]]}</span>
                        <span className="mw-chip">{kindLabel(asset.kind)}</span>
                        <span className="mw-chip" data-asset-usage-count={asset.referencedByShots.length}>
                          {asset.referencedByShots.length > 0
                            ? `${asset.referencedByShots.length} ${t('shotLinks')}`
                            : t('unusedTag')}
                        </span>
                      </div>
                      <div className="mw-row" data-gap="xs">
                        <button
                          type="button"
                          className="mw-dsh-btn"
                          data-variant="ghost"
                          data-size="sm"
                          data-asset-stage-btn={asset.id}
                          onClick={() =>
                            stageItemToFloatingAgent({
                              kind: 'element',
                              ref: asset.id,
                              label: asset.title,
                              serializedLine: `[MuWeaveAsset id=${asset.id} category=${asset.category} ref=${asset.sourceRef}]`,
                            })
                          }
                        >
                          {t('stageAgentBtn')}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          ),
        },
        {
          id: 'candidates',
          label: () => t(segmentKeys.candidates),
          render: () => (
            <div className="mw-vault-candidates mw-stack" data-mw-vault-segment="candidates" data-mw-candidate-piles={piles.length}>
              {piles.length === 0 ? <EmptyState>{lang === 'zh' ? '暂无候选图组。' : 'No candidate piles.'}</EmptyState> : piles.map((pile) => (
                <section key={pile.pileId} className="mw-vault-pile" data-mw-pile={pile.pileId}>
                  <div className="mw-spread"><strong>{pile.groupId}</strong><span className="mw-chip" data-mw-pile-count={pile.count}>{pile.count}</span></div>
                  <div className="mw-row" data-gap="xs">{pile.candidateIds.slice(0, 4).map((id) => <button key={id} type="button" className="mw-chip" aria-pressed={selected.has(id)} data-mw-candidate={id} onClick={() => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })}>{id}</button>)}</div>
                </section>
              ))}
              <BatchBar
                count={selected.size}
                onCompare={(mode) => setReceipt(`已切换候选对比视图：${mode} (${selected.size})`)}
                onStage={() => {
                  const picked = vaultAssets.filter((a) => selected.has(a.id))
                  for (const asset of picked) {
                    stageItemToFloatingAgent({ kind: 'element', ref: asset.id, label: asset.title, serializedLine: `[MuWeaveAsset id=${asset.id} ref=${asset.sourceRef} kind=${asset.kind}] ${asset.title}` })
                  }
                  setReceipt(`已发送 ${picked.length || selected.size} 项至悬浮助手`)
                }}
                onApply={async (op) => {
                  const batchId = `vault-${Date.now()}`
                  const result = await rpc.call<{ revision?: string; batch?: { undoable?: boolean } }>('vault.batch.apply', { batchId, expectedRevision: productionIndex.revision, ops: [{ op, itemIds: [...selected], ...(op === 'pocket.assign' ? { pocketId: 'favorites' } : { archived: true }) }] })
                  publishMuweaveDataChanged({ source: 'vault.batch.apply' })
                  if (result.ok && result.data?.batch?.undoable !== false) {
                    setUndoToast({ batchId, revision: String(result.data?.revision ?? productionIndex.revision), label: op })
                  }
                  return result.ok ? { undoable: result.data?.batch?.undoable !== false } : undefined
                }}
              />
              {undoToast ? <div className="mw-vault-toast" role="status" data-mw-vault-toast="true"><span>已完成批量操作 ({undoToast.label})</span><button type="button" className="mw-dsh-btn" data-size="sm" onClick={() => void rpc.call('vault.batch.undo', { batchId: undoToast.batchId, expectedRevision: undoToast.revision }).then(() => { setUndoToast(null); publishMuweaveDataChanged({ source: 'vault.batch.undo' }) })}>撤销 (⌘Z)</button></div> : null}
              <VaultGalleryPage rpc={rpc} t={galleryT} coreT={coreT} embedded />
            </div>
          ),
        },
        {
          id: 'usage',
          label: () => t(segmentKeys.usage),
          render: () => (
            <div className="mw-ast-matrix mw-stack" data-gap="md" data-assets-usage="true">
              {vaultAssets.length === 0 && shots.length === 0 ? (
                <EmptyState>{t('noMatrix')}</EmptyState>
              ) : (
                <>
                  <ul className="mw-stack" data-gap="xs">
                    {vaultAssets.map((asset) => {
                      const unused = asset.referencedByShots.length === 0
                      return (
                        <li
                          key={asset.id}
                          className="mw-ast-matrix-row mw-dsh-card mw-spread"
                          data-flat="true"
                          data-asset-unused={unused ? 'true' : 'false'}
                        >
                          <div className="mw-row" data-gap="xs">
                            <span className="mw-title">{asset.title}</span>
                            <span className="mw-chip">{labels[categoryKeys[asset.category]]}</span>
                          </div>
                          <div className="mw-row" data-gap="xs">
                            {unused ? (
                              <span className="mw-ast-orphan-badge mw-status" data-tone="warn">
                                <span className="mw-dot" />
                                {t('unusedTag')}
                              </span>
                            ) : (
                              asset.referencedByShots.map((sr) => (
                                <span key={sr} className="mw-chip" data-mono="true">
                                  {sr}
                                </span>
                              ))
                            )}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  {missingMediaShots.length > 0 ? (
                    <section className="mw-dsh-card mw-stack" data-flat="true" data-gap="xs">
                      <SectionHead title={t('missingShotTitle')} meta={`${missingMediaShots.length}`} />
                      <div className="mw-row" data-gap="xs">
                        {missingMediaShots.map((s) => (
                          <span key={s.shotRef} className="mw-chip" data-mono="true" data-shot-missing="true">
                            {s.shotRef}
                          </span>
                        ))}
                      </div>
                    </section>
                  ) : null}
                </>
              )}
            </div>
          ),
        },
      ]}
    />
  )
}

export function AssetsCompanionPane({
  rpc,
  t,
  coreT,
}: {
  rpc: MuweaveRpcClient
  t: (k: string) => string
  coreT: MuweaveTranslator
}) {
  return <CompanionList rpc={rpc} coreT={coreT} title={t('companionTitle')} companionId="assets" />
}

export function apply(ctx: DshClientContextLike): void {
  const tFn = () => ctx.locale.bind(ASSETS_LOCALE_NS)
  registerMuweaveCreatorPlugin(ctx, {
    pluginNamespace: ASSETS_LOCALE_NS,
    dictionaries: { zh, en },
    pane: {
      pluginId: 'muweave-assets',
      panelId: ASSETS_PANEL_ID,
      order: 44.9,
      group: 'studio',
      title: () => tFn()('panelTitle'),
      roomTitle: () => tFn()('roomTitle'),
      domains: ['eikona', 'drama'],
      icon: AssetsIcon,
    } as Parameters<typeof registerMuweaveCreatorPlugin>[1]['pane'],
    MainComponent: AssetsMainPage,
    CompanionComponent: AssetsCompanionPane,
    styleChunks: [SPATIAL_CSS_CHUNK, VAULT_CSS_CHUNK],
    sessionView: { id: 'muweave-assets', order: 22, label: () => tFn()('roomTitle'), mode: 'main' },
  })
}
