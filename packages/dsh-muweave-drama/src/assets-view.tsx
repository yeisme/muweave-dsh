import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  EmptyState,
  Icon,
  IconButton,
  MediaPreview,
  NoteCard,
  SectionHead,
  Segmented,
  StatusTag,
  ToneDot,
  isEditableTarget,
  keyBinding,
  matchKey,
  statusTone,
  type MuweaveAgentRefV1,
  type MuweaveElementSummaryV1,
  type MuweaveElementV1,
  type MuweaveRpcClient,
  type MuweaveTranslator,
  type WorkspaceNotice,
} from '@yeisme/dsh-muweave-core/client'
import { copyAgentLinks, SpatialCanvas, stageAgentRefsToFloatingAgent, type SpatialBindDropTarget, type SpatialCanvasItem, type SpatialHeroDetailContext } from '@yeisme/dsh-muweave-core/client/spatial'
import type { AssetRow, EikonaBindableItem, StoryboardRow } from './shot-inspector'

export type AssetsViewMode = 'cards' | 'table' | 'infinite'

type AssetFilterMode = 'all' | 'blocked' | 'ready'

export interface DramaAssetCardData {
  assetTable: MuweaveElementSummaryV1
  asset: AssetRow
  ready: boolean
  master?: EikonaBindableItem
  impactedShots: StoryboardRow[]
  missingAxes: Array<{ key: keyof AssetRow['axes']; label: string; value: string }>
}

const VALID_SHA256_RE = /^(?:sha256:)?[0-9a-f]{12,64}$/i
const MAX_SHOT_DROP_TARGETS = 12

export function dramaAssetItemId(elementId: string, assetRef: string): string {
  return `${elementId}:${assetRef}`
}

function isAssetReady(asset: AssetRow): boolean {
  return Object.values(asset.axes).every((raw) => statusTone(raw) === 'ok')
}

function assetMatchToken(assetRef: string): string {
  const idx = assetRef.lastIndexOf(':')
  return (idx >= 0 ? assetRef.slice(idx + 1) : assetRef).toLowerCase()
}

function findMasterForAsset(
  asset: AssetRow,
  masterBindings: readonly EikonaBindableItem[],
): EikonaBindableItem | undefined {
  const refLower = asset.assetRef.toLowerCase()
  const token = assetMatchToken(asset.assetRef)
  return masterBindings.find((m) => {
    const hay = `${m.sourceRef ?? ''} ${m.handle ?? ''} ${m.label} ${m.elementId}`.toLowerCase()
    return hay.includes(refLower) || (token.length >= 2 && hay.includes(token))
  })
}

function findImpactedShots(asset: AssetRow, shotRows: readonly StoryboardRow[]): StoryboardRow[] {
  const refLower = asset.assetRef.toLowerCase()
  const token = assetMatchToken(asset.assetRef)
  return shotRows.filter((row) => {
    const visibleValues = Object.entries(row.cells)
      .filter(([k]) => !row.restrictedFields.includes(k))
      .map(([, v]) => (typeof v === 'string' ? v : JSON.stringify(v ?? '')))
      .join(' ')
    const mediaRefs = (row.linkedMedia ?? [])
      .map((m) => `${m.elementId ?? ''} ${m.artifactId ?? ''}`)
      .join(' ')
    const hay = `${row.sceneRef} ${row.shotRef} ${visibleValues} ${mediaRefs}`.toLowerCase()
    return hay.includes(refLower) || (token.length >= 2 && hay.includes(token))
  })
}

function resolveText(t: (k: string) => string, key: string, zhFallback: string, enFallback: string, isEn: boolean): string {
  const translated = t(key)
  if (translated && translated !== key) return translated
  return isEn ? enFallback : zhFallback
}

