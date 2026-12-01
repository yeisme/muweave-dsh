import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AGENT_CONTROL_CSS_CHUNK,
  AgentControlDrawer,
  FloatingAgentOverlay,
  NeedsYouPill,
  TheaterPage,
  clearFloatingAgentStaged,
  createFallbackTranslator,
  createMuweaveElementAtSource,
  setFloatingAgentMode,
  setFloatingAgentTargetBot,
  type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { publishMuweavePageBounds, registerMuweavePanelId, setFloatingAgentDraft } from '../packages/dsh-muweave-core/src/client/floating-agent'
import { registerTheaterRoom } from '../packages/dsh-muweave-core/src/client/theater/registry'
import { apply as applyKit, KIT_LOCALE_NS, KitMainPage } from '../packages/dsh-muweave-kit/src/client'

const tZh = createFallbackTranslator('zh')
const AGENT_CONTROL_CSS = AGENT_CONTROL_CSS_CHUNK.css

function createKitTranslator(): (k: string) => string {
  let dict: Record<string, string> = {}
  const disposers: Array<() => void | Promise<void>> = []
  applyKit({
    effect(fn) { const d = fn(); if (typeof d === 'function') disposers.push(d) },
    locale: {
      register(ns, dicts) { if (ns === KIT_LOCALE_NS) dict = dicts.zh; return () => undefined },
      bind: () => (k) => dict[k] ?? k,
    },
    slots: { inject: () => undefined, register: () => () => undefined },
  })
  for (const d of disposers) void d()
  return (k) => dict[k] ?? k
}

function createMockRpc(
  impl: (action: string, payload?: Record<string, unknown>) => Promise<{ ok: boolean; data?: any; error?: any }> | { ok: boolean; data?: any; error?: any },
): { rpc: MuweaveRpcClient; calls: Array<{ action: string; payload?: Record<string, unknown> }> } {
  const calls: Array<{ action: string; payload?: Record<string, unknown> }> = []
  const rpc = {
    async call(action: string, payload?: Record<string, unknown>) {
      calls.push({ action, payload })
      return await impl(action, payload)
    },
  } as unknown as MuweaveRpcClient
  return { rpc, calls }
}

const roomCleanups: Array<() => void> = []

afterEach(() => {
  cleanup()
  while (roomCleanups.length) roomCleanups.pop()?.()
  clearFloatingAgentStaged()
  setFloatingAgentDraft('')
  setFloatingAgentMode('pill')
  setFloatingAgentTargetBot('muweave-manager')
})

