import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { MuweaveTranslator } from '../i18n'
import { usePrefersReducedMotion } from '../motion'
import { Icon, IconButton } from '../ui'
import { worldRectToScreenRect } from './camera'
import { formatOklchColor, pxToRem, resolveSafeOklchTone } from './density'
import type {
  CameraState,
  SpatialCanvasItem,
  SpatialHeroDetailContext,
  SpatialRect,
} from './types'

export interface HeroOriginProjection {
  rect: SpatialRect
  startRadiusPx: number
}

/**
 * Projects a card's world-space rectangle into an **unclipped viewport screen rect** directly
 * from viewport offsets and camera `(panX, panY, zoom)`. Works even when 60%+ of the card is
 * hidden beneath the topbar/sidebar or currently painted in `<55%` Canvas2D Overview LOD.
 */
export function computeUnclippedHeroRect(
  worldRect: SpatialRect,
  viewportRect: { left: number; top: number },
  camera: CameraState,
): SpatialRect {
  return worldRectToScreenRect(camera, worldRect, viewportRect)
}

export interface HeroZoomPortalProps<T = unknown> {
  item: SpatialCanvasItem<T> | null
  origin: HeroOriginProjection | null
  /** Optional portal mount host (defaults to nearest `.mw-dsh-root`, falling back to `document.body`). */
  portalHost?: Element | null
  mediaUrl?: string
  t: MuweaveTranslator
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onCopyAgentLink: (item: SpatialCanvasItem<T>, mode?: 'structured' | 'uri_only') => Promise<void>
  onStageToAgent: (item: SpatialCanvasItem<T>) => void
  renderHeroDetail?: (item: SpatialCanvasItem<T>, ctx: SpatialHeroDetailContext) => ReactNode
  restoreFocusTo?: HTMLElement | null
}

type HeroPhase = 'opening' | 'open' | 'closing'

/**
 * Top-level Portal FLIP Hero Zoom stage mounted inside `.mw-dsh-root`.
 * Escapes every `overflow: hidden`, topbar, and sidebar clipping ancestor; supports `←/→`
 * sibling navigation, `Esc`/backdrop dismiss with focus restoration, and instant snap under
 * `prefers-reduced-motion: reduce`.
 */