function buildAssetAgentRef(
  assetTable: MuweaveElementSummaryV1,
  asset: AssetRow,
  options?: {
    ready?: boolean
    missingAxes?: readonly { label: string }[]
    impactedShots?: readonly StoryboardRow[]
    includeDiagnosticTitle?: boolean
  },
): MuweaveAgentRefV1 {
  const safeDigest =
    typeof assetTable.digest === 'string' && VALID_SHA256_RE.test(assetTable.digest.trim())
      ? assetTable.digest.trim()
      : undefined
  const safeRole = asset.role.trim().replace(/\s+/g, '_')

  let title = `${asset.assetRef} (${asset.role} v${asset.parsedVersion})`
  if (options?.includeDiagnosticTitle) {
    const statusParts: string[] = [options.ready ? 'ready' : 'blocked']
    if (options.missingAxes && options.missingAxes.length > 0) {
      statusParts.push(`missing:${options.missingAxes.map((a) => a.label).join('/')}`)
    }
    if (options.impactedShots && options.impactedShots.length > 0) {
      statusParts.push(`shots:${options.impactedShots.map((s) => s.shotRef).join(',')}`)
    }
    title = `${asset.assetRef} [${statusParts.join(' | ')}]`
  }

  return {
    elementId: assetTable.elementId,
    owner: 'scaena',
    sourceRef: assetTable.sourceRef,
    assetRef: asset.assetRef,
    ...(safeRole ? { role: safeRole } : {}),
    ...(safeDigest ? { digest: safeDigest } : {}),
    domain: 'drama',
    kind: assetTable.kind,
    title,
  }
}

export interface AssetsViewProps {
  rpc: MuweaveRpcClient
  assetTables: readonly MuweaveElementSummaryV1[]
  details: Record<string, MuweaveElementV1>
  shotRows: readonly StoryboardRow[]
  masterBindings: readonly EikonaBindableItem[]
  view: AssetsViewMode
  viewSwitch: ReactNode
  onViewChange?: (next: AssetsViewMode) => void
  onInspectShot: (shotRef: string) => void
  onMediaChanged?: () => Promise<void> | void
  onNotice?: (notice: WorkspaceNotice) => void
  onMountedChange?: (mounted: boolean) => void
  focusItemId?: string
  episodeRef?: string
  projectId?: string
  t: (k: string) => string
  coreT: MuweaveTranslator
}