describe('Agent Control CSS & static design invariants', () => {
  it('enforces token-only colors, rem units, focus-visible ring, dark theme, neutral selection, and clean brace balance', () => {
    expect(AGENT_CONTROL_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(/)
    const pxMatches = [...AGENT_CONTROL_CSS.matchAll(/(-?\d+(?:\.\d+)?)px/g)].map((m) => Math.abs(Number(m[1])))
    expect(pxMatches.every((n) => n <= 2)).toBe(true)
    expect(AGENT_CONTROL_CSS).toContain(':focus-visible{outline:2px solid var(--mw-accent)')
    expect(AGENT_CONTROL_CSS).toContain('body[data-ds-dark-theme]')
    expect(AGENT_CONTROL_CSS).toContain('@supports (backdrop-filter:')
    expect(AGENT_CONTROL_CSS).toContain('var(--mw-selected)')
    expect(AGENT_CONTROL_CSS.split('{').length).toBe(AGENT_CONTROL_CSS.split('}').length)
  })
})

describe('NeedsYouPill & AgentControlDrawer', () => {
  it('shows unknown — before live inbox response or on RPC failure, then live counts when ready', async () => {
    const failing = createMockRpc(() => ({ ok: false, error: { code: 'HOST_UNAVAILABLE', message: 'down' } }))
    const { rerender } = render(<NeedsYouPill rpc={failing.rpc} t={tZh} open={false} onToggle={() => undefined} />)
    await waitFor(() => {
      const badge = document.querySelector('[data-muweave-needs-you-count]')
      expect(badge?.textContent).toBe('—')
      expect(document.querySelector('[data-muweave-needs-you-pill]')?.getAttribute('data-state')).toBe('unknown')
    })

    const live = createMockRpc(() => ({
      ok: true,
      data: { schema: 'muweave.inbox.v1', items: [{ itemId: 'i1' }, { itemId: 'i2' }], counts: { total: 3, approval: 1, info: 1, reconcile: 1, circuit: 0, snoozed: 0 } },
    }))
    rerender(<NeedsYouPill rpc={live.rpc} t={tZh} open={false} onToggle={() => undefined} />)
    await waitFor(() => {
      const pill = document.querySelector('[data-muweave-needs-you-pill]')
      expect(pill?.getAttribute('data-state')).toBe('ready')
      expect(pill?.getAttribute('data-tone')).toBe('bad')
      expect(document.querySelector('[data-muweave-needs-you-count]')?.textContent).toBe('3')
    })
  })

  it('supports inbox filters, orphaned/stale reconcile-only guard, circuit reset, collapsible idle bots, and zero job.approve bypass', async () => {
    const { rpc, calls } = createMockRpc((action) => {
      if (action === 'inbox.list') {
        return {
          ok: true,
          data: {
            schema: 'muweave.inbox.v1',
            items: [
              { itemId: 'inb_apv', category: 'approval', label: 'needs_approval', kind: 'job_approval', title: 'Approve render', status: 'waiting_approval', jobId: 'job_9', capabilityId: 'eikona.image.generate' },
              { itemId: 'inb_rec_orp', category: 'reconcile', label: 'needs_reconcile', kind: 'task_reconcile', title: 'Orphaned shot task', status: 'orphaned', taskId: 'tsk_orp', revision: 4 },
              { itemId: 'inb_rec_stl', category: 'reconcile', label: 'needs_reconcile', kind: 'task_reconcile', title: 'Stale script task', status: 'stale', taskId: 'tsk_stl', revision: 2 },
              { itemId: 'inb_cir', category: 'circuit', label: 'circuit_open', kind: 'bot_circuit', title: 'Visual bot tripped', status: 'circuit_open', botId: 'worker-visual', revision: 7 },
            ],
            counts: { total: 4, approval: 1, info: 0, reconcile: 2, circuit: 1, snoozed: 0 },
          },
        }
      }
      if (action === 'bot.roster') {
        return {
          ok: true,
          data: {
            bots: [
              { botId: 'worker-visual', role: 'visual', state: 'circuit_open', revision: 7 },
              { botId: 'worker-script', role: 'script', state: 'active', revision: 3 },
            ],
          },
        }
      }
      if (action === 'task.list') return { ok: true, data: { tasks: [] } }
      return { ok: true, data: {} }
    })

    const onClose = vi.fn()
    render(<AgentControlDrawer open rpc={rpc} t={tZh} workspaceId="ws_demo" onClose={onClose} />)

    await waitFor(() => {
      expect(document.querySelectorAll('[data-ac-inbox-item]').length).toBe(4)
    })

    for (const id of ['inb_rec_orp', 'inb_rec_stl']) {
      const actionsEl = document.querySelector(`[data-ac-item-actions="${id}"]`) as HTMLElement
      const btns = within(actionsEl).getAllByRole('button')
      expect(btns).toHaveLength(1)
      expect(btns[0]?.textContent).toBe('对账')
    }

    expect(document.querySelector('[data-ac-idle-bots-list]')).toBeNull()
    fireEvent.click(document.querySelector('[data-ac-toggle-idle]')!)
    expect(document.querySelector('[data-ac-idle-bots-list] [data-ac-bot-row="worker-script"]')).not.toBeNull()

    fireEvent.click(document.querySelector('[data-ac-filter="needs_reconcile"]')!)
    expect(document.querySelectorAll('[data-ac-inbox-item]').length).toBe(2)
    fireEvent.click(document.querySelector('[data-ac-reconcile-btn="inb_rec_orp"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'task.reconcile' && c.payload?.taskId === 'tsk_orp' && c.payload?.expectedRevision === 4)).toBe(true)
    })

    fireEvent.click(document.querySelector('[data-ac-bot-row="worker-visual"] [data-ac-reset-circuit="worker-visual"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'bot.circuit' && c.payload?.botId === 'worker-visual' && c.payload?.action === 'reset' && c.payload?.expectedRevision === 7)).toBe(true)
    })

    fireEvent.click(document.querySelector('[data-ac-filter="needs_approval"]')!)
    fireEvent.click(document.querySelector('[data-ac-open-approval="job_9"]')!)
    expect(onClose).toHaveBeenCalled()
    expect(calls.some((c) => c.action === 'job.approve')).toBe(false)
  })

  it('opens/closes TheaterPage drawer with Mod+Shift+A respecting editable targets, and Escape restores focus', async () => {
    roomCleanups.push(registerTheaterRoom({ id: 'workbench', title: () => '做剧', description: () => '做剧', order: 1, icon: () => null, domains: [], Main: () => <div><input data-testid="room-input" /></div>, Companion: () => null }))
    const triggerBtn = document.createElement('button')
    triggerBtn.textContent = 'host-focus'
    document.body.appendChild(triggerBtn)
    triggerBtn.focus()

    render(<TheaterPage t={tZh} onBackToChat={() => undefined} />)
    const input = screen.getByTestId('room-input')
    input.focus()
    fireEvent.keyDown(input, { key: 'A', metaKey: true, shiftKey: true, bubbles: true })
    expect(document.querySelector('[data-muweave-agent-control-drawer]')).toBeNull()

    triggerBtn.focus()
    fireEvent.keyDown(window, { key: 'A', metaKey: true, shiftKey: true })
    await waitFor(() => {
      expect(document.querySelector('[data-muweave-agent-control-drawer]')).not.toBeNull()
    })

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(document.querySelector('[data-muweave-agent-control-drawer]')).toBeNull()
    })
    expect(document.activeElement).toBe(triggerBtn)
    triggerBtn.remove()
  })
})