export function HeroZoomPortal<T = unknown>({
  item,
  origin,
  portalHost,
  mediaUrl,
  t,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onCopyAgentLink,
  onStageToAgent,
  renderHeroDetail,
  restoreFocusTo,
}: HeroZoomPortalProps<T>) {
  const reducedMotion = usePrefersReducedMotion()
  const [phase, setPhase] = useState<HeroPhase>(reducedMotion ? 'open' : 'opening')
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const closingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const previousActiveRef = useRef<Element | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const triggerClose = useCallback(() => {
    if (reducedMotion) {
      onCloseRef.current()
      return
    }
    setPhase('closing')
    if (closingTimerRef.current !== undefined) clearTimeout(closingTimerRef.current)
    closingTimerRef.current = setTimeout(() => {
      closingTimerRef.current = undefined
      onCloseRef.current()
    }, 200)
  }, [reducedMotion])

  useEffect(() => {
    if (!item) return undefined
    previousActiveRef.current = restoreFocusTo ?? (typeof document !== 'undefined' ? document.activeElement : null)
    if (reducedMotion) {
      setPhase('open')
    } else {
      setPhase('opening')
      const raf =
        typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame(() => setPhase('open'))
          : setTimeout(() => setPhase('open'), 0)
      return () => {
        if (typeof cancelAnimationFrame === 'function' && typeof raf === 'number') cancelAnimationFrame(raf)
      }
    }
    return undefined
  }, [item?.id, reducedMotion, restoreFocusTo])

  useEffect(() => {
    if (!item) return undefined
    const focusRaf =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => closeBtnRef.current?.focus())
        : undefined
    return () => {
      if (typeof cancelAnimationFrame === 'function' && focusRaf !== undefined) cancelAnimationFrame(focusRaf)
      if (closingTimerRef.current !== undefined) {
        clearTimeout(closingTimerRef.current)
        closingTimerRef.current = undefined
      }
      const target = restoreFocusTo ?? previousActiveRef.current
      if (target instanceof HTMLElement && target.isConnected) {
        target.focus()
      }
    }
  }, [Boolean(item), restoreFocusTo])

  useEffect(() => {
    if (!item) return undefined
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        triggerClose()
      } else if (ev.key === 'ArrowLeft' && hasPrev) {
        ev.preventDefault()
        onPrev()
      } else if (ev.key === 'ArrowRight' && hasNext) {
        ev.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [hasNext, hasPrev, item, onNext, onPrev, triggerClose])

  if (!item) return null

  const isEn = t('langCode') === 'en'
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800
  const rect = origin?.rect ?? {
    x: vw * 0.25,
    y: vh * 0.15,
    width: Math.min(360, vw * 0.5),
    height: Math.min(480, vh * 0.65),
  }
  const startRadiusPx = origin?.startRadiusPx ?? 12

  // Compute FLIP delta from destination centered stage back to unclipped origin rect
  const stageW = Math.min(vw * 0.88, 960)
  const stageH = Math.min(vh * 0.84, 720)
  const destCx = vw / 2
  const destCy = vh / 2
  const origCx = rect.x + rect.width / 2
  const origCy = rect.y + rect.height / 2
  const sx = Math.max(0.15, Math.min(1.5, rect.width / Math.max(1, stageW)))
  const sy = Math.max(0.15, Math.min(1.5, rect.height / Math.max(1, stageH)))
  const tx = origCx - destCx
  const ty = origCy - destCy

  const tone = resolveSafeOklchTone(item.dominantTone, item.id)

  const detailCtx: SpatialHeroDetailContext = {
    close: triggerClose,
    onPrev: hasPrev ? onPrev : undefined,
    onNext: hasNext ? onNext : undefined,
    mediaUrl,
    copyAgentLink: (mode) => onCopyAgentLink(item, mode),
    stageToAgent: () => onStageToAgent(item),
  }

  const content = (
    <div
      className="mw-hero-portal"
      data-muweave-hero-zoom="true"
      data-hero-phase={phase}
      data-reduced-motion={reducedMotion ? 'true' : undefined}
      role="presentation"
    >
      <div
        className="mw-hero-backdrop"
        data-hero-backdrop="true"
        role="presentation"
        onClick={triggerClose}
      />
      <div
        className="mw-hero-stage"
        role="dialog"
        aria-modal="true"
        aria-label={item.title}
        data-hero-item-id={item.id}
        data-hero-origin-x={Math.round(rect.x)}
        data-hero-origin-y={Math.round(rect.y)}
        data-hero-start-radius={Math.round(startRadiusPx)}
        style={{
          '--mw-hero-x': pxToRem(rect.x),
          '--mw-hero-y': pxToRem(rect.y),
          '--mw-hero-w': pxToRem(rect.width),
          '--mw-hero-h': pxToRem(rect.height),
          '--mw-hero-r': pxToRem(phase === 'open' ? 16 : startRadiusPx),
          '--mw-hero-tx': pxToRem(phase === 'open' ? 0 : tx),
          '--mw-hero-ty': pxToRem(phase === 'open' ? 0 : ty),
          '--mw-hero-sx': String(phase === 'open' ? 1 : sx),
          '--mw-hero-sy': String(phase === 'open' ? 1 : sy),
          '--mw-sc-tone-l': String(tone.l),
          '--mw-sc-tone-c': String(tone.c),
          '--mw-sc-tone-h': String(tone.h),
        } as CSSProperties}
      >
        <div className="mw-hero-header">
          <div className="mw-hero-title-wrap">
            <h2 className="mw-hero-title">{item.title}</h2>
            {item.subtitle ? <p className="mw-dsh-muted">{item.subtitle}</p> : null}
          </div>
          <div className="mw-row" data-gap="xs">
            <IconButton
              icon="back"
              size="sm"
              label={isEn ? 'Previous item (←)' : '上一项 (←)'}
              disabled={!hasPrev}
              onClick={onPrev}
              data-hero-nav="prev"
            />
            <IconButton
              icon="handoff"
              size="sm"
              label={isEn ? 'Next item (→)' : '下一项 (→)'}
              disabled={!hasNext}
              onClick={onNext}
              data-hero-nav="next"
            />
            <button
              ref={closeBtnRef}
              type="button"
              className="mw-dsh-btn"
              data-icon="true"
              data-variant="ghost"
              data-size="sm"
              data-hero-close="true"
              aria-label={isEn ? 'Close hero detail (Esc)' : '关闭大图检视 (Esc)'}
              onClick={triggerClose}
            >
              <Icon name="close" />
            </button>
          </div>
        </div>

        <div className="mw-hero-body">
          <div className="mw-hero-media-pane" data-has-media={mediaUrl ? 'true' : 'false'}>
            {mediaUrl ? (
              <img className="mw-hero-img" src={mediaUrl} alt={item.title} />
            ) : (
              <div className="mw-hero-placeholder" aria-label={formatOklchColor(tone)}>
                <Icon name="image" />
                <span>{item.title}</span>
              </div>
            )}
          </div>
          <div className="mw-hero-detail-pane">
            {renderHeroDetail ? (
              renderHeroDetail(item, detailCtx)
            ) : (
              <div className="mw-stack" data-gap="sm">
                <p className="mw-dsh-muted">{item.agentRef.sourceRef}</p>
                <div className="mw-row" data-gap="xs">
                  <button
                    type="button"
                    className="mw-dsh-btn"
                    data-size="sm"
                    data-hero-action="copy-agent-link"
                    onClick={() => void onCopyAgentLink(item, 'structured')}
                  >
                    <Icon name="copy" />
                    <span>{isEn ? 'Copy link for agents' : '复制 Agent 链接'}</span>
                  </button>
                  <button
                    type="button"
                    className="mw-dsh-btn"
                    data-variant="ghost"
                    data-size="sm"
                    data-hero-action="copy-uri-only"
                    onClick={() => void onCopyAgentLink(item, 'uri_only')}
                  >
                    <Icon name="link" />
                    <span>{isEn ? 'URI only' : '仅复制 URI'}</span>
                  </button>
                  <button
                    type="button"
                    className="mw-dsh-btn"
                    data-variant="ghost"
                    data-size="sm"
                    data-hero-action="stage-agent"
                    onClick={() => onStageToAgent(item)}
                  >
                    <Icon name="at" />
                    <span>{t('insertRefChip')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  const mountNode =
    portalHost ??
    (typeof document !== 'undefined'
      ? document.querySelector('.mw-dsh-root') ?? document.body
      : null)

  return mountNode ? createPortal(content, mountNode) : content
}
