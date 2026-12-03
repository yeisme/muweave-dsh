import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { parseAgentRefUris } from '@yeisme/muweave-bundle/consumer'
import type { TheaterRoomGroup } from '../protocol'
import { inferTheaterRoomGroup } from './theater/module-manager'
import {
  AgentControlDrawer,
  NeedsYouPill,
  type AgentControlDrawerProps,
  type InboxCountsSummary,
  type InboxItemView,
  type InboxLabelFilter,
  type NeedsYouPillProps,
} from './agent-control'
import {
  FloatingAgentOverlay,
  clearFloatingAgentStaged,
  getFloatingAgentSnapshot,
  publishBackgroundWorkerCount,
  publishKnownElementsForTriggers,
  registerMuweavePanelId,
  removeStagedItemFromFloatingAgent,
  setFloatingAgentMode,
  setFloatingAgentTargetBot,
  stageItemToFloatingAgent,
  stageItemsToFloatingAgent,
  type FloatingAgentMode,
  type StageItemsResult,
} from './floating-agent'
import {
  MUWEAVE_DICTIONARIES,
  MUWEAVE_LOCALE_NS,
  createFallbackTranslator,
  type MuweaveDictKey,
  type MuweaveTranslator,
} from './i18n'
import { ProgressStrip } from './progress-strip'
import { createMuweaveRpcClient, getSharedMuweaveRpcClient, type MuweaveRpcClient } from './rpc-client'
import { AGENT_CONTROL_CSS_CHUNK } from './styles/agent-control.css'
import { DEFAULT_STYLE_CHUNKS, mountMuweaveStyleChunks, type MuweaveStyleChunk } from './styles/mount'
import {
  CREATOR_CHINESE_SKILLS,
  createMuweaveElementAtSource,
  createMuweaveMemoryAtSource,
  createMuweaveSlashSource,
  type DshInputTriggerSourceLike,
  type MuweaveMemoryAtHooks,
} from './triggers'
import { appendSessionLog, elementIdFromRef } from './session-log'
import { MuweaveSurfaceProvider, decodeFocusToken, encodeFocusToken, stageRefsForSurface, useConversationFocus, type DecodedFocusToken, type MuweaveSurface, type MuweaveViewId } from './surface'
import { consumePendingConversationRoute, navigateConversationView, registerConversationOpenView } from './view-router'
import { registerOnce } from './register-once'
import {
  THEATER_COMPANION_ID,
  THEATER_PANEL_ID,
  consumePendingFocusRef,
  getPendingFocusRef,
  getTheaterRooms,
  joinTheaterSeat,
  publishPendingFocusRef,
  registerTheaterRoom,
  roomIdForDomain,
  setActiveTheaterRoom,
  usePendingFocusRef,
  type TheaterPendingFocusRef,
} from './theater/registry'
import { TheaterCompanion, TheaterHeaderAction, TheaterPage, useTheaterRooms } from './theater/TheaterPage'
import { WorkspaceShell, type CreatorPaneSpec, type CreatorStageTabSpec, type StageSplitMode } from './workspace-shell'
export { publishMuweaveDataChanged, subscribeMuweaveDataChanged, type MuweaveDataChangedDetail } from './data-events'

export type DshDisposer = () => void | Promise<void>

/** Sidebar order of the single 「做剧剧场」 entry (the old first plugin page's slot). */
export const THEATER_ORDER = 41

export type DshOptionalService = { registerSource?: (src: DshInputTriggerSourceLike) => DshDisposer } | undefined

