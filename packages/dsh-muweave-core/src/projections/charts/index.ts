import type { ProductionIndex } from '../production-index'
import { deriveC1ColorScript } from './c1'
import { deriveC2Pacing } from './c2'
import { deriveC3Readiness } from './c3'
import { deriveC4AssetHealth } from './c4'
import { deriveC5DualTimeline } from './c5'
import { deriveC6CharacterShare } from './c6'
import { deriveC7TakeQuality } from './c7'
import { deriveC8CostLedger } from './c8'
import { CHART_IDS, type ChartDataMap, type ChartId, type ChartModel, type ChartOptions } from './types'

export * from './types'
export * from './actions'
export { hexToOklch, oklchDeltaE, srgbToOklch } from './c1'

export function isChartId(value: unknown): value is ChartId {
  return typeof value === 'string' && (CHART_IDS as readonly string[]).includes(value)
}

export function deriveChart<K extends ChartId>(
  id: K,
  index: ProductionIndex,
  opts?: ChartOptions,
): ChartModel<ChartDataMap[K]> {
  switch (id) {
    case 'c1_color_script':
      return deriveC1ColorScript(index, opts) as ChartModel<ChartDataMap[K]>
    case 'c2_pacing':
      return deriveC2Pacing(index, opts) as ChartModel<ChartDataMap[K]>
    case 'c3_readiness':
      return deriveC3Readiness(index, opts) as ChartModel<ChartDataMap[K]>
    case 'c4_asset_health':
      return deriveC4AssetHealth(index, opts) as ChartModel<ChartDataMap[K]>
    case 'c5_dual_timeline':
      return deriveC5DualTimeline(index, opts) as ChartModel<ChartDataMap[K]>
    case 'c6_character_share':
      return deriveC6CharacterShare(index, opts) as ChartModel<ChartDataMap[K]>
    case 'c7_take_quality':
      return deriveC7TakeQuality(index, opts) as ChartModel<ChartDataMap[K]>
    case 'c8_cost_ledger':
      return deriveC8CostLedger(index, opts) as ChartModel<ChartDataMap[K]>
  }
}
