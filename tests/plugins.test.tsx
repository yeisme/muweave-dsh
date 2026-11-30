import { describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import vm from 'node:vm'
import { createFallbackTranslator, createMuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'
import { WorkbenchMainPage } from '@yeisme/dsh-muweave-workbench/client'
import { VaultGalleryPage } from '@yeisme/dsh-muweave-assets/client'
import { DramaMainPage } from '@yeisme/dsh-muweave-drama/client'

const DSH_BROWSER_SEED_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-layout',
]

function createMockPluginRpc(calls: Array<{ action: string; payload: Record<string, unknown> }> = []) {
  const elements = [
    {
      elementId: 'eikona-candidates-run_01',
      domain: 'eikona',
      kind: 'eikona.candidate_group',
      title: '视觉候选组 · run_01',
      subtitle: '2 张候选 · waiting_review',
      sourceOwner: 'eikona',
      sourceRef: 'eikona://runs/run_01',
      status: 'waiting_review',
      digest: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
      updatedAt: '2026-11-12T00:00:00Z',
    },
    {
      elementId: 'script-scenecard-scene_01',
      domain: 'script',
      kind: 'script.scene_card',
      title: '场次卡 · 外景 雨夜街口',
      subtitle: '目标：夺回怀表 · 修订 v2',
      sourceOwner: 'auctra',
      sourceRef: 'scene:01',
      sourceRevision: '2',
      sceneRef: 'scene:01',
      status: 'draft',
      digest: 'sha256:2222222222222222222222222222222222222222222222222222222222222222',
      updatedAt: '2026-11-12T00:00:00Z',
    },
    {
      elementId: 'script-timeline',
      domain: 'script',
      kind: 'script.timeline',
      title: '雨夜双时间轴',
      sourceOwner: 'auctra',
      sourceRef: 'owner:auctra:room',
      status: 'ready',
      digest: 'sha256:6666666666666666666666666666666666666666666666666666666666666666',
      updatedAt: '2026-11-12T00:00:00Z',
    },
    {
      elementId: 'script-graph',
      domain: 'script',
      kind: 'script.context_graph',
      title: '雨夜关系图谱',
      sourceOwner: 'auctra',
      sourceRef: 'scene:01#context',
      sceneRef: 'scene:01',
      status: 'ready',
      digest: 'sha256:7777777777777777777777777777777777777777777777777777777777777777',
      updatedAt: '2026-11-12T00:00:00Z',
    },
    {
      elementId: 'script-diff-cand_stale',
      domain: 'script',
      kind: 'script.candidate_diff',
      title: '候选改写对比 · cand_stale',
      subtitle: '基线 v2 落后正式版 v3',
      sourceOwner: 'auctra',
      sourceRef: 'owner:auctra:candidate:cand_stale',
      stale: true,
      status: 'stale',
      digest: 'sha256:3333333333333333333333333333333333333333333333333333333333333333',
      updatedAt: '2026-11-12T00:00:00Z',
    },
    {
      elementId: 'drama-storyboard-bd_01',
      domain: 'drama',
      kind: 'drama.storyboard_table',
      title: '分镜摘要表 · breakdown:ep01',
      subtitle: 'episode:01 · 共 1 镜',
      sourceOwner: 'scaena',
      sourceRef: 'breakdown:ep01',
      status: 'ready',
      digest: 'sha256:4444444444444444444444444444444444444444444444444444444444444444',
      updatedAt: '2026-11-12T00:00:00Z',
    },
    {
      elementId: 'drama-assets-readiness',
      domain: 'drama',
      kind: 'drama.asset_readiness',
      title: '生产资产四轴就绪台账',
      subtitle: '已登记 1 项生产资产',
      sourceOwner: 'scaena',
      sourceRef: 'owner:scaena:assets',
      status: 'ready',
      digest: 'sha256:5555555555555555555555555555555555555555555555555555555555555555',
      updatedAt: '2026-11-12T00:00:00Z',
    },
  ]

  let gen = 1
  let sceneDraft = { revision: '2', goal: '夺回怀表', obstacle: '追兵', turn: '亮出底牌' }
  return createMuweaveRpcClient(async (_url, init) => {
    gen += 1
    const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; payload: Record<string, unknown> }
    calls.push(body)
    if (body.action === 'bundle.elements.list') {
      const dom = body.payload.domain
      const kind = body.payload.kind
      const filtered = elements.filter((e) => (!dom || e.domain === dom) && (!kind || e.kind === kind))
      return new Response(
        JSON.stringify({
          ok: true,
          generation: gen,
          data: {
            projectId: 'proj_test',
            title: 'Test',
            revision: 3,
            ownerStates: { eikona: 'ready', auctra: 'ready', scaena: 'ready' },
            elements: filtered,
          },
        }),
        { status: 200 },
      )
    }
    if (body.action === 'bundle.element.get') {
      const id = String(body.payload.elementId)
      const base = elements.find((e) => e.elementId === id)!
      let payload: Record<string, unknown> = {}
      if (id === 'eikona-candidates-run_01') {
        payload = {
          runId: 'run_01',
          candidates: [
            {
              artifactId: 'art_a',
              handle: 'hero-a',
              uri: 'eikona://artifact/hero-a',
              role: 'primary',
              promptExcerpt: '雨夜霓虹特写',
              modelRef: 'openai/gpt-image-2.5-sunburst',
            },
          ],
        }
      } else if (id === 'script-scenecard-scene_01') {
        payload = { sceneRef: 'scene:01', ...sceneDraft }
      } else if (id === 'script-timeline') {
        payload = {
          scenes: [{ scene_ref: 'scene:01', title: '外景 雨夜街口' }],
          storyTimeAnchors: [{ scene_ref: 'scene:01', label: '第 1 夜 23:15' }],
        }
      } else if (id === 'script-graph') {
        payload = {
          nodes: [{ id: '1', label: '林雾' }, { id: '2', label: '沈舟' }],
          edges: [{ from: '1', to: '2', relation: '试探' }],
        }
      } else if (id === 'script-diff-cand_stale') {
        payload = { stale: true, baseRevision: 2, canonicalRevision: 3, canonicalExcerpt: '旧台词', candidateExcerpt: '新台词' }
      } else if (id === 'drama-storyboard-bd_01') {
        payload = {
          rows: [
            {
              sceneRef: 'scene:01',
              shotRef: 'shot:01',
              order: 1,
              plannedDurationMicros: 3200000,
              cells: { camera: '近景推镜', prompt_raw: '[restricted:prompt_raw]' },
              restrictedFields: ['prompt_raw'],
            },
          ],
        }
      } else if (id === 'drama-assets-readiness') {
        payload = {
          assets: [
            {
              assetRef: 'asset:linwu',
              role: 'character',
              parsedVersion: 2,
              axes: {
                scaenaAdmission: 'admitted',
                subjectFreeze: 'frozen',
                productionAcceptance: 'accepted',
                currentUsability: 'ready',
              },
            },
          ],
        }
      }
      return new Response(
        JSON.stringify({ ok: true, generation: gen, data: { element: { ...base, schemaVersion: 'muweave.element.v1', payload } } }),
        { status: 200 },
      )
    }
    if (body.action === 'auctra.scene_card.save') {
      const { goal, obstacle, turn } = body.payload.card as Record<string, string>
      sceneDraft = { revision: '3', goal, obstacle, turn }
    }
    if (body.action === 'eikona.spec.validate') {
      const size = String(body.payload.size ?? '')
      if (size === '2k') {
        return new Response(
          JSON.stringify({ ok: false, generation: gen, error: { code: 'eikona/shorthand_size_forbidden', message: 'No 2k allowed' } }),
          { status: 200 },
        )
      }
      return new Response(
        JSON.stringify({
          ok: true,
          generation: gen,
          data: { valid: true, normalized: { model: 'openai/gpt-image-2.5-sunburst', size, quality: 'high', channel: 'noemi' } },
        }),
        { status: 200 },
      )
    }
    if (body.action === 'timing.projection') {
      return new Response(
        JSON.stringify({ ok: true, generation: gen, data: { capturedAt: '2026-11-12T00:00:00Z', activeCount: 0, waitingHumanCount: 0, reconcileRequiredCount: 0, spans: [] } }),
        { status: 200 },
      )
    }
    return new Response(JSON.stringify({ ok: true, generation: gen, data: {} }), { status: 200 })
  })
}