export interface DshClientContextLike {
  effect(execute: () => void | DshDisposer, label?: string): void
  on?(event: string, listener: (...args: unknown[]) => void): DshDisposer
  inject?(deps: readonly string[], callback: (subCtx: DshClientContextLike) => void): void
  get?(name: string): DshOptionalService
  slots: {
    inject(key: string, callback: () => void | DshDisposer): void | DshDisposer
    register(options: Record<string, unknown>, component: ComponentType<any>): DshDisposer
  }
  locale: {
    register(ns: string, dicts: { zh: Record<string, string>; en: Record<string, string> }): DshDisposer
    bind(ns: string): (key: string) => string
    getLocale?: () => { active: string }
  }
  sidebarRight?: {
    openTab?(kind: string): void
  }
  sidebarRightTabs?: {
    register(definition: {
      id: string
      kind: string
      title: () => string
      guide?: ReadonlyArray<{
        id: string
        order: number
        title: () => string
        description?: () => string
        icon?: ComponentType<{ size?: number }>
      }>
    }): DshDisposer
  }
  layout?: {
    selectPanel(panelId: string | null): void
    panelInfo?: { getSnapshot(): { activePanelId: string | null } }
  }
  inputTriggers?: {
    registerSource(src: DshInputTriggerSourceLike): DshDisposer
  }
  sessions?: {
    list?: {
      getSnapshot(): {
        byId: Record<
          string,
          {
            id?: string
            cwd?: string
            retainedBy?: { mainView?: number }
            blank?: boolean
            projectionValues?: { agentPreset?: string }
          }
        >
      }
    }
  }
  workspaces?: {
    list?: {
      getSnapshot(): {
        items?: ReadonlyArray<{ workspaceId: string }>
      }
    }
  }
  uiWorkspace?: {
    openSession?(sessionId: string): void
    startSession?(workspaceId: string | undefined, options?: { agentPreset?: string; prompt?: string }): Promise<unknown> | unknown
  }
  uiConversation?: {
    userText?: {
      register(rule: {
        id: string
        match: RegExp
        render: (match: RegExpMatchArray) => ReactNode
      }): DshDisposer
    }
  }
}

/** A second room registered by the same plugin (the workbench plugin adds 成稿 next to 总览). */
export interface ExtraTheaterRoomSpec {
  panelId: string
  order: number
  group?: TheaterRoomGroup
  title: () => string
  roomTitle?: () => string
  domains?: readonly string[]
  icon: ComponentType<{ size?: number; active?: boolean }>
  MainComponent: ComponentType<{ rpc: MuweaveRpcClient; t: (key: string) => string; coreT: MuweaveTranslator }>
  /** Defaults to the plugin's own companion. */
  CompanionComponent?: ComponentType<{ rpc: MuweaveRpcClient; t: (key: string) => string; coreT: MuweaveTranslator }>
}

export interface RegisterCreatorPluginOptions {
  pluginNamespace: string
  dictionaries: { zh: Record<string, string>; en: Record<string, string> }
  pane: CreatorPaneSpec
  group?: TheaterRoomGroup
  MainComponent: ComponentType<{ rpc: MuweaveRpcClient; t: (key: string) => string; coreT: MuweaveTranslator }>
  CompanionComponent: ComponentType<{ rpc: MuweaveRpcClient; t: (key: string) => string; coreT: MuweaveTranslator }>
  rpc?: MuweaveRpcClient
  /** Optional conversation.view header tab registration. */
  sessionView?: {
    id: string
    order: number
    label: () => string
    mode: 'main'
  }
  /** Additional theater rooms owned by this plugin; each is registered and removed with it. */
  extraRooms?: readonly ExtraTheaterRoomSpec[]
  styleChunks?: readonly MuweaveStyleChunk[]
}

/** Handles a plugin ctx can only reach inside `ctx.inject(...)` sub-fibers. */
interface OptionalHandles {
  layout?: DshClientContextLike['layout']
  sidebarRight?: DshClientContextLike['sidebarRight']
  sessions?: DshClientContextLike['sessions']
  workspaces?: DshClientContextLike['workspaces']
  uiWorkspace?: DshClientContextLike['uiWorkspace']
}

function resolveCreatorSessionId(handles: OptionalHandles): string | undefined {
  const byId = handles.sessions?.list?.getSnapshot().byId ?? {}
  for (const [sid, row] of Object.entries(byId)) {
    if ((row.retainedBy?.mainView ?? 0) > 0 && row.projectionValues?.agentPreset === 'muweave-creator') return sid
  }
  for (const [sid, row] of Object.entries(byId)) {
    if (row.projectionValues?.agentPreset === 'muweave-creator') return sid
  }
  return undefined
}

function sessionIdFromStartResult(res: unknown): string | undefined {
  if (typeof res === 'string') return res
  if (res && typeof res === 'object') {
    const r = res as { sessionId?: unknown; id?: unknown }
    if (typeof r.sessionId === 'string') return r.sessionId
    if (typeof r.id === 'string') return r.id
  }
  return undefined
}