describe('FloatingAgent bot thread routing, @mem:, and 32 KiB shared byte budget', () => {
  it('surfaces BOT_SESSION_UNAVAILABLE + bind CTA, switches bot target, renders pill worker badge, and inserts @mem: chips', async () => {
    const unregister = registerMuweavePanelId('panel-1')
    publishMuweavePageBounds({ left: 80, width: 900 })
    let boundRef: string | undefined
    const jumped: Array<{ sid?: string; text?: string }> = []

    const { rpc, calls } = createMockRpc((action, payload) => {
      if (action === 'bot.roster') return { ok: true, data: { bots: [{ botId: 'worker-visual', role: 'visual', state: 'active' }] } }
      if (action === 'task.list') return { ok: true, data: { tasks: [{ status: 'running', assignedTo: { botId: 'worker-visual' } }] } }
      if (action === 'bot.session.get') return boundRef ? { ok: true, data: { botId: payload?.botId, sessionRef: boundRef } } : { ok: false, error: { code: 'BOT_SESSION_UNAVAILABLE', message: 'unbound' } }
      if (action === 'bot.session.bind') { boundRef = String(payload?.sessionRef); return { ok: true, data: { botId: payload?.botId, sessionRef: boundRef } } }
      if (action === 'memory.list') {
        return {
          ok: true,
          data: {
            entries: [{ memoryId: 'mem_1', tier: 'project_memory', key: 'palette', content: 'Keep token /Users/alice/secret sk-abcdefgh123456 clean', tags: ['visual'] }],
          },
        }
      }
      if (action === 'learnings.list') return { ok: true, data: { learnings: [] } }
      return { ok: true, data: {} }
    })

    render(
      <FloatingAgentOverlay
        t={tZh}
        rpc={rpc}
        workspaceId="ws_fa"
        activePanelIdFallback="panel-1"
        resolveCurrentSessionId={() => 'creator-sess-1'}
        onBindBotSession={() => 'bound-visual-sess'}
        onJumpToNativeSession={(sid, text) => jumped.push({ sid, text })}
      />,
    )

    await waitFor(() => {
      expect(document.querySelector('[data-muweave-floating-agent="pill"] [data-muweave-worker-badge]')?.textContent).toBe('1')
    })

    fireEvent.click(document.querySelector('[data-muweave-floating-agent="pill"] button')!)
    await waitFor(() => {
      expect(document.querySelector('[data-muweave-float-bot-selector]')).not.toBeNull()
    })
    const select = document.querySelector('[data-muweave-float-bot-selector]') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'worker-visual' } })
    await waitFor(() => {
      expect(document.querySelector('[data-muweave-bot-session-error="BOT_SESSION_UNAVAILABLE"]')).not.toBeNull()
    })

    fireEvent.click(document.querySelector('[data-muweave-bind-bot-session="worker-visual"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'bot.session.bind' && c.payload?.botId === 'worker-visual')).toBe(true)
      expect(document.querySelector('[data-muweave-bot-session-error]')).toBeNull()
    })

    fireEvent.click(document.querySelector('[data-muweave-insert-mem-trigger]')!)
    await waitFor(() => {
      expect(document.querySelector('[data-muweave-mem-candidate="mem_1"]')).not.toBeNull()
    })
    fireEvent.click(document.querySelector('[data-muweave-mem-candidate="mem_1"]')!)
    await waitFor(() => {
      const chip = document.querySelector('[data-staged-chip="memory"]')
      expect(chip?.getAttribute('title')).toContain('[path-redacted]')
      expect(chip?.getAttribute('title')).toContain('[credential-redacted]')
      expect(chip?.getAttribute('title')).not.toContain('/Users/alice')
      expect(chip?.getAttribute('title')).not.toContain('sk-abcdefgh123456')
    })

    fireEvent.click(screen.getByRole('button', { name: tZh('agentSend') }))
    await waitFor(() => {
      expect(jumped[0]?.sid).toBe('bound-visual-sess')
      expect(jumped[0]?.text).toContain('[MuWeaveMemory')
    })
    unregister()
  })

  it('shares the 32 KiB send byte budget across @element and @mem: serialization', async () => {
    const content512 = 'x'.repeat(500)
    const { rpc } = createMockRpc((action) => {
      if (action === 'memory.list') {
        return { ok: true, data: { entries: [{ memoryId: 'm_big', tier: 'project_memory', key: 'k', content: content512 }] } }
      }
      if (action === 'learnings.list') return { ok: true, data: { learnings: [] } }
      return { ok: true, data: {} }
    })

    const elSource = createMuweaveElementAtSource({ rpc, workspaceId: 'ws_b' })
    const sharedCtrl = new AbortController()
    const memRows = await elSource.candidates({ sessionId: 's1' }, { query: 'mem:k', signal: sharedCtrl.signal })
    elSource.onPick({ candidate: memRows[0]! })
    const memRef = (memRows[0]!.value as { ref: string }).ref

    const bigElRef = `${'a'.repeat(32 * 1024 - 120)}|eikona|src|dig`
    await elSource.codec!.serialize(bigElRef, sharedCtrl.signal)
    await expect(elSource.codec!.serialize(memRef, sharedCtrl.signal)).rejects.toThrow(/byte budget exceeded/i)
  })
})

