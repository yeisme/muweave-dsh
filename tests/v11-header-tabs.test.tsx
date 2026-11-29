import type { ComponentType } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { apply as applyWorkbench } from '@yeisme/dsh-muweave-workbench/client'
import { apply as applyCanvas } from '@yeisme/dsh-muweave-canvas/client'
import { apply as applyAssets } from '@yeisme/dsh-muweave-assets/client'
import { apply as applyDrama } from '@yeisme/dsh-muweave-drama/client'

afterEach(() => cleanup())
function createContext(selectPanel: () => void) {
  const registrations: Array<{ options: Record<string, any>; Component: ComponentType<any> }> = []
  const dictionaries = new Map<string, Record<string, string>>()
  const disposers: Array<() => void> = []
  const ctx = {
    effect(fn: () => void | (() => void)) { const disposer = fn(); if (typeof disposer === 'function') disposers.push(disposer) },
    locale: {
      register(ns: string, dict: { zh: Record<string, string>; en: Record<string, string> }) { dictionaries.set(ns, dict.zh); return () => dictionaries.delete(ns) },
      bind: (ns: string) => (key: string) => dictionaries.get(ns)?.[key] ?? key,
    },
    layout: { selectPanel },
    slots: {
      inject(_key: string, callback: () => void) { return callback() },
      register(options: Record<string, any>, Component: ComponentType<any>) { registrations.push({ options, Component }); return () => undefined },
    },
  }
  return { ctx, registrations, dispose: () => disposers.splice(0).forEach((dispose) => dispose()) }
}
describe('v11 consolidated conversation header tabs', () => {
  it('registers exactly four tabs in spec order and mounts each studio surface without selecting a panel', () => {
    let selected = 0
    const host = createContext(() => { selected += 1 })
    for (const apply of [applyWorkbench, applyCanvas, applyAssets, applyDrama]) apply(host.ctx as any)
    const views = host.registrations.filter(({ options }) => options.name === 'conversation.view')
    expect(views.map(({ options }) => [options.id, options.order, options.label()])).toEqual([
      ['muweave-workbench', 20, '做剧总览'], ['muweave-canvas', 21, '创作画布'], ['muweave-assets', 22, '资产库'], ['muweave-drama', 23, '剧本与分镜'],
    ])
    for (const { Component } of views) { cleanup(); render(<Component muweaveSessionId="v11-test-session" />); expect(document.querySelector('[data-muweave-session-studio]')).not.toBeNull() }
    expect(selected).toBe(0)
    host.dispose()
  })
})
