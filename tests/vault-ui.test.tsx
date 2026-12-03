import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AssetsMainPage } from '@yeisme/dsh-muweave-assets/client'
import { createFallbackTranslator, createMuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'

afterEach(() => cleanup())

describe('Unified Asset Vault UI', () => {
  it('renders masters, candidates, usage, triage, pockets, and independent View controls', async () => {
    const rpc = createMuweaveRpcClient(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action?: string }
      if (body.action === 'bundle.elements.list') {
        return Response.json({
          ok: true,
          generation: 1,
          data: {
            revision: 1,
            elements: [{
              elementId: 'master-1',
              domain: 'eikona',
              kind: 'eikona.master_binding',
              title: '林雾母版',
              sourceOwner: 'eikona',
              sourceRef: 'asset:linwu',
              status: 'ready',
              digest: 'sha256:' + 'a'.repeat(64),
              updatedAt: '2026-11-30T00:00:00Z',
            }],
          },
        })
      }
      return Response.json({ ok: true, generation: 1, data: {} })
    })

    const { container } = render(<AssetsMainPage rpc={rpc} t={(key) => key} coreT={createFallbackTranslator('zh')} />)
    await waitFor(() => expect(container.querySelector('[data-mw-vault-segment="masters"]')).toBeTruthy())
    expect(container.querySelector('[data-mw-triage="true"]')).toBeTruthy()
    expect(container.querySelector('[data-mw-triage="true"]')?.textContent).toContain('待审阅')
    expect(container.querySelector('[data-mw-triage="true"]')?.textContent).toContain('未冻结高风险')
    expect(container.querySelector('[data-mw-triage="true"]')?.textContent).not.toContain('unfrozenHighRisk')
    expect(container.querySelector('[data-mw-pockets]')).toBeTruthy()
    expect(container.querySelector('[data-mw-view-popover="true"]')).toBeTruthy()

    fireEvent.click(container.querySelector('[data-mw-view-trigger="true"]')!)
    expect(container.querySelector('[data-mw-view-popover="true"] [role="dialog"]')).toBeTruthy()
    const sliders = container.querySelectorAll('[data-mw-view-popover="true"] input[type="range"]')
    expect(sliders).toHaveLength(2)
    expect((sliders[0] as HTMLInputElement).value).not.toBe((sliders[1] as HTMLInputElement).value)

    fireEvent.click(screen.getByRole('tab', { name: '候选池' }))
    expect(container.querySelector('[data-mw-vault-segment="candidates"]')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '跨集引用' }))
    expect(container.querySelector('[data-assets-usage="true"]')).toBeTruthy()
  })
})