/** Open the theater, optionally at the room owning the element behind a trigger or agent ref. */
export function openTheater(
  layout: DshClientContextLike['layout'],
  target?: { roomId?: string; ref?: string; elementId?: string; subRef?: string },
): void {
  let roomId = target?.roomId
  let elementId = target?.elementId
  let subRef = target?.subRef

  if (target?.ref) {
    const parsed = parseAgentRefUris(target.ref)[0]
    if (parsed) {
      elementId = elementId ?? parsed.elementId
      subRef = subRef ?? parsed.artifactId ?? parsed.assetRef ?? parsed.shotRef ?? parsed.handle
    } else if (!elementId) {
      elementId = elementIdFromRef(target.ref)
    }
  }

  if (!roomId && elementId) {
    const el = getFloatingAgentSnapshot().knownElements.find((e) => e.elementId === elementId)
    roomId = roomIdForDomain(el?.domain)
  }

  if (elementId) {
    publishPendingFocusRef({
      ...(roomId ? { roomId } : {}),
      elementId,
      ...(subRef ? { subRef } : {}),
      ...(target?.ref ? { rawRef: target.ref } : {}),
    })
  }

  if (roomId) setActiveTheaterRoom(roomId)
  layout?.selectPanel(THEATER_PANEL_ID)
}

/**
 * Universal registration helper for all 5 MuWeave DSH plugins:
 * 1. Registers the plugin dictionary, shared core styles and the plugin's theater room;
 * 2. Joins the shared seats. Exactly one live plugin holds each seat at a time and hands it on
 *    when unloaded: the single 「做剧剧场」 global page (`sidebar.panellist` + `main`, never
 *    selected at startup), its one right-sidebar tab, the session header action, the core
 *    dictionary, the `shell.overlay` floating agent, and the `@` / `/` input triggers.
 */
