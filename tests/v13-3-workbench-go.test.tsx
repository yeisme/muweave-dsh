import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFallbackTranslator, publishMuweaveDataChanged, type MuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'
import { apply, WorkbenchMainPage } from '@yeisme/dsh-muweave-workbench/client'

const baseUrl = 'http://localhost:4217'
const project = { project_id: 'film-a', title: '海边来信', stage: 'camera_video' }
const online = { available: true, studioBaseUrl: baseUrl, project }
const directory = { available: true, active_project_id: project.project_id, projects: [
  { ...project, active: true }, { project_id: 'film-b', title: '山中一日', stage: 'frames_qa', active: false },
] }
const coreT = createFallbackTranslator('zh')

let dictionary: Record<string, string> = {}
const t = (key: string) => dictionary[key] ?? key
apply({
  effect(run, label) { if (label?.endsWith(': dict')) run() },
  locale: { register(_ns, translations) { dictionary = translations.zh; return () => {} }, bind: () => t },
  slots: { inject: vi.fn(), register: () => () => {} },
})

function mount(read: (action: string) => unknown) {
  const call = vi.fn(async (action: string) => ({ ok: true, generation: 1, data: await read(action) }))
  const rpc = { call, resolveMediaUrl: async () => undefined, generation: () => 1 } as unknown as MuweaveRpcClient
  render(<WorkbenchMainPage rpc={rpc} t={t} coreT={coreT} />)
  return () => call.mock.calls.map(([action]) => action).filter((a) => a.startsWith('closure.'))
}

const goRegion = () => screen.getByRole('region', { name: '本地 Go 核能力' })
const refreshGo = () => publishMuweaveDataChanged({ source: 'go-kernel' })

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('v13.3 Workbench Go project alignment', () => {
  it('shows six ordered steps, the active project, its workshop and the localized directory', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const actions = mount((action) => action === 'closure.status' ? online : action === 'closure.projects.list' ? directory : {})
    await screen.findByText('可用 Go 项目 (2)')
    const go = within(goRegion())
    expect(go.getByText(project.title)).toBeTruthy()
    expect(go.getByText('分镜成片 · 3/6')).toBeTruthy()
    const steps = within(go.getByRole('list', { name: '制作进度' })).getAllByRole('listitem')
    expect(steps.map((step) => step.textContent)).toEqual(['圣经锁定', '预算批复', '分镜成片', '逐镜审片', '动态预演', '交付导出'])
    expect(steps.filter((step) => step.dataset.done === 'true')).toHaveLength(2)
    expect(steps.filter((step) => step.getAttribute('aria-current') === 'step')).toEqual([steps[2]])
    fireEvent.click(go.getByText('可用 Go 项目 (2)'))
    expect(go.getByText('海边来信 · 分镜成片 · 当前')).toBeTruthy()
    expect(go.getByText('山中一日 · 抽帧审计')).toBeTruthy()
    expect(goRegion().textContent).not.toMatch(/camera_video|frames_qa/)
    fireEvent.click(go.getByRole('button', { name: '打开 Studio' }))
    fireEvent.click(go.getByRole('button', { name: '推荐工坊 · 分镜台' }))
    expect(open.mock.calls).toEqual([
      [baseUrl + '/#/home', '_blank', 'noopener,noreferrer'], [baseUrl + '/#/app/storyboard', '_blank', 'noopener,noreferrer'],
    ])
    expect(actions()).toEqual(['closure.status', 'closure.projects.list'])
  })

  it.each(['mismatch', 'unbound'])('guides %s to Studio projects without a write action', async (projectMatch) => {
    const actions = mount((action) => action === 'closure.status' ? { ...online, project: { ...project, stage: 'intake' } }
      : action === 'closure.projects.list' ? { ...directory, projects: [], projectMatch, workspaceProjectId: projectMatch === 'mismatch' ? 'other-film' : undefined } : {})
    const link = await screen.findByRole('link', { name: 'Studio 项目中心' })
    expect(link.getAttribute('href')).toBe(baseUrl + '/#/projects')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(goRegion().textContent).toContain(projectMatch === 'mismatch' ? '不一致。 (other-film)' : '尚未绑定 Go 项目')
    expect(goRegion().textContent).toContain('选择与工作区对应的项目')
    expect(within(goRegion()).getAllByRole('button').map((b) => b.textContent)).toEqual(['打开 Studio', '推荐工坊 · 作品研读'])
    expect(actions()).toEqual(['closure.status', 'closure.projects.list'])
  })

  it.each(['empty', 'rejected', 'unavailable'])('retains status progress when the directory is %s and hides invalid Studio links', async (mode) => {
    const actions = mount((action) => {
      if (action === 'closure.status') return { ...online, studioBaseUrl: 'http://remote.invalid', projectMatch: 'unbound', project: { ...project, stage: 'exported' } }
      if (action === 'closure.projects.list') {
        if (mode === 'rejected') throw new Error('directory unavailable')
        if (mode === 'unavailable') return { available: false, projects: [] }
      }
      return {}
    })
    await screen.findByText('已导出 · 6/6')
    const go = within(goRegion())
    const steps = go.getByRole('list', { name: '制作进度' })
    expect(steps.querySelectorAll('[data-done="true"]')).toHaveLength(6)
    expect(steps.querySelector('[aria-current]')).toBeNull()
    expect(go.queryByText(/可用 Go 项目/)).toBeNull()
    expect(go.queryByRole('button')).toBeNull()
    expect(go.queryByRole('link')).toBeNull()
    expect(goRegion().textContent).toContain('尚未绑定')
    expect(actions()).toEqual(['closure.status', 'closure.projects.list'])
  })

  it.each(['offline', 'empty', 'rejected'])('skips the directory and clears old data when status becomes %s', async (mode) => {
    let ready = true
    const actions = mount((action) => {
      if (action === 'closure.projects.list') return directory
      if (action === 'closure.status') {
        if (ready) return online
        if (mode === 'rejected') throw new Error('status unavailable')
        return mode === 'offline' ? { available: false } : {}
      }
      return {}
    })
    await screen.findByText('可用 Go 项目 (2)')
    ready = false
    await act(async () => refreshGo())
    expect(screen.queryByRole('region', { name: '本地 Go 核能力' })).toBeNull()
    expect(actions()).toEqual(['closure.status', 'closure.projects.list', 'closure.status'])
  })

  it('discards an older directory response after the active Go project changes', async () => {
    let resolveDirectory!: (result: typeof directory) => void
    const pending = new Promise<typeof directory>((resolve) => { resolveDirectory = resolve })
    let switched = false
    const actions = mount((action) => {
      if (action === 'closure.status') return switched ? { ...online, project: { project_id: 'b', title: '新项目', stage: 'script_breakdown' } } : online
      if (action === 'closure.projects.list') return switched ? {} : pending
      return {}
    })
    await waitFor(() => expect(actions()).toEqual(['closure.status', 'closure.projects.list']))
    switched = true
    await act(async () => refreshGo())
    await act(async () => resolveDirectory(directory))
    expect(within(goRegion()).getByText('新项目')).toBeTruthy()
    expect(within(goRegion()).getByRole('button', { name: '推荐工坊 · 写作台' })).toBeTruthy()
    expect(goRegion().textContent).not.toMatch(/海边来信|可用 Go 项目|script_breakdown/)
  })
})
