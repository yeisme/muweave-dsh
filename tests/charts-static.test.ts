import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { createMuweaveRpcClient } from '@yeisme/dsh-muweave-core/client'
import { buildProductionIndex, CHART_IDS, deriveChart } from '@yeisme/dsh-muweave-core/projections'
import { PACKAGES } from '../scripts/workspace-manifest.mjs'
import { CHARTS_CSS } from '../packages/dsh-muweave-core/src/client/styles/charts.css'
import { TOKENS_CSS } from '../packages/dsh-muweave-core/src/client/styles/tokens.css'
import { ChartsHub, C3ReadinessMatrix } from '../packages/dsh-muweave-workbench/src/charts'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return listSourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : []
  })
}

afterEach(() => {
  cleanup()
})

describe('charts static guards (WO-4.2)', () => {
  it('forbids third-party chart library imports across all packages/*/src', () => {
    const forbiddenImport =
      /(?:import|require)\s*(?:[^'"`;]*\s+from\s+)?['"](?:recharts|d3(?:-[^'"]+)?|chart\.js|echarts|victory(?:-[^'"]+)?|@nivo\/[^'"]+|@visx\/[^'"]+|visx)['"]/
    const offenders: string[] = []
    for (const pkg of PACKAGES) {
      const srcDir = path.join(rootDir, 'packages', pkg, 'src')
      for (const file of listSourceFiles(srcDir)) {
        const text = readFileSync(file, 'utf8')
        if (forbiddenImport.test(text)) {
          offenders.push(path.relative(rootDir, file))
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('forbids literal hex/rgb SVG fill/stroke attributes inside charts/*.tsx', () => {
    const chartsDir = path.join(rootDir, 'packages/dsh-muweave-workbench/src/charts')
    const files = listSourceFiles(chartsDir).filter((f) => f.endsWith('.tsx'))
    const offenders: string[] = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      if (/(?:fill|stroke)\s*=\s*(?:\{\s*)?['"`]?(?:#[0-9a-fA-F]{3,8}|rgba?\()/i.test(text)) {
        offenders.push(path.relative(rootDir, file))
      }
    }
    expect(offenders).toEqual([])
  })

  it('defines semantic chart tokens in light & dark themes and keeps selection neutral', () => {
    for (const token of ['--mw-ch-ok', '--mw-ch-warn', '--mw-ch-bad', '--mw-ch-na', '--mw-ch-grid', '--mw-ch-ink']) {
      expect(TOKENS_CSS).toContain(token)
    }
    expect(TOKENS_CSS).toMatch(/body\[data-ds-dark-theme\][\s\S]*--mw-ch-ok/)
    const selectedRules = [...CHARTS_CSS.matchAll(/([^{}]*(?:data-selected|aria-selected|aria-pressed="true")[^{}]*)\{([^}]*)\}/g)]
    expect(selectedRules.length).toBeGreaterThan(0)
    const accentTinted = selectedRules.filter((m) => /--mw-accent/.test(m[2] ?? ''))
    expect(accentTinted.map((m) => m[1]?.trim())).toEqual([])
  })

  it('renders all 8 charts for an empty index without NaN and marks unknown metrics with data-measured="unknown"', () => {
    const emptyIndex = buildProductionIndex({ bundle: null, jobs: [] })
    const emptyModels = Object.fromEntries(CHART_IDS.map((id) => [id, deriveChart(id, emptyIndex)]))
    const rpc = createMuweaveRpcClient(async () => Response.json({ ok: true, generation: 1, data: {} }))
    const { container } = render(createElement(ChartsHub, { rpc, initialModels: emptyModels }))

    for (const id of CHART_IDS) {
      expect(container.querySelector(`[data-chart-id="${id}"]`)).toBeTruthy()
      expect(container.querySelector(`[data-chart-empty="${id}"]`)).toBeTruthy()
    }
    expect(container.innerHTML).not.toContain('NaN')
    expect(container.querySelectorAll('[data-measured="unknown"]').length).toBeGreaterThanOrEqual(8)
  })

  it('keeps SVG node count <= 2000 when C3 has >400 shots by scene aggregation and row virtualization', () => {
    const shots = Array.from({ length: 450 }, (_, i) => ({
      shot_ref: `shot:${String(i + 1).padStart(4, '0')}`,
      sceneRef: `scene:${String(Math.floor(i / 10) + 1).padStart(2, '0')}`,
      episodeRef: 'episode:01',
      order: i,
      planned_duration_micros: 2_000_000,
    }))
    const index = buildProductionIndex({
      bundle: {
        bound: true,
        revision: 1,
        elements: [
          {
            elementId: 'drama-sb',
            domain: 'drama',
            kind: 'drama.storyboard_table',
            title: 'SB',
            sourceOwner: 'scaena',
            sourceRef: 'breakdown:ep01',
            status: 'ready',
            digest: 'sha256:4444444444444444444444444444444444444444444444444444444444444444',
            updatedAt: '2026-11-30T00:00:00Z',
            payload: { rows: shots },
          },
        ],
      },
      jobs: [],
    })
    const c3Model = deriveChart('c3_readiness', index)
    const { container } = render(createElement(C3ReadinessMatrix, { model: c3Model }))
    const svg = container.querySelector('[data-testid="chart-svg-c3"]')
    expect(svg).toBeTruthy()
    expect(svg!.querySelectorAll('*').length).toBeLessThanOrEqual(2000)
    expect(container.querySelector('[data-c3-view-mode="scene"]')).toBeTruthy()
  })
})