export function registerMuweaveCreatorPlugin(
  ctx: DshClientContextLike,
  options: RegisterCreatorPluginOptions,
): void {
  const rpc = options.rpc ?? getSharedMuweaveRpcClient()
  const pane = options.pane

  const pluginTRef = { current: ctx.locale.bind(options.pluginNamespace) }
  const coreT = ((key: MuweaveDictKey) => {
    const bound = ctx.locale.bind(MUWEAVE_LOCALE_NS)
    return bound(key) || createFallbackTranslator('zh')(key)
  }) as MuweaveTranslator

  ctx.effect(() => ctx.locale.register(options.pluginNamespace, options.dictionaries), `${pane.pluginId}: dict`)
  ctx.effect(
    () => mountMuweaveStyleChunks([...DEFAULT_STYLE_CHUNKS, AGENT_CONTROL_CSS_CHUNK, ...(options.styleChunks ?? [])]),
    `${pane.pluginId}: core styles`,
  )

  if (ctx.on) {
    const on = ctx.on.bind(ctx)
    ctx.effect(
      () =>
        on('locale/change', () => {
          pluginTRef.current = ctx.locale.bind(options.pluginNamespace)
        }),
      `${pane.pluginId}: locale/change`,
    )
  }

  // Optional service handles populated strictly inside `ctx.inject(...)` sub-fibers so Cordis
  // Context proxies never throw `cannot get property "..." without inject`.
  const optHandles: OptionalHandles = {}
  if (typeof ctx.inject === 'function') {
    ctx.inject(['layout'], (sub) => {
      optHandles.layout = sub.layout
    })
    ctx.inject(['sidebarRight'], (sub) => {
      optHandles.sidebarRight = sub.sidebarRight
    })
    ctx.inject(['sessions', 'workspaces', 'uiWorkspace'], (sub) => {
      optHandles.sessions = sub.sessions
      optHandles.workspaces = sub.workspaces
      optHandles.uiWorkspace = sub.uiWorkspace
    })
  } else {
    // Plain-object unit test mock fallback
    optHandles.layout = ctx.layout
    optHandles.sidebarRight = ctx.sidebarRight
    optHandles.sessions = ctx.sessions
    optHandles.workspaces = ctx.workspaces
    optHandles.uiWorkspace = ctx.uiWorkspace
  }

  // Prime trigger cache with current .muweave/ elements in background
  ctx.effect(() => {
    let cancelled = false
    void rpc
      .call<{ elements: Array<any> }>('bundle.elements.list', {})
      .then((res) => {
        if (!cancelled && res.ok && Array.isArray(res.data.elements)) {
          publishKnownElementsForTriggers(res.data.elements)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, `${pane.pluginId}: prime element cache`)

  const MainBound = () => {
    const surface: MuweaveSurface = {
      kind: 'theater',
      roomId: pane.panelId,
      navigate: (target) => openTheater(optHandles.layout, { roomId: target.view, ref: target.focus }),
      stageRefs: (refs, stageOptions) => stageRefsForSurface(surface, refs, stageOptions),
    }
    return <MuweaveSurfaceProvider value={surface}><options.MainComponent rpc={rpc} t={(k) => pluginTRef.current(k)} coreT={coreT} /></MuweaveSurfaceProvider>
  }
  const CompanionBound = () => (
    <options.CompanionComponent rpc={rpc} t={(k) => pluginTRef.current(k)} coreT={coreT} />
  )

  ctx.effect(
    () =>
      registerTheaterRoom({
        id: pane.panelId,
        order: pane.order,
        group: options.group ?? inferTheaterRoomGroup(pane.panelId),
        title: pane.roomTitle ?? pane.title,
        description: pane.title,
        icon: pane.icon,
        domains: pane.domains ?? [],
        Main: MainBound,
        Companion: CompanionBound,
      }),
    `${pane.pluginId}: theater room`,
  )

  for (const extra of options.extraRooms ?? []) {
    const ExtraMain = () => {
      const surface: MuweaveSurface = {
        kind: 'theater',
        roomId: extra.panelId,
        navigate: (target) => openTheater(optHandles.layout, { roomId: target.view, ref: target.focus }),
        stageRefs: (refs, stageOptions) => stageRefsForSurface(surface, refs, stageOptions),
      }
      return <MuweaveSurfaceProvider value={surface}><extra.MainComponent rpc={rpc} t={(k) => pluginTRef.current(k)} coreT={coreT} /></MuweaveSurfaceProvider>
    }
    const ExtraCompanion = extra.CompanionComponent ?? options.CompanionComponent
    const ExtraCompanionBound = () => <ExtraCompanion rpc={rpc} t={(k) => pluginTRef.current(k)} coreT={coreT} />
    ctx.effect(
      () =>
        registerTheaterRoom({
          id: extra.panelId,
          order: extra.order,
          group: extra.group ?? inferTheaterRoomGroup(extra.panelId),
          title: extra.roomTitle ?? extra.title,
          description: extra.title,
          icon: extra.icon,
          domains: extra.domains ?? [],
          Main: ExtraMain,
          Companion: ExtraCompanionBound,
        }),
      `${pane.pluginId}: theater room ${extra.panelId}`,
    )
  }

  const openCompanionWithRetry = (attempt = 0) => {
    setTimeout(() => {
      try {
        optHandles.sidebarRight?.openTab?.(THEATER_COMPANION_ID)
      } catch {
        if (attempt < 6) openCompanionWithRetry(attempt + 1)
      }
    }, 120)
  }

  const jumpToNativeSession = (sid: string | undefined, composedText: string | undefined) => {
    const handed = getFloatingAgentSnapshot().staged
    const logHandoff = (sessionId: string | undefined) => {
      for (const item of handed) {
        const itemKind: 'element' | 'template' | 'skill' =
          item.kind === 'memory' || item.kind === 'learning' ? 'element' : item.kind
        appendSessionLog(sessionId, { kind: 'handoff', ref: item.ref, label: item.label, itemKind })
      }
    }
    if (sid && optHandles.uiWorkspace?.openSession) {
      logHandoff(sid)
      optHandles.uiWorkspace.openSession(sid)
      openCompanionWithRetry()
    } else if (optHandles.uiWorkspace?.startSession) {
      const wsId = optHandles.workspaces?.list?.getSnapshot().items?.[0]?.workspaceId
      void Promise.resolve(
        optHandles.uiWorkspace.startSession(wsId, {
          agentPreset: 'muweave-creator',
          ...(composedText ? { prompt: composedText } : {}),
        }),
      )
        .then((res) => {
          logHandoff(sessionIdFromStartResult(res))
          openCompanionWithRetry()
        })
        .catch(() => {
          optHandles.layout?.selectPanel(null)
        })
    } else {
      optHandles.layout?.selectPanel(null)
    }
  }

  const OverlayWrapper = (overlayProps: {
    usePanelInfo?: <R>(sel: (info: { activePanelId: string | null }) => R) => R
  }) => {
    const wsId = optHandles.workspaces?.list?.getSnapshot().items?.[0]?.workspaceId
    return (
      <FloatingAgentOverlay
        t={coreT}
        rpc={rpc}
        workspaceId={wsId}
        usePanelInfo={overlayProps.usePanelInfo}
        activePanelIdFallback={optHandles.layout?.panelInfo?.getSnapshot().activePanelId ?? null}
        resolveCurrentSessionId={() => resolveCreatorSessionId(optHandles)}
        onJumpToNativeSession={jumpToNativeSession}
        onBindBotSession={async () =>
          sessionIdFromStartResult(await Promise.resolve(optHandles.uiWorkspace?.startSession?.(wsId, { agentPreset: 'muweave-creator' })).catch(() => undefined)) ||
          resolveCreatorSessionId(optHandles)
        }
      />
    )
  }

  const TheaterMain = () => {
    const surface: MuweaveSurface = {
      kind: 'theater',
      roomId: getTheaterRooms()[0]?.id ?? pane.panelId,
      navigate: (target) => openTheater(optHandles.layout, { roomId: target.view, ref: target.focus }),
      stageRefs: (refs, stageOptions) => stageRefsForSurface(surface, refs, stageOptions),
    }
    return <MuweaveSurfaceProvider value={surface}><TheaterPage t={coreT} onBackToChat={() => optHandles.layout?.selectPanel(null)} /></MuweaveSurfaceProvider>
  }
  const TheaterCompanionBound = () => <TheaterCompanion t={coreT} />
  const TheaterEntryIcon = (props: { size?: number; active?: boolean }) => {
    const rooms = useTheaterRooms()
    const First = rooms[0]?.icon ?? pane.icon
    return <First {...props} />
  }
  const SessionHeaderAction = () => (
    <TheaterHeaderAction t={coreT} onOpen={() => openTheater(optHandles.layout)} />
  )

  const register = (options_: Record<string, unknown>, component: ComponentType<any>) => () =>
    ctx.slots.register(options_, component)

  // The theater seat: one sidebar entry, one main page, one right tab, one header action.
  ctx.effect(
    () =>
      joinTheaterSeat('theater', () => {
        const disposers: Array<DshDisposer | void> = []
        try {
          disposers.push(ctx.locale.register(MUWEAVE_LOCALE_NS, MUWEAVE_DICTIONARIES))
          disposers.push(registerMuweavePanelId(THEATER_PANEL_ID))
          disposers.push(
            ctx.slots.inject(
              'shell.overlay',
              register({ name: 'shell.overlay', id: 'muweave.floating-agent', locale: MUWEAVE_LOCALE_NS }, OverlayWrapper),
            ),
          )
          disposers.push(
            ctx.slots.inject('main', register({ name: 'main', key: THEATER_PANEL_ID, locale: MUWEAVE_LOCALE_NS }, TheaterMain)),
          )
          disposers.push(
            ctx.slots.inject(
              'sidebar.panellist',
              register(
                {
                  name: 'sidebar.panellist',
                  id: THEATER_PANEL_ID,
                  order: THEATER_ORDER,
                  label: () => coreT('theaterTitle'),
                  locale: MUWEAVE_LOCALE_NS,
                },
                TheaterEntryIcon,
              ),
            ),
          )
          if (ctx.sidebarRightTabs) {
            disposers.push(
              ctx.sidebarRightTabs.register({
                id: THEATER_COMPANION_ID,
                kind: THEATER_COMPANION_ID,
                title: () => coreT('theaterCompanionTitle'),
                guide: [
                  {
                    id: `${THEATER_COMPANION_ID}.guide`,
                    order: THEATER_ORDER,
                    title: () => coreT('theaterTitle'),
                    icon: TheaterEntryIcon,
                  },
                ],
              }),
            )
          }
          disposers.push(
            ctx.slots.inject(
              'sidebar.right.pane.tab',
              register({ name: 'sidebar.right.pane.tab', key: THEATER_COMPANION_ID, locale: MUWEAVE_LOCALE_NS }, TheaterCompanionBound),
            ),
          )
          try {
            disposers.push(
              ctx.slots.inject(
                'conversation.session.header.actions',
                register(
                  {
                    name: 'conversation.session.header.actions',
                    id: 'muweave.theater',
                    order: 60,
                    locale: MUWEAVE_LOCALE_NS,
                  },
                  SessionHeaderAction,
                ),
              ),
            )
          } catch {
            // Older hosts without the header action seat keep the sidebar entry only.
          }
        } catch (err) {
          for (const d of disposers.reverse()) void d?.()
          throw err
        }
        return () => {
          for (const d of disposers.reverse()) void d?.()
        }
      }),
    `${pane.pluginId}: theater seat`,
  )

  if (options.sessionView) {
    const view = options.sessionView
    const SessionViewBound = (props: {
      muweaveSessionId?: string
      sessionId?: string
      viewRequest?: { view: string; focus: string } | null
      openView?: (view: string, focus: string) => void
      completeViewRequest?: () => void
      inputActions?: { captureInsertion(): unknown; insertText(text: string, span: unknown): boolean; submit?(): void }
    }) => {
      const sessionId = props.muweaveSessionId ?? props.sessionId ?? ''
      const viewId = view.id as MuweaveViewId
      const [resolvedFocus, setResolvedFocus] = useState<DecodedFocusToken | null>(null)
      const clearResolvedFocus = useCallback(() => setResolvedFocus(null), [])
      useConversationFocus(props, viewId, (decoded) => {
        if (decoded) setResolvedFocus(decoded)
      })
      const surface: MuweaveSurface = {
        kind: 'conversation',
        sessionId,
        viewId,
        navigate: (target) => {
          const focus = target.focus ?? encodeFocusToken({ segment: target.segment })
          if (props.openView) props.openView(target.view, focus)
          else if (navigateConversationView(sessionId, { ...target, focus })) return
          else openTheater(optHandles.layout, { roomId: target.view, ref: target.focus })
        },
        stageRefs: (refs, stageOptions) => stageRefsForSurface(surface, refs, stageOptions),
        request: props.viewRequest ?? null,
        completeRequest: props.completeViewRequest ?? (() => undefined),
        inputActions: props.inputActions,
        resolvedFocus,
        clearResolvedFocus,
      }
      useEffect(() => props.openView ? registerConversationOpenView(sessionId, props.openView) : undefined, [sessionId, props.openView])
      useEffect(() => {
        const pending = consumePendingConversationRoute(sessionId, viewId)
        if (pending?.focus) {
          const decoded = decodeFocusToken(pending.focus)
          if (decoded) setResolvedFocus(decoded)
        }
      }, [sessionId, viewId])
      return <div className="mw-session-studio-view" data-muweave-session-studio={view.id}><MuweaveSurfaceProvider value={surface}><options.MainComponent rpc={rpc} t={(k) => pluginTRef.current(k)} coreT={coreT} /></MuweaveSurfaceProvider></div>
    }
    ctx.effect(
      () =>
        ctx.slots.inject('conversation.view', () =>
          ctx.slots.register(
            {
              name: 'conversation.view',
              id: view.id,
              order: view.order,
              locale: options.pluginNamespace,
              label: view.label,
              inject: (sessionId: string) => ({ muweaveSessionId: sessionId }),
            },
            SessionViewBound,
          ),
        ),
      `${pane.pluginId}: conversation.view`,
    )
  }

  // The trigger seat: `@` elements and `/` skills, registered once across all plugins.
  const claimTriggers = (svc: { registerSource(src: DshInputTriggerSourceLike): DshDisposer }) => () => {
    const dAt = svc.registerSource(
      createMuweaveElementAtSource({
        onOpenElement: (ref) => openTheater(optHandles.layout, { ref }),
        onPicked: (sessionId, pick) =>
          appendSessionLog(sessionId, { kind: 'mentioned', ref: pick.ref, label: pick.label, itemKind: 'element' }),
      }),
    )
    const dSlash = svc.registerSource(createMuweaveSlashSource())
    return () => {
      void dAt?.()
      void dSlash?.()
    }
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['inputTriggers'], (sub) => {
      const triggerSvc = sub.inputTriggers
      if (!triggerSvc?.registerSource) return
      sub.effect(() => joinTheaterSeat('triggers', claimTriggers(triggerSvc)), 'muweave: triggers')
    })
  } else if (ctx.inputTriggers?.registerSource) {
    const triggerSvc = ctx.inputTriggers
    ctx.effect(() => joinTheaterSeat('triggers', claimTriggers(triggerSvc)), `${pane.pluginId}: triggers`)
  }

  // Optional feature-detected user-text rule turning `[MuWeaveRef ...]` into clickable focus pills.
  const registerUserTextRule = (userText: { register(rule: { id: string; match: RegExp; render: (match: RegExpMatchArray) => ReactNode }): DshDisposer }) =>
    registerOnce('muweave.usertext.refs', () => {
      try {
        return userText.register({
          id: 'muweave.ref.capsule',
          match: /\[MuWeaveRef\b[^\]]*?\buri=(muweave:\/\/element\/[^\s\]]+)[^\]]*\]/g,
          render: (match) => {
            const uri = match[1] ?? ''
            const parsed = parseAgentRefUris(uri)[0]
            const isDramaOwner = /\bowner=(?:auctra|scaena)\b/.test(match[0]) || Boolean(parsed?.shotRef || parsed?.sceneRef)
            const targetView: MuweaveViewId = isDramaOwner ? 'muweave-drama' : 'muweave-canvas'
            const sid = resolveCreatorSessionId(optHandles)
            return (
              <button
                type="button"
                className="mw-chip mw-chip-focus"
                data-muweave-usertext-ref={uri}
                onClick={() => {
                  if (!navigateConversationView(sid, { view: targetView, focus: uri })) {
                    openTheater(optHandles.layout, { roomId: targetView, ref: uri })
                  }
                }}
              >
                <span>{parsed?.elementId ?? uri}</span>
              </button>
            )
          },
        })
      } catch {
        return undefined
      }
    })

  if (typeof ctx.inject === 'function') {
    ctx.inject(['uiConversation'], (sub) => {
      try {
        const userText = sub.uiConversation?.userText
        if (userText?.register) {
          sub.effect(() => registerUserTextRule(userText), `${pane.pluginId}: userText`)
        }
      } catch {
        // rc.2 hosts without uiConversation stay silently no-op
      }
    })
  } else {
    try {
      const userText = ctx.uiConversation?.userText
      if (userText?.register) {
        ctx.effect(() => registerUserTextRule(userText), `${pane.pluginId}: userText`)
      }
    } catch {
      // Optional seat unavailable
    }
  }
}

