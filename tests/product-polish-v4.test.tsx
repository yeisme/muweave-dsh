import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  BUILTIN_CREATOR_TEMPLATES,
  closeGeneration,
  createFallbackTranslator,
  getActiveTheaterRoomId,
  getGenerationSnapshot,
  setActiveTheaterRoom,
  unavailableReasonLabel,
  type DshClientContextLike,
  type MuweaveRpcClient,
  type TemplateCatalogEntryV1,
} from '@yeisme/dsh-muweave-core/client'
import { registerTheaterRoom } from '../packages/dsh-muweave-core/src/client/theater/registry'
import { VaultGalleryPage } from '@yeisme/dsh-muweave-assets/client'
import { apply as applyWorkbench, WorkbenchMainPage } from '@yeisme/dsh-muweave-workbench/client'
import { apply as applyKit, KitMainPage } from '@yeisme/dsh-muweave-kit/client'
import { apply as applySchedule, ScheduleMainPage } from '@yeisme/dsh-muweave-schedule/client'
import { apply as applyDrama, DramaMainPage } from '@yeisme/dsh-muweave-drama/client'
import { CanvasMainPage } from '../packages/dsh-muweave-canvas/src/client'

afterEach(() => {
  cleanup()
  closeGeneration()
})

/** Read the room's registered dictionary without mounting the host slots. */
function roomTranslator(apply: (ctx: DshClientContextLike) => void, lang: 'zh' | 'en' = 'zh') {
  let dictionary: Record<string, string> = {}
  const translate = (key: string) => dictionary[key] ?? key
  apply({
    effect(run, label) { if (label?.endsWith(': dict')) run() },
    locale: {
      register(_ns, translations) { dictionary = translations[lang]; return () => {} },
      bind: () => translate,
    },
    slots: { inject: vi.fn(), register: () => () => {} },
  })
  return translate
}

function makeRpc(handlers: Record<string, (payload: Record<string, unknown>) => unknown>): MuweaveRpcClient {
  return {
    async call<T = unknown>(action: string, payload?: Record<string, unknown>) {
      const fn = handlers[action]
      const data = (fn ? fn(payload ?? {}) : {}) as T
      return { ok: true as const, generation: 1, data }
    },
    async resolveMediaUrl() {
      return undefined
    },
    generation() {
      return 1
    },
  }
}