describe('Kit Playbook Apps v2 and 记忆与经验 studio', () => {
  it('delegates Playbook v2 tasks with target worker and budgetCeiling without job.approve, and manages 3-tier memory, learnings & skill guide', async () => {
    const kitT = createKitTranslator()
    const memories = [
      { memoryId: 'm1', tier: 'studio_prefs', key: 'aspect', content: '9:16 vertical', tags: ['ratio'], revision: 1, updatedAt: '2026-12-01T00:00:00Z' },
    ]
    const learnings = [
      { learningId: 'l1', title: 'Check Sunburst WxH', domain: 'visual', triggerCondition: 'Before eikona bind', checklistSteps: ['Verify 1080x1920'], verifiedCount: 2, revision: 1 },
    ]
    const { rpc, calls } = createMockRpc((action, payload) => {
      if (action === 'bot.roster') return { ok: true, data: { bots: [{ botId: 'worker-drama', role: 'worker', state: 'active' }] } }
      if (action === 'memory.list') return { ok: true, data: { entries: memories } }
      if (action === 'learnings.list') return { ok: true, data: { learnings } }
      if (action === 'agent.skill.guide') return { ok: true, data: { header: 'v1.2', markdown: '# Live MuWeave Skill Guide\n- action: task.delegate' } }
      if (action === 'task.delegate') return { ok: true, data: { task: { taskId: 'tsk_42', traceId: 'tr_42', status: 'assigned' } } }
      if (action === 'memory.upsert') {
        if (String(payload?.content ?? '').includes('sk-secret123456')) {
          return { ok: false, error: { code: 'MEMORY_SENSITIVE_CONTENT_REJECTED', message: 'Secret blocked' } }
        }
        const entry = { memoryId: 'm2', tier: payload?.tier, key: payload?.key, content: payload?.content, tags: [], revision: 1, updatedAt: '2026-12-01T00:00:00Z' }
        memories.push(entry as any)
        return { ok: true, data: { entry, revision: 2, created: true } }
      }
      if (action === 'memory.delete') return { ok: true, data: { deleted: true } }
      if (action === 'learnings.record') {
        const learning = { learningId: 'l2', title: payload?.title, domain: payload?.domain, triggerCondition: payload?.triggerCondition, checklistSteps: payload?.checklistSteps ?? [], verifiedCount: 1, revision: 1 }
        learnings.push(learning as any)
        return { ok: true, data: { learning, revision: 2, created: true } }
      }
      if (action === 'learnings.delete') return { ok: true, data: { deleted: true } }
      return { ok: true, data: {} }
    })

    render(<KitMainPage rpc={rpc} t={kitT} coreT={tZh} />)

    await waitFor(() => {
      expect((document.querySelector('[data-kit-playbook-worker]') as HTMLSelectElement)?.value).toBe('worker-drama')
    })
    fireEvent.change(document.querySelector('[data-kit-playbook-budget-unit]')!, { target: { value: 'usd' } })
    fireEvent.change(document.querySelector('[data-kit-playbook-budget-amount]')!, { target: { value: '1.5' } })
    fireEvent.click(document.querySelector('[data-kit-playbook-delegate]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'task.delegate' && c.payload?.assignedToBotId === 'worker-drama' && (c.payload?.budgetCeiling as any)?.amount === 1.5)).toBe(true)
      expect(document.querySelector('[data-kit-playbook-delegate-receipt]')?.textContent).toContain('tsk_42')
    })
    expect(calls.some((c) => c.action === 'job.approve')).toBe(false)

    fireEvent.click(screen.getByRole('tab', { name: '记忆与经验' }))
    await waitFor(() => {
      expect(document.querySelector('[data-kit-skill-guide]')?.textContent).toContain('Live MuWeave Skill Guide')
      expect(document.querySelector('[data-kit-memory-item="m1"]')).not.toBeNull()
    })

    fireEvent.change(document.querySelector('[data-kit-memory-key]')!, { target: { value: 'bad-key' } })
    fireEvent.change(document.querySelector('[data-kit-memory-content]')!, { target: { value: 'token sk-secret123456' } })
    fireEvent.submit(document.querySelector('[data-kit-memory-form]')!)
    await waitFor(() => {
      expect(document.querySelector('[data-kit-memory-notice]')?.textContent).toContain('MEMORY_SENSITIVE_CONTENT_REJECTED')
    })

    fireEvent.change(document.querySelector('[data-kit-memory-key]')!, { target: { value: 'safe-key' } })
    fireEvent.change(document.querySelector('[data-kit-memory-content]')!, { target: { value: 'Always verify audio sync' } })
    fireEvent.submit(document.querySelector('[data-kit-memory-form]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'memory.upsert' && c.payload?.key === 'safe-key')).toBe(true)
    })

    fireEvent.click(document.querySelector('[data-kit-memory-delete="m1"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'memory.delete' && c.payload?.memoryId === 'm1')).toBe(true)
    })

    fireEvent.change(document.querySelector('[data-kit-learning-title]')!, { target: { value: 'Confirm shot parity' } })
    fireEvent.change(document.querySelector('[data-kit-learning-trigger]')!, { target: { value: 'Before timeline export' } })
    fireEvent.change(document.querySelector('[data-kit-learning-steps]')!, { target: { value: 'Inspect shot strip\nRun reconcile' } })
    expect((document.querySelector('[data-kit-learning-confirm]') as HTMLInputElement).checked).toBe(true)
    fireEvent.submit(document.querySelector('[data-kit-learnings-form]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'learnings.record' && c.payload?.title === 'Confirm shot parity' && c.payload?.userConfirmed === true)).toBe(true)
    })

    fireEvent.click(document.querySelector('[data-kit-learning-delete="l1"]')!)
    await waitFor(() => {
      expect(calls.some((c) => c.action === 'learnings.delete' && c.payload?.learningId === 'l1')).toBe(true)
    })
  })
})