export {
  AGENT_CONTROL_CSS_CHUNK,
  AgentControlDrawer,
  CREATOR_CHINESE_SKILLS,
  FloatingAgentOverlay,
  MUWEAVE_DICTIONARIES,
  MUWEAVE_LOCALE_NS,
  NeedsYouPill,
  ProgressStrip,
  WorkspaceShell,
  clearFloatingAgentStaged,
  createFallbackTranslator,
  createMuweaveElementAtSource,
  createMuweaveMemoryAtSource,
  createMuweaveRpcClient,
  createMuweaveSlashSource,
  getFloatingAgentSnapshot,
  getSharedMuweaveRpcClient,
  publishBackgroundWorkerCount,
  publishKnownElementsForTriggers,
  removeStagedItemFromFloatingAgent,
  setFloatingAgentMode,
  setFloatingAgentTargetBot,
  stageItemToFloatingAgent,
  stageItemsToFloatingAgent,
  type AgentControlDrawerProps,
  type CreatorPaneSpec,
  type CreatorStageTabSpec,
  type FloatingAgentMode,
  type InboxCountsSummary,
  type InboxItemView,
  type InboxLabelFilter,
  type MuweaveDictKey,
  type MuweaveMemoryAtHooks,
  type MuweaveRpcClient,
  type MuweaveTranslator,
  type NeedsYouPillProps,
  type StageItemsResult,
  type StageSplitMode,
}
export { ALLOWLISTED_CLI_CARDS_BROWSER, BUILTIN_CREATOR_TEMPLATES } from '../host-safe-catalog'
export { clearSharedMediaCache, sharedMediaCache, type SharedMediaCache, type SharedMediaEntry } from './media-cache'
export * from '../protocol'
export * from '../go-kernel/stage-labels'
export type { GoProjectSummary, GoProjectsListResult } from '../go-kernel/types'
export {
  Callout,
  CompanionList,
  EmptyState,
  Icon,
  IconButton,
  SectionHead,
  Segmented,
  StatusTag,
  ToneDot,
  type MuweaveIconName,
  type SegmentedOption,
} from './ui'
export { statusLabel, statusTone, type MuweaveTone } from './i18n'