export function AssetsView({
  rpc,
  assetTables,
  details,
  shotRows,
  masterBindings,
  view,
  viewSwitch,
  onViewChange,
  onInspectShot,
  onMediaChanged,
  onNotice,
  onMountedChange,
  focusItemId,
  episodeRef,
  projectId,
  t,
  coreT,
}: AssetsViewProps) {
  const [filterMode, setFilterMode] = useState<AssetFilterMode>('all')
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [fallbackSpatialMode, setFallbackSpatialMode] = useState<'waterfall' | 'infinite'>('infinite')
  const [copyFallbackText, setCopyFallbackText] = useState<string | null>(null)
  const fallbackTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const isEn = coreT('langCode') === 'en'
  const lang = coreT('langCode')

  useEffect(() => {
    onMountedChange?.(true)
    return () => {
      onMountedChange?.(false)
    }
  }, [onMountedChange])

  useEffect(() => {
    if (view === 'infinite') {
      setFallbackSpatialMode('infinite')
    }
  }, [view])

  // Shift+I toggles from normal cards/table into the Infinite Spatial Asset Wall
  useEffect(() => {
    if (view === 'infinite' || !onViewChange) return undefined
    const toggleBinding = keyBinding('spatial-toggle-infinite')
    if (!toggleBinding) return undefined
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.isComposing || isEditableTarget(ev.target)) return
      if (matchKey(ev, toggleBinding)) {
        ev.preventDefault()
        onViewChange('infinite')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onViewChange, view])

  useEffect(() => {
    if (copyFallbackText) {
      fallbackTextareaRef.current?.focus()
      fallbackTextareaRef.current?.select()
    }
  }, [copyFallbackText])

  const axisCols = useMemo(
    () =>
      [
        ['scaenaAdmission', t('axisAdmission')],
        ['subjectFreeze', t('axisFreeze')],
        ['productionAcceptance', t('axisAcceptance')],
        ['currentUsability', t('axisUsability')],
      ] as const,
    [t],
  )

  const spatialItems = useMemo<SpatialCanvasItem<DramaAssetCardData>[]>(() => {
    const out: SpatialCanvasItem<DramaAssetCardData>[] = []
    for (const at of assetTables) {
      const pl = (details[at.elementId]?.payload ?? {}) as { assets?: AssetRow[] }
      const allAssets = pl.assets ?? []
      for (const asset of allAssets) {
        const ready = isAssetReady(asset)
        if (filterMode === 'ready' && !ready) continue
        if (filterMode === 'blocked' && ready) continue

        const master = findMasterForAsset(asset, masterBindings)
        const impactedShots = findImpactedShots(asset, shotRows)
        const missingAxes = axisCols
          .filter(([key]) => statusTone(asset.axes[key]) !== 'ok')
          .map(([key, label]) => ({ key, label, value: asset.axes[key] }))

        const masterBlobs = master ? details[master.elementId]?.mediaBlobs : undefined
        const matchedBlob = master?.sha256
          ? masterBlobs?.find((b) => b.blobDigest === master.sha256) ?? masterBlobs?.[0]
          : masterBlobs?.[0]
        const aspectRatio =
          matchedBlob?.aspectRatio ??
          (matchedBlob?.width && matchedBlob?.height ? matchedBlob.width / matchedBlob.height : 0.75)

        const badgeLabel = ready
          ? resolveText(t, 'assetReadyLabel', '就绪', 'Ready', isEn)
          : resolveText(t, 'assetBlockedLabel', '阻塞中', 'Blocked', isEn)

        const impactSuffix =
          impactedShots.length > 0 ? ` · ${impactedShots.length} ${t('impactedShots')}` : ''

        out.push({
          id: dramaAssetItemId(at.elementId, asset.assetRef),
          title: asset.assetRef,
          subtitle: `${asset.role} · v${asset.parsedVersion}${impactSuffix}`,
          aspectRatio,
          ...(master?.sha256 ? { sha256: master.sha256 } : {}),
          ...(matchedBlob?.mimeType ? { mimeType: matchedBlob.mimeType } : master?.sha256 ? { mimeType: 'image/png' } : {}),
          ...(matchedBlob?.dominantTone ? { dominantTone: matchedBlob.dominantTone } : {}),
          badgeTone: ready ? 'ok' : 'warn',
          badgeLabel,
          agentRef: buildAssetAgentRef(at, asset),
          data: {
            assetTable: at,
            asset,
            ready,
            master,
            impactedShots,
            missingAxes,
          },
        })
      }
    }
    return out
  }, [assetTables, axisCols, details, filterMode, isEn, masterBindings, shotRows, t])

  // Keep selection aligned with currently visible items after filter changes
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev
      const allowed = new Set(spatialItems.map((it) => it.id))
      let changed = false
      const next = new Set<string>()
      for (const id of prev) {
        if (allowed.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [spatialItems])

  const blockedItemIds = useMemo(
    () => spatialItems.filter((it) => !it.data.ready).map((it) => it.id),
    [spatialItems],
  )

  const dropTargets = useMemo<SpatialBindDropTarget[]>(() => {
    const selectedImpactedRefs = new Set<string>()
    for (const item of spatialItems) {
      if (selectedIds.size === 0 || selectedIds.has(item.id)) {
        for (const shot of item.data.impactedShots) {
          selectedImpactedRefs.add(shot.shotRef)
        }
      }
    }
    const orderedShots = [...shotRows].sort((a, b) => {
      const aHit = selectedImpactedRefs.has(a.shotRef) ? 0 : 1
      const bHit = selectedImpactedRefs.has(b.shotRef) ? 0 : 1
      if (aHit !== bHit) return aHit - bHit
      return a.order - b.order
    })

    const targets: SpatialBindDropTarget[] = orderedShots
      .slice(0, MAX_SHOT_DROP_TARGETS)
      .map((shot) => ({
        id: `shot:${shot.shotRef}`,
        group: 'shot',
        label: shot.shotRef,
        subtitle: shot.sceneRef,
        acceptRoles: ['reference', 'keyframe'] as const,
      }))

    targets.push({
      id: 'agent:drama-assets',
      group: 'agent',
      label: resolveText(t, 'stageToAgentShort', '@ 注入助手', '@ Stage', isEn),
      subtitle: isEn ? 'Assets & impacted shots' : '资产与受影响镜头',
    })

    return targets
  }, [isEn, selectedIds, shotRows, spatialItems, t])

  const handleCopyAssetRefs = useCallback(
    async (refs: readonly MuweaveAgentRefV1[], mode: 'structured' | 'uri_only' = 'structured') => {
      const res = await copyAgentLinks(refs, {
        mode,
        ...(projectId ? { projectId } : {}),
      })
      if (!res.ok) {
        onNotice?.({
          tone: 'bad',
          text: `${resolveText(t, 'agentLinkBlocked', '脱敏守卫已拦截复制', 'Redaction guard blocked copy', isEn)}: ${res.reason}`,
        })
        return
      }
      if (res.fallbackRequired) {
        setCopyFallbackText(res.text)
        onNotice?.({
          tone: 'info',
          text: resolveText(
            t,
            'agentLinkFallback',
            '剪贴板不可用，请手动复制下方引用',
            'Clipboard unavailable — copy reference below',
            isEn,
          ),
        })
        return
      }
      setCopyFallbackText(null)
      onNotice?.({
        tone: 'ok',
        text: `${resolveText(t, 'agentLinkCopied', '已复制 Agent 链接', 'Copied agent link(s)', isEn)} (${res.includedCount})`,
      })
    },
    [isEn, onNotice, projectId, t],
  )

  const handleStageAssets = useCallback(
    (entries: readonly DramaAssetCardData[]) => {
      if (entries.length === 0) return
      const refs = entries.map((entry) =>
        buildAssetAgentRef(entry.assetTable, entry.asset, {
          ready: entry.ready,
          missingAxes: entry.missingAxes,
          impactedShots: entry.impactedShots,
          includeDiagnosticTitle: true,
        }),
      )
      stageAgentRefsToFloatingAgent(refs, { lang: isEn ? 'en' : 'zh' })
      onNotice?.({
        tone: 'info',
        text: `${resolveText(
          t,
          'assetStagedNotice',
          '已将资产与受影响镜头注入悬浮 Agent',
          'Staged asset(s) & impacted shots to Floating Agent',
          isEn,
        )} (${entries.length})`,
      })
    },
    [isEn, onNotice, t],
  )

  const handleDropBind = useCallback(
    async (
      pickedItems: readonly SpatialCanvasItem<DramaAssetCardData>[],
      target: SpatialBindDropTarget,
      role?: string,
    ) => {
      if (pickedItems.length === 0 || target.group !== 'shot') return
      const shotRef = target.id.startsWith('shot:') ? target.id.slice(5) : target.id
      const shotRow = shotRows.find((r) => r.shotRef === shotRef)
      const bindRole = role === 'keyframe' ? 'keyframe' : 'reference'

      let boundCount = 0
      let firstError: string | null = null
      for (const item of pickedItems) {
        const master = item.data.master
        const payload: Record<string, unknown> = {
          shotRef,
          ...(shotRow?.sceneRef ? { sceneRef: shotRow.sceneRef } : {}),
          ...(episodeRef ? { episodeRef } : {}),
          role: bindRole,
          ...(master?.sha256
            ? { sha256: master.sha256, ...(master.artifactId ? { artifactId: master.artifactId } : {}) }
            : { elementId: master?.elementId ?? item.data.assetTable.elementId }),
        }
        const res = await rpc.call<{ ok: true }>('shot.media.link', payload)
        if (res.ok) {
          boundCount += 1
        } else if (!firstError) {
          firstError = res.error.message
        }
      }

      if (boundCount > 0) {
        await onMediaChanged?.()
        onNotice?.({
          tone: 'ok',
          text: `${resolveText(
            t,
            'assetBindSuccess',
            '已将资产主图绑定至镜头',
            'Bound asset master to shot',
            isEn,
          )} ${shotRef} (${bindRole} · ${boundCount})`,
        })
      } else if (firstError) {
        onNotice?.({ tone: 'bad', text: firstError })
      }
    },
    [episodeRef, isEn, onMediaChanged, onNotice, rpc, shotRows, t],
  )

  if (assetTables.length === 0) {
    return <EmptyState>{coreT('emptyElements')}</EmptyState>
  }

  const copyLinkLabel = resolveText(t, 'copyAgentLink', '复制 Agent 链接', 'Copy link for agents', isEn)
  const copyUriLabel = resolveText(t, 'copyAgentUriOnly', '仅复制 URI', 'URI only', isEn)
  const stageAgentLabel = resolveText(t, 'stageToAgentShort', '@ 注入助手', '@ Stage', isEn)

  const renderSpatialCardOverlay = (item: SpatialCanvasItem<DramaAssetCardData>) => {
    const { asset, ready, impactedShots } = item.data
    return (
      <div
        className="mw-stack"
        data-gap="xs"
        data-drama-spatial-asset={asset.assetRef}
        data-asset-ready={ready ? 'true' : 'false'}
      >
        <div className="mw-spread">
          <span className="mw-dsh-muted">
            {asset.role} · v{asset.parsedVersion}
          </span>
          <span className="mw-row" data-gap="xs" data-drama-asset-axes={asset.assetRef}>
            {axisCols.map(([key, label]) => {
              const raw = asset.axes[key]
              return <ToneDot key={key} tone={statusTone(raw)} title={`${label}: ${raw}`} />
            })}
          </span>
        </div>

        {impactedShots.length > 0 ? (
          <div className="mw-row" data-gap="xs" data-asset-impacts={asset.assetRef}>
            {impactedShots.slice(0, 3).map((shot) => (
              <button
                key={shot.shotRef}
                type="button"
                className="dr-asset-impact-chip mw-dsh-btn"
                data-size="sm"
                data-variant="ghost"
                data-impacted-shot={shot.shotRef}
                onClick={(ev) => {
                  ev.stopPropagation()
                  onInspectShot(shot.shotRef)
                }}
              >
                {shot.shotRef}
              </button>
            ))}
            {impactedShots.length > 3 ? (
              <span className="mw-dsh-muted">+{impactedShots.length - 3}</span>
            ) : null}
          </div>
        ) : null}

        <div className="mw-row" data-gap="xs">
          <button
            type="button"
            className="mw-dsh-btn"
            data-icon="true"
            data-variant="ghost"
            data-size="sm"
            data-asset-copy-link={asset.assetRef}
            aria-label={`${copyLinkLabel} ${asset.assetRef}`}
            title={copyLinkLabel}
            onClick={(ev) => {
              ev.stopPropagation()
              void handleCopyAssetRefs([item.agentRef], 'structured')
            }}
          >
            <Icon name="copy" />
          </button>
          <button
            type="button"
            className="mw-dsh-btn"
            data-icon="true"
            data-variant="ghost"
            data-size="sm"
            data-asset-stage-agent={asset.assetRef}
            aria-label={`${stageAgentLabel} ${asset.assetRef}`}
            title={stageAgentLabel}
            onClick={(ev) => {
              ev.stopPropagation()
              handleStageAssets([item.data])
            }}
          >
            <Icon name="at" />
          </button>
        </div>
      </div>
    )
  }

  const renderSpatialHeroDetail = (
    item: SpatialCanvasItem<DramaAssetCardData>,
    ctx: SpatialHeroDetailContext,
  ) => {
    const { asset, ready, master, impactedShots } = item.data
    return (
      <div className="mw-stack" data-gap="md" data-drama-hero-asset={asset.assetRef}>
        <div className="mw-spread">
          <div className="mw-row" data-gap="xs">
            <span className="mw-chip">{asset.role}</span>
            <span className="mw-chip" data-mono="true">
              v{asset.parsedVersion}
            </span>
            {master?.handle ? (
              <span className="mw-chip" data-mono="true">
                {master.handle}
              </span>
            ) : null}
          </div>
          <StatusTag
            status={ready ? 'ready' : 'blocked'}
            lang={lang}
            label={
              ready
                ? resolveText(t, 'assetReadyLabel', '就绪', 'Ready', isEn)
                : resolveText(t, 'assetBlockedLabel', '阻塞中', 'Blocked', isEn)
            }
          />
        </div>

        {!master?.sha256 ? (
          <p className="mw-dsh-muted">
            {resolveText(t, 'masterPreviewMissing', '尚未关联母版主图', 'No master visual linked yet', isEn)}
          </p>
        ) : null}

        <div className="mw-stack" data-gap="xs" data-hero-asset-axes={asset.assetRef}>
          <span className="mw-eyebrow">
            {resolveText(t, 'fourAxesTitle', '四轴生产就绪度', '4-Axis Production Readiness', isEn)}
          </span>
          <ul className="mw-stack dr-axes" data-gap="xs">
            {axisCols.map(([key, label]) => {
              const raw = asset.axes[key]
              return (
                <li key={key} className="mw-row" data-gap="xs" data-hero-axis={key}>
                  <ToneDot tone={statusTone(raw)} />
                  <span>{`${label}: ${raw}`}</span>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="mw-stack" data-gap="xs" data-hero-impacted-shots={asset.assetRef}>
          <span className="mw-eyebrow">
            {t('impactedShots')} ({impactedShots.length})
          </span>
          {impactedShots.length === 0 ? (
            <p className="mw-dsh-muted">
              {resolveText(t, 'noImpactedShots', '当前未命中受影响分镜', 'No impacted shots matched', isEn)}
            </p>
          ) : (
            <div className="mw-row" data-gap="xs">
              {impactedShots.map((shot) => (
                <button
                  key={shot.shotRef}
                  type="button"
                  className="mw-dsh-btn"
                  data-size="sm"
                  data-variant="quiet"
                  data-hero-impacted-shot={shot.shotRef}
                  onClick={() => {
                    ctx.close()
                    onInspectShot(shot.shotRef)
                  }}
                >
                  {shot.shotRef} · {shot.sceneRef}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mw-row" data-gap="xs">
          <button
            type="button"
            className="mw-dsh-btn"
            data-size="sm"
            data-hero-action="copy-agent-link"
            onClick={() => void ctx.copyAgentLink('structured')}
          >
            <Icon name="copy" />
            <span>{copyLinkLabel}</span>
          </button>
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="ghost"
            data-size="sm"
            data-hero-action="copy-uri-only"
            onClick={() => void ctx.copyAgentLink('uri_only')}
          >
            <Icon name="link" />
            <span>{copyUriLabel}</span>
          </button>
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="ghost"
            data-size="sm"
            data-hero-action="stage-agent"
            onClick={() => ctx.stageToAgent()}
          >
            <Icon name="at" />
            <span>{stageAgentLabel}</span>
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="mw-stack"
      data-gap="lg"
      data-drama-assets-view="true"
      data-assets-view-mode={view}
    >
      <div className="dr-filter-bar mw-spread" data-asset-filter-bar="true">
        <Segmented<AssetFilterMode>
          label={t('assetFilterLabel')}
          value={filterMode}
          options={[
            { value: 'all', label: t('assetFilterAll') },
            { value: 'blocked', label: t('assetFilterBlocked') },
            { value: 'ready', label: t('assetFilterReady') },
          ]}
          onChange={setFilterMode}
        />
        <div data-drama-assets-view-switch="true">{viewSwitch}</div>
      </div>

      {copyFallbackText ? (
        <div
          className="mw-sc-copy-feedback"
          data-copy-kind="fallback"
          data-drama-assets-copy-fallback="true"
          role="dialog"
          aria-label={copyLinkLabel}
        >
          <div className="mw-spread">
            <span>
              {resolveText(
                t,
                'agentLinkFallback',
                '剪贴板不可用，请手动复制下方引用',
                'Clipboard unavailable — copy reference below',
                isEn,
              )}
            </span>
            <IconButton
              icon="close"
              size="sm"
              label={coreT('dismissNotice')}
              onClick={() => setCopyFallbackText(null)}
            />
          </div>
          <textarea
            ref={fallbackTextareaRef}
            className="mw-sc-copy-textarea"
            readOnly
            rows={3}
            value={copyFallbackText}
            aria-label={copyLinkLabel}
            onFocus={(ev) => ev.currentTarget.select()}
          />
        </div>
      ) : null}

      {view === 'infinite' ? (
        <div className="mw-stack" data-gap="sm" data-drama-assets-spatial="true">
          <SpatialCanvas
            items={spatialItems}
            rpc={rpc}
            t={coreT}
            storageKey="muweave.spatial.drama-assets.v1"
            mode={onViewChange ? 'infinite' : fallbackSpatialMode}
            onModeChange={(nextMode) => {
              if (onViewChange) {
                if (nextMode === 'waterfall') onViewChange('cards')
              } else {
                setFallbackSpatialMode(nextMode)
              }
            }}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            focusItemId={focusItemId}
            projectId={projectId}
            dropTargets={dropTargets}
            onDropBind={handleDropBind}
            onStageToAgent={(picked) => handleStageAssets(picked.map((p) => p.data))}
            renderCardOverlay={renderSpatialCardOverlay}
            renderHeroDetail={renderSpatialHeroDetail}
            emptyLabel={t('noAssetsForFilter')}
            extraToolbarActions={
              blockedItemIds.length > 0 ? (
                <button
                  type="button"
                  className="mw-dsh-btn"
                  data-size="sm"
                  data-variant="ghost"
                  data-drama-select-blocked="true"
                  onClick={() => setSelectedIds(new Set(blockedItemIds))}
                >
                  {`${resolveText(t, 'selectBlockedAssets', '选中阻塞项', 'Select Blocked', isEn)} (${blockedItemIds.length})`}
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        assetTables.map((at) => {
          const pl = (details[at.elementId]?.payload ?? {}) as { assets?: AssetRow[] }
          const allAssets = pl.assets ?? []
          const filteredAssets = allAssets.filter((asset) => {
            const ready = isAssetReady(asset)
            if (filterMode === 'ready') return ready
            if (filterMode === 'blocked') return !ready
            return true
          })

          return (
            <section key={at.elementId} className="mw-stack" data-gap="sm">
              <SectionHead
                title={at.title}
                meta={`${filteredAssets.length}/${allAssets.length}${at.subtitle ? ` · ${at.subtitle}` : ''}`}
              />

              {filteredAssets.length === 0 ? (
                <EmptyState>{t('noAssetsForFilter')}</EmptyState>
              ) : view === 'cards' ? (
                <div className="mw-board" data-drama-asset-board="true">
                  {filteredAssets.map((asset) => {
                    const ready = isAssetReady(asset)
                    const master = findMasterForAsset(asset, masterBindings)
                    const impacted = findImpactedShots(asset, shotRows)
                    const missingAxes = axisCols
                      .filter(([key]) => statusTone(asset.axes[key]) !== 'ok')
                      .map(([key, label]) => ({ key, label, value: asset.axes[key] }))
                    const agentRef = buildAssetAgentRef(at, asset)
                    const cardData: DramaAssetCardData = {
                      assetTable: at,
                      asset,
                      ready,
                      master,
                      impactedShots: impacted,
                      missingAxes,
                    }

                    return (
                      <NoteCard
                        key={asset.assetRef}
                        eyebrow={`${asset.role} · v${asset.parsedVersion}`}
                        title={<span className="mw-dsh-code">{asset.assetRef}</span>}
                        data-asset-card={asset.assetRef}
                        data-asset-ready={ready ? 'true' : 'false'}
                      >
                        {master?.sha256 ? (
                          <MediaPreview
                            rpc={rpc}
                            sha256={master.sha256}
                            alt={master.label}
                            pendingLabel={coreT('loading')}
                            emptyLabel={asset.assetRef}
                          />
                        ) : null}

                        <ul className="mw-stack dr-axes" data-gap="xs">
                          {axisCols.map(([key, label]) => {
                            const raw = asset.axes[key]
                            return (
                              <li key={key} className="mw-row" data-gap="xs" title={`${label}: ${raw}`}>
                                <ToneDot tone={statusTone(raw)} />
                                <span>{`${label}: ${raw}`}</span>
                              </li>
                            )
                          })}
                        </ul>

                        {impacted.length > 0 ? (
                          <div className="dr-asset-impacts mw-stack" data-gap="xs" data-asset-impacts={asset.assetRef}>
                            <span className="mw-eyebrow">
                              {t('impactedShots')} ({impacted.length})
                            </span>
                            <div className="mw-row" data-gap="xs">
                              {impacted.map((shot) => (
                                <button
                                  key={shot.shotRef}
                                  type="button"
                                  className="dr-asset-impact-chip mw-dsh-btn"
                                  data-size="sm"
                                  data-variant="ghost"
                                  data-impacted-shot={shot.shotRef}
                                  onClick={() => onInspectShot(shot.shotRef)}
                                >
                                  {shot.shotRef}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        <div className="mw-row" data-gap="xs" data-asset-card-actions={asset.assetRef}>
                          <button
                            type="button"
                            className="mw-dsh-btn"
                            data-size="sm"
                            data-variant="ghost"
                            data-asset-copy-link={asset.assetRef}
                            onClick={() => void handleCopyAssetRefs([agentRef], 'structured')}
                          >
                            <Icon name="copy" />
                            <span>{copyLinkLabel}</span>
                          </button>
                          <button
                            type="button"
                            className="mw-dsh-btn"
                            data-size="sm"
                            data-variant="ghost"
                            data-asset-stage-agent={asset.assetRef}
                            onClick={() => handleStageAssets([cardData])}
                          >
                            <Icon name="at" />
                            <span>{stageAgentLabel}</span>
                          </button>
                        </div>
                      </NoteCard>
                    )
                  })}
                </div>
              ) : (
                <div className="mw-table-wrap">
                  <table className="mw-table">
                    <thead>
                      <tr>
                        <th>{t('colAsset')}</th>
                        <th>{t('colRole')}</th>
                        <th data-num="true">{t('colVersion')}</th>
                        {axisCols.map(([key, label]) => (
                          <th key={key}>{label}</th>
                        ))}
                        <th>{t('impactedShots')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAssets.map((asset) => {
                        const impacted = findImpactedShots(asset, shotRows)
                        return (
                          <tr key={asset.assetRef}>
                            <td className="mw-dsh-code">{asset.assetRef}</td>
                            <td>{asset.role}</td>
                            <td data-num="true">v{asset.parsedVersion}</td>
                            {axisCols.map(([key, label]) => {
                              const raw = asset.axes[key]
                              return (
                                <td key={key}>
                                  <span className="mw-row" data-gap="xs" title={`${label}: ${raw}`}>
                                    <ToneDot tone={statusTone(raw)} />
                                    <span>{`${label}: ${raw}`}</span>
                                  </span>
                                </td>
                              )
                            })}
                            <td>
                              <div className="mw-row" data-gap="xs">
                                {impacted.map((shot) => (
                                  <button
                                    key={shot.shotRef}
                                    type="button"
                                    className="mw-dsh-btn"
                                    data-size="sm"
                                    data-variant="ghost"
                                    data-impacted-shot={shot.shotRef}
                                    onClick={() => onInspectShot(shot.shotRef)}
                                  >
                                    {shot.shotRef}
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )
        })
      )}
    </div>
  )
}
