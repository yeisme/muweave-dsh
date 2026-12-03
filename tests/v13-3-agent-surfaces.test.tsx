import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AgentControlDrawer, FloatingAgentOverlay, createFallbackTranslator, ingestGoRelayEvent, resetGoClosureEventsForTest,
  setFloatingAgentMode, setFloatingAgentTargetBot, type MuweaveRpcClient,
} from '@yeisme/dsh-muweave-core/client'
import { registerMuweavePanelId, setFloatingAgentDraft } from '../packages/dsh-muweave-core/src/client/floating-agent'

const t = createFallbackTranslator()
const studioBaseUrl = 'http://localhost:4197'
let unregister: (() => void) | undefined

function mockRpc(read: (action: string) => unknown) {
  const call = vi.fn(async (action: string, _payload?: unknown) => ({ ok: true, generation: 1, data: await read(action) }))
  return { call, rpc: { call } as unknown as MuweaveRpcClient }
}

afterEach(() => {
  cleanup()
  unregister?.()
  unregister = undefined
  resetGoClosureEventsForTest()
  setFloatingAgentDraft('')
  setFloatingAgentTargetBot('muweave-manager')
  setFloatingAgentMode('pill')
})

describe('v13.3 agent surfaces', () => {
  it.each(['mismatch', 'unbound'])('guides %s projects to Studio and translates gate tags and project stages', async (projectMatch) => {
    const goKernel = { status: 'ready', projectTitle: '雾都', stage: 'script_breakdown', projectMatch, studioBaseUrl,
      workspaceProjectId: projectMatch === 'mismatch' ? 'ws-film' : undefined }
    const items = ['waiting_spend_approval', 'waiting_bible_lock'].map((status) => ({ itemId: status, title: '检查门禁', status }))
    const { call, rpc } = mockRpc((action) => {
      if (action === 'inbox.list') return { goKernel, items }
      if (action === 'closure.projects.list') return { available: true, projects: [
        { project_id: 'a', title: '雾都', stage: 'script_breakdown', active: true },
        { project_id: 'b', title: '星河', stage: 'future_stage', active: false },
      ] }
      return {}
    })
    render(<AgentControlDrawer open t={t} rpc={rpc} workspaceId="ws1" onClose={() => undefined} />)
    const list = await screen.findByText(/可用 Go 项目/)
    fireEvent.click(list)
    expect(await screen.findByText('剧本拆镜 · 1/6')).toBeTruthy()
    expect(screen.getByText(/星河.*制作中/)).toBeTruthy()
    for (const label of ['待圣经锁定', '待预算批复']) expect(screen.getByText(label).getAttribute('data-tone')).toBe('bad')
    expect(screen.getByRole('button', { name: /写作台.*推荐/ }).getAttribute('data-variant')).toBe('primary')
    const notice = document.querySelector('[data-ac-go-mismatch]')!
    expect(notice.textContent).toContain('雾都')
    expect(notice.textContent).toContain(projectMatch === 'mismatch' ? 'ws-film' : '尚未绑定')
    expect(notice.querySelector('a')?.href).toBe(studioBaseUrl + '/#/projects')
    expect(document.body.textContent).not.toMatch(/waiting_spend_approval|waiting_bible_lock|script_breakdown|future_stage/)
    expect(call.mock.calls).toEqual(['inbox.list', 'bot.roster', 'task.list', 'closure.projects.list'].map((action) => [action, { workspaceId: 'ws1' }]))
  })

  it.each([undefined, 'offline', 'unavailable'])('skips the directory lookup for kernel status %s', async (status) => {
    const { rpc, call } = mockRpc(() => ({ goKernel: status && { status }, items: [{ itemId: 'one', title: '已同步', status: 'ready' }] }))
    render(<AgentControlDrawer open t={t} rpc={rpc} onClose={() => undefined} />)
    await screen.findByText('已同步')
    expect(call.mock.calls.map(([action]) => action)).toEqual(['inbox.list', 'bot.roster', 'task.list'])
  })

  it('hides an unsafe Studio project link and tolerates an older Go directory endpoint', async () => {
    const { rpc } = mockRpc((action) => action === 'inbox.list' ? { goKernel: {
      status: 'ready', studioBaseUrl: 'http://remote.invalid', stage: 'exported', projectMatch: 'unbound',
    } } : { status: 'unavailable', available: false, projects: [] })
    render(<AgentControlDrawer open t={t} rpc={rpc} onClose={() => undefined} />)
    await screen.findByText('项目列表暂不可用')
    expect(screen.getByText('已导出 · 6/6')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('uses the existing workspace status request, filters slash hints and only edits the draft', async () => {
    unregister = registerMuweavePanelId('theater')
    setFloatingAgentMode('panel')
    setFloatingAgentTargetBot('go-producer')
    let available = true
    const { rpc, call } = mockRpc((action) => action === 'closure.status'
      ? { available, project: { title: '雾都', stage: 'camera_video' }, projectMatch: 'matched' }
      : {})
    render(<FloatingAgentOverlay rpc={rpc} t={t} activePanelIdFallback="theater" workspaceId="ws1" />)
    const badge = await screen.findByText('分镜成片 · 3/6')
    expect(badge.closest('[data-muweave-float-go-session]')).toBeTruthy()
    expect(badge.getAttribute('data-fa-go-stage')).toBe('camera_video')
    expect(badge.hasAttribute('role')).toBe(false)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    const hints = within(document.querySelector<HTMLElement>('[data-fa-go-slash-hints="true"]')!)
    expect(hints.getAllByRole('button').map((b) => b.textContent?.split(' ')[0])).toEqual(['/status', '/plan', '/audit', '/budget', '/export'])
    const input = screen.getByRole<HTMLInputElement>('textbox')
    const before = call.mock.calls.slice()
    fireEvent.change(input, { target: { value: '/xx' } })
    expect(hints.queryAllByRole('button')).toHaveLength(0)
    fireEvent.change(input, { target: { value: '/bu' } })
    fireEvent.click(hints.getByRole('button', { name: /预算核对/ }))
    expect(input.value).toContain('已确认支出')
    expect(call.mock.calls).toEqual(before)
    expect(before.filter(([action]) => action.startsWith('closure.'))).toEqual([
      ['closure.assistant.sessions.list', {}, expect.anything()], ['closure.status', { workspaceId: 'ws1' }],
    ])
    available = false
    act(() => ingestGoRelayEvent({ seq: 1, type: 'project.switched' }))
    await waitFor(() => expect(screen.queryByText('分镜成片 · 3/6')).toBeNull())
    expect(call.mock.calls.filter(([action]) => action === 'closure.status')).toHaveLength(2)
    act(() => setFloatingAgentTargetBot('muweave-manager'))
    expect(document.querySelector('[data-fa-go-slash-hints]')).toBeNull()
  })
})