/** Desk v5 motion primitives: delegated pointer tilt plus a reduced-motion probe. */
export { usePrefersReducedMotion, useTiltDelegation } from './motion'
export type { WorkspaceNotice } from './workspace-shell'
export {
  ProgressLine,
  ReadinessDots,
  SceneMini,
  ShotStrip,
  assetIsReady,
  loadDramaDigest,
  useDramaDigest,
  type DigestAsset,
  type DigestShot,
  type DramaDigest,
} from './drama-components'
export {
  MuweaveSurfaceProvider,
  decodeFocusToken,
  encodeFocusToken,
  stageRefsForSurface,
  useConversationFocus,
  useMuweaveSurface,
  useOptionalMuweaveSurface,
  type DecodedFocusToken,
  type MuweaveFocusToken,
  type MuweaveNavTarget,
  type MuweaveSurface,
  type MuweaveViewId,
  type StageRefsOptions,
  type StageRefsResult,
  type InputActionsLike,
} from './surface'
export {
  consumePendingConversationRoute,
  getConversationOpenView,
  navigateConversationView,
  publishPendingConversationRoute,
  registerConversationOpenView,
} from './view-router'
export { registerOnce } from './register-once'
export { StaleHostBanner, STALE_HOST_MESSAGE, useStaleHost } from './stale-host-banner'
export {
  SESSION_LOG_PREFIX,
  appendSessionLog,
  readSessionLog,
  type SessionLogEntry,
} from './session-log'
export {
  THEATER_COMPANION_ID,
  THEATER_MODULES_VIEW_ID,
  THEATER_PANEL_ID,
  THEATER_ROOM_STORAGE_KEY,
  consumePendingFocusRef,
  getActiveTheaterRoomId,
  getPendingFocusRef,
  getTheaterRoomBadges,
  getTheaterRooms,
  navigateToTheaterRoom,
  publishPendingFocusRef,
  publishTheaterRoomBadges,
  setActiveTheaterRoom,
  theaterSeatOwner,
  usePendingFocusRef,
  useTheaterRoomBadges,
  type TheaterPendingFocusRef,
  type TheaterRoom,
  type TheaterRoomBadge,
  type TheaterRoomBadgeTone,
} from './theater/registry'
export {
  SpatialCanvas,
  SpatialMediaQueue,
  buildStagedAgentItems,
  copyAgentLinks,
  getSharedSpatialMediaQueue,
  stageAgentRefsToFloatingAgent,
  type SpatialBindDropTarget,
  type SpatialCanvasItem,
  type SpatialHeroDetailContext,
  type SpatialLayoutMode,
} from './spatial-canvas'
export {
  MODULE_PRESETS,
  THEATER_TABS_STORAGE_KEY,
  applyModulePreset,
  getModuleLayoutState,
  groupHeaderRooms,
  inferTheaterRoomGroup,
  moveModuleOrder,
  resetModuleLayout,
  resolveVisibleHeaderRooms,
  subscribeModuleLayout,
  syncModuleLayoutFromRpc,
  togglePinModule,
  useModuleLayoutState,
  type ModuleLayoutState,
  type ModulePresetDef,
} from './theater/module-manager'
export { ModuleManagerPage } from './theater/ModuleManagerPage'
export { ShortcutsHelpModal, type ShortcutsHelpModalProps } from './shortcuts-modal'
export { RoomNav, RoomSwitcher, TheaterPage } from './theater/TheaterPage'
export {
  AmbientBackdrop,
  CoverCollage,
  HeroStat,
  Masonry,
  MediaCard,
  NoteCard,
  PillButton,
  Poster,
  RoomHero,
  type HeroStatItem,
} from './editorial'
export {
  MediaPreview,
  forgetProjectCovers,
  useMediaUrl,
  useProjectCovers,
  type ProjectCover,
  type ProjectCoverRef,
} from './media'
export { GenerationLauncher } from './generation'
export { OrchestrationPanel } from './orchestration-panel'
export { formatKeyHint, isEditableTarget, keyBinding, matchKey, useKeySequence, type KeyBinding } from './keymap'
export {
  closeGeneration,
  getGenerationSnapshot,
  notifyShotMediaChanged,
  openGeneration,
  useGenerationStore,
  type GenerationOpenRequest,
} from './generation-store'
export {
  SHOT_MEDIA_ROLE_LIST,
  ShotGenerateButton,
  ShotMedia,
  keyframeDigest,
  mediaForRole,
  shotDescription,
  shotReadinessSummary,
  type LinkedMediaRef,
  type ShotMediaRole,
  type ShotReadinessSummary,
} from './shot-media'
export {
  AnimaticPlayer,
  type AnimaticAspect,
  type AnimaticPlayerProps,
  type AnimaticShotRow,
} from './animatic-player'
export { ToolRunCard } from './tool-run-card'
export {
  useMeasuredTones,
  measureRgbaAverageOklch,
  clearMeasuredToneCache,
  type MeasuredToneProbeTarget,
  type UseMeasuredTonesOptions,
} from './use-measured-tones'
export {
  useToolCatalog,
  groupToolCatalog,
  toolCatalogIntent,
  unavailableReasonLabel,
  type ToolCatalogEntry,
  type ToolCatalogGroups,
  type ToolCatalogIntent,
} from './tool-catalog'
export {
  DEFAULT_STUDIO_BASE_URL,
  STUDIO_V12_APPS,
  buildStudioDeepLink,
  buildStudioDeepLinkFromPendingAction,
  normalizeGoSafeRef,
  validateStudioBaseUrl,
  type StudioDeepLinkInput,
  type StudioHubRouteId,
  type StudioRouteId,
  type StudioStandaloneAppId,
} from '../studio-link'
export {
  getGoClosureEventsSnapshot,
  ingestGoRelayEvent,
  pollGoClosureEventsOnce,
  resetGoClosureEventsForTest,
  subscribeGoClosureEvents,
  type GoClosureClientState,
} from './closure-events'