describe('product polish v4', () => {
  it('maps unavailable reason codes to localized zh and en labels', () => {
    expect(unavailableReasonLabel('NO_COST_CAP', 'zh')).toBe('未接费用封顶')
    expect(unavailableReasonLabel('OWNER_NOT_INSTALLED', 'zh')).toBe('未安装引擎')
    expect(unavailableReasonLabel('NO_SUBMIT_COMMAND', 'en')).toBe('No submit command')
    expect(unavailableReasonLabel('ADAPTER_PENDING', 'en')).toBe('Adapter pending')
    expect(unavailableReasonLabel('MARKER_MISSING', 'zh')).toBe('缺少工作区标记')
    expect(unavailableReasonLabel('PAID_DISABLED_BY_HOST', 'zh')).toBe('宿主已关闭付费')
    expect(unavailableReasonLabel('CUSTOM_UNKNOWN_CODE', 'zh')).toBe('CUSTOM_UNKNOWN_CODE')
  })

  it('Workbench refreshes local Go status and only directs users to available options', async () => {
    const closure = vi.fn().mockReturnValue({ available: true, studioBaseUrl: 'http://localhost:4197' })
    const catalog = vi.fn().mockReturnValue({ capabilities: [] })
    const rpc = makeRpc({ 'closure.status': closure, 'capability.catalog': catalog })
    const coreT = createFallbackTranslator('zh')
    const { container } = render(<WorkbenchMainPage rpc={rpc} t={roomTranslator(applyWorkbench)} coreT={coreT} />)
    const go = await screen.findByRole('region', { name: '本地 Go 核能力' })
    expect(within(go).getByText('Go 核已连接 · 11 个 MCP 工具就绪')).toBeTruthy()
    expect(closure).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.mw-hero-lede')?.textContent).toBe('0 个元件中，0 个基线过期，0 项待处理。')
    const hint = container.querySelector('[data-tool-empty-hint="ready"]')!
    expect(hint.textContent).toBe('尚未安装或启用外部付费引擎；可在左侧「项目绑定」继续，或直接使用已连接的本地 Go 核。')
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    try {
      fireEvent.click(within(go).getByRole('button', { name: '打开 Studio' }))
      expect(open).toHaveBeenCalledWith('http://localhost:4197/#/home', '_blank', 'noopener,noreferrer')
    } finally {
      open.mockRestore()
    }

    closure.mockReturnValue({ available: true, studioBaseUrl: 'http://studio.example.test' })
    fireEvent.click(screen.getByRole('button', { name: coreT('syncBundle') }))
    await waitFor(() => expect(within(go).queryByRole('button', { name: '打开 Studio' })).toBeNull())
    expect(closure).toHaveBeenCalledTimes(2)

    closure.mockReturnValue({ available: false })
    fireEvent.click(screen.getByRole('button', { name: coreT('syncBundle') }))
    await waitFor(() => expect(screen.queryByRole('region', { name: '本地 Go 核能力' })).toBeNull())
    expect(hint.textContent).toBe('尚未安装或启用外部付费引擎；可在左侧「项目绑定」继续。')

    catalog.mockReturnValue({ capabilities: [{ capabilityId: 'scaena.shot.draw', title: '镜头绘制', owner: 'scaena', available: true, costClass: 'paid', costUnit: 'shot' }] })
    fireEvent.click(screen.getByRole('button', { name: coreT('syncBundle') }))
    await waitFor(() => expect(hint.textContent).toBe('先在「需要你批准」里选一项。'))
    expect(closure).toHaveBeenCalledTimes(4)
  })

  it('Kit filters templates by category, copies rendered prompt, and opens GenerationDrawer', async () => {
    const audioTpl: TemplateCatalogEntryV1 = {
      templateRef: 'promptrepo://official/audio/drama-ambient-sfx-v1@1.0.0?locale=zh',
      releaseId: 'rel_audio_1',
      title: '声景音效配方',
      category: 'drama',
      version: '1.0.0',
      digest: 'sha256:audio',
      summary: '环境氛围与动作音效',
      slots: [{ name: 'scene', label: '场景', inputType: 'text', required: true }],
    }
    const templates: TemplateCatalogEntryV1[] = [...BUILTIN_CREATOR_TEMPLATES, audioTpl]
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    const rpc = makeRpc({
      'templates.list': () => ({ templates }),
      'cli.catalog': () => ({ operations: [] }),
      'templates.render_preview': (p) => ({
        templateRef: String(p.templateRef),
        structuredInstruction: `RENDERED:${String(p.templateRef)}`,
      }),
    })

    render(
      <KitMainPage
        rpc={rpc}
        t={roomTranslator(applyKit)}
        coreT={createFallbackTranslator('zh')}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('声景音效配方')).toBeTruthy()
    })

    expect(document.querySelector('.mw-hero-lede')?.textContent).toBe('汇总预设提示词配方、Playbook 编排、创作者记忆与只读诊断命令卡。')

    // Filter to drama category
    const dramaPill = document.querySelector('[data-kit-cat-bar="true"] button[data-category="drama"]') as HTMLButtonElement
    expect(dramaPill).toBeTruthy()
    fireEvent.click(dramaPill)
    expect(document.querySelectorAll('.kt-tpl[data-category="eikona"]').length).toBe(0)
    expect(document.querySelectorAll('.kt-tpl[data-category="drama"]').length).toBeGreaterThan(0)

    // Select audio template and test Copy Prompt + Generate Now
    fireEvent.click(screen.getByText('声景音效配方'))
    const copyBtn = document.querySelector('[data-kit-copy-prompt="true"]') as HTMLButtonElement
    fireEvent.click(copyBtn)
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(`RENDERED:${audioTpl.templateRef}`)
      expect(document.querySelector('[data-kit-copied-receipt="true"]')).toBeTruthy()
    })

    const genBtn = document.querySelector('[data-kit-generate-direct="true"]') as HTMLButtonElement
    fireEvent.click(genBtn)
    await waitFor(() => {
      const snap = getGenerationSnapshot()
      expect(snap.open).toBe(true)
      expect(snap.request?.capabilityId).toBe('sonora.sfx.generate')
      expect(snap.request?.input?.prompt).toBe(`RENDERED:${audioTpl.templateRef}`)
    })
  })

  it('Schedule renders calendar navigation header and filters backlog by keyword and domain', async () => {
    const rpc = makeRpc({
      'schedule.list': () => ({ entries: [] }),
      'project.list': () => ({ projects: [], activeProjectId: undefined }),
      'bundle.elements.list': () => ({
        elements: [
          { elementId: 'el_vis_1', title: '女主定妆照', kind: 'eikona.candidate_group', status: 'ready', domain: 'eikona' },
          { elementId: 'el_sc_1', title: '第一场天台对峙', kind: 'auctra.scene_card', status: 'in_review', domain: 'script' },
          { elementId: 'el_sh_1', title: '镜头01俯拍推镜', kind: 'drama.shot', status: 'ready', domain: 'drama' },
        ],
      }),
    })

    render(
      <ScheduleMainPage
        rpc={rpc}
        t={roomTranslator(applySchedule)}
        coreT={createFallbackTranslator('zh')}
      />,
    )

    const calHeader = document.querySelector('[data-schedule-cal-header="true"]')
    const monthNav = screen.getAllByRole('group', { name: '切换月份' })
    expect(monthNav).toHaveLength(1)
    expect(calHeader?.contains(monthNav[0]!)).toBe(true)
    const toolbar = document.querySelector<HTMLElement>('[data-muweave-schedule-toolbar="true"]')!
    expect(within(toolbar).getAllByRole('button')).toHaveLength(1)
    expect(toolbar.querySelectorAll('[data-stat]')).toHaveLength(3)
    const titleEl = document.querySelector('[data-sched-cal-title="true"]') as HTMLElement
    const initialMonth = titleEl.textContent

    fireEvent.click(document.querySelector('[data-sched-cal-next="true"]') as HTMLButtonElement)
    expect(titleEl.textContent).not.toBe(initialMonth)

    fireEvent.click(document.querySelector('[data-sched-cal-prev="true"]') as HTMLButtonElement)
    expect(titleEl.textContent).toBe(initialMonth)
    fireEvent.click(document.querySelector('[data-sched-cal-prev="true"]') as HTMLButtonElement)
    expect(titleEl.textContent).not.toBe(initialMonth)

    fireEvent.click(document.querySelector('[data-sched-cal-today="true"]') as HTMLButtonElement)
    expect(titleEl.textContent).toBe(initialMonth)

    await waitFor(() => {
      expect(screen.getByText('女主定妆照')).toBeTruthy()
      expect(screen.getByText('第一场天台对峙')).toBeTruthy()
      expect(screen.getByText('镜头01俯拍推镜')).toBeTruthy()
    })

    expect(screen.getByText('场次 · 待审阅')).toBeTruthy()

    // Filter by domain = script
    const scriptPill = document.querySelector('[data-schedule-backlog-filter="true"] button[data-domain="script"]') as HTMLButtonElement
    fireEvent.click(scriptPill)
    expect(screen.getByText('第一场天台对峙')).toBeTruthy()
    expect(screen.queryByText('女主定妆照')).toBeNull()
    expect(screen.queryByText('镜头01俯拍推镜')).toBeNull()

    // Reset to all and search by keyword
    const allPill = document.querySelector('[data-schedule-backlog-filter="true"] button[data-domain="all"]') as HTMLButtonElement
    fireEvent.click(allPill)
    const searchInput = document.querySelector('[data-schedule-backlog-filter="true"] input[type="search"]') as HTMLInputElement
    fireEvent.change(searchInput, { target: { value: '俯拍' } })
    expect(screen.getByText('镜头01俯拍推镜')).toBeTruthy()
    expect(screen.queryByText('女主定妆照')).toBeNull()
  })

  it('Eikona binds a candidate directly to a storyboard shot and links to Drama room', async () => {
    const linkCalls: Array<Record<string, unknown>> = []
    const disposeDrama = registerTheaterRoom({
      id: 'muweave-drama',
      order: 40,
      title: () => '分镜生产',
      description: () => '分镜生产',
      domains: ['drama'],
      icon: () => null,
      Main: () => null,
      Companion: () => null,
    })
    const disposeEikona = registerTheaterRoom({
      id: 'muweave-assets',
      order: 20,
      title: () => '视觉',
      description: () => '视觉',
      domains: ['eikona'],
      icon: () => null,
      Main: () => null,
      Companion: () => null,
    })
    setActiveTheaterRoom('muweave-assets')
    try {

    const rpc = makeRpc({
      'bundle.elements.list': (p) => {
        if (p.domain === 'eikona') {
          return {
            elements: [
              {
                elementId: 'ek_group_1',
                title: '女主雨夜特写',
                kind: 'eikona.candidate_group',
                status: 'waiting_review',
                domain: 'eikona',
                sourceRef: 'group_rain',
              },
            ],
          }
        }
        if (p.kind === 'drama.storyboard_table') {
          return {
            elements: [
              {
                elementId: 'dr_board_1',
                title: 'EP01 分镜表',
                kind: 'drama.storyboard_table',
                status: 'ready',
                domain: 'drama',
                sourceRef: 'ep01',
              },
            ],
          }
        }
        return { elements: [] }
      },
      'bundle.element.get': (p) => {
        if (p.elementId === 'ek_group_1') {
          return {
            element: {
              elementId: 'ek_group_1',
              payload: {
                groupId: 'group_rain',
                candidates: [
                  {
                    artifactId: 'art_rain_01',
                    modelRef: 'openai/gpt-image-2.5-sunburst',
                    status: 'waiting_review',
                    blobDigest: `sha256:${'a'.repeat(64)}`,
                    mime: 'image/png',
                    promptSummary: '雨夜特写',
                  },
                ],
              },
            },
          }
        }
        if (p.elementId === 'dr_board_1') {
          return {
            element: {
              elementId: 'dr_board_1',
              payload: {
                rows: [
                  { order: 1, shotRef: 'shot_01', sceneRef: 'sc_01', plannedDurationMicros: 3_000_000 },
                ],
              },
            },
          }
        }
        return { element: { elementId: String(p.elementId), payload: {} } }
      },
      'shot.media.link': (p) => {
        linkCalls.push(p)
        return { linked: true }
      },
    })

    render(
      <VaultGalleryPage
        rpc={rpc}
        t={(k) => k}
        coreT={createFallbackTranslator('zh')}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-eikona-bind-shot="art_rain_01"]')).toBeTruthy()
    })

    const bindSubmit = document.querySelector('[data-eikona-bind-shot="art_rain_01"] [data-bind-shot-submit]') as HTMLButtonElement
    fireEvent.click(bindSubmit)

    await waitFor(() => {
      expect(linkCalls.length).toBe(1)
      expect(linkCalls[0]?.shotRef).toBe('shot_01')
      expect(linkCalls[0]?.role).toBe('keyframe')
      expect(document.querySelector('[data-eikona-bind-receipt="true"]')).toBeTruthy()
    })

    const gotoDrama = document.querySelector('[data-eikona-goto-drama="true"]') as HTMLButtonElement
    expect(gotoDrama).toBeTruthy()
    fireEvent.click(gotoDrama)
    expect(getActiveTheaterRoomId()).toBe('muweave-drama')
    } finally {
      disposeDrama()
      disposeEikona()
    }
  })

  it.each(['zh', 'en'] as const)('Drama starts with a QC summary and expands findings in %s', async (lang) => {
    const report = {
      schema: 'muweave.episode-qc.v1', score: 80, readyForDelivery: false,
      counts: { blocker: 1, warning: 1, pass: 0 },
      findings: [
        { code: 'qc_shot_missing_visual', severity: 'blocker', shotRef: 'shot_1', message: 'Missing visuals.', suggestion: 'Bind a keyframe or video.' },
        { code: 'qc_episode_duration_range', severity: 'warning', message: 'Episode duration outside target.' },
      ],
    }
    const rpc = makeRpc({
      'bundle.elements.list': ({ domain }) => ({ elements: domain === 'drama' ? [{ elementId: 'board_1', title: 'EP01', kind: 'drama.storyboard_table', sourceRef: 'ep01' }] : [] }),
      'bundle.element.get': () => ({ element: { elementId: 'board_1', payload: { rows: [{ order: 1, shotRef: 'shot_1', sceneRef: 'scene_1', plannedDurationMicros: 3_000_000, cells: {} }] } } }),
      'drama.qc.report': () => ({ report }),
    })
    const t = roomTranslator(applyDrama, lang)
    const { container } = render(<DramaMainPage rpc={rpc} t={t} coreT={createFallbackTranslator(lang)} />)
    const toggle = await screen.findByRole('button', { name: t('qcExpand') })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-qc-score="80"]')).toBeTruthy()
    expect(container.querySelectorAll('[data-qc-count]')).toHaveLength(3)
    expect(container.querySelector('[data-inspect-shot="shot_1"]')).toBeTruthy()
    expect(container.querySelector('[data-qc-finding-shot]')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const shot = container.querySelector<HTMLElement>('[data-qc-finding-shot="shot_1"]')!
    expect(within(shot).getByText(lang === 'zh' ? '镜头缺少关键帧和视频。' : 'Missing visuals.')).toBeTruthy()
    expect(shot.title).toBe(lang === 'zh' ? '在镜头详情中生成或绑定关键帧或视频。' : 'Bind a keyframe or video.')
    expect(screen.getByText(lang === 'zh' ? '整集时长超出 5 至 300 秒的交付范围。' : 'Episode duration outside target.')).toBeTruthy()
    fireEvent.click(toggle)
    expect(container.querySelector('[data-qc-finding-shot]')).toBeNull()
  })

  it('opens a scene card from the Drama dual timeline and switches to the linear reader', async () => {
    const rpc = makeRpc({
      'bundle.elements.list': ({ domain }) => ({
        elements: domain === 'script' ? [
          {
            elementId: 'sc_timeline_1',
            title: 'EP01 双时间轴',
            kind: 'script.timeline',
            status: 'ready',
            domain: 'script',
            sourceRef: 'ep01',
          },
          {
            elementId: 'sc_card_1',
            title: '第一场 雨夜天台',
            kind: 'script.scene_card',
            status: 'approved',
            domain: 'script',
            sourceRef: 'sc_01',
            sceneRef: 'sc_01',
          },
        ] : [],
      }),
      'bundle.element.get': (p) => {
        if (p.elementId === 'sc_timeline_1') {
          return {
            element: {
              elementId: 'sc_timeline_1',
              payload: {
                scenes: [{ scene_ref: 'sc_01', order: 1, title: '第一场 雨夜天台' }],
                storyTimeAnchors: [{ scene_ref: 'sc_01', label: '00:00' }],
              },
            },
          }
        }
        if (p.elementId === 'sc_card_1') {
          return {
            element: {
              elementId: 'sc_card_1',
              payload: {
                sceneId: 'sc_01',
                goal: '女主质问男主隐藏的真相并要求立刻交出钥匙',
                obstacle: '暴雨倾盆且保安正在上楼搜查',
                turn: '男主反手把钥匙丢下天台边缘',
                revision: 2,
              },
            },
          }
        }
        return { element: { elementId: String(p.elementId), payload: {} } }
      },
    })

    render(
      <DramaMainPage
        rpc={rpc}
        t={(k) => k}
        coreT={createFallbackTranslator('zh')}
      />,
    )

    fireEvent.click(screen.getByRole('tab', { name: 'tabScenes' }))
    await waitFor(() => {
      const card = document.querySelector('[data-script-timeline-card="sc_01"]')
      expect(card).toBeTruthy()
      expect(Number(card?.getAttribute('data-est-duration'))).toBeGreaterThanOrEqual(3)
    })

    // Click timeline card to jump to the scene-cards view
    fireEvent.click(document.querySelector('[data-script-timeline-card="sc_01"]') as HTMLElement)

    await waitFor(() => {
      expect(screen.getByText('viewLinearRead')).toBeTruthy()
    })

    // Switch to linear reader mode
    fireEvent.click(screen.getByText('viewLinearRead'))

    await waitFor(() => {
      expect(document.querySelector('[data-script-reader="true"]')).toBeTruthy()
      expect(document.querySelector('[data-script-total-duration]')).toBeTruthy()
    })
  })

  it('Canvas flow renders director review badges, 6-track readiness dots, and navigates to Drama room', async () => {
    const disposeDrama = registerTheaterRoom({
      id: 'muweave-drama',
      order: 40,
      title: () => '分镜生产',
      description: () => '分镜生产',
      domains: ['drama'],
      icon: () => null,
      Main: () => null,
      Companion: () => null,
    })
    const disposeCanvas = registerTheaterRoom({
      id: 'muweave-canvas',
      order: 42,
      title: () => '画布',
      description: () => '创作画布',
      domains: ['drama'],
      icon: () => null,
      Main: () => null,
      Companion: () => null,
    })
    setActiveTheaterRoom('muweave-canvas')
    try {
      expect(getActiveTheaterRoomId()).toBe('muweave-canvas')

      const rpc = makeRpc({
        'bundle.elements.list': (p) => {
          if (p.kind === 'drama.storyboard_table') {
            return {
              elements: [
                {
                  elementId: 'dr_board_1',
                  title: 'EP01 分镜表',
                  kind: 'drama.storyboard_table',
                  status: 'ready',
                  domain: 'drama',
                  sourceRef: 'ep01',
                },
              ],
            }
          }
          return { elements: [] }
        },
        'bundle.element.get': () => ({
          element: {
            elementId: 'dr_board_1',
            payload: {
              rows: [
                {
                  order: 1,
                  shotRef: 'shot_01',
                  sceneRef: 'sc_01',
                  plannedDurationMicros: 4_000_000,
                  cells: { visual: '雨夜俯拍推镜' },
                  restrictedKeys: [],
                  linkedMedia: [
                    { role: 'keyframe', sha256: 'b'.repeat(64), mime: 'image/png' },
                    { role: 'voice', sha256: 'c'.repeat(64), mime: 'audio/mpeg' },
                  ],
                },
              ],
            },
          },
        }),
        'drama.shot.review.list': () => ({
          reviews: [
            {
              workspaceId: 'ws_1',
              shotRef: 'shot_01',
              status: 'approved',
              tags: ['节奏'],
              revision: 3,
              updatedAt: '2026-11-27T10:00:00Z',
            },
          ],
        }),
      })

      render(
        <CanvasMainPage
          rpc={rpc}
          t={(k) => k}
          coreT={createFallbackTranslator('zh')}
        />,
      )

      fireEvent.click(screen.getByRole('tab', { name: 'flowRoomTitle' }))

      await waitFor(() => {
        const badge = document.querySelector('[data-flow-review-status="approved"]')
        expect(badge).toBeTruthy()
        const readiness = document.querySelector('[data-flow-readiness]')
        expect(readiness).toBeTruthy()
        expect(readiness?.querySelectorAll('.dr-role-dot[data-filled="true"]').length).toBe(2)
      })

      const gotoDrama = document.querySelector('[data-flow-open-drama="true"]') as HTMLButtonElement
      expect(gotoDrama).toBeTruthy()
      fireEvent.click(gotoDrama)
      expect(getActiveTheaterRoomId()).toBe('muweave-drama')
    } finally {
      disposeCanvas()
      disposeDrama()
    }
  })
})