describe('MuWeave DSH Plugin UI & Lazy-CJS Bundle Purity', () => {
  it('renders Workbench (.muweave/ overview) and Eikona (2/4-up compare + Sunburst guard)', async () => {
    cleanup()
    const rpc = createMockPluginRpc()
    const coreT = createFallbackTranslator('zh')

    const { unmount } = render(<WorkbenchMainPage rpc={rpc} t={(k) => k} coreT={coreT} />)
    await waitFor(() => {
      expect(document.querySelector('[data-stage-workbench="true"]')).toBeTruthy()
      expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['tabOverview', 'tabBindWizard'])
    })
    unmount()

    render(<VaultGalleryPage rpc={rpc} t={(k) => k} coreT={coreT} />)
    await waitFor(() => {
      expect(screen.getByText('art_a')).toBeTruthy()
    })
    fireEvent.click(screen.getByText('tabSpecGuard'))
    fireEvent.change(screen.getByLabelText('Eikona Pixel Size'), { target: { value: '2k' } })
    fireEvent.click(screen.getByText('校验出图参数规格'))
    await waitFor(() => {
      const el = screen.getByText(/eikona\/shorthand_size_forbidden/)
      expect(el.getAttribute('data-spec-verdict')).toBe('fail')
    })
    cleanup()
  })

  it('renders all four Drama scenes views and forwards the scene-card revision on save and submit', async () => {
    cleanup()
    const calls: Array<{ action: string; payload: Record<string, unknown> }> = []
    const rpc = createMockPluginRpc(calls)
    render(<DramaMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />)

    fireEvent.click(screen.getByRole('tab', { name: 'tabScenes' }))
    expect(await screen.findByText('雨夜双时间轴')).toBeTruthy()
    expect(screen.getByText('trackNarrative')).toBeTruthy()
    expect(screen.getByText('第 1 夜 23:15')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'tabGraph' }))
    expect(screen.getByText('雨夜关系图谱')).toBeTruthy()
    expect(screen.getByText('试探')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'tabDiff' }))
    expect(screen.getByText('旧台词')).toBeTruthy()
    expect(screen.getByText('新台词')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('staleBlockedWarning')
    expect(screen.queryByRole('button', { name: /adoptCandidate/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'tabDualTimeline' }))
    fireEvent.click(screen.getByRole('button', { name: /外景 雨夜街口/ }))
    expect(screen.getByRole('button', { name: 'tabSceneCards' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.change(screen.getByRole('textbox', { name: 'obstacle' }), { target: { value: '无人机封街' } })
    fireEvent.click(screen.getByRole('button', { name: 'saveDraft' }))
    await waitFor(() => expect(screen.getByText('v3')).toBeTruthy())
    expect(calls.filter((call) => call.action === 'auctra.scene_card.save')).toEqual([
      {
        action: 'auctra.scene_card.save',
        payload: {
          sceneRef: 'scene:01', expectedRevision: '2', idempotencyKey: expect.any(String),
          card: { scene_ref: 'scene:01', goal: '夺回怀表', obstacle: '无人机封街', turn: '亮出底牌' },
        },
      },
    ])

    fireEvent.click(screen.getByRole('button', { name: 'submitReview' }))
    expect(await screen.findByText('submittedReceipt')).toBeTruthy()
    expect(calls.filter((call) => call.action === 'auctra.scene_card.submit')).toEqual([
      {
        action: 'auctra.scene_card.submit',
        payload: { sceneRef: 'scene:01', expectedRevision: '3', idempotencyKey: expect.any(String) },
      },
    ])
    cleanup()
  })

  it('renders Drama asset readiness and script-to-shot comparison', async () => {
    cleanup()
    const rpc = createMockPluginRpc()
    render(<DramaMainPage rpc={rpc} t={(k) => k} coreT={createFallbackTranslator('zh')} />)
    await waitFor(() => {
      expect(screen.getByText(/shot:01/)).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('tab', { name: 'tabStoryboard' }))
    expect(screen.getByText(/shot:01/)).toBeTruthy()
    const compareTab = screen.getByRole('tab', { name: 'tabSideBySide' })
    expect(compareTab.id).toBe('mw-tab-compare')
    fireEvent.click(compareTab)
    expect(screen.getByText('scriptSide')).toBeTruthy()
    expect(screen.getByText('shotSide')).toBeTruthy()
    cleanup()
  })

  it('verifies compiled lib/client.js bundles load in a clean VM and require ONLY allowed DSH seed modules (no duplicate React or Node built-ins)', async () => {
    const rootDir = path.resolve(import.meta.dirname, '..')
    const pluginDirs = [
      'dsh-muweave-workbench',
      'dsh-muweave-assets',
      'dsh-muweave-drama',
      'dsh-muweave-kit',
    ]
    const allowedSet = new Set(DSH_BROWSER_SEED_EXTERNALS)

    for (const dir of pluginDirs) {
      const code = await readFile(path.join(rootDir, 'packages', dir, 'lib/client.js'), 'utf8')
      let capturedEntry: { id: string; factory: (req: (spec: string) => unknown) => Record<string, unknown> } | undefined
      const sandbox = {
        window: {
          __ModuleLoader__: {
            load(entry: { id: string; factory: (req: (spec: string) => unknown) => Record<string, unknown> }) {
              capturedEntry = entry
            },
          },
        },
      }
      vm.runInNewContext(code, sandbox)
      expect(capturedEntry).toBeDefined()
      expect(capturedEntry!.id).toBe(`@yeisme/${dir}`)

      const requestedModules: string[] = []
      const exportsObj = capturedEntry!.factory((spec: string) => {
        requestedModules.push(spec)
        if (spec === 'react') {
          return {
            useState: () => [undefined, () => undefined],
            useEffect: () => undefined,
            useCallback: (fn: unknown) => fn,
            useRef: () => ({ current: null }),
            useSyncExternalStore: () => ({}),
            createContext: () => ({ Provider: () => null }),
            useContext: () => null,
            createElement: () => ({}),
          }
        }
        if (spec === 'react/jsx-runtime') {
          return { jsx: () => ({}), jsxs: () => ({}), Fragment: 'Fragment' }
        }
        return {}
      })

      for (const req of requestedModules) {
        expect(allowedSet.has(req), `Plugin ${dir} requested non-seed module "${req}"`).toBe(true)
      }
      expect(typeof exportsObj.apply).toBe('function')
      expect(Array.isArray(exportsObj.inject)).toBe(true)
    }
  })
})
